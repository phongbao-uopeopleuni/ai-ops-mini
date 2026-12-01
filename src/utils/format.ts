import type { ProviderStatus, TaskGroup, TaskRecord, TaskStatus } from '../shared/types.ts';

export function formatGmt7(isoString: string | null | undefined, includeDate = true): string {
  if (!isoString) return '—';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '—';
  if (!includeDate) {
    return new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(date);
  }
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date);
}

export function formatUsd(amount: number | null | undefined, decimals = 4): string {
  const val = Number(amount ?? 0);
  if (val === 0) return '$0.00';
  if (val < 0.01) return `$${val.toFixed(decimals)}`;
  return `$${val.toFixed(2)}`;
}

export function formatDuration(startedAt: string | null, finishedAt: string | null): string {
  if (!startedAt) return '—';
  const start = new Date(startedAt).getTime();
  const end = finishedAt ? new Date(finishedAt).getTime() : Date.now();
  const diffSec = Math.max(0, Math.round((end - start) / 1000));
  if (diffSec < 60) return `${diffSec}s`;
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return `${mins}m ${secs}s`;
}

export function taskStatusToGroup(status: TaskStatus): TaskGroup | 'cancelled' {
  if (status === 'queued' || status === 'running') return 'doing';
  if (status === 'waiting') return 'waiting';
  if (status === 'blocked') return 'blocked';
  if (status === 'done') return 'done';
  return 'cancelled';
}

export function getTaskStatusMeta(status: TaskStatus): {
  label: string;
  groupLabel: string;
  dotClass: string;
  textClass: string;
} {
  switch (status) {
    case 'queued':
      return { label: 'Đang chờ chạy', groupLabel: 'Đang làm', dotClass: 'bg-sky-400', textClass: 'text-sky-300' };
    case 'running':
      return { label: 'Đang chạy', groupLabel: 'Đang làm', dotClass: 'bg-sky-400', textClass: 'text-sky-300' };
    case 'waiting':
      return { label: 'Chờ phản hồi', groupLabel: 'Chờ phản hồi', dotClass: 'bg-amber-400', textClass: 'text-amber-300' };
    case 'blocked':
      return { label: 'Kẹt', groupLabel: 'Kẹt', dotClass: 'bg-rose-500', textClass: 'text-rose-300' };
    case 'done':
      return { label: 'Hoàn thành', groupLabel: 'Hoàn thành', dotClass: 'bg-emerald-400', textClass: 'text-emerald-300' };
    case 'cancelled':
      return { label: 'Đã hủy', groupLabel: 'Đã hủy', dotClass: 'bg-slate-500', textClass: 'text-slate-400' };
  }
}

export function getProviderStatusMeta(status: ProviderStatus): {
  label: string;
  dotClass: string;
  textClass: string;
} {
  switch (status) {
    case 'ok':
      return { label: 'Sẵn sàng (ok)', dotClass: 'bg-emerald-400', textClass: 'text-emerald-300' };
    case 'untested':
      return { label: 'Chưa kiểm tra', dotClass: 'bg-amber-400', textClass: 'text-amber-300' };
    case 'error':
      return { label: 'Lỗi kết nối', dotClass: 'bg-rose-500', textClass: 'text-rose-300' };
    case 'paused':
      return { label: 'Tạm dừng (vượt ngân sách)', dotClass: 'bg-rose-500', textClass: 'text-rose-300' };
    case 'empty':
      return { label: 'Trống (chưa cắm key)', dotClass: 'bg-slate-600', textClass: 'text-slate-400' };
  }
}

export function getActionLabel(action: string): string {
  switch (action) {
    case 'create_subtask':
      return 'Tạo việc con (create_subtask)';
    case 'call_model':
      return 'Gọi model (call_model)';
    case 'read_file':
      return 'Đọc file workspace (read_file)';
    case 'write_draft':
      return 'Ghi bản nháp (write_draft)';
    case 'web_fetch':
      return 'Truy cập web (web_fetch)';
    case 'overwrite_file':
      return 'Ghi đè file (overwrite_file)';
    case 'exceed_task_budget':
      return 'Vượt ngân sách việc (exceed_task_budget)';
    case 'send_message':
      return 'Gửi tin ra ngoài (send_message)';
    case 'save_memory':
      return 'Lưu ghi chú dài hạn (memory)';
    default:
      return action;
  }
}

export function matchesTaskQuery(task: TaskRecord, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  return (
    task.id.toLowerCase().includes(q) ||
    task.key.toLowerCase().includes(q) ||
    task.title.toLowerCase().includes(q) ||
    task.assigned_bot_id.toLowerCase().includes(q) ||
    (task.assigned_bot_name ? task.assigned_bot_name.toLowerCase().includes(q) : false) ||
    (task.project_path ? task.project_path.toLowerCase().includes(q) : false)
  );
}

export function getProjectShortName(projectPath: string | null | undefined): string {
  const raw = String(projectPath || '').trim();
  if (!raw) return '';
  const cleaned = raw.replace(/[\\/]+$/, '');
  if (!cleaned) return raw;
  const parts = cleaned.split(/[\\/]/).filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1] : cleaned;
}

export function disambiguateProjectPaths(paths: string[]): Map<string, string> {
  const result = new Map<string, string>();
  const unique = Array.from(new Set(paths));

  const nonEmpty: Array<{ full: string; parts: string[]; depth: number }> = [];
  for (const p of unique) {
    if (!p) {
      result.set('', 'Chung (chưa gắn dự án)');
      continue;
    }
    const cleaned = p.replace(/[\\/]+$/, '');
    const parts = cleaned.split(/[\\/]/).filter(Boolean);
    nonEmpty.push({ full: p, parts: parts.length > 0 ? parts : [p], depth: 1 });
  }

  let changed = true;
  let guard = 0;
  while (changed && guard < 12) {
    changed = false;
    guard++;
    const labelGroups = new Map<string, typeof nonEmpty>();
    for (const item of nonEmpty) {
      const label = item.parts.slice(-item.depth).join('/');
      const arr = labelGroups.get(label) || [];
      arr.push(item);
      labelGroups.set(label, arr);
    }
    for (const group of labelGroups.values()) {
      if (group.length > 1) {
        for (const item of group) {
          if (item.depth < item.parts.length) {
            item.depth++;
            changed = true;
          }
        }
      }
    }
  }

  for (const item of nonEmpty) {
    result.set(item.full, item.parts.slice(-item.depth).join('/'));
  }
  return result;
}

export function formatCompactMiddlePath(fullPath: string, maxLen = 40): string {
  const raw = String(fullPath || '').trim();
  if (!raw || raw.length <= maxLen) return raw;
  const sep = raw.includes('\\') && !raw.includes('/') ? '\\' : '/';
  const parts = raw.split(/[\\/]/).filter(Boolean);
  if (parts.length <= 2) {
    return `${raw.slice(0, 14)}…${raw.slice(-(maxLen - 15))}`;
  }
  const head = raw.startsWith('/') ? `/${parts[0]}` : parts[0];
  const tail = parts.slice(-2).join(sep);
  const candidate = `${head}${sep}…${sep}${tail}`;
  if (candidate.length <= maxLen) return candidate;
  return `…${sep}${tail.slice(-(maxLen - 2))}`;
}

export type TimeRangeFilter = 'all' | '24h' | '7d' | '30d';

export function getTimeRangeLabel(range: TimeRangeFilter): string {
  switch (range) {
    case '24h':
      return '24 giờ qua';
    case '7d':
      return '7 ngày qua';
    case '30d':
      return '30 ngày qua';
    default:
      return 'Mọi thời gian';
  }
}

export function matchesTimeRange(
  task: Pick<TaskRecord, 'created_at' | 'updated_at'>,
  range: TimeRangeFilter,
  nowMs = Date.now(),
): boolean {
  if (range === 'all') return true;
  const durationMs =
    range === '24h'
      ? 24 * 60 * 60 * 1000
      : range === '7d'
        ? 7 * 24 * 60 * 60 * 1000
        : 30 * 24 * 60 * 60 * 1000;
  const ts = new Date(task.updated_at || task.created_at).getTime();
  if (Number.isNaN(ts)) return true;
  return nowMs - ts <= durationMs;
}
