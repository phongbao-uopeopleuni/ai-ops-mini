import React, { useState } from 'react';
import type { ApprovalRecord } from '../shared/types.ts';
import { formatGmt7, formatUsd, getActionLabel } from '../utils/format.ts';

interface ApprovalsPageProps {
  approvals: ApprovalRecord[];
  onRefresh: () => void;
  onSelectTask: (taskId: string) => void;
}

export const ApprovalsPage: React.FC<ApprovalsPageProps> = ({
  approvals,
  onRefresh,
  onSelectTask,
}) => {
  const [filter, setFilter] = useState<'pending' | 'all'>('pending');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editedJson, setEditedJson] = useState('');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const visibleApprovals = filter === 'pending' ? approvals.filter((a) => a.status === 'pending') : approvals;

  const decide = async (id: string, decision: 'approve' | 'reject' | 'edit_approve') => {
    setBusyId(id);
    setError(null);
    try {
      let parsedEdited: Record<string, unknown> | undefined;
      if (decision === 'edit_approve') {
        try {
          parsedEdited = JSON.parse(editedJson) as Record<string, unknown>;
        } catch {
          throw new Error('JSON tham số đã sửa không hợp lệ.');
        }
      }

      const res = await fetch(`/api/approvals/${encodeURIComponent(id)}/decide`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          decision,
          note: notes[id] || undefined,
          edited_params: parsedEdited,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể xử lý phê duyệt');

      setEditingId(null);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi xử lý');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-lg font-semibold text-slate-50">Hộp phê duyệt</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Mỗi phê duyệt chỉ có hiệu lực đúng một lần cho hành động tương ứng. Yêu cầu quá 24 giờ không phản hồi sẽ hết hạn.
          </p>
        </div>

        <div className="inline-flex p-1 bg-slate-950 border border-slate-800 rounded-lg self-start">
          <button
            type="button"
            onClick={() => setFilter('pending')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              filter === 'pending' ? 'bg-slate-800 text-slate-50 shadow-sm' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Đang chờ ({approvals.filter((a) => a.status === 'pending').length})
          </button>
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              filter === 'all' ? 'bg-slate-800 text-slate-50 shadow-sm' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Tất cả ({approvals.length})
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-rose-950/70 border border-rose-500/50 text-rose-200 text-xs px-4 py-2.5 rounded-lg">{error}</div>
      )}

      {visibleApprovals.length === 0 ? (
        <div className="bg-[#0C1426] border border-slate-800 rounded-xl px-5 py-6 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <p className="text-sm font-medium text-slate-100">Không có yêu cầu nào đang chờ duyệt</p>
            <p className="text-xs text-slate-400 mt-0.5">
              Hành động mức <span className="font-mono text-sky-300">ask</span> (như <span className="font-mono text-sky-300">web_fetch</span>,{' '}
              <span className="font-mono text-sky-300">exceed_task_budget</span>) hoặc đề xuất lưu ghi chú dài hạn sẽ xuất hiện tại đây.
            </p>
          </div>
          <span className="text-xs font-mono text-emerald-300 shrink-0">Hàng đợi trống</span>
        </div>
      ) : (
        <div className="space-y-3">
          {visibleApprovals.map((apr) => {
            const isEditing = editingId === apr.id;
            const isPending = apr.status === 'pending';

            const statusMeta =
              apr.status === 'pending'
                ? { label: 'Chờ duyệt', dot: 'bg-amber-400', text: 'text-amber-300' }
                : apr.status === 'approved'
                  ? { label: 'Đã duyệt', dot: 'bg-emerald-400', text: 'text-emerald-300' }
                  : apr.status === 'expired'
                    ? { label: 'Hết hạn (24h)', dot: 'bg-rose-500', text: 'text-rose-300' }
                    : { label: 'Đã từ chối', dot: 'bg-rose-500', text: 'text-rose-300' };

            return (
              <div key={apr.id} className="bg-[#0C1426] border border-slate-800 rounded-xl p-4 sm:p-5">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`w-2 h-2 rounded-full ${statusMeta.dot}`} />
                      <span className={`text-xs font-semibold ${statusMeta.text}`}>{statusMeta.label}</span>
                      <span className="text-slate-600" aria-hidden="true">·</span>
                      <span className="text-xs font-semibold text-slate-100">{apr.bot_name || apr.bot_id}</span>
                      <span className="text-slate-600" aria-hidden="true">·</span>
                      <span className="text-xs font-mono text-sky-300">{getActionLabel(apr.action)}</span>
                    </div>
                    {apr.task_title && (
                      <div className="mt-1 text-xs text-slate-400">
                        Nhiệm vụ:{' '}
                        <button
                          type="button"
                          onClick={() => onSelectTask(apr.task_id)}
                          className="text-sky-300 hover:text-sky-200 font-medium underline cursor-pointer"
                        >
                          {apr.task_title}
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="text-xs font-mono text-slate-400 tabular-nums shrink-0 text-left sm:text-right">
                    <div>Chi phí dự kiến: <span className="text-slate-100 font-semibold">{formatUsd(apr.est_cost_usd)}</span></div>
                    <div className="mt-0.5">Tạo lúc: {formatGmt7(apr.created_at)}</div>
                  </div>
                </div>

                {/* Parameters */}
                <div className="mt-3">
                  <div className="text-xs font-medium text-slate-400 mb-1">Tham số hành động</div>
                  {isEditing ? (
                    <textarea
                      rows={5}
                      value={editedJson}
                      onChange={(e) => setEditedJson(e.target.value)}
                      className="w-full font-mono text-xs bg-slate-950 border border-slate-700 text-slate-100 rounded-lg p-2.5 focus:outline-none focus:border-sky-400"
                    />
                  ) : (
                    <pre className="font-mono text-xs bg-slate-950 border border-slate-800 rounded-lg p-3 whitespace-pre-wrap text-slate-200 overflow-x-auto">
                      {JSON.stringify(apr.params, null, 2)}
                    </pre>
                  )}
                </div>

                {isPending ? (
                  <div className="mt-4 pt-3 border-t border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <input
                      type="text"
                      value={notes[apr.id] || ''}
                      onChange={(e) => setNotes((prev) => ({ ...prev, [apr.id]: e.target.value }))}
                      placeholder="Ghi chú quyết định (tùy chọn)..."
                      className="flex-1 px-3 py-1.5 text-xs bg-slate-950 border border-slate-700 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-sky-400"
                    />
                    <div className="flex items-center gap-2 flex-wrap shrink-0">
                      {isEditing ? (
                        <>
                          <button
                            type="button"
                            disabled={busyId === apr.id}
                            onClick={() => decide(apr.id, 'edit_approve')}
                            className="px-3.5 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg cursor-pointer whitespace-nowrap"
                          >
                            Lưu tham số & Duyệt
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="px-3 py-2 text-xs font-medium text-slate-300 border border-slate-700 rounded-lg hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                          >
                            Hủy sửa
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            disabled={busyId === apr.id}
                            onClick={() => decide(apr.id, 'approve')}
                            className="px-3.5 py-2 text-xs font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-lg cursor-pointer whitespace-nowrap"
                          >
                            Duyệt
                          </button>
                          <button
                            type="button"
                            disabled={busyId === apr.id}
                            onClick={() => {
                              setEditingId(apr.id);
                              setEditedJson(JSON.stringify(apr.params, null, 2));
                            }}
                            className="px-3.5 py-2 text-xs font-medium text-slate-200 border border-slate-700 hover:bg-slate-800 rounded-lg cursor-pointer whitespace-nowrap"
                          >
                            Sửa rồi duyệt
                          </button>
                          <button
                            type="button"
                            disabled={busyId === apr.id}
                            onClick={() => decide(apr.id, 'reject')}
                            className="px-3.5 py-2 text-xs font-medium text-rose-300 border border-rose-500/50 hover:bg-rose-950/60 rounded-lg cursor-pointer whitespace-nowrap"
                          >
                            Từ chối
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ) : (
                  apr.note && (
                    <div className="mt-3 text-xs text-slate-400">
                      Ghi chú: <span className="text-slate-200">{apr.note}</span>
                    </div>
                  )
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
