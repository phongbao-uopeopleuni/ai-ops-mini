import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { ApprovalRecord, ModelCallRecord, TaskEventRecord, TaskRecord } from '../shared/types.ts';
import { formatDuration, formatGmt7, formatUsd, getTaskStatusMeta } from '../utils/format.ts';

interface TaskDetailDrawerProps {
  taskId: string | null;
  onClose: () => void;
  onSelectTask: (taskId: string) => void;
  onRefresh: () => void;
}

interface TaskDetailPayload {
  task: TaskRecord;
  root_task: TaskRecord | null;
  subtasks: TaskRecord[];
  model_calls: ModelCallRecord[];
  events: TaskEventRecord[];
  approvals: ApprovalRecord[];
}

export const TaskDetailDrawer: React.FC<TaskDetailDrawerProps> = ({
  taskId,
  onClose,
  onSelectTask,
  onRefresh,
}) => {
  const [detail, setDetail] = useState<TaskDetailPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const loadDetail = async (id: string) => {
    setLoading(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/tasks/${encodeURIComponent(id)}`);
      if (!res.ok) throw new Error('Không tải được chi tiết nhiệm vụ');
      const data = (await res.json()) as TaskDetailPayload;
      setDetail(data);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Lỗi tải dữ liệu');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!taskId) {
      setDetail(null);
      return;
    }
    void loadDetail(taskId);
  }, [taskId]);

  if (!taskId) return null;

  const handleRetry = async () => {
    if (!detail) return;
    setBusyAction(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/tasks/${encodeURIComponent(detail.task.id)}/retry`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể chạy lại');
      await loadDetail(detail.task.id);
      onRefresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Lỗi thao tác');
    } finally {
      setBusyAction(false);
    }
  };

  const handleCancel = async () => {
    if (!detail) return;
    setBusyAction(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/tasks/${encodeURIComponent(detail.task.id)}/cancel`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể hủy');
      await loadDetail(detail.task.id);
      onRefresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Lỗi thao tác');
    } finally {
      setBusyAction(false);
    }
  };

  const task = detail?.task;
  const meta = task ? getTaskStatusMeta(task.status) : null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/75 backdrop-blur-xs" onClick={onClose}>
      <aside
        className="w-full max-w-2xl bg-[#0C1426] h-full overflow-y-auto border-l border-slate-800 flex flex-col shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 z-10 bg-[#0C1426]/95 backdrop-blur-md border-b border-slate-800 px-5 py-4 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="text-xs text-slate-400 font-mono">
              Chi tiết việc · {task ? (task.parent_id ? task.key : 'Yêu cầu gốc') : taskId}
            </div>
            <h2 className="text-base font-semibold text-slate-50 truncate mt-0.5">
              {task?.title || 'Đang tải...'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng chi tiết"
            className="p-2 text-slate-400 hover:text-slate-100 rounded-lg hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-6 flex-1">
          {loading && !detail && (
            <div className="text-sm text-slate-400 py-8 text-center">Đang tải chi tiết nhiệm vụ...</div>
          )}

          {actionError && (
            <div className="border border-rose-500/50 bg-rose-950/70 text-rose-200 text-xs px-3 py-2 rounded-lg">
              {actionError}
            </div>
          )}

          {task && meta && (
            <>
              {/* Summary Strip + Controls */}
              <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-800">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className={`w-2.5 h-2.5 rounded-full ${meta.dotClass}`} />
                    <span className={`text-sm font-semibold ${meta.textClass}`}>{meta.label}</span>
                    <span className="text-slate-600" aria-hidden="true">·</span>
                    <span className="text-xs text-slate-300">
                      {task.assigned_bot_name || task.assigned_bot_id} ({task.assigned_model || '—'})
                    </span>
                  </div>
                  <div className="text-xs text-slate-400 font-mono tabular-nums flex flex-wrap gap-x-3 gap-y-1">
                    <span>Chi phí: {formatUsd(task.cost_usd)} / {formatUsd(task.budget_usd, 2)}</span>
                    <span>Thời gian: {formatDuration(task.started_at, task.finished_at)}</span>
                    <span>Lần chạy: {task.attempts}</span>
                    <span>Tạo lúc: {formatGmt7(task.created_at)}</span>
                  </div>
                  {(task.project_path || detail?.root_task?.project_path) && (
                    <div className="text-xs font-mono text-sky-300 break-all">
                      Dự án trên máy: {task.project_path || detail?.root_task?.project_path}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {(task.status === 'blocked' || task.status === 'cancelled') && (
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={handleRetry}
                      className="px-3.5 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 disabled:opacity-50 rounded-lg cursor-pointer whitespace-nowrap"
                    >
                      Chạy lại
                    </button>
                  )}
                  {task.status !== 'done' && task.status !== 'cancelled' && (
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={handleCancel}
                      className="px-3.5 py-2 text-xs font-medium text-rose-300 border border-rose-500/50 hover:bg-rose-950/60 disabled:opacity-50 rounded-lg cursor-pointer whitespace-nowrap"
                    >
                      Hủy việc
                    </button>
                  )}
                </div>
              </div>

              {task.error && (
                <div className="border border-rose-500/50 bg-rose-950/60 rounded-lg p-3 text-xs text-rose-200 whitespace-pre-wrap">
                  <div className="font-semibold text-rose-100 mb-1">Lý do Kẹt / Lưu ý</div>
                  {task.error}
                </div>
              )}

              {/* Navigation back to root or sibling subtasks */}
              {task.parent_id && detail?.root_task && (
                <div className="text-xs text-slate-400">
                  Thuộc yêu cầu gốc:{' '}
                  <button
                    type="button"
                    onClick={() => onSelectTask(detail.root_task!.id)}
                    className="font-medium text-sky-300 hover:text-sky-200 underline cursor-pointer"
                  >
                    {detail.root_task.title}
                  </button>
                </div>
              )}

              {/* Input */}
              <div>
                <h3 className="text-xs font-semibold text-slate-400 mb-2">Đầu vào (Input)</h3>
                <pre className="text-xs font-mono bg-slate-950 border border-slate-800 rounded-lg p-3 whitespace-pre-wrap text-slate-200 max-h-48 overflow-y-auto">
                  {task.input_text || '—'}
                </pre>
              </div>

              {/* Acceptance Criteria */}
              {task.acceptance.length > 0 && (
                <div>
                  <h3 className="text-xs font-semibold text-slate-400 mb-2">Tiêu chí nghiệm thu</h3>
                  <ul className="space-y-1 text-xs text-slate-200 list-disc pl-5">
                    {task.acceptance.map((c, idx) => (
                      <li key={idx}>{c}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Boss Plan JSON (for root task) */}
              {task.plan_json && (
                <div>
                  <h3 className="text-xs font-semibold text-slate-400 mb-2">Kế hoạch Boss (JSON)</h3>
                  <pre className="text-xs font-mono bg-slate-950 border border-slate-800 rounded-lg p-3 whitespace-pre-wrap text-slate-200 max-h-60 overflow-y-auto">
                    {(() => {
                      try {
                        return JSON.stringify(JSON.parse(task.plan_json), null, 2);
                      } catch {
                        return task.plan_json;
                      }
                    })()}
                  </pre>
                </div>
              )}

              {/* Subtasks quick list if root */}
              {!task.parent_id && detail && detail.subtasks.length > 0 && (
                <div>
                  <h3 className="text-xs font-semibold text-slate-400 mb-2">Các việc con ({detail.subtasks.length})</h3>
                  <div className="border border-slate-800 bg-slate-950/50 rounded-lg divide-y divide-slate-800/80">
                    {detail.subtasks.map((st) => {
                      const sm = getTaskStatusMeta(st.status);
                      return (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() => onSelectTask(st.id)}
                          className="w-full text-left px-3 py-2.5 hover:bg-slate-800/70 flex items-center justify-between gap-3 cursor-pointer"
                        >
                          <div className="min-w-0 flex items-center gap-2">
                            <span className="font-mono text-xs text-slate-400">{st.key}</span>
                            <span className={`w-2 h-2 rounded-full shrink-0 ${sm.dotClass}`} />
                            <span className="text-xs font-medium text-slate-100 truncate">{st.title}</span>
                          </div>
                          <span className="font-mono text-xs text-slate-300 tabular-nums shrink-0">
                            {formatUsd(st.cost_usd)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Output / Report */}
              <div>
                <h3 className="text-xs font-semibold text-slate-400 mb-2">Kết quả / Báo cáo (Output)</h3>
                <div className="text-xs bg-slate-950 border border-slate-800 rounded-lg p-3 whitespace-pre-wrap text-slate-200 max-h-64 overflow-y-auto leading-relaxed">
                  {task.output_text || 'Chưa có kết quả.'}
                </div>
              </div>

              {/* Model Calls Ledger */}
              <div>
                <h3 className="text-xs font-semibold text-slate-400 mb-2">
                  Sổ gọi API model ({detail?.model_calls.length ?? 0} lần)
                </h3>
                {!detail?.model_calls.length ? (
                  <div className="text-xs text-slate-400">Chưa có lần gọi model nào.</div>
                ) : (
                  <div className="border border-slate-800 rounded-lg overflow-x-auto bg-slate-950/50">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-950 border-b border-slate-800 text-slate-400">
                          <th className="py-2 px-3">Bot</th>
                          <th className="py-2 px-2">Model</th>
                          <th className="py-2 px-2 text-right">In / Out</th>
                          <th className="py-2 px-2 text-right">Độ trễ</th>
                          <th className="py-2 px-3 text-right">Chi phí</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/80 font-mono tabular-nums">
                        {detail.model_calls.map((mc) => (
                          <tr key={mc.id} className={!mc.ok ? 'bg-rose-950/40' : ''}>
                            <td className="py-2 px-3 font-sans text-slate-200">{mc.bot_name || mc.bot_id}</td>
                            <td className="py-2 px-2 text-slate-400">{mc.model}</td>
                            <td className="py-2 px-2 text-right text-slate-300">
                              {mc.input_tokens} / {mc.output_tokens}
                            </td>
                            <td className="py-2 px-2 text-right text-slate-400">{mc.latency_ms}ms</td>
                            <td className="py-2 px-3 text-right font-medium text-slate-100">
                              {mc.ok ? formatUsd(mc.cost_usd) : <span className="text-rose-400">Lỗi</span>}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Events Timeline */}
              <div>
                <h3 className="text-xs font-semibold text-slate-400 mb-2">Nhật ký sự kiện của việc</h3>
                {!detail?.events.length ? (
                  <div className="text-xs text-slate-400">Chưa có sự kiện.</div>
                ) : (
                  <div className="border border-slate-800 bg-slate-950/50 rounded-lg divide-y divide-slate-800/80">
                    {detail.events.map((ev) => (
                      <div key={ev.id} className="px-3 py-2 text-xs flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <span className="font-mono font-medium text-slate-100">{ev.type}</span>
                          <span className="mx-1.5 text-slate-600" aria-hidden="true">·</span>
                          <span className="font-mono text-slate-400 break-all">
                            {JSON.stringify(ev.payload)}
                          </span>
                        </div>
                        <span className="font-mono text-slate-400 shrink-0 tabular-nums">
                          {formatGmt7(ev.ts, false)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </aside>
    </div>
  );
};
