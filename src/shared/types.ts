export type AdapterType = 'anthropic' | 'openai_compatible' | 'mock';
export type ProviderStatus = 'empty' | 'untested' | 'ok' | 'error' | 'paused';
export type BotRole = 'boss' | 'worker';
export type BotStatus = 'ok' | 'paused';
export type PermissionLevel = 'allow' | 'ask' | 'deny';

export type TaskStatus = 'queued' | 'running' | 'waiting' | 'blocked' | 'done' | 'cancelled';
export type TaskGroup = 'doing' | 'waiting' | 'blocked' | 'done';

export type ApprovalStatus = 'pending' | 'approved' | 'rejected' | 'expired';

export interface ProviderModelConfig {
  id: string;
  input_price_per_mtok: number;
  output_price_per_mtok: number;
  context_window: number;
}

export interface ProviderSlot {
  id: string;
  name: string;
  adapter: AdapterType;
  base_url: string;
  has_key: boolean;
  api_key_masked: string;
  models: ProviderModelConfig[];
  monthly_budget_usd: number;
  monthly_spent_usd: number;
  status: ProviderStatus;
  last_error: string | null;
  last_checked_at: string | null;
}

export interface BotEngineConfig {
  provider_id: string;
  model: string;
  temperature: number;
  max_tokens: number;
  max_steps: number;
}

export type PermissionAction =
  | 'create_subtask'
  | 'call_model'
  | 'read_file'
  | 'write_draft'
  | 'web_fetch'
  | 'overwrite_file'
  | 'exceed_task_budget'
  | 'send_message';

export interface BotConfig {
  id: string;
  name: string;
  role: BotRole;
  project_path: string;
  identity_prompt: string;
  engine: BotEngineConfig;
  permissions: Record<string, PermissionLevel>;
  skills: string[];
  channels: string[];
  memory_text: string;
  status: BotStatus;
}

export interface TaskRecord {
  id: string;
  parent_id: string | null;
  root_id: string;
  key: string;
  title: string;
  description: string;
  project_path: string;
  acceptance: string[];
  assigned_bot_id: string;
  assigned_bot_name?: string;
  assigned_model?: string;
  status: TaskStatus;
  depends_on: string[];
  input_text: string;
  output_text: string;
  budget_usd: number;
  cost_usd: number;
  attempts: number;
  error: string | null;
  plan_json: string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  updated_at: string;
}

export interface TaskEventRecord {
  id: number;
  task_id: string;
  task_title?: string;
  ts: string;
  type: string;
  payload: Record<string, unknown>;
}

export interface ModelCallRecord {
  id: number;
  task_id: string;
  bot_id: string;
  bot_name?: string;
  provider_id: string;
  provider_name?: string;
  model: string;
  input_tokens: number;
  output_tokens: number;
  cost_usd: number;
  latency_ms: number;
  ok: boolean;
  error: string | null;
  ts: string;
}

export interface ApprovalRecord {
  id: string;
  task_id: string;
  task_title?: string;
  bot_id: string;
  bot_name?: string;
  action: string;
  params: Record<string, unknown>;
  est_cost_usd: number;
  status: ApprovalStatus;
  note: string | null;
  created_at: string;
  decided_at: string | null;
}

export interface SummaryBudgetSlot {
  id: string;
  name: string;
  adapter: AdapterType;
  status: ProviderStatus;
  monthly_budget_usd: number;
  monthly_spent_usd: number;
  percent_used: number;
  warning: boolean;
}

export interface ProjectBudgetAlert {
  project_path: string;
  budget_usd: number;
  spent_usd: number;
  percent_used: number;
  warning: boolean;
  exceeded: boolean;
}

export interface SummaryData {
  counts: {
    doing: number;
    waiting: number;
    blocked: number;
    done: number;
    cancelled: number;
  };
  slots: SummaryBudgetSlot[];
  budget_warn_ratio: number;
  project_budgets: Record<string, number>;
  project_alerts: ProjectBudgetAlert[];
  weekly_cost_usd: number;
  pending_approvals: number;
  auth_enabled: boolean;
}

export interface BossSubtaskPlan {
  key: string;
  title: string;
  bot: string;
  input: string;
  acceptance: string[];
  depends_on: string[];
  max_cost_usd: number;
}

export interface BossPlan {
  goal: string;
  subtasks: BossSubtaskPlan[];
  estimated_cost_usd: number;
}

export interface WorkerOutput {
  status: 'done' | 'need_input' | 'failed';
  output: string;
  self_check: Array<{ criterion: string; met: boolean }>;
  notes_for_boss: string;
  memory_suggestion: string | null;
  action_request?: {
    action: string;
    params: Record<string, unknown>;
    est_cost_usd?: number;
  };
}

export interface BossVerdict {
  task_key: string;
  verdict: 'accept' | 'revise';
  feedback: string;
}

export interface ProjectBudgetPoint {
  ts: string;
  project_path: string;
  cost_usd: number;
  task_id: string;
}

export interface BotLatencyPoint {
  id: number;
  ts: string;
  bot_id: string;
  bot_name: string;
  provider_id: string;
  provider_name: string;
  model: string;
  task_id: string;
  task_title: string;
  project_path: string;
  latency_ms: number;
  input_tokens: number;
  output_tokens: number;
  ok: boolean;
  error: string | null;
}

export interface ProviderHealthMetric {
  id: string;
  name: string;
  adapter: AdapterType;
  base_url: string;
  has_key: boolean;
  status: ProviderStatus;
  last_error: string | null;
  last_checked_at: string | null;
  last_latency_ms: number | null;
  avg_latency_ms: number | null;
  success_rate: number | null;
  call_count: number;
  models_count: number;
}

export interface OrchestratorHealthMetric {
  bot_id: string;
  bot_name: string;
  role: BotRole;
  status: BotStatus;
  provider_id: string;
  provider_name: string;
  model: string;
  call_count: number;
  error_count: number;
  last_latency_ms: number | null;
  avg_latency_ms: number | null;
  p95_latency_ms: number | null;
  last_call_at: string | null;
}

export interface SystemHealthData {
  checked_at: string;
  db_ping_ms: number;
  dispatcher: {
    running: boolean;
    active_tasks: number;
    max_concurrent: number;
    queued_tasks: number;
    last_tick_ms: number;
    last_tick_at: string | null;
  };
  providers: ProviderHealthMetric[];
  orchestrators: OrchestratorHealthMetric[];
}
