import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  calculateCallCost,
  createAdapterForProviderRow,
  type ChatMessage,
  type ChatResult,
} from './adapters.ts';
import {
  WORKSPACE_DIR,
  WORKSPACE_DRAFTS_DIR,
  db,
  getProviderMonthlySpent,
  getProviderRawRow,
  getSetting,
  safeJsonParse,
  syncBotStatusesForProvider,
} from './db.ts';
import { broadcastEvent } from './sse.ts';
import type { BotConfig, PermissionLevel, ProviderModelConfig, TaskRecord } from '../shared/types.ts';

export function emitTaskEvent(taskId: string, type: string, payload: Record<string, unknown>): void {
  const ts = new Date().toISOString();
  const res = db
    .prepare('INSERT INTO task_events (task_id, ts, type, payload_json) VALUES (?, ?, ?, ?)')
    .run(taskId, ts, type, JSON.stringify(payload));
  const id = Number(res.lastInsertRowid);
  const taskRow = db.prepare('SELECT title FROM tasks WHERE id = ?').get(taskId) as { title?: string } | undefined;
  broadcastEvent('task.event', {
    id,
    task_id: taskId,
    task_title: taskRow?.title,
    ts,
    type,
    payload,
  });
}

export function getPermissionLevel(bot: BotConfig, action: string): PermissionLevel {
  const level = bot.permissions[action];
  if (level === 'allow' || level === 'ask' || level === 'deny') {
    return level;
  }
  return 'ask';
}

export function createApprovalRequest(params: {
  taskId: string;
  botId: string;
  action: string;
  actionParams: Record<string, unknown>;
  estCostUsd?: number;
}): string {
  const id = `apr-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO approvals (id, task_id, bot_id, action, params_json, est_cost_usd, status, note, created_at, decided_at)
    VALUES (?, ?, ?, ?, ?, ?, 'pending', NULL, ?, NULL)
  `).run(id, params.taskId, params.botId, params.action, JSON.stringify(params.actionParams), params.estCostUsd ?? 0, now);

  db.prepare('UPDATE tasks SET status = ?, updated_at = ? WHERE id = ?').run('waiting', now, params.taskId);

  emitTaskEvent(params.taskId, 'approval.requested', {
    approval_id: id,
    bot_id: params.botId,
    action: params.action,
    est_cost_usd: params.estCostUsd ?? 0,
  });
  broadcastEvent('approval.created', { id, task_id: params.taskId, action: params.action });
  broadcastEvent('task.updated', { id: params.taskId, status: 'waiting' });
  return id;
}

export function checkWorkspacePath(relOrWorkspacePath: string, requireDraftsDir = false): string {
  const cleaned = relOrWorkspacePath.trim().replace(/^workspace[/\\]?/, '');
  const baseDir = requireDraftsDir ? WORKSPACE_DRAFTS_DIR : WORKSPACE_DIR;
  const resolved = path.resolve(baseDir, cleaned);
  if (!resolved.startsWith(baseDir + path.sep) && resolved !== baseDir) {
    throw new Error(`Từ chối đường dẫn ngoài vùng an toàn workspace/: ${relOrWorkspacePath}`);
  }
  return resolved;
}

export function executeWorkspaceReadFile(bot: BotConfig, taskId: string, filePath: string): string {
  const level = getPermissionLevel(bot, 'read_file');
  if (level === 'deny') {
    emitTaskEvent(taskId, 'permission.denied', { bot: bot.name, action: 'read_file', path: filePath });
    throw new Error(`Bot ${bot.name} bị cấm đọc file.`);
  }
  const absPath = checkWorkspacePath(filePath, false);
  if (!fs.existsSync(absPath)) {
    throw new Error(`Không tìm thấy file trong workspace/: ${filePath}`);
  }
  const content = fs.readFileSync(absPath, 'utf8').slice(0, 8000);
  emitTaskEvent(taskId, 'tool.read_file', { bot: bot.name, path: filePath, bytes: content.length });
  return content;
}

export function executeWorkspaceWriteDraft(bot: BotConfig, taskId: string, filename: string, content: string): string {
  const level = getPermissionLevel(bot, 'write_draft');
  if (level === 'deny') {
    emitTaskEvent(taskId, 'permission.denied', { bot: bot.name, action: 'write_draft', path: filename });
    throw new Error(`Bot ${bot.name} bị cấm ghi nháp.`);
  }
  const safeName = path.basename(filename).replace(/[^a-zA-Z0-9._-]/g, '_');
  const absPath = checkWorkspacePath(safeName, true);
  fs.mkdirSync(WORKSPACE_DRAFTS_DIR, { recursive: true });
  fs.writeFileSync(absPath, content, 'utf8');
  const relPath = `workspace/drafts/${safeName}`;
  emitTaskEvent(taskId, 'tool.write_draft', { bot: bot.name, path: relPath, bytes: content.length });
  return relPath;
}

export async function executeWebFetch(url: string, taskId: string, botName: string): Promise<string> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`URL không hợp lệ: ${url}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Chỉ hỗ trợ http/https cho web_fetch');
  }
  emitTaskEvent(taskId, 'tool.web_fetch', { bot: botName, url });
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    const text = await res.text();
    return text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 3500);
  } catch (err) {
    return `[Không tải được trực tiếp từ ${url}: ${err instanceof Error ? err.message : 'network error'}]`;
  }
}

export class BudgetPauseError extends Error {
  constructor(message: string) {
    super(message);
  }
}

export class NeedApprovalError extends Error {
  approvalId: string;
  constructor(message: string, approvalId: string) {
    super(message);
    this.approvalId = approvalId;
  }
}

export async function guardedModelCall(params: {
  task: TaskRecord;
  bot: BotConfig;
  system: string;
  messages: ChatMessage[];
  maxTokens?: number;
  jsonMode?: boolean;
}): Promise<{ result: ChatResult; costUsd: number }> {
  const { task, bot } = params;

  const callLevel = getPermissionLevel(bot, 'call_model');
  if (callLevel === 'deny') {
    throw new Error(`Bot ${bot.name} không có quyền call_model.`);
  }

  const providerRow = getProviderRawRow(bot.engine.provider_id);
  if (!providerRow) {
    throw new Error(`Không tìm thấy slot API: ${bot.engine.provider_id}`);
  }
  const providerStatus = String(providerRow.status);
  if (providerStatus !== 'ok') {
    throw new BudgetPauseError(`Slot ${providerRow.name} đang ở trạng thái ${providerStatus}, không thể gọi model.`);
  }

  const models = safeJsonParse<ProviderModelConfig[]>(String(providerRow.models_json || '[]'), []);
  const modelCfg = models.find((m) => m.id === bot.engine.model) || models[0];
  if (!modelCfg) {
    throw new Error(`Model ${bot.engine.model} chưa được cấu hình giá trong slot ${providerRow.name}`);
  }

  // Layer 2: Check monthly slot budget BEFORE calling
  const monthlyBudget = Number(providerRow.monthly_budget_usd ?? 0);
  const currentMonthlySpent = getProviderMonthlySpent(bot.engine.provider_id);
  if (monthlyBudget > 0 && currentMonthlySpent >= monthlyBudget) {
    pauseSlotForBudget(bot.engine.provider_id, String(providerRow.name), task.id);
    throw new BudgetPauseError(`Slot ${providerRow.name} đã chạm ngưỡng ngân sách tháng ($${monthlyBudget.toFixed(2)}).`);
  }

  // Layer 3: Pre-flight estimate = current input tokens + max_tokens
  const maxTokens = params.maxTokens ?? bot.engine.max_tokens ?? 1500;
  const estInputChars = params.system.length + params.messages.reduce((sum, m) => sum + m.content.length, 0);
  const estInputTokens = Math.ceil(estInputChars / 3.5);
  const estMaxCost = calculateCallCost(modelCfg, estInputTokens, maxTokens);

  const rootTaskRow = db.prepare('SELECT budget_usd, cost_usd FROM tasks WHERE id = ?').get(task.root_id) as
    | { budget_usd: number; cost_usd: number }
    | undefined;
  const taskRemaining = Math.max(0, task.budget_usd - task.cost_usd);
  const rootRemaining = rootTaskRow ? Math.max(0, rootTaskRow.budget_usd - rootTaskRow.cost_usd) : taskRemaining;

  // Allow tiny tolerance on mock/tiny calls, otherwise enforce Layer 3 pre-flight check
  if (estMaxCost > taskRemaining + 0.0005 || estMaxCost > rootRemaining + 0.0005) {
    const exceedPerm = getPermissionLevel(bot, 'exceed_task_budget');
    if (exceedPerm === 'ask') {
      const approvalId = createApprovalRequest({
        taskId: task.id,
        botId: bot.id,
        action: 'exceed_task_budget',
        actionParams: {
          reason: 'Ước tính chi phí lần gọi vượt phần ngân sách còn lại của việc',
          est_max_cost_usd: estMaxCost,
          task_remaining_usd: Number(taskRemaining.toFixed(4)),
          new_budget_usd: Number((task.budget_usd + estMaxCost + 0.05).toFixed(2)),
        },
        estCostUsd: estMaxCost,
      });
      throw new NeedApprovalError('Chờ duyệt vượt ngân sách việc', approvalId);
    }
    throw new Error(
      `Ước tính chi phí tối đa ($${estMaxCost.toFixed(4)}) vượt ngân sách còn lại của việc ($${taskRemaining.toFixed(4)}).`,
    );
  }

  const adapter = createAdapterForProviderRow(providerRow);
  const nowStart = new Date().toISOString();

  let result: ChatResult;
  try {
    result = await adapter.chat({
      model: modelCfg.id,
      system: params.system,
      messages: params.messages,
      max_tokens: maxTokens,
      temperature: bot.engine.temperature,
      json_mode: params.jsonMode,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Lỗi gọi model';
    db.prepare(`
      INSERT INTO model_calls (task_id, bot_id, provider_id, model, input_tokens, output_tokens, cost_usd, latency_ms, ok, error, ts)
      VALUES (?, ?, ?, ?, 0, 0, 0, 0, 0, ?, ?)
    `).run(task.id, bot.id, bot.engine.provider_id, modelCfg.id, msg, nowStart);

    emitTaskEvent(task.id, 'model_call.error', {
      bot: bot.name,
      model: modelCfg.id,
      error: msg,
    });
    throw err;
  }

  const costUsd = calculateCallCost(modelCfg, result.input_tokens, result.output_tokens);
  const ts = new Date().toISOString();

  db.prepare(`
    INSERT INTO model_calls (task_id, bot_id, provider_id, model, input_tokens, output_tokens, cost_usd, latency_ms, ok, error, ts)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?)
  `).run(
    task.id,
    bot.id,
    bot.engine.provider_id,
    result.model,
    result.input_tokens,
    result.output_tokens,
    costUsd,
    result.latency_ms,
    ts,
  );

  // Update task cost and root task cost
  db.prepare('UPDATE tasks SET cost_usd = ROUND(cost_usd + ?, 6), updated_at = ? WHERE id = ?').run(costUsd, ts, task.id);
  if (task.root_id !== task.id) {
    db.prepare('UPDATE tasks SET cost_usd = ROUND(cost_usd + ?, 6), updated_at = ? WHERE id = ?').run(
      costUsd,
      ts,
      task.root_id,
    );
  }

  emitTaskEvent(task.id, 'model_call.ok', {
    bot: bot.name,
    provider: providerRow.name,
    model: result.model,
    input_tokens: result.input_tokens,
    output_tokens: result.output_tokens,
    cost_usd: costUsd,
    latency_ms: result.latency_ms,
  });

  // Check Layer 2 thresholds after recording cost
  const newMonthlySpent = getProviderMonthlySpent(bot.engine.provider_id);
  const warnRatio = Number(getSetting('budget_warn_ratio') || '0.8');

  if (monthlyBudget > 0 && newMonthlySpent >= monthlyBudget) {
    pauseSlotForBudget(bot.engine.provider_id, String(providerRow.name), task.id);
  } else if (monthlyBudget > 0 && newMonthlySpent / monthlyBudget >= warnRatio) {
    emitTaskEvent(task.id, 'budget.warning', {
      provider: providerRow.name,
      spent_usd: newMonthlySpent,
      monthly_budget_usd: monthlyBudget,
      percent: Number(((newMonthlySpent / monthlyBudget) * 100).toFixed(1)),
    });
  }

  broadcastEvent('budget.updated', { provider_id: bot.engine.provider_id });
  broadcastEvent('task.updated', { id: task.id });
  if (task.root_id !== task.id) broadcastEvent('task.updated', { id: task.root_id });

  return { result, costUsd };
}

function pauseSlotForBudget(providerId: string, providerName: string, triggerTaskId: string): void {
  const now = new Date().toISOString();
  db.prepare('UPDATE providers SET status = ?, last_error = ? WHERE id = ?').run(
    'paused',
    'Vượt 100% ngân sách tháng của slot',
    providerId,
  );
  syncBotStatusesForProvider(providerId, 'paused');

  // Move any queued/waiting tasks assigned to bots using this slot to blocked
  const botsOnSlot = db
    .prepare('SELECT id, engine_json FROM bots')
    .all()
    .filter((b: Record<string, unknown>) => safeJsonParse<{ provider_id?: string }>(String(b.engine_json), {}).provider_id === providerId)
    .map((b: Record<string, unknown>) => String(b.id));

  for (const bId of botsOnSlot) {
    const affected = db
      .prepare(`SELECT id FROM tasks WHERE assigned_bot_id = ? AND status IN ('queued', 'waiting')`)
      .all(bId) as Array<{ id: string }>;
    for (const t of affected) {
      db.prepare('UPDATE tasks SET status = ?, error = ?, updated_at = ? WHERE id = ?').run(
        'blocked',
        `Slot ${providerName} đã tạm dừng vì hết ngân sách tháng`,
        now,
        t.id,
      );
      broadcastEvent('task.updated', { id: t.id, status: 'blocked' });
    }
  }

  emitTaskEvent(triggerTaskId, 'budget.slot_paused', {
    provider_id: providerId,
    provider_name: providerName,
    reason: 'Chạm 100% ngân sách tháng',
  });
  broadcastEvent('provider.updated', { id: providerId, status: 'paused' });
}
