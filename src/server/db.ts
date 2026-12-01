import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  ApprovalRecord,
  BotConfig,
  BotLatencyPoint,
  ModelCallRecord,
  OrchestratorHealthMetric,
  PermissionAction,
  PermissionLevel,
  ProjectBudgetPoint,
  ProviderHealthMetric,
  ProviderModelConfig,
  ProviderSlot,
  SummaryData,
  TaskEventRecord,
  TaskRecord,
} from '../shared/types.ts';
import { ROLE_PRESETS } from '../shared/rolePresets.ts';
import { maskLast4 } from './crypto.ts';

const DB_PATH = path.resolve(process.cwd(), 'aiops.db');
export const WORKSPACE_DIR = path.resolve(process.cwd(), 'workspace');
export const WORKSPACE_DRAFTS_DIR = path.resolve(WORKSPACE_DIR, 'drafts');

export const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

export const MVP_ACTIONS: PermissionAction[] = [
  'create_subtask',
  'call_model',
  'read_file',
  'write_draft',
  'web_fetch',
  'overwrite_file',
  'exceed_task_budget',
  'send_message',
];

export const DEFAULT_BOSS_PERMISSIONS: Record<PermissionAction, PermissionLevel> = {
  create_subtask: 'allow',
  call_model: 'allow',
  read_file: 'allow',
  write_draft: 'allow',
  web_fetch: 'ask',
  overwrite_file: 'deny',
  exceed_task_budget: 'ask',
  send_message: 'deny',
};

export const DEFAULT_WORKER_PERMISSIONS: Record<PermissionAction, PermissionLevel> = {
  create_subtask: 'deny',
  call_model: 'allow',
  read_file: 'allow',
  write_draft: 'allow',
  web_fetch: 'ask',
  overwrite_file: 'deny',
  exceed_task_budget: 'deny',
  send_message: 'deny',
};

function initWorkspace(): void {
  fs.mkdirSync(WORKSPACE_DIR, { recursive: true });
  fs.mkdirSync(WORKSPACE_DRAFTS_DIR, { recursive: true });

  const sanphamPath = path.join(WORKSPACE_DIR, 'sanpham.md');
  if (!fs.existsSync(sanphamPath)) {
    fs.writeFileSync(
      sanphamPath,
      `# Bình giữ nhiệt Inox 316 ThermoPure 750ml

- **Dung tích:** 750ml, vừa khay cốc ô tô và balo.
- **Chất liệu:** Lõi Inox 316 chuẩn y tế, chống gỉ và không ám mùi trà/cà phê.
- **Khả năng giữ nhiệt:** Giữ nóng 12 giờ, giữ lạnh 24 giờ nhờ lớp chân không kép phủ đồng.
- **Nắp bình:** Nắp bật chống tràn khóa 2 nấc kèm dây xách silicone tiện mang đi làm/tập gym.
- **Màu sắc:** Đen nhám, Trắng sứ, Xanh rêu.
- **Giá bán lẻ:** 349.000 VND (Bảo hành 1 đổi 1 trong 12 tháng nếu mất chân không).
`,
      'utf8',
    );
  }

  const brandPath = path.join(WORKSPACE_DIR, 'thuonghieu.md');
  if (!fs.existsSync(brandPath)) {
    fs.writeFileSync(
      brandPath,
      `# Hướng dẫn giọng văn thương hiệu

- Giọng điệu thân thiện, thực tế, không phóng đại công dụng.
- Luôn ghi giá bán bằng đơn vị VND (ví dụ: 349.000 VND).
- Mỗi caption mạng xã hội tối đa 150 chữ, kết thúc bằng lời kêu gọi hành động rõ ràng.
`,
      'utf8',
    );
  }

  const sampleDraftPath = path.join(WORKSPACE_DRAFTS_DIR, 'caption_binh_giu_nhiet_mau.md');
  if (!fs.existsSync(sampleDraftPath)) {
    fs.writeFileSync(
      sampleDraftPath,
      `# Bản nháp mẫu: 3 Caption Bình giữ nhiệt ThermoPure 750ml

1. **Cho dân văn phòng:** Sáng pha ly cà phê đá, chiều 5 giờ vẫn còn đá viên lách tách. Bình giữ nhiệt Inox 316 ThermoPure 750ml giữ lạnh 24 giờ, không bám mùi và vừa khít hộc xe. Giá chỉ 349.000 VND, bảo hành 12 tháng. Nhắn tin ngay để chọn màu!
2. **Cho người hay di chuyển:** Gọn nhẹ trong balo, khóa nắp 2 nấc chống tràn tuyệt đối. Lõi Inox 316 an toàn cho cả trà nóng lẫn nước trái cây, giữ nóng tới 12 giờ. Sở hữu ngay với giá 349.000 VND — đặt hôm nay nhận ngay ưu đãi giao nhanh.
3. **Tối giản & bền bỉ:** Một chiếc bình dùng quanh năm không lo gỉ sét. ThermoPure 750ml có 3 màu Đen nhám, Trắng sứ, Xanh rêu, giá niêm yết 349.000 VND kèm bảo hành 1 đổi 1. Inbox để giữ màu yêu thích ngay!
`,
      'utf8',
    );
  }
}

function ensureColumn(table: string, column: string, definition: string): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

function initSchema(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS providers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      adapter TEXT NOT NULL,
      base_url TEXT NOT NULL DEFAULT '',
      api_key_enc TEXT NOT NULL DEFAULT '',
      api_key_last4 TEXT NOT NULL DEFAULT '',
      models_json TEXT NOT NULL DEFAULT '[]',
      monthly_budget_usd REAL NOT NULL DEFAULT 10,
      status TEXT NOT NULL DEFAULT 'empty',
      last_error TEXT,
      last_checked_at TEXT
    );

    CREATE TABLE IF NOT EXISTS bots (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      role TEXT NOT NULL,
      project_path TEXT NOT NULL DEFAULT '',
      identity_prompt TEXT NOT NULL,
      engine_json TEXT NOT NULL,
      permissions_json TEXT NOT NULL,
      skills_json TEXT NOT NULL,
      channels_json TEXT NOT NULL,
      memory_text TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'ok'
    );

    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,
      parent_id TEXT,
      root_id TEXT NOT NULL,
      key TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      project_path TEXT NOT NULL DEFAULT '',
      acceptance_json TEXT NOT NULL DEFAULT '[]',
      assigned_bot_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'queued',
      depends_on_json TEXT NOT NULL DEFAULT '[]',
      input_text TEXT NOT NULL DEFAULT '',
      output_text TEXT NOT NULL DEFAULT '',
      budget_usd REAL NOT NULL DEFAULT 0.5,
      cost_usd REAL NOT NULL DEFAULT 0,
      attempts INTEGER NOT NULL DEFAULT 0,
      error TEXT,
      plan_json TEXT,
      created_at TEXT NOT NULL,
      started_at TEXT,
      finished_at TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS task_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      task_id TEXT NOT NULL,
      ts TEXT NOT NULL,
      type TEXT NOT NULL,
      payload_json TEXT NOT NULL DEFAULT '{}'
    );

    CREATE TABLE IF NOT EXISTS model_calls (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      task_id TEXT NOT NULL,
      bot_id TEXT NOT NULL,
      provider_id TEXT NOT NULL,
      model TEXT NOT NULL,
      input_tokens INTEGER NOT NULL DEFAULT 0,
      output_tokens INTEGER NOT NULL DEFAULT 0,
      cost_usd REAL NOT NULL DEFAULT 0,
      latency_ms INTEGER NOT NULL DEFAULT 0,
      ok INTEGER NOT NULL DEFAULT 1,
      error TEXT,
      ts TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS approvals (
      id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL,
      bot_id TEXT NOT NULL,
      action TEXT NOT NULL,
      params_json TEXT NOT NULL DEFAULT '{}',
      est_cost_usd REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending',
      note TEXT,
      created_at TEXT NOT NULL,
      decided_at TEXT
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_tasks_root ON tasks(root_id);
    CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);
    CREATE INDEX IF NOT EXISTS idx_events_task ON task_events(task_id);
    CREATE INDEX IF NOT EXISTS idx_calls_provider_ts ON model_calls(provider_id, ts);
    CREATE INDEX IF NOT EXISTS idx_calls_bot_ts ON model_calls(bot_id, ts);
    CREATE INDEX IF NOT EXISTS idx_approvals_status ON approvals(status);
  `);

  ensureColumn('bots', 'project_path', `TEXT NOT NULL DEFAULT ''`);
  ensureColumn('tasks', 'project_path', `TEXT NOT NULL DEFAULT ''`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_tasks_project_path ON tasks(project_path);`);
}

function seedInitialData(): void {
  const providerCount = (db.prepare('SELECT COUNT(*) as c FROM providers').get() as { c: number }).c;
  if (providerCount === 0) {
    const insertProvider = db.prepare(`
      INSERT INTO providers (id, name, adapter, base_url, api_key_enc, api_key_last4, models_json, monthly_budget_usd, status, last_error, last_checked_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const mockModels: ProviderModelConfig[] = [
      { id: 'mock-haiku', input_price_per_mtok: 0.25, output_price_per_mtok: 1.25, context_window: 200000 },
      { id: 'mock-sonnet', input_price_per_mtok: 3.0, output_price_per_mtok: 15.0, context_window: 200000 },
    ];
    insertProvider.run(
      'mock-thu-nghiem',
      'mock-thu-nghiem',
      'mock',
      '',
      '',
      '',
      JSON.stringify(mockModels),
      5.0,
      'ok',
      null,
      new Date().toISOString(),
    );

    const claudeModels: ProviderModelConfig[] = [
      { id: 'claude-3-5-haiku-latest', input_price_per_mtok: 0.8, output_price_per_mtok: 4.0, context_window: 200000 },
      { id: 'claude-3-7-sonnet-latest', input_price_per_mtok: 3.0, output_price_per_mtok: 15.0, context_window: 200000 },
    ];
    insertProvider.run(
      'claude-chinh',
      'claude-chinh',
      'anthropic',
      'https://api.anthropic.com',
      '',
      '',
      JSON.stringify(claudeModels),
      10.0,
      'empty',
      null,
      null,
    );

    const openaiModels: ProviderModelConfig[] = [
      { id: 'deepseek-chat', input_price_per_mtok: 0.27, output_price_per_mtok: 1.1, context_window: 64000 },
      { id: 'gpt-4o-mini', input_price_per_mtok: 0.15, output_price_per_mtok: 0.6, context_window: 128000 },
    ];
    insertProvider.run(
      'openai-tuong-thich',
      'openai-tuong-thich',
      'openai_compatible',
      'https://api.deepseek.com/v1',
      '',
      '',
      JSON.stringify(openaiModels),
      5.0,
      'empty',
      null,
      null,
    );
  }

  const defaultWorkspaceProject = process.cwd();
  const botCount = (db.prepare('SELECT COUNT(*) as c FROM bots').get() as { c: number }).c;
  if (botCount === 0) {
    const insertBot = db.prepare(`
      INSERT INTO bots (id, name, role, project_path, identity_prompt, engine_json, permissions_json, skills_json, channels_json, memory_text, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const preset of ROLE_PRESETS) {
      const modelId =
        preset.id === 'lap-ke-hoach' || preset.id === 'ra-soat' || preset.id === 'trien-khai'
          ? 'mock-sonnet'
          : 'mock-haiku';
      const temp = preset.id === 'lap-ke-hoach' || preset.id === 'ra-soat' || preset.id === 'kiem-thu' ? 0.2 : 0.3;
      const maxTokens = preset.role === 'boss' ? 2048 : 1800;
      const maxSteps = preset.role === 'boss' ? 6 : 4;
      const projPath =
        preset.id === 'lap-ke-hoach' || preset.id === 'thuc-thi' || preset.id === 'ra-soat' || preset.id === 'kiem-thu'
          ? defaultWorkspaceProject
          : '';

      insertBot.run(
        preset.id,
        preset.defaultName,
        preset.role,
        projPath,
        preset.identity_prompt,
        JSON.stringify({
          provider_id: 'mock-thu-nghiem',
          model: modelId,
          temperature: temp,
          max_tokens: maxTokens,
          max_steps: maxSteps,
        }),
        JSON.stringify(preset.permissions),
        JSON.stringify(preset.skills),
        JSON.stringify(['dashboard']),
        preset.memory_hint,
        'ok',
      );
    }
  }

  const settingsCount = (db.prepare('SELECT COUNT(*) as c FROM settings').get() as { c: number }).c;
  if (settingsCount === 0) {
    const insertSetting = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)');
    insertSetting.run('budget_warn_ratio', '0.8');
    insertSetting.run('default_task_budget_usd', '0.5');
    insertSetting.run('password_hash', '');
  }

  // One-time initialization for saved_projects
  if (!getSetting('migrated_project_path_v1')) {
    if (!getSetting('saved_projects')) {
      setSetting('saved_projects', JSON.stringify([defaultWorkspaceProject]));
    }
    setSetting('migrated_project_path_v1', '1');
  }

  // One-time migration to the 6 TBQC roles (preserves custom user-added bots & legacy engine bindings)
  if (!getSetting('migrated_tbqc_roles_v1')) {
    const legacyRows = db
      .prepare(`SELECT id, project_path, engine_json, status FROM bots WHERE id IN ('boss', 'nghien-cuu', 'viet', 'kiem-duyet', 'ky-su')`)
      .all() as Array<{ id: string; project_path: string; engine_json: string; status: string }>;
    const legacyMap = new Map(legacyRows.map((r) => [r.id, r]));

    const upsertBot = db.prepare(`
      INSERT INTO bots (id, name, role, project_path, identity_prompt, engine_json, permissions_json, skills_json, channels_json, memory_text, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        role = excluded.role,
        identity_prompt = excluded.identity_prompt,
        permissions_json = excluded.permissions_json,
        skills_json = excluded.skills_json,
        memory_text = excluded.memory_text
    `);

    const legacyDonorFor = (roleId: string) => {
      if (roleId === 'lap-ke-hoach') return legacyMap.get('boss');
      if (roleId === 'thuc-thi') return legacyMap.get('ky-su') || legacyMap.get('viet');
      if (roleId === 'ra-soat') return legacyMap.get('kiem-duyet');
      if (roleId === 'kiem-thu') return legacyMap.get('nghien-cuu');
      return undefined;
    };

    for (const preset of ROLE_PRESETS) {
      const donor = legacyDonorFor(preset.id);
      const modelId =
        preset.id === 'lap-ke-hoach' || preset.id === 'ra-soat' || preset.id === 'trien-khai'
          ? 'mock-sonnet'
          : 'mock-haiku';
      const engineJson =
        donor?.engine_json ||
        JSON.stringify({
          provider_id: 'mock-thu-nghiem',
          model: modelId,
          temperature: preset.id === 'lap-ke-hoach' || preset.id === 'ra-soat' || preset.id === 'kiem-thu' ? 0.2 : 0.3,
          max_tokens: preset.role === 'boss' ? 2048 : 1800,
          max_steps: preset.role === 'boss' ? 6 : 4,
        });
      const projPath =
        donor?.project_path ||
        (preset.id === 'lap-ke-hoach' || preset.id === 'thuc-thi' || preset.id === 'ra-soat' || preset.id === 'kiem-thu'
          ? defaultWorkspaceProject
          : '');
      const status = donor?.status || 'ok';

      upsertBot.run(
        preset.id,
        preset.defaultName,
        preset.role,
        projPath,
        preset.identity_prompt,
        engineJson,
        JSON.stringify(preset.permissions),
        JSON.stringify(preset.skills),
        JSON.stringify(['dashboard']),
        preset.memory_hint,
        status,
      );
    }

    db.prepare(`DELETE FROM bots WHERE id IN ('boss', 'nghien-cuu', 'viet', 'kiem-duyet', 'ky-su')`).run();
    setSetting('migrated_tbqc_roles_v1', '1');
  }

  // Seed one completed sample workflow so first load demonstrates Sơ đồ, Danh sách, Nhật ký, Chi tiết việc
  const taskCount = (db.prepare('SELECT COUNT(*) as c FROM tasks').get() as { c: number }).c;
  if (taskCount === 0) {
    const now = Date.now();
    const t0 = new Date(now - 180000).toISOString();
    const t1Start = new Date(now - 175000).toISOString();
    const t1End = new Date(now - 165000).toISOString();
    const t2Start = new Date(now - 164000).toISOString();
    const t2End = new Date(now - 150000).toISOString();
    const rootEnd = new Date(now - 145000).toISOString();

    const samplePlan = {
      goal: 'Triển khai luồng chuẩn TBQC cho module sản phẩm',
      subtasks: [
        {
          key: 't1',
          title: 'Thực thi cập nhật theo phạm vi plan',
          bot: 'thuc-thi',
          input: 'Đọc workspace/sanpham.md, hoàn thiện module đúng phạm vi và chuẩn bị bàn giao diff',
          acceptance: ['Đúng phạm vi plan đã duyệt', 'Không sửa ngoài phạm vi hoặc chạm .env prod'],
          depends_on: [],
          max_cost_usd: 0.02,
        },
        {
          key: 't2',
          title: 'Rà soát diff độc lập (ĐẠT / CHẶN)',
          bot: 'ra-soat',
          input: 'Đối chiếu diff của t1 với phạm vi, kiểm tra caller/route và bảo mật',
          acceptance: ['Mọi thay đổi khớp Phạm vi', 'Xác nhận test bất biến và góc bảo mật'],
          depends_on: ['t1'],
          max_cost_usd: 0.03,
        },
      ],
      estimated_cost_usd: 0.015,
    };

    const insertTask = db.prepare(`
      INSERT INTO tasks (id, parent_id, root_id, key, title, description, project_path, acceptance_json, assigned_bot_id, status, depends_on_json, input_text, output_text, budget_usd, cost_usd, attempts, error, plan_json, created_at, started_at, finished_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const rootId = 'req-sample-01';
    insertTask.run(
      rootId,
      null,
      rootId,
      'root',
      'Triển khai luồng chuẩn TBQC cho module sản phẩm',
      'Lập kế hoạch → Thực thi đúng phạm vi → Rà soát diff độc lập.',
      defaultWorkspaceProject,
      JSON.stringify(['Hoàn thành đủ 2 việc con', 'Tổng chi phí trong ngân sách']),
      'lap-ke-hoach',
      'done',
      '[]',
      'Áp dụng quy trình TBQC cho thay đổi module mới dựa trên workspace/sanpham.md',
      `Báo cáo tổng hợp Người lập kế hoạch:\n- Mục tiêu: Triển khai luồng chuẩn TBQC cho module sản phẩm\n- t1 (Thực thi cập nhật theo phạm vi plan): Đạt tiêu chí nghiệm thu ngay lần đầu.\n- t2 (Rà soát diff độc lập): Kết luận ĐẠT, đã đối chiếu phạm vi và bảo mật.\n- Tổng chi phí thực tế: $0.0084 (trong ngân sách $0.50).`,
      0.5,
      0.0084,
      1,
      null,
      JSON.stringify(samplePlan),
      t0,
      t0,
      rootEnd,
      rootEnd,
    );

    insertTask.run(
      `${rootId}-t1`,
      rootId,
      rootId,
      't1',
      'Thực thi cập nhật theo phạm vi plan',
      'Đọc workspace/sanpham.md, hoàn thiện module đúng phạm vi',
      defaultWorkspaceProject,
      JSON.stringify(['Đúng phạm vi plan đã duyệt', 'Không sửa ngoài phạm vi hoặc chạm .env prod']),
      'thuc-thi',
      'done',
      '[]',
      'Đọc workspace/sanpham.md, hoàn thiện module đúng phạm vi và chuẩn bị bàn giao diff',
      `Hoàn tất sửa đổi trong phạm vi:\n- Đã đọc workspace/sanpham.md và grep toàn bộ caller liên quan (C1).\n- Chạy test với cấu hình chặn DB: pass.\n- Không phát sinh chỉnh sửa ngoài phạm vi hay nhiễu line-ending.`,
      0.02,
      0.0014,
      1,
      null,
      null,
      t0,
      t1Start,
      t1End,
      t1End,
    );

    insertTask.run(
      `${rootId}-t2`,
      rootId,
      rootId,
      't2',
      'Rà soát diff độc lập (ĐẠT / CHẶN)',
      'Đối chiếu diff của t1 với phạm vi và bảo mật',
      defaultWorkspaceProject,
      JSON.stringify(['Mọi thay đổi khớp Phạm vi', 'Xác nhận test bất biến và góc bảo mật']),
      'ra-soat',
      'done',
      JSON.stringify(['t1']),
      'Đối chiếu diff của t1 với phạm vi, kiểm tra caller/route và bảo mật',
      `Kết luận review: ĐẠT\n- Mọi thay đổi truy xuất khớp với Phạm vi trong plan.\n- Đã soát góc bảo mật (CSRF, escapeHtml, require_members_gate) — không có blocker.\n- Sẵn sàng chuyển sang @kiem-thu.`,
      0.03,
      0.0021,
      1,
      null,
      null,
      t0,
      t2Start,
      t2End,
      t2End,
    );

    const insertCall = db.prepare(`
      INSERT INTO model_calls (task_id, bot_id, provider_id, model, input_tokens, output_tokens, cost_usd, latency_ms, ok, error, ts)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertCall.run(rootId, 'lap-ke-hoach', 'mock-thu-nghiem', 'mock-sonnet', 420, 210, 0.0044, 520, 1, null, t1Start);
    insertCall.run(`${rootId}-t1`, 'thuc-thi', 'mock-thu-nghiem', 'mock-haiku', 680, 190, 0.0014, 410, 1, null, t1End);
    insertCall.run(`${rootId}-t2`, 'ra-soat', 'mock-thu-nghiem', 'mock-sonnet', 760, 260, 0.0021, 480, 1, null, t2End);
    insertCall.run(rootId, 'lap-ke-hoach', 'mock-thu-nghiem', 'mock-sonnet', 510, 140, 0.0005, 390, 1, null, rootEnd);

    const insertEvent = db.prepare(`
      INSERT INTO task_events (task_id, ts, type, payload_json) VALUES (?, ?, ?, ?)
    `);
    insertEvent.run(rootId, t0, 'plan.created', JSON.stringify({ bot: 'Người lập kế hoạch', subtasks: 2, estimated_cost_usd: 0.015 }));
    insertEvent.run(`${rootId}-t1`, t1Start, 'tool.read_file', JSON.stringify({ bot: 'Người thực thi', path: 'workspace/sanpham.md' }));
    insertEvent.run(`${rootId}-t1`, t1End, 'boss.review', JSON.stringify({ task_key: 't1', verdict: 'accept', feedback: 'Thực thi đúng phạm vi và đầy đủ bàn giao.' }));
    insertEvent.run(`${rootId}-t2`, t2Start, 'tool.read_file', JSON.stringify({ bot: 'Người rà soát', path: 'workspace/sanpham.md' }));
    insertEvent.run(`${rootId}-t2`, t2End, 'boss.review', JSON.stringify({ task_key: 't2', verdict: 'accept', feedback: 'Review độc lập đạt chuẩn, không phát sinh blocker.' }));
    insertEvent.run(rootId, rootEnd, 'task.done', JSON.stringify({ total_cost_usd: 0.0084 }));
  }
}

initWorkspace();
initSchema();
seedInitialData();

export function getMonthStartUtcIso(): string {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0)).toISOString();
}

export function getWeekStartUtcIso(): string {
  const now = new Date();
  const day = now.getUTCDay(); // 0=Sun..6=Sat
  const diffToMonday = day === 0 ? 6 : day - 1;
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - diffToMonday, 0, 0, 0, 0)).toISOString();
}

export function getProviderMonthlySpent(providerId: string): number {
  const monthStart = getMonthStartUtcIso();
  const row = db
    .prepare('SELECT COALESCE(SUM(cost_usd), 0) as total FROM model_calls WHERE provider_id = ? AND ts >= ?')
    .get(providerId, monthStart) as { total: number };
  return Number((row?.total ?? 0).toFixed(6));
}

export function listProviders(): ProviderSlot[] {
  const rows = db.prepare(`SELECT * FROM providers ORDER BY CASE status WHEN 'ok' THEN 0 WHEN 'paused' THEN 1 WHEN 'error' THEN 2 WHEN 'untested' THEN 3 ELSE 4 END, name ASC`).all() as Array<Record<string, unknown>>;
  return rows.map((r) => {
    const id = String(r.id);
    const last4 = String(r.api_key_last4 || '');
    const spent = getProviderMonthlySpent(id);
    return {
      id,
      name: String(r.name),
      adapter: String(r.adapter) as ProviderSlot['adapter'],
      base_url: String(r.base_url || ''),
      has_key: Boolean(r.api_key_enc),
      api_key_masked: last4 ? maskLast4(last4) : '',
      models: safeJsonParse(String(r.models_json), []),
      monthly_budget_usd: Number(r.monthly_budget_usd ?? 10),
      monthly_spent_usd: spent,
      status: String(r.status) as ProviderSlot['status'],
      last_error: r.last_error ? String(r.last_error) : null,
      last_checked_at: r.last_checked_at ? String(r.last_checked_at) : null,
    };
  });
}

export function getProviderRawRow(id: string): Record<string, unknown> | undefined {
  return db.prepare('SELECT * FROM providers WHERE id = ?').get(id) as Record<string, unknown> | undefined;
}

export function listBots(): BotConfig[] {
  const rows = db.prepare(`SELECT * FROM bots ORDER BY CASE role WHEN 'boss' THEN 0 ELSE 1 END, name ASC`).all() as Array<Record<string, unknown>>;
  return rows.map(rowToBot);
}

export function getBot(id: string): BotConfig | null {
  const row = db.prepare('SELECT * FROM bots WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  return row ? rowToBot(row) : null;
}

function rowToBot(r: Record<string, unknown>): BotConfig {
  return {
    id: String(r.id),
    name: String(r.name),
    role: String(r.role) as BotConfig['role'],
    project_path: String(r.project_path || ''),
    identity_prompt: String(r.identity_prompt),
    engine: safeJsonParse(String(r.engine_json), {
      provider_id: 'mock-thu-nghiem',
      model: 'mock-haiku',
      temperature: 0.3,
      max_tokens: 1500,
      max_steps: 4,
    }),
    permissions: safeJsonParse(String(r.permissions_json), {}),
    skills: safeJsonParse(String(r.skills_json), []),
    channels: safeJsonParse(String(r.channels_json), ['dashboard']),
    memory_text: String(r.memory_text || ''),
    status: String(r.status) as BotConfig['status'],
  };
}

export function syncBotStatusesForProvider(providerId: string, providerStatus: string): void {
  const targetBotStatus = providerStatus === 'ok' ? 'ok' : 'paused';
  const bots = listBots();
  const stmt = db.prepare('UPDATE bots SET status = ? WHERE id = ?');
  for (const bot of bots) {
    if (bot.engine.provider_id === providerId) {
      stmt.run(targetBotStatus, bot.id);
    }
  }
}

export function rowToTask(r: Record<string, unknown>): TaskRecord {
  return {
    id: String(r.id),
    parent_id: r.parent_id ? String(r.parent_id) : null,
    root_id: String(r.root_id),
    key: String(r.key),
    title: String(r.title),
    description: String(r.description || ''),
    project_path: String(r.project_path || ''),
    acceptance: safeJsonParse(String(r.acceptance_json), []),
    assigned_bot_id: String(r.assigned_bot_id),
    assigned_bot_name: r.assigned_bot_name ? String(r.assigned_bot_name) : undefined,
    assigned_model: r.assigned_model ? String(r.assigned_model) : undefined,
    status: String(r.status) as TaskRecord['status'],
    depends_on: safeJsonParse(String(r.depends_on_json), []),
    input_text: String(r.input_text || ''),
    output_text: String(r.output_text || ''),
    budget_usd: Number(r.budget_usd ?? 0.5),
    cost_usd: Number(r.cost_usd ?? 0),
    attempts: Number(r.attempts ?? 0),
    error: r.error ? String(r.error) : null,
    plan_json: r.plan_json ? String(r.plan_json) : null,
    created_at: String(r.created_at),
    started_at: r.started_at ? String(r.started_at) : null,
    finished_at: r.finished_at ? String(r.finished_at) : null,
    updated_at: String(r.updated_at),
  };
}

export function getTaskWithBot(id: string): TaskRecord | null {
  const row = db
    .prepare(`
      SELECT t.*, b.name as assigned_bot_name, b.engine_json as bot_engine_json
      FROM tasks t
      LEFT JOIN bots b ON t.assigned_bot_id = b.id
      WHERE t.id = ?
    `)
    .get(id) as Record<string, unknown> | undefined;
  if (!row) return null;
  const engine = safeJsonParse(String(row.bot_engine_json || '{}'), { model: '' });
  row.assigned_model = engine.model || '';
  return rowToTask(row);
}

export function listTasks(filters?: {
  status?: string;
  bot?: string;
  group?: string;
  q?: string;
  date?: string;
  project?: string;
}): TaskRecord[] {
  const rows = db
    .prepare(`
      SELECT t.*, b.name as assigned_bot_name, b.engine_json as bot_engine_json
      FROM tasks t
      LEFT JOIN bots b ON t.assigned_bot_id = b.id
      ORDER BY t.updated_at DESC
    `)
    .all() as Array<Record<string, unknown>>;

  let items = rows.map((row) => {
    const engine = safeJsonParse(String(row.bot_engine_json || '{}'), { model: '' });
    row.assigned_model = engine.model || '';
    return rowToTask(row);
  });

  if (filters?.group) {
    if (filters.group === 'doing') items = items.filter((t) => t.status === 'queued' || t.status === 'running');
    else if (filters.group === 'waiting') items = items.filter((t) => t.status === 'waiting');
    else if (filters.group === 'blocked') items = items.filter((t) => t.status === 'blocked');
    else if (filters.group === 'done') items = items.filter((t) => t.status === 'done');
    else if (filters.group === 'cancelled') items = items.filter((t) => t.status === 'cancelled');
  }
  if (filters?.status) {
    items = items.filter((t) => t.status === filters.status);
  }
  if (filters?.bot) {
    items = items.filter((t) => t.assigned_bot_id === filters.bot);
  }
  if (filters?.date) {
    items = items.filter((t) => t.created_at.startsWith(filters.date!));
  }
  if (filters?.project) {
    items = items.filter((t) => t.project_path === filters.project);
  }
  if (filters?.q) {
    const needle = filters.q.toLowerCase();
    items = items.filter(
      (t) =>
        t.title.toLowerCase().includes(needle) ||
        t.input_text.toLowerCase().includes(needle) ||
        t.key.toLowerCase().includes(needle) ||
        t.project_path.toLowerCase().includes(needle),
    );
  }
  return items;
}

export function listApprovals(statusFilter?: string): ApprovalRecord[] {
  const sql = statusFilter
    ? `SELECT a.*, t.title as task_title, b.name as bot_name FROM approvals a LEFT JOIN tasks t ON a.task_id = t.id LEFT JOIN bots b ON a.bot_id = b.id WHERE a.status = ? ORDER BY a.created_at DESC`
    : `SELECT a.*, t.title as task_title, b.name as bot_name FROM approvals a LEFT JOIN tasks t ON a.task_id = t.id LEFT JOIN bots b ON a.bot_id = b.id ORDER BY a.created_at DESC LIMIT 100`;
  const rows = (statusFilter ? db.prepare(sql).all(statusFilter) : db.prepare(sql).all()) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    task_id: String(r.task_id),
    task_title: r.task_title ? String(r.task_title) : undefined,
    bot_id: String(r.bot_id),
    bot_name: r.bot_name ? String(r.bot_name) : undefined,
    action: String(r.action),
    params: safeJsonParse(String(r.params_json), {}),
    est_cost_usd: Number(r.est_cost_usd ?? 0),
    status: String(r.status) as ApprovalRecord['status'],
    note: r.note ? String(r.note) : null,
    created_at: String(r.created_at),
    decided_at: r.decided_at ? String(r.decided_at) : null,
  }));
}

export function listRecentEvents(limit = 120): TaskEventRecord[] {
  const rows = db
    .prepare(`
      SELECT e.*, t.title as task_title
      FROM task_events e
      LEFT JOIN tasks t ON e.task_id = t.id
      ORDER BY e.id DESC
      LIMIT ?
    `)
    .all(limit) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: Number(r.id),
    task_id: String(r.task_id),
    task_title: r.task_title ? String(r.task_title) : undefined,
    ts: String(r.ts),
    type: String(r.type),
    payload: safeJsonParse(String(r.payload_json), {}),
  }));
}

export function listModelCallsForTask(rootOrTaskId: string): ModelCallRecord[] {
  const rows = db
    .prepare(`
      SELECT m.*, b.name as bot_name, p.name as provider_name
      FROM model_calls m
      LEFT JOIN bots b ON m.bot_id = b.id
      LEFT JOIN providers p ON m.provider_id = p.id
      WHERE m.task_id = ? OR m.task_id IN (SELECT id FROM tasks WHERE root_id = ?)
      ORDER BY m.id ASC
    `)
    .all(rootOrTaskId, rootOrTaskId) as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    id: Number(r.id),
    task_id: String(r.task_id),
    bot_id: String(r.bot_id),
    bot_name: r.bot_name ? String(r.bot_name) : undefined,
    provider_id: String(r.provider_id),
    provider_name: r.provider_name ? String(r.provider_name) : undefined,
    model: String(r.model),
    input_tokens: Number(r.input_tokens ?? 0),
    output_tokens: Number(r.output_tokens ?? 0),
    cost_usd: Number(r.cost_usd ?? 0),
    latency_ms: Number(r.latency_ms ?? 0),
    ok: Boolean(r.ok),
    error: r.error ? String(r.error) : null,
    ts: String(r.ts),
  }));
}

export function getProjectBudgets(): Record<string, number> {
  const raw = safeJsonParse<Record<string, unknown>>(getSetting('project_budgets') || '{}', {});
  const out: Record<string, number> = {};
  for (const [key, val] of Object.entries(raw)) {
    const norm = normalizeProjectPath(key);
    const num = Number(val);
    if (norm && Number.isFinite(num) && num > 0) {
      out[norm] = Number(num.toFixed(4));
    }
  }
  return out;
}

export function setProjectBudgets(input: Record<string, unknown>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [key, val] of Object.entries(input || {})) {
    const norm = normalizeProjectPath(key);
    const num = Number(val);
    if (norm && Number.isFinite(num) && num > 0) {
      out[norm] = Number(num.toFixed(4));
    }
  }
  setSetting('project_budgets', JSON.stringify(out));
  return out;
}

export function getSummary(): SummaryData {
  const statusRows = db.prepare('SELECT status, COUNT(*) as c FROM tasks GROUP BY status').all() as Array<{ status: string; c: number }>;
  const map: Record<string, number> = {};
  for (const r of statusRows) map[r.status] = r.c;

  const warnRatio = Math.min(0.99, Math.max(0.1, Number(getSetting('budget_warn_ratio') || '0.8')));
  const providers = listProviders();
  const activeSlots = providers
    .filter((p) => p.status === 'ok' || p.status === 'paused')
    .map((p) => {
      const pct = p.monthly_budget_usd > 0 ? Math.min(100, (p.monthly_spent_usd / p.monthly_budget_usd) * 100) : 0;
      return {
        id: p.id,
        name: p.name,
        adapter: p.adapter,
        status: p.status,
        monthly_budget_usd: p.monthly_budget_usd,
        monthly_spent_usd: p.monthly_spent_usd,
        percent_used: Number(pct.toFixed(1)),
        warning: p.monthly_budget_usd > 0 && p.monthly_spent_usd / p.monthly_budget_usd >= warnRatio,
      };
    });

  const projectBudgets = getProjectBudgets();
  const rootTaskRows = db
    .prepare(`SELECT project_path, budget_usd, cost_usd FROM tasks WHERE parent_id IS NULL AND status != 'cancelled'`)
    .all() as Array<{ project_path: string; budget_usd: number; cost_usd: number }>;

  const projectAgg = new Map<string, { spent: number; taskBudget: number }>();
  for (const r of rootTaskRows) {
    const norm = normalizeProjectPath(r.project_path);
    if (!norm) continue;
    const prev = projectAgg.get(norm) ?? { spent: 0, taskBudget: 0 };
    prev.spent += Number(r.cost_usd ?? 0);
    prev.taskBudget += Number(r.budget_usd ?? 0);
    projectAgg.set(norm, prev);
  }
  for (const projPath of Object.keys(projectBudgets)) {
    if (!projectAgg.has(projPath)) {
      projectAgg.set(projPath, { spent: 0, taskBudget: 0 });
    }
  }

  const projectAlerts = Array.from(projectAgg.entries())
    .map(([projPath, agg]) => {
      const explicitCap = projectBudgets[projPath];
      const budgetUsd = explicitCap && explicitCap > 0 ? explicitCap : agg.taskBudget;
      const spentUsd = Number(agg.spent.toFixed(6));
      const ratio = budgetUsd > 0 ? spentUsd / budgetUsd : 0;
      const pct = budgetUsd > 0 ? Number((ratio * 100).toFixed(1)) : 0;
      const warning = budgetUsd > 0 && ratio >= warnRatio;
      const exceeded = budgetUsd > 0 && ratio >= 1;
      return {
        project_path: projPath,
        budget_usd: Number(budgetUsd.toFixed(4)),
        spent_usd: spentUsd,
        percent_used: pct,
        warning,
        exceeded,
      };
    })
    .filter((item) => item.budget_usd > 0)
    .sort((a, b) => b.percent_used - a.percent_used);

  const weekStart = getWeekStartUtcIso();
  const weeklyRow = db.prepare('SELECT COALESCE(SUM(cost_usd), 0) as total FROM model_calls WHERE ts >= ?').get(weekStart) as { total: number };
  const pendingRow = db.prepare(`SELECT COUNT(*) as c FROM approvals WHERE status = 'pending'`).get() as { c: number };
  const pwHash = getSetting('password_hash');

  return {
    counts: {
      doing: (map.queued ?? 0) + (map.running ?? 0),
      waiting: map.waiting ?? 0,
      blocked: map.blocked ?? 0,
      done: map.done ?? 0,
      cancelled: map.cancelled ?? 0,
    },
    slots: activeSlots,
    budget_warn_ratio: warnRatio,
    project_budgets: projectBudgets,
    project_alerts: projectAlerts,
    weekly_cost_usd: Number((weeklyRow?.total ?? 0).toFixed(6)),
    pending_approvals: pendingRow?.c ?? 0,
    auth_enabled: Boolean(pwHash),
  };
}

export function getSetting(key: string): string {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  return row ? row.value : '';
}

export function setSetting(key: string, value: string): void {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
}

export function normalizeProjectPath(raw: unknown): string {
  const trimmed = String(raw ?? '').trim().slice(0, 400);
  if (!trimmed) return '';
  if (trimmed === '/' || /^[a-zA-Z]:\\?$/.test(trimmed)) return trimmed;
  return trimmed.replace(/[\\/]+$/, '');
}

export function listSavedProjects(): string[] {
  const stored = safeJsonParse<string[]>(getSetting('saved_projects') || '[]', []);
  const set = new Set<string>();
  for (const p of stored) {
    const n = normalizeProjectPath(p);
    if (n) set.add(n);
  }
  const botRows = db.prepare(`SELECT DISTINCT project_path FROM bots WHERE project_path != ''`).all() as Array<{ project_path: string }>;
  for (const r of botRows) {
    const n = normalizeProjectPath(r.project_path);
    if (n) set.add(n);
  }
  const taskRows = db.prepare(`SELECT DISTINCT project_path FROM tasks WHERE project_path != '' ORDER BY updated_at DESC LIMIT 20`).all() as Array<{ project_path: string }>;
  for (const r of taskRows) {
    const n = normalizeProjectPath(r.project_path);
    if (n) set.add(n);
  }
  return Array.from(set);
}

export function addSavedProject(rawPath: string): string[] {
  const norm = normalizeProjectPath(rawPath);
  const stored = safeJsonParse<string[]>(getSetting('saved_projects') || '[]', []);
  if (norm) {
    const next = [norm, ...stored.filter((p) => normalizeProjectPath(p) !== norm)].slice(0, 20);
    setSetting('saved_projects', JSON.stringify(next));
  }
  return listSavedProjects();
}

export function removeSavedProject(rawPath: string): string[] {
  const norm = normalizeProjectPath(rawPath);
  const stored = safeJsonParse<string[]>(getSetting('saved_projects') || '[]', []);
  const next = stored.filter((p) => normalizeProjectPath(p) !== norm);
  setSetting('saved_projects', JSON.stringify(next));
  return listSavedProjects();
}

export function listProjectBudgetPoints(limit = 2000): ProjectBudgetPoint[] {
  const rows = db
    .prepare(`
      SELECT
        m.ts as ts,
        m.cost_usd as cost_usd,
        m.task_id as task_id,
        COALESCE(
          NULLIF(t.project_path, ''),
          NULLIF(r.project_path, ''),
          ''
        ) as project_path
      FROM model_calls m
      LEFT JOIN tasks t ON m.task_id = t.id
      LEFT JOIN tasks r ON t.root_id = r.id
      WHERE m.cost_usd > 0
      ORDER BY m.ts ASC, m.id ASC
      LIMIT ?
    `)
    .all(limit) as Array<Record<string, unknown>>;

  return rows.map((row) => ({
    ts: String(row.ts),
    project_path: String(row.project_path || ''),
    cost_usd: Number(row.cost_usd ?? 0),
    task_id: String(row.task_id),
  }));
}

export function listBotLatencyPoints(limit = 1000): BotLatencyPoint[] {
  const rows = db
    .prepare(`
      SELECT
        m.id as id,
        m.ts as ts,
        m.bot_id as bot_id,
        COALESCE(b.name, m.bot_id) as bot_name,
        m.provider_id as provider_id,
        COALESCE(p.name, m.provider_id) as provider_name,
        m.model as model,
        m.task_id as task_id,
        COALESCE(t.title, m.task_id) as task_title,
        COALESCE(
          NULLIF(t.project_path, ''),
          NULLIF(r.project_path, ''),
          ''
        ) as project_path,
        m.latency_ms as latency_ms,
        m.input_tokens as input_tokens,
        m.output_tokens as output_tokens,
        m.ok as ok,
        m.error as error
      FROM model_calls m
      LEFT JOIN bots b ON m.bot_id = b.id
      LEFT JOIN providers p ON m.provider_id = p.id
      LEFT JOIN tasks t ON m.task_id = t.id
      LEFT JOIN tasks r ON t.root_id = r.id
      ORDER BY m.ts DESC, m.id DESC
      LIMIT ?
    `)
    .all(limit) as Array<Record<string, unknown>>;

  return rows.reverse().map((row) => ({
    id: Number(row.id),
    ts: String(row.ts),
    bot_id: String(row.bot_id),
    bot_name: String(row.bot_name || row.bot_id),
    provider_id: String(row.provider_id),
    provider_name: String(row.provider_name || row.provider_id),
    model: String(row.model || ''),
    task_id: String(row.task_id),
    task_title: String(row.task_title || row.task_id),
    project_path: String(row.project_path || ''),
    latency_ms: Math.max(0, Number(row.latency_ms ?? 0)),
    input_tokens: Number(row.input_tokens ?? 0),
    output_tokens: Number(row.output_tokens ?? 0),
    ok: Boolean(row.ok),
    error: row.error ? String(row.error) : null,
  }));
}

export function getProviderHealthMetrics(): ProviderHealthMetric[] {
  const providers = listProviders();
  const callRows = db
    .prepare(`
      SELECT id, provider_id, latency_ms, ok, ts
      FROM model_calls
      ORDER BY id DESC
      LIMIT 1500
    `)
    .all() as Array<Record<string, unknown>>;

  const statsMap = new Map<
    string,
    { sumLatency: number; count: number; okCount: number; lastLatency: number | null }
  >();

  for (const r of callRows) {
    const pid = String(r.provider_id);
    const lat = Math.max(0, Number(r.latency_ms ?? 0));
    const isOk = Boolean(r.ok);
    const prev = statsMap.get(pid);
    if (!prev) {
      statsMap.set(pid, {
        sumLatency: lat,
        count: 1,
        okCount: isOk ? 1 : 0,
        lastLatency: lat,
      });
    } else {
      prev.sumLatency += lat;
      prev.count += 1;
      if (isOk) prev.okCount += 1;
    }
  }

  return providers.map((p) => {
    const st = statsMap.get(p.id);
    return {
      id: p.id,
      name: p.name,
      adapter: p.adapter,
      base_url: p.base_url,
      has_key: p.has_key,
      status: p.status,
      last_error: p.last_error,
      last_checked_at: p.last_checked_at,
      last_latency_ms: st ? st.lastLatency : null,
      avg_latency_ms: st && st.count > 0 ? Math.round(st.sumLatency / st.count) : null,
      success_rate: st && st.count > 0 ? Number(((st.okCount / st.count) * 100).toFixed(1)) : null,
      call_count: st ? st.count : 0,
      models_count: p.models.length,
    };
  });
}

export function getOrchestratorHealthMetrics(): OrchestratorHealthMetric[] {
  const bots = listBots();
  const providers = listProviders();
  const providerNames = new Map(providers.map((p) => [p.id, p.name]));

  const callRows = db
    .prepare(`
      SELECT id, bot_id, latency_ms, ok, ts
      FROM model_calls
      WHERE bot_id != 'system'
      ORDER BY id DESC
      LIMIT 1500
    `)
    .all() as Array<Record<string, unknown>>;

  const botStats = new Map<
    string,
    {
      latencies: number[];
      errorCount: number;
      lastLatency: number | null;
      lastCallAt: string | null;
    }
  >();

  for (const r of callRows) {
    const bid = String(r.bot_id);
    const lat = Math.max(0, Number(r.latency_ms ?? 0));
    const isOk = Boolean(r.ok);
    const ts = String(r.ts);
    const prev = botStats.get(bid);
    if (!prev) {
      botStats.set(bid, {
        latencies: [lat],
        errorCount: isOk ? 0 : 1,
        lastLatency: lat,
        lastCallAt: ts,
      });
    } else {
      prev.latencies.push(lat);
      if (!isOk) prev.errorCount += 1;
    }
  }

  return bots.map((b) => {
    const st = botStats.get(b.id);
    let avgLatency: number | null = null;
    let p95Latency: number | null = null;
    if (st && st.latencies.length > 0) {
      const sum = st.latencies.reduce((acc, v) => acc + v, 0);
      avgLatency = Math.round(sum / st.latencies.length);
      const sorted = [...st.latencies].sort((x, y) => x - y);
      const p95Idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * 0.95) - 1));
      p95Latency = Math.round(sorted[p95Idx]);
    }
    return {
      bot_id: b.id,
      bot_name: b.name,
      role: b.role,
      status: b.status,
      provider_id: b.engine.provider_id,
      provider_name: providerNames.get(b.engine.provider_id) || b.engine.provider_id,
      model: b.engine.model,
      call_count: st ? st.latencies.length : 0,
      error_count: st ? st.errorCount : 0,
      last_latency_ms: st ? st.lastLatency : null,
      avg_latency_ms: avgLatency,
      p95_latency_ms: p95Latency,
      last_call_at: st ? st.lastCallAt : null,
    };
  });
}

export function safeJsonParse<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}
