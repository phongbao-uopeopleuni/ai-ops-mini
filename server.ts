import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import { testProviderConnection } from './src/server/adapters.ts';
import { encryptApiKey, extractLast4, hashPassword, verifyPassword } from './src/server/crypto.ts';
import {
  DEFAULT_BOSS_PERMISSIONS,
  DEFAULT_WORKER_PERMISSIONS,
  WORKSPACE_DIR,
  WORKSPACE_DRAFTS_DIR,
  addSavedProject,
  db,
  getBot,
  getOrchestratorHealthMetrics,
  getProjectBudgets,
  getProviderHealthMetrics,
  getProviderMonthlySpent,
  getProviderRawRow,
  getSetting,
  getSummary,
  getTaskWithBot,
  listApprovals,
  listBotLatencyPoints,
  listBots,
  listModelCallsForTask,
  listProjectBudgetPoints,
  listProviders,
  listRecentEvents,
  listSavedProjects,
  listTasks,
  normalizeProjectPath,
  removeSavedProject,
  safeJsonParse,
  setProjectBudgets,
  setSetting,
  syncBotStatusesForProvider,
} from './src/server/db.ts';
import { getDispatcherHealth, startDispatcher } from './src/server/dispatcher.ts';
import { checkWorkspacePath, emitTaskEvent } from './src/server/guard.ts';
import { buildSystemStatusCsv } from './src/server/report.ts';
import { broadcastEvent, registerSseClient } from './src/server/sse.ts';
import { parseFiniteNumber, validateProviderModels } from './src/server/validation.ts';
import type { AdapterType, ProviderModelConfig } from './src/shared/types.ts';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// In-memory session tokens for optional password lock
const validSessions = new Set<string>();

function parseCookie(cookieHeader: string | undefined, name: string): string {
  if (!cookieHeader) return '';
  for (const part of cookieHeader.split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k === name) return decodeURIComponent(rest.join('='));
  }
  return '';
}

async function createServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Auth status & login endpoints (only active if password_hash is configured)
  app.get('/api/auth/status', (req, res) => {
    const hash = getSetting('password_hash');
    if (!hash) {
      res.json({ locked: false, auth_enabled: false });
      return;
    }
    const token = parseCookie(req.headers.cookie, 'aiops_session');
    res.json({ locked: !validSessions.has(token), auth_enabled: true });
  });

  app.post('/api/auth/login', (req, res) => {
    const hash = getSetting('password_hash');
    if (!hash) {
      res.json({ ok: true });
      return;
    }
    const password = String(req.body?.password || '');
    if (!verifyPassword(password, hash)) {
      res.status(401).json({ error: 'Mật khẩu không đúng.' });
      return;
    }
    const token = crypto.randomBytes(24).toString('hex');
    validSessions.add(token);
    res.setHeader('Set-Cookie', `aiops_session=${token}; HttpOnly; SameSite=Lax; Path=/`);
    res.json({ ok: true });
  });

  app.post('/api/auth/logout', (req, res) => {
    const token = parseCookie(req.headers.cookie, 'aiops_session');
    if (token) validSessions.delete(token);
    res.setHeader('Set-Cookie', 'aiops_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
    res.json({ ok: true });
  });

  // Guard /api/* and /events when password lock is enabled
  app.use((req, res, next) => {
    if (!req.path.startsWith('/api/') && req.path !== '/events') {
      next();
      return;
    }
    if (req.path.startsWith('/api/auth/')) {
      next();
      return;
    }
    const hash = getSetting('password_hash');
    if (!hash) {
      next();
      return;
    }
    const token = parseCookie(req.headers.cookie, 'aiops_session');
    if (!validSessions.has(token)) {
      res.status(401).json({ error: 'Yêu cầu đăng nhập' });
      return;
    }
    next();
  });

  // SSE Realtime Endpoint
  app.get('/events', (_req, res) => {
    registerSseClient(res);
  });
  app.get('/api/events', (_req, res) => {
    registerSseClient(res);
  });

  // Summary
  app.get('/api/summary', (_req, res) => {
    res.json(getSummary());
  });

  // Project budget consumption time-series
  app.get('/api/metrics/project-budget', (_req, res) => {
    res.json({ points: listProjectBudgetPoints(2000) });
  });

  // Bot latency performance trend time-series
  app.get('/api/metrics/bot-latency', (_req, res) => {
    res.json({ points: listBotLatencyPoints(1000) });
  });

  // System Health: real-time provider connectivity + core orchestrator latency
  const buildSystemHealthPayload = () => {
    const dbStart = performance.now();
    db.prepare('SELECT 1').get();
    const dbPingMs = Number((performance.now() - dbStart).toFixed(2));
    return {
      checked_at: new Date().toISOString(),
      db_ping_ms: dbPingMs,
      dispatcher: getDispatcherHealth(),
      providers: getProviderHealthMetrics(),
      orchestrators: getOrchestratorHealthMetrics(),
    };
  };

  app.get('/api/system-health', (_req, res) => {
    res.json(buildSystemHealthPayload());
  });

  app.post('/api/system-health/check', async (_req, res) => {
    const slots = listProviders();
    const testable = slots.filter((p) => p.adapter === 'mock' || p.has_key);
    const results = await Promise.all(
      testable.map(async (slot) => {
        const outcome = await testProviderConnection(slot.id);
        return { id: slot.id, name: slot.name, ...outcome };
      }),
    );
    res.json({
      results,
      health: buildSystemHealthPayload(),
    });
  });

  // CSV Summary Report Export
  app.get('/api/reports/export.csv', (_req, res) => {
    const { filename, content } = buildSystemStatusCsv();
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(content);
  });

  // Providers CRUD & Test
  app.get('/api/providers', (_req, res) => {
    res.json({ providers: listProviders() });
  });

  app.post('/api/providers', (req, res) => {
    const name = String(req.body?.name || '').trim();
    const adapter = String(req.body?.adapter || 'anthropic') as AdapterType;
    const baseUrl = String(req.body?.base_url || '').trim();
    const rawApiKey = String(req.body?.api_key || '').trim();
    const monthlyBudgetResult = parseFiniteNumber(req.body?.monthly_budget_usd, {
      field: 'monthly_budget_usd',
      defaultValue: 10,
      min: 0.01,
    });
    const modelsResult = validateProviderModels(req.body?.models);

    if (!name) {
      res.status(400).json({ error: 'Tên slot là bắt buộc.' });
      return;
    }
    if (!['anthropic', 'openai_compatible', 'mock'].includes(adapter)) {
      res.status(400).json({ error: 'Adapter không hợp lệ.' });
      return;
    }
    if (adapter === 'openai_compatible' && !baseUrl) {
      res.status(400).json({ error: 'Cần nhập base_url cho adapter openai_compatible.' });
      return;
    }
    if (!monthlyBudgetResult.ok) {
      res.status(400).json({ error: monthlyBudgetResult.error });
      return;
    }
    if (!modelsResult.ok) {
      res.status(400).json({ error: modelsResult.error });
      return;
    }
    const monthlyBudget = monthlyBudgetResult.value;
    const models = modelsResult.value;

    const slug =
      name
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '') || `slot-${Date.now()}`;
    const existing = getProviderRawRow(slug);
    const id = existing ? `${slug}-${crypto.randomUUID().slice(0, 4)}` : slug;

    const apiKeyEnc = rawApiKey ? encryptApiKey(rawApiKey) : '';
    const last4 = rawApiKey ? extractLast4(rawApiKey) : '';
    const status = adapter === 'mock' ? 'ok' : rawApiKey ? 'untested' : 'empty';

    db.prepare(`
      INSERT INTO providers (id, name, adapter, base_url, api_key_enc, api_key_last4, models_json, monthly_budget_usd, status, last_error, last_checked_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL)
    `).run(id, name, adapter, baseUrl, apiKeyEnc, last4, JSON.stringify(models), monthlyBudget, status);

    broadcastEvent('provider.updated', { id, status });
    res.status(201).json({ provider: listProviders().find((p) => p.id === id) });
  });

  app.patch('/api/providers/:id', (req, res) => {
    const id = req.params.id;
    const row = getProviderRawRow(id);
    if (!row) {
      res.status(404).json({ error: 'Không tìm thấy slot.' });
      return;
    }

    const name = req.body?.name !== undefined ? String(req.body.name).trim() : String(row.name);
    const adapter = (req.body?.adapter !== undefined ? String(req.body.adapter) : String(row.adapter)) as AdapterType;
    const baseUrl = req.body?.base_url !== undefined ? String(req.body.base_url).trim() : String(row.base_url || '');
    const monthlyBudgetResult = parseFiniteNumber(req.body?.monthly_budget_usd, {
      field: 'monthly_budget_usd',
      defaultValue: Number(row.monthly_budget_usd),
      min: 0.01,
    });
    const modelsResult = validateProviderModels(
      req.body?.models !== undefined ? req.body.models : safeJsonParse(String(row.models_json), []),
    );
    if (!monthlyBudgetResult.ok) {
      res.status(400).json({ error: monthlyBudgetResult.error });
      return;
    }
    if (!modelsResult.ok) {
      res.status(400).json({ error: modelsResult.error });
      return;
    }
    const monthlyBudget = monthlyBudgetResult.value;
    const models = modelsResult.value;

    let apiKeyEnc = String(row.api_key_enc || '');
    let apiKeyLast4 = String(row.api_key_last4 || '');
    let nextStatus = String(row.status);
    let lastError = row.last_error ? String(row.last_error) : null;

    if (req.body?.clear_key === true) {
      apiKeyEnc = '';
      apiKeyLast4 = '';
      nextStatus = adapter === 'mock' ? 'ok' : 'empty';
      lastError = null;
    } else if (typeof req.body?.api_key === 'string' && req.body.api_key.trim()) {
      const rawKey = req.body.api_key.trim();
      apiKeyEnc = encryptApiKey(rawKey);
      apiKeyLast4 = extractLast4(rawKey);
      nextStatus = adapter === 'mock' ? 'ok' : 'untested';
      lastError = null;
    }

    // Re-evaluate paused if budget was increased above spent
    const spent = getProviderMonthlySpent(id);
    if (nextStatus === 'paused' && monthlyBudget > spent && (adapter === 'mock' || apiKeyEnc)) {
      nextStatus = adapter === 'mock' ? 'ok' : 'untested';
      lastError = null;
    } else if (monthlyBudget <= spent && (adapter === 'mock' || apiKeyEnc)) {
      nextStatus = 'paused';
      lastError = 'Vượt 100% ngân sách tháng của slot';
    }

    db.prepare(`
      UPDATE providers
      SET name = ?, adapter = ?, base_url = ?, api_key_enc = ?, api_key_last4 = ?, models_json = ?, monthly_budget_usd = ?, status = ?, last_error = ?
      WHERE id = ?
    `).run(name, adapter, baseUrl, apiKeyEnc, apiKeyLast4, JSON.stringify(models), monthlyBudget, nextStatus, lastError, id);

    syncBotStatusesForProvider(id, nextStatus);
    broadcastEvent('provider.updated', { id, status: nextStatus });
    broadcastEvent('budget.updated', { provider_id: id });
    res.json({ provider: listProviders().find((p) => p.id === id) });
  });

  app.delete('/api/providers/:id', (req, res) => {
    const id = req.params.id;
    const botsUsing = listBots().filter((b) => b.engine.provider_id === id);
    if (botsUsing.length > 0) {
      res.status(400).json({
        error: `Không thể xóa slot vì đang được dùng bởi bot: ${botsUsing.map((b) => b.name).join(', ')}`,
      });
      return;
    }
    db.prepare('DELETE FROM providers WHERE id = ?').run(id);
    broadcastEvent('provider.updated', { id, deleted: true });
    res.json({ ok: true });
  });

  app.post('/api/providers/:id/test', async (req, res) => {
    const result = await testProviderConnection(req.params.id);
    const provider = listProviders().find((p) => p.id === req.params.id);
    res.json({ ...result, provider });
  });

  // Bots CRUD
  app.get('/api/bots', (_req, res) => {
    res.json({ bots: listBots() });
  });

  app.post('/api/bots', (req, res) => {
    const name = String(req.body?.name || '').trim();
    const role = req.body?.role === 'boss' ? 'boss' : 'worker';
    if (!name) {
      res.status(400).json({ error: 'Tên bot là bắt buộc.' });
      return;
    }

    const slug =
      name
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '') || `bot-${Date.now()}`;
    const id = getBot(slug) ? `${slug}-${crypto.randomUUID().slice(0, 4)}` : slug;

    const engine = req.body?.engine;
    if (!engine || !engine.provider_id || !engine.model) {
      res.status(400).json({ error: 'Cần chọn API slot và model cho Agent.' });
      return;
    }
    const prov = getProviderRawRow(String(engine.provider_id || ''));
    if (!prov) {
      res.status(400).json({ error: `Không tìm thấy API slot: ${String(engine.provider_id || '')}` });
      return;
    }
    const providerModels = safeJsonParse<ProviderModelConfig[]>(String(prov.models_json || '[]'), []);
    if (!providerModels.some((model) => model.id === String(engine.model))) {
      res.status(400).json({ error: `Model ${String(engine.model)} không thuộc API slot ${String(prov.name)}.` });
      return;
    }
    const botStatus = prov && String(prov.status) === 'ok' ? 'ok' : 'paused';

    const identityPrompt = String(req.body?.identity_prompt || 'Bot phụ thực hiện nhiệm vụ được giao.');
    const projectPath = normalizeProjectPath(req.body?.project_path);
    const permissions = req.body?.permissions || (role === 'boss' ? DEFAULT_BOSS_PERMISSIONS : DEFAULT_WORKER_PERMISSIONS);
    const skills = Array.isArray(req.body?.skills) ? req.body.skills : ['read_file'];
    const channels = Array.isArray(req.body?.channels) ? req.body.channels : ['dashboard'];
    const memoryText = String(req.body?.memory_text || '').slice(0, 4000);

    db.prepare(`
      INSERT INTO bots (id, name, role, project_path, identity_prompt, engine_json, permissions_json, skills_json, channels_json, memory_text, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      name,
      role,
      projectPath,
      identityPrompt,
      JSON.stringify(engine),
      JSON.stringify(permissions),
      JSON.stringify(skills),
      JSON.stringify(channels),
      memoryText,
      botStatus,
    );

    if (projectPath) addSavedProject(projectPath);
    broadcastEvent('bot.updated', { id, status: botStatus });
    res.status(201).json({ bot: getBot(id) });
  });

  app.patch('/api/bots/:id', (req, res) => {
    const existing = getBot(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Không tìm thấy bot.' });
      return;
    }

    const name = req.body?.name !== undefined ? String(req.body.name).trim() : existing.name;
    const projectPath =
      req.body?.project_path !== undefined ? normalizeProjectPath(req.body.project_path) : existing.project_path;
    const identityPrompt = req.body?.identity_prompt !== undefined ? String(req.body.identity_prompt) : existing.identity_prompt;
    const engine = req.body?.engine !== undefined ? req.body.engine : existing.engine;
    const permissions = req.body?.permissions !== undefined ? req.body.permissions : existing.permissions;
    const skills = Array.isArray(req.body?.skills) ? req.body.skills : existing.skills;
    const channels = Array.isArray(req.body?.channels) ? req.body.channels : existing.channels;
    const memoryText = req.body?.memory_text !== undefined ? String(req.body.memory_text).slice(0, 4000) : existing.memory_text;

    const prov = getProviderRawRow(String(engine.provider_id || ''));
    if (!prov) {
      res.status(400).json({ error: `Không tìm thấy API slot: ${String(engine.provider_id || '')}` });
      return;
    }
    const providerModels = safeJsonParse<ProviderModelConfig[]>(String(prov.models_json || '[]'), []);
    if (!providerModels.some((model) => model.id === String(engine.model || ''))) {
      res.status(400).json({ error: `Model ${String(engine.model || '')} không thuộc API slot ${String(prov.name)}.` });
      return;
    }
    const status = prov && String(prov.status) === 'ok' ? 'ok' : 'paused';

    db.prepare(`
      UPDATE bots
      SET name = ?, project_path = ?, identity_prompt = ?, engine_json = ?, permissions_json = ?, skills_json = ?, channels_json = ?, memory_text = ?, status = ?
      WHERE id = ?
    `).run(
      name,
      projectPath,
      identityPrompt,
      JSON.stringify(engine),
      JSON.stringify(permissions),
      JSON.stringify(skills),
      JSON.stringify(channels),
      memoryText,
      status,
      existing.id,
    );

    if (projectPath) addSavedProject(projectPath);
    broadcastEvent('bot.updated', { id: existing.id, status });
    res.json({ bot: getBot(existing.id) });
  });

  app.delete('/api/bots/:id', (req, res) => {
    const existing = getBot(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Không tìm thấy bot.' });
      return;
    }
    if (existing.role === 'boss') {
      const remainingBosses = listBots().filter((b) => b.role === 'boss' && b.id !== existing.id);
      if (remainingBosses.length === 0) {
        res.status(400).json({ error: 'Cần giữ lại ít nhất 1 Main Agent (Boss) để điều phối.' });
        return;
      }
    }
    const activeRow = db
      .prepare(`SELECT COUNT(*) as c FROM tasks WHERE assigned_bot_id = ? AND status IN ('queued', 'running', 'waiting')`)
      .get(existing.id) as { c: number };
    if ((activeRow?.c ?? 0) > 0) {
      res.status(400).json({ error: 'Không thể xóa bot đang có nhiệm vụ chạy hoặc chờ duyệt.' });
      return;
    }
    db.prepare('DELETE FROM bots WHERE id = ?').run(existing.id);
    broadcastEvent('bot.updated', { id: existing.id, deleted: true });
    res.json({ ok: true });
  });

  // Saved local code project paths
  app.get('/api/projects', (_req, res) => {
    res.json({ projects: listSavedProjects() });
  });

  app.post('/api/projects', (req, res) => {
    const projectPath = normalizeProjectPath(req.body?.path);
    if (!projectPath) {
      res.status(400).json({ error: 'Đường dẫn dự án không được để trống.' });
      return;
    }
    const projects = addSavedProject(projectPath);
    res.status(201).json({ projects });
  });

  app.delete('/api/projects', (req, res) => {
    const projectPath = normalizeProjectPath(req.query.path || req.body?.path);
    const projects = removeSavedProject(projectPath);
    res.json({ projects });
  });

  // Submit new request to Boss
  app.post('/api/requests', (req, res) => {
    const inputText = String(req.body?.prompt || req.body?.input_text || '').trim();
    const defaultBudget = Number(getSetting('default_task_budget_usd') || '0.5');
    const budgetResult = parseFiniteNumber(req.body?.budget_usd, {
      field: 'budget_usd',
      defaultValue: defaultBudget,
      min: 0.01,
    });

    if (!inputText) {
      res.status(400).json({ error: 'Vui lòng nhập nội dung yêu cầu.' });
      return;
    }
    if (!budgetResult.ok) {
      res.status(400).json({ error: budgetResult.error });
      return;
    }
    const budgetUsd = budgetResult.value;

    const allBots = listBots();
    const requestedBossId = String(req.body?.boss_id || '').trim();
    const requestedBoss = requestedBossId ? allBots.find((b) => b.id === requestedBossId && b.role === 'boss') : undefined;
    const boss = requestedBoss || getBot('lap-ke-hoach') || getBot('boss') || allBots.find((b) => b.role === 'boss');
    if (!boss) {
      res.status(400).json({ error: 'Chưa cấu hình Main Agent (Người lập kế hoạch) điều phối.' });
      return;
    }

    let projectPath = normalizeProjectPath(req.body?.project_path);
    if (!projectPath) {
      const mentionedIds = [...inputText.matchAll(/@([a-z0-9-]+)/gi)].map((m) => m[1].toLowerCase());
      for (const bid of mentionedIds) {
        const matchedBot = allBots.find((b) => b.id === bid && b.project_path);
        if (matchedBot?.project_path) {
          projectPath = normalizeProjectPath(matchedBot.project_path);
          break;
        }
      }
    }
    if (projectPath) {
      addSavedProject(projectPath);
    }

    const id = `req-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    const firstLine = inputText.split('\n')[0].trim();
    const title = String(req.body?.title || firstLine).slice(0, 90) || 'Yêu cầu mới';

    db.prepare(`
      INSERT INTO tasks (id, parent_id, root_id, key, title, description, project_path, acceptance_json, assigned_bot_id, status, depends_on_json, input_text, output_text, budget_usd, cost_usd, attempts, error, plan_json, created_at, started_at, finished_at, updated_at)
      VALUES (?, NULL, ?, 'root', ?, ?, ?, ?, ?, 'queued', '[]', ?, '', ?, 0, 0, NULL, NULL, ?, NULL, NULL, ?)
    `).run(
      id,
      id,
      title,
      inputText,
      projectPath,
      JSON.stringify(['Hoàn thành toàn bộ việc con', 'Tổng chi phí trong ngân sách']),
      boss.id,
      inputText,
      budgetUsd,
      now,
      now,
    );

    emitTaskEvent(id, 'request.created', {
      title,
      budget_usd: budgetUsd,
      ...(projectPath ? { project_path: projectPath } : {}),
    });
    broadcastEvent('task.updated', { id, status: 'queued' });
    res.status(201).json({ task: getTaskWithBot(id) });
  });

  // Tasks listing & details
  app.get('/api/tasks', (req, res) => {
    const tasks = listTasks({
      status: req.query.status ? String(req.query.status) : undefined,
      bot: req.query.bot ? String(req.query.bot) : undefined,
      group: req.query.group ? String(req.query.group) : undefined,
      q: req.query.q ? String(req.query.q) : undefined,
      date: req.query.date ? String(req.query.date) : undefined,
      project: req.query.project ? String(req.query.project) : undefined,
    });
    res.json({ tasks });
  });

  app.get('/api/tasks/:id', (req, res) => {
    const task = getTaskWithBot(req.params.id);
    if (!task) {
      res.status(404).json({ error: 'Không tìm thấy nhiệm vụ.' });
      return;
    }

    const rootId = task.root_id;
    const rootTask = rootId === task.id ? task : getTaskWithBot(rootId);
    const subtasks = db
      .prepare('SELECT id FROM tasks WHERE parent_id = ? ORDER BY created_at ASC, key ASC')
      .all(rootId)
      .map((r: Record<string, unknown>) => getTaskWithBot(String(r.id)))
      .filter(Boolean);

    const modelCalls = listModelCallsForTask(task.id);
    const events = db
      .prepare(`
        SELECT e.*, t.title as task_title
        FROM task_events e
        LEFT JOIN tasks t ON e.task_id = t.id
        WHERE e.task_id = ? OR e.task_id IN (SELECT id FROM tasks WHERE root_id = ?)
        ORDER BY e.id DESC
        LIMIT 80
      `)
      .all(task.id, rootId)
      .map((r: Record<string, unknown>) => ({
        id: Number(r.id),
        task_id: String(r.task_id),
        task_title: r.task_title ? String(r.task_title) : undefined,
        ts: String(r.ts),
        type: String(r.type),
        payload: safeJsonParse(String(r.payload_json), {}),
      }));

    const approvals = listApprovals().filter((a) => a.task_id === task.id || subtasks.some((s) => s?.id === a.task_id));

    res.json({
      task,
      root_task: rootTask,
      subtasks,
      model_calls: modelCalls,
      events,
      approvals,
    });
  });

  app.post('/api/tasks/:id/cancel', (req, res) => {
    const task = getTaskWithBot(req.params.id);
    if (!task) {
      res.status(404).json({ error: 'Không tìm thấy nhiệm vụ.' });
      return;
    }
    if (task.status === 'done') {
      res.status(400).json({ error: 'Không thể hủy nhiệm vụ đã hoàn thành.' });
      return;
    }

    const now = new Date().toISOString();
    db.prepare(`UPDATE tasks SET status = 'cancelled', finished_at = ?, updated_at = ? WHERE id = ? AND status != 'done'`).run(
      now,
      now,
      task.id,
    );
    emitTaskEvent(task.id, 'task.cancelled', { by: 'user' });
    broadcastEvent('task.updated', { id: task.id, status: 'cancelled' });

    // If root task, cancel all unfinished subtasks too
    if (!task.parent_id) {
      const kids = db
        .prepare(`SELECT id FROM tasks WHERE parent_id = ? AND status != 'done'`)
        .all(task.id) as Array<{ id: string }>;
      for (const k of kids) {
        db.prepare(`UPDATE tasks SET status = 'cancelled', finished_at = ?, updated_at = ? WHERE id = ?`).run(now, now, k.id);
        emitTaskEvent(k.id, 'task.cancelled', { by: 'parent_cancelled' });
        broadcastEvent('task.updated', { id: k.id, status: 'cancelled' });
      }
    }

    // Expire pending approvals on cancelled tasks
    db.prepare(`UPDATE approvals SET status = 'rejected', note = 'Nhiệm vụ đã bị hủy', decided_at = ? WHERE task_id = ? AND status = 'pending'`).run(
      now,
      task.id,
    );

    res.json({ task: getTaskWithBot(task.id) });
  });

  app.post('/api/tasks/:id/retry', (req, res) => {
    const task = getTaskWithBot(req.params.id);
    if (!task) {
      res.status(404).json({ error: 'Không tìm thấy nhiệm vụ.' });
      return;
    }
    if (task.status !== 'blocked' && task.status !== 'cancelled') {
      res.status(400).json({ error: 'Chỉ có thể chạy lại việc đang Kẹt hoặc Đã hủy.' });
      return;
    }

    const now = new Date().toISOString();
    // Reset attempts when user manually retries a blocked task
    db.prepare(`UPDATE tasks SET status = 'queued', attempts = 0, error = NULL, finished_at = NULL, updated_at = ? WHERE id = ?`).run(
      now,
      task.id,
    );
    emitTaskEvent(task.id, 'task.retried', { by: 'user' });
    broadcastEvent('task.updated', { id: task.id, status: 'queued' });

    // If retrying a subtask, ensure parent root is back in 'running' if it was blocked because of child
    if (task.parent_id) {
      const parent = getTaskWithBot(task.parent_id);
      if (parent && parent.status === 'blocked') {
        db.prepare(`UPDATE tasks SET status = 'running', error = NULL, updated_at = ? WHERE id = ?`).run(now, parent.id);
        broadcastEvent('task.updated', { id: parent.id, status: 'running' });
      }
    }

    res.json({ task: getTaskWithBot(task.id) });
  });

  // Approvals inbox
  app.get('/api/approvals', (req, res) => {
    const status = req.query.status ? String(req.query.status) : undefined;
    res.json({ approvals: listApprovals(status) });
  });

  app.post('/api/approvals/:id/decide', (req, res) => {
    const approvalId = req.params.id;
    const row = db.prepare('SELECT * FROM approvals WHERE id = ?').get(approvalId) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: 'Không tìm thấy yêu cầu phê duyệt.' });
      return;
    }
    if (String(row.status) !== 'pending') {
      res.status(400).json({ error: 'Yêu cầu này đã được xử lý trước đó.' });
      return;
    }

    const decision = String(req.body?.decision || '');
    if (!['approve', 'reject', 'edit_approve'].includes(decision)) {
      res.status(400).json({ error: 'decision phải là approve, reject hoặc edit_approve.' });
      return;
    }

    const note = req.body?.note ? String(req.body.note) : null;
    const editedParams = req.body?.edited_params && typeof req.body.edited_params === 'object' ? req.body.edited_params : null;
    const finalParams = editedParams ? editedParams : safeJsonParse(String(row.params_json), {});
    const now = new Date().toISOString();
    const taskId = String(row.task_id);
    const action = String(row.action);

    if (decision === 'approve' || decision === 'edit_approve') {
      db.prepare(`UPDATE approvals SET status = 'approved', params_json = ?, note = ?, decided_at = ? WHERE id = ?`).run(
        JSON.stringify(finalParams),
        note,
        now,
        approvalId,
      );

      if (action === 'save_memory') {
        const botId = String(finalParams.bot_id || row.bot_id);
        const suggestion = String(finalParams.memory_suggestion || '').trim();
        const bot = getBot(botId);
        if (bot && suggestion) {
          const combined = (bot.memory_text ? `${bot.memory_text}\n- ${suggestion}` : `- ${suggestion}`).slice(0, 4000);
          db.prepare('UPDATE bots SET memory_text = ? WHERE id = ?').run(combined, botId);
          broadcastEvent('bot.updated', { id: botId });
        }
        db.prepare(`UPDATE approvals SET note = COALESCE(note, '') || ' [used]' WHERE id = ?`).run(approvalId);
      } else {
        // Resume waiting task back to queued, and don't penalize attempts for waiting on user approval
        const t = getTaskWithBot(taskId);
        if (t && t.status === 'waiting') {
          const adjAttempts = Math.max(0, t.attempts - (t.parent_id ? 1 : 0));
          db.prepare(`UPDATE tasks SET status = 'queued', attempts = ?, updated_at = ? WHERE id = ?`).run(adjAttempts, now, taskId);
          broadcastEvent('task.updated', { id: taskId, status: 'queued' });
        }
      }

      emitTaskEvent(taskId, 'approval.approved', { approval_id: approvalId, action, edited: Boolean(editedParams), note });
      broadcastEvent('approval.updated', { id: approvalId, status: 'approved' });
    } else {
      db.prepare(`UPDATE approvals SET status = 'rejected', note = ?, decided_at = ? WHERE id = ?`).run(
        note || 'Từ chối bởi người dùng',
        now,
        approvalId,
      );

      if (action !== 'save_memory') {
        const reason = `Bị từ chối phê duyệt (${action})${note ? `: ${note}` : ''}`;
        db.prepare(`UPDATE tasks SET status = 'blocked', error = ?, updated_at = ? WHERE id = ?`).run(reason, now, taskId);
        broadcastEvent('task.updated', { id: taskId, status: 'blocked', error: reason });
      }

      emitTaskEvent(taskId, 'approval.rejected', { approval_id: approvalId, action, note });
      broadcastEvent('approval.updated', { id: approvalId, status: 'rejected' });
    }

    res.json({ ok: true });
  });

  // Logs feed
  app.get('/api/logs', (req, res) => {
    const limitResult = parseFiniteNumber(req.query.limit, {
      field: 'limit',
      defaultValue: 120,
      min: 10,
      max: 300,
      integer: true,
    });
    if (!limitResult.ok) {
      res.status(400).json({ error: limitResult.error });
      return;
    }
    res.json({ events: listRecentEvents(limitResult.value) });
  });

  // Workspace viewer (read-only inside workspace/ sandbox)
  app.get('/api/workspace', (_req, res) => {
    const files: Array<{ path: string; size: number; updated_at: string }> = [];
    const scan = (dir: string, prefix: string) => {
      if (!fs.existsSync(dir)) return;
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.name.startsWith('.')) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          scan(full, `${prefix}${entry.name}/`);
        } else {
          const st = fs.statSync(full);
          files.push({
            path: `${prefix}${entry.name}`,
            size: st.size,
            updated_at: st.mtime.toISOString(),
          });
        }
      }
    };
    scan(WORKSPACE_DIR, 'workspace/');
    fs.mkdirSync(WORKSPACE_DRAFTS_DIR, { recursive: true });
    res.json({ files });
  });

  app.get('/api/workspace/file', (req, res) => {
    const filePath = String(req.query.path || '');
    try {
      const abs = checkWorkspacePath(filePath, false);
      if (!fs.existsSync(abs) || fs.statSync(abs).isDirectory()) {
        res.status(404).json({ error: 'Không tìm thấy file.' });
        return;
      }
      res.json({ path: filePath, content: fs.readFileSync(abs, 'utf8') });
    } catch (err) {
      res.status(403).json({ error: err instanceof Error ? err.message : 'Đường dẫn bị từ chối.' });
    }
  });

  // Settings
  app.get('/api/settings', (_req, res) => {
    res.json({
      budget_warn_ratio: Math.min(0.99, Math.max(0.1, Number(getSetting('budget_warn_ratio') || '0.8'))),
      default_task_budget_usd: Number(getSetting('default_task_budget_usd') || '0.5'),
      project_budgets: getProjectBudgets(),
      auth_enabled: Boolean(getSetting('password_hash')),
    });
  });

  app.patch('/api/settings', (req, res) => {
    if (req.body?.budget_warn_ratio !== undefined) {
      const parsedRatio = Number(req.body.budget_warn_ratio);
      if (Number.isFinite(parsedRatio)) {
        const ratio = Math.min(0.99, Math.max(0.1, parsedRatio));
        setSetting('budget_warn_ratio', String(ratio));
      }
    }
    if (req.body?.default_task_budget_usd !== undefined) {
      const parsedBudget = Number(req.body.default_task_budget_usd);
      if (Number.isFinite(parsedBudget)) {
        const budget = Math.max(0.05, parsedBudget);
        setSetting('default_task_budget_usd', String(budget));
      }
    }
    if (req.body?.project_budgets !== undefined && typeof req.body.project_budgets === 'object' && req.body.project_budgets !== null && !Array.isArray(req.body.project_budgets)) {
      setProjectBudgets(req.body.project_budgets as Record<string, unknown>);
    }
    if (typeof req.body?.new_password === 'string') {
      const pw = req.body.new_password.trim();
      if (!pw) {
        setSetting('password_hash', '');
        validSessions.clear();
      } else {
        setSetting('password_hash', hashPassword(pw));
        const token = crypto.randomBytes(24).toString('hex');
        validSessions.add(token);
        res.setHeader('Set-Cookie', `aiops_session=${token}; HttpOnly; SameSite=Lax; Path=/`);
      }
    }
    broadcastEvent('budget.updated', {});
    res.json({
      budget_warn_ratio: Math.min(0.99, Math.max(0.1, Number(getSetting('budget_warn_ratio') || '0.8'))),
      default_task_budget_usd: Number(getSetting('default_task_budget_usd') || '0.5'),
      project_budgets: getProjectBudgets(),
      auth_enabled: Boolean(getSetting('password_hash')),
    });
  });

  // Frontend middleware / static serving
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // Start background 1s dispatcher
  startDispatcher();

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`AI Ops Mini listening on http://127.0.0.1:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start AI Ops Mini server:', err);
  process.exit(1);
});
