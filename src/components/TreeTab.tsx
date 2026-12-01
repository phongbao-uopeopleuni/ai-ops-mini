import React from 'react';
import type { TaskGroup, TaskRecord } from '../shared/types.ts';
import {
  formatDuration,
  formatGmt7,
  formatUsd,
  getTaskStatusMeta,
  matchesTaskQuery,
  taskStatusToGroup,
} from '../utils/format.ts';

interface TreeTabProps {
  tasks: TaskRecord[];
  groupFilter: TaskGroup | 'all';
  searchQuery?: string;
  onSelectTask: (taskId: string) => void;
  onGoNewRequest: () => void;
}

export const TreeTab: React.FC<TreeTabProps> = ({
  tasks,
  groupFilter,
  searchQuery = '',
  onSelectTask,
  onGoNewRequest,
}) => {
  const rootTasks = tasks
    .filter((t) => !t.parent_id && t.status !== 'cancelled')
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1));

  const childrenByRoot = new Map<string, TaskRecord[]>();
  for (const t of tasks) {
    if (t.parent_id) {
      const arr = childrenByRoot.get(t.parent_id) || [];
      arr.push(t);
      childrenByRoot.set(t.parent_id, arr);
    }
  }
  for (const arr of childrenByRoot.values()) {
    arr.sort((a, b) => a.key.localeCompare(b.key));
  }

  const filteredRoots = rootTasks.filter((root) => {
    const kids = childrenByRoot.get(root.id) || [];
    const groupOk =
      groupFilter === 'all' ||
      taskStatusToGroup(root.status) === groupFilter ||
      kids.some((k) => taskStatusToGroup(k.status) === groupFilter);
    if (!groupOk) return false;

    if (!searchQuery.trim()) return true;
    return matchesTaskQuery(root, searchQuery) || kids.some((k) => matchesTaskQuery(k, searchQuery));
  });

  if (filteredRoots.length === 0) {
    return (
      <div className="bg-[#0C1426] border border-slate-800 rounded-xl p-10 text-center">
        <p className="text-sm font-medium text-slate-100">Chưa có sơ đồ nhiệm vụ phù hợp</p>
        <p className="text-xs text-slate-400 mt-1">
          Gửi yêu cầu đầu tiên để Boss lập kế hoạch tối đa 6 việc con và giao cho các bot phụ.
        </p>
        <button
          type="button"
          onClick={onGoNewRequest}
          className="mt-4 px-4 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg transition-colors cursor-pointer"
        >
          Giao việc mới
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {filteredRoots.map((root) => {
        const rootMeta = getTaskStatusMeta(root.status);
        const children = childrenByRoot.get(root.id) || [];

        return (
          <div key={root.id} className="bg-[#0C1426] border border-slate-800 rounded-xl overflow-hidden">
            {/* Root Node */}
            <button
              type="button"
              onClick={() => onSelectTask(root.id)}
              className="w-full text-left px-4 sm:px-5 py-4 hover:bg-slate-800/50 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2.5">
                  <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${rootMeta.dotClass}`} />
                  <span className={`text-xs font-semibold shrink-0 ${rootMeta.textClass}`}>{rootMeta.label}</span>
                  <span className="text-slate-600" aria-hidden="true">·</span>
                  <span className="text-xs text-slate-400 truncate">
                    {root.assigned_bot_name || root.assigned_bot_id} · {root.assigned_model || '—'}
                  </span>
                </div>
                <h3 className="mt-1.5 text-sm sm:text-base font-semibold text-slate-50 truncate">
                  {root.title}
                </h3>
                <div className="mt-1 text-xs text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="font-mono text-slate-300">{root.id}</span>
                  {root.project_path && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span
                        className="font-mono text-sky-300 truncate max-w-[260px]"
                        title={`Dự án trên máy: ${root.project_path}`}
                      >
                        Dự án: {root.project_path}
                      </span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{formatGmt7(root.created_at)}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{children.length} việc con</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">Ngân sách {formatUsd(root.budget_usd, 2)}</span>
                </div>
              </div>

              <div className="flex items-center gap-5 shrink-0 font-mono text-xs tabular-nums">
                <div className="text-right">
                  <div className="text-slate-400 text-[11px]">Thời gian</div>
                  <div className="text-slate-200 font-medium">{formatDuration(root.started_at, root.finished_at)}</div>
                </div>
                <div className="text-right">
                  <div className="text-slate-400 text-[11px]">Chi phí</div>
                  <div className="text-slate-50 font-semibold">{formatUsd(root.cost_usd)}</div>
                </div>
              </div>
            </button>

            {/* Subtask Tree Branches */}
            {children.length > 0 && (
              <div className="border-t border-slate-800 bg-slate-950/60 divide-y divide-slate-800/80">
                {children.map((child, idx) => {
                  const childMeta = getTaskStatusMeta(child.status);
                  const isFilteredMatch =
                    (groupFilter === 'all' || taskStatusToGroup(child.status) === groupFilter) &&
                    (!searchQuery.trim() || matchesTaskQuery(child, searchQuery));
                  const isLive = child.status === 'running' || child.status === 'queued';
                  const isLast = idx === children.length - 1;
                  const strokeColor =
                    child.status === 'done'
                      ? '#34D399'
                      : child.status === 'blocked'
                        ? '#F43F5E'
                        : child.status === 'waiting'
                          ? '#FBBF24'
                          : '#38BDF8';

                  return (
                    <button
                      key={child.id}
                      type="button"
                      onClick={() => onSelectTask(child.id)}
                      className={`relative w-full text-left pl-10 sm:pl-14 pr-4 sm:pr-5 py-3 hover:bg-slate-800/60 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-2 cursor-pointer ${
                        isFilteredMatch ? '' : 'opacity-45'
                      }`}
                    >
                      {/* Orthogonal transmission branch connector */}
                      <svg
                        className="absolute left-3.5 sm:left-5 top-0 h-full w-6 pointer-events-none"
                        viewBox="0 0 24 48"
                        preserveAspectRatio="none"
                        aria-hidden="true"
                      >
                        <line
                          x1="6"
                          y1="0"
                          x2="6"
                          y2={isLast ? '24' : '48'}
                          stroke={strokeColor}
                          strokeOpacity="0.45"
                          strokeWidth="1.5"
                          vectorEffect="non-scaling-stroke"
                        />
                        <path
                          d="M 6 12 Q 6 24 22 24"
                          fill="none"
                          stroke={strokeColor}
                          strokeOpacity={isLive ? '0.95' : '0.55'}
                          strokeWidth={isLive ? '1.8' : '1.4'}
                          strokeDasharray={isLive ? '4 4' : undefined}
                          vectorEffect="non-scaling-stroke"
                          className={isLive ? 'animate-dash-flow' : undefined}
                        />
                      </svg>
                      <span
                        aria-hidden="true"
                        className="absolute left-[34px] sm:left-[40px] top-1/2 -translate-y-1/2 w-1.5 h-1.5 rounded-full pointer-events-none"
                        style={{ backgroundColor: strokeColor }}
                      />

                      <div className="min-w-0 flex items-start gap-3">
                        <span className="font-mono text-xs text-slate-400 pt-0.5 shrink-0">{child.key}</span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className={`w-2 h-2 rounded-full shrink-0 ${childMeta.dotClass}`} />
                            <span className="text-sm font-medium text-slate-100 truncate">{child.title}</span>
                          </div>
                          <div className="mt-0.5 text-xs text-slate-400 flex flex-wrap items-center gap-x-2">
                            <span className={`font-medium ${childMeta.textClass}`}>{childMeta.label}</span>
                            <span aria-hidden="true">·</span>
                            <span className="text-slate-300">{child.assigned_bot_name || child.assigned_bot_id}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono">{child.assigned_model || '—'}</span>
                            {child.depends_on.length > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono">sau {child.depends_on.join(', ')}</span>
                              </>
                            )}
                            {child.attempts > 1 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums">lần {child.attempts}</span>
                              </>
                            )}
                          </div>
                          {child.error && child.status === 'blocked' && (
                            <div className="mt-1 text-xs text-rose-300 truncate max-w-xl">{child.error}</div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-5 shrink-0 font-mono text-xs tabular-nums pl-7 sm:pl-0">
                        <span className="text-slate-400">{formatDuration(child.started_at, child.finished_at)}</span>
                        <span className="text-slate-100 font-medium w-16 text-right">{formatUsd(child.cost_usd)}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
