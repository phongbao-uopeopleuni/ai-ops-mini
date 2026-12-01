import { db, getSetting, getSummary, listBots, listProviders, listTasks } from './db.ts';

function formatGmt7Server(isoString: string | null | undefined): string {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date);
}

function escapeCsvCell(value: unknown): string {
  let str = value === null || value === undefined ? '' : String(value);
  // Prevent CSV formula injection in spreadsheet tools
  if (/^[=+\-@\t\r]/.test(str) && !/^-\d+(\.\d+)?$/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function csvRow(cells: unknown[]): string {
  return cells.map(escapeCsvCell).join(',');
}

export function buildSystemStatusCsv(): { filename: string; content: string } {
  const nowIso = new Date().toISOString();
  const nowGmt7 = formatGmt7Server(nowIso);
  const summary = getSummary();
  const providers = listProviders();
  const bots = listBots();
  const tasks = listTasks();
  const warnRatio = Number(getSetting('budget_warn_ratio') || '0.8');

  // Aggregate model_calls per bot
  const callAggRows = db
    .prepare(`
      SELECT
        bot_id,
        COUNT(*) as total_calls,
        SUM(CASE WHEN ok = 1 THEN 1 ELSE 0 END) as ok_calls,
        SUM(CASE WHEN ok = 0 THEN 1 ELSE 0 END) as fail_calls,
        COALESCE(SUM(input_tokens), 0) as total_input_tokens,
        COALESCE(SUM(output_tokens), 0) as total_output_tokens,
        COALESCE(AVG(CASE WHEN ok = 1 THEN latency_ms END), 0) as avg_latency_ms,
        COALESCE(SUM(cost_usd), 0) as total_cost_usd
      FROM model_calls
      GROUP BY bot_id
    `)
    .all() as Array<Record<string, unknown>>;

  const callStatsByBot = new Map<string, Record<string, number>>();
  for (const r of callAggRows) {
    callStatsByBot.set(String(r.bot_id), {
      total_calls: Number(r.total_calls ?? 0),
      ok_calls: Number(r.ok_calls ?? 0),
      fail_calls: Number(r.fail_calls ?? 0),
      total_input_tokens: Number(r.total_input_tokens ?? 0),
      total_output_tokens: Number(r.total_output_tokens ?? 0),
      avg_latency_ms: Math.round(Number(r.avg_latency_ms ?? 0)),
      total_cost_usd: Number(r.total_cost_usd ?? 0),
    });
  }

  const lines: string[] = [];

  // 1. System Overview
  lines.push(csvRow(['PHẦN 1: TỔNG QUAN HỆ THỐNG (AI OPS MINI)']));
  lines.push(
    csvRow([
      'Thời điểm xuất (GMT+7)',
      'Đang làm',
      'Chờ phản hồi',
      'Kẹt',
      'Hoàn thành',
      'Đã hủy',
      'Yêu cầu chờ phê duyệt',
      'Chi phí tuần này (USD)',
    ]),
  );
  lines.push(
    csvRow([
      nowGmt7,
      summary.counts.doing,
      summary.counts.waiting,
      summary.counts.blocked,
      summary.counts.done,
      summary.counts.cancelled,
      summary.pending_approvals,
      summary.weekly_cost_usd.toFixed(6),
    ]),
  );

  lines.push('');

  // 2. Provider Slots Budget
  lines.push(csvRow(['PHẦN 2: NGÂN SÁCH THEO SLOT API']));
  lines.push(
    csvRow([
      'Slot ID',
      'Tên slot',
      'Adapter',
      'Trạng thái',
      'Chi tiêu tháng (USD)',
      'Ngân sách tháng (USD)',
      'Tỷ lệ đã dùng (%)',
      'Cảnh báo ngưỡng',
      'Kiểm tra gần nhất (GMT+7)',
    ]),
  );
  for (const p of providers) {
    const ratio = p.monthly_budget_usd > 0 ? p.monthly_spent_usd / p.monthly_budget_usd : 0;
    const pct = Math.min(100, ratio * 100);
    const warnText =
      p.status === 'paused' || ratio >= 1
        ? 'Vượt 100% (Tạm dừng)'
        : ratio >= warnRatio
          ? `Cảnh báo (>=${Math.round(warnRatio * 100)}%)`
          : 'Bình thường';

    lines.push(
      csvRow([
        p.id,
        p.name,
        p.adapter,
        p.status,
        p.monthly_spent_usd.toFixed(6),
        p.monthly_budget_usd.toFixed(2),
        pct.toFixed(2),
        warnText,
        formatGmt7Server(p.last_checked_at),
      ]),
    );
  }

  lines.push('');

  // 3. Bot Performance & Cost
  lines.push(csvRow(['PHẦN 3: HIỆU SUẤT & CHI PHÍ THEO BOT']));
  lines.push(
    csvRow([
      'Bot ID',
      'Tên bot',
      'Vai trò',
      'Đường dẫn dự án',
      'Trạng thái',
      'Slot API',
      'Model',
      'Tổng việc giao',
      'Hoàn thành',
      'Kẹt',
      'Tỷ lệ hoàn thành (%)',
      'Số lần gọi model',
      'Số lần gọi lỗi',
      'Tổng Input Tokens',
      'Tổng Output Tokens',
      'Độ trễ TB (ms)',
      'Tổng chi phí API (USD)',
    ]),
  );

  for (const b of bots) {
    const botTasks = tasks.filter((t) => t.assigned_bot_id === b.id && t.status !== 'cancelled');
    const doneCount = botTasks.filter((t) => t.status === 'done').length;
    const blockedCount = botTasks.filter((t) => t.status === 'blocked').length;
    const completionRate = botTasks.length > 0 ? ((doneCount / botTasks.length) * 100).toFixed(1) : '0.0';
    const c = callStatsByBot.get(b.id) || {
      total_calls: 0,
      ok_calls: 0,
      fail_calls: 0,
      total_input_tokens: 0,
      total_output_tokens: 0,
      avg_latency_ms: 0,
      total_cost_usd: 0,
    };

    lines.push(
      csvRow([
        b.id,
        b.name,
        b.role,
        b.project_path || '',
        b.status,
        b.engine.provider_id,
        b.engine.model,
        botTasks.length,
        doneCount,
        blockedCount,
        completionRate,
        c.total_calls,
        c.fail_calls,
        c.total_input_tokens,
        c.total_output_tokens,
        c.avg_latency_ms,
        c.total_cost_usd.toFixed(6),
      ]),
    );
  }

  lines.push('');

  // 4. Recent Tasks Snapshot
  lines.push(csvRow(['PHẦN 4: DANH SÁCH NHIỆM VỤ GẦN ĐÂY (TỐI ĐA 100)']));
  lines.push(
    csvRow([
      'Task ID',
      'Loại',
      'Key',
      'Tiêu đề',
      'Đường dẫn dự án',
      'Bot phụ trách',
      'Trạng thái',
      'Số lần thử',
      'Thời lượng (giây)',
      'Ngân sách (USD)',
      'Chi phí thực (USD)',
      'Tạo lúc (GMT+7)',
      'Hoàn thành lúc (GMT+7)',
    ]),
  );

  for (const t of tasks.slice(0, 100)) {
    const durationSec =
      t.started_at && t.finished_at
        ? Math.max(0, Math.round((new Date(t.finished_at).getTime() - new Date(t.started_at).getTime()) / 1000))
        : '';

    lines.push(
      csvRow([
        t.id,
        t.parent_id ? 'Việc con' : 'Yêu cầu gốc',
        t.key,
        t.title,
        t.project_path || '',
        t.assigned_bot_name || t.assigned_bot_id,
        t.status,
        t.attempts,
        durationSec,
        t.budget_usd.toFixed(2),
        t.cost_usd.toFixed(6),
        formatGmt7Server(t.created_at),
        formatGmt7Server(t.finished_at),
      ]),
    );
  }

  const dateSlug = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

  // Prepend UTF-8 BOM for seamless Excel compatibility with Vietnamese text
  const content = '\uFEFF' + lines.join('\r\n') + '\r\n';
  return {
    filename: `aiops-bao-cao-${dateSlug}.csv`,
    content,
  };
}
