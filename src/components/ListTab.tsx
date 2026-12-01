import React, { useMemo, useState } from 'react';
import type { BotConfig, TaskGroup, TaskRecord } from '../shared/types.ts';
import {
  disambiguateProjectPaths,
  formatCompactMiddlePath,
  formatDuration,
  formatGmt7,
  formatUsd,
  getProjectShortName,
  getTaskStatusMeta,
  matchesTaskQuery,
  taskStatusToGroup,
} from '../utils/format.ts';

interface ListTabProps {
  tasks: TaskRecord[];
  bots: BotConfig[];
  groupFilter: TaskGroup | 'all';
  searchQuery?: string;
  onSelectTask: (taskId: string) => void;
}

export const ListTab: React.FC<ListTabProps> = ({
  tasks,
  bots,
  groupFilter,
  searchQuery = '',
  onSelectTask,
}) => {
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [botFilter, setBotFilter] = useState<string>('all');
  const [projectFilter, setProjectFilter] = useState<string>('all');
  const [dateFilter, setDateFilter] = useState<string>('');
  const [search, setSearch] = useState<string>('');

  const availableProjects = useMemo(() => {
    const set = new Set<string>();
    for (const t of tasks) {
      if (t.project_path) set.add(t.project_path);
    }
    return Array.from(set);
  }, [tasks]);

  const projectLabels = useMemo(() => disambiguateProjectPaths(availableProjects), [availableProjects]);

  const filteredTasks = useMemo(() => {
    return tasks.filter((t) => {
      if (statusFilter === 'all') {
        if (groupFilter !== 'all') {
          if (taskStatusToGroup(t.status) !== groupFilter) return false;
        } else if (t.status === 'cancelled') {
          // Spec: cancelled does not count in 4 groups, only shown when filtered
          return false;
        }
      } else if (t.status !== statusFilter) {
        return false;
      }

      if (botFilter !== 'all' && t.assigned_bot_id !== botFilter) return false;
      if (projectFilter !== 'all' && t.project_path !== projectFilter) return false;
      if (dateFilter && !t.created_at.startsWith(dateFilter)) return false;
      if (searchQuery.trim() && !matchesTaskQuery(t, searchQuery)) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        if (!matchesTaskQuery(t, q) && !t.input_text.toLowerCase().includes(q)) {
          return false;
        }
      }
      return true;
    });
  }, [tasks, statusFilter, groupFilter, botFilter, projectFilter, dateFilter, searchQuery, search]);

  return (
    <div className="bg-[#0C1426] border border-slate-800 rounded-xl overflow-hidden">
      {/* Filter Toolbar */}
      <div className="p-4 border-b border-slate-800 flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-3">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Tìm tên việc hoặc nội dung..."
          className="flex-1 min-w-[180px] px-3 py-1.5 text-sm bg-slate-950 border border-slate-700 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-sky-400"
        />
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Lọc theo trạng thái"
          className="px-3 py-1.5 text-sm bg-slate-950 border border-slate-700 text-slate-100 rounded-lg focus:outline-none focus:border-sky-400"
        >
          <option value="all">Mặc định (trừ Đã hủy)</option>
          <option value="queued">Đang chờ chạy (queued)</option>
          <option value="running">Đang chạy (running)</option>
          <option value="waiting">Chờ phản hồi (waiting)</option>
          <option value="blocked">Kẹt (blocked)</option>
          <option value="done">Hoàn thành (done)</option>
          <option value="cancelled">Đã hủy (cancelled)</option>
        </select>
        <select
          value={botFilter}
          onChange={(e) => setBotFilter(e.target.value)}
          aria-label="Lọc theo bot"
          className="px-3 py-1.5 text-sm bg-slate-950 border border-slate-700 text-slate-100 rounded-lg focus:outline-none focus:border-sky-400"
        >
          <option value="all">Tất cả bot</option>
          {bots.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
        {availableProjects.length > 0 && (
          <select
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            aria-label="Lọc theo dự án"
            className="px-3 py-1.5 text-sm bg-slate-950 border border-slate-700 text-slate-100 rounded-lg focus:outline-none focus:border-sky-400 max-w-[200px]"
          >
            <option value="all">Tất cả dự án</option>
            {availableProjects.map((proj) => (
              <option key={proj} value={proj} title={proj}>
                {projectLabels.get(proj) || getProjectShortName(proj)} ({formatCompactMiddlePath(proj, 26)})
              </option>
            ))}
          </select>
        )}
        <input
          type="date"
          value={dateFilter}
          onChange={(e) => setDateFilter(e.target.value)}
          aria-label="Lọc theo ngày UTC"
          className="px-3 py-1.5 text-sm bg-slate-950 border border-slate-700 text-slate-100 rounded-lg font-mono focus:outline-none focus:border-sky-400"
        />
      </div>

      {/* High-Density Data Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-800 bg-slate-950/80 text-xs font-semibold text-slate-400">
              <th className="py-2.5 px-4">Nhiệm vụ</th>
              <th className="py-2.5 px-3">Trạng thái</th>
              <th className="py-2.5 px-3">Bot / Model</th>
              <th className="py-2.5 px-3 text-right">Thời gian</th>
              <th className="py-2.5 px-3 text-right">Chi phí</th>
              <th className="py-2.5 px-4 text-right">Cập nhật (GMT+7)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/80 text-sm">
            {filteredTasks.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-10 text-center text-xs text-slate-400">
                  Không có nhiệm vụ nào khớp bộ lọc hiện tại.
                </td>
              </tr>
            ) : (
              filteredTasks.map((t) => {
                const meta = getTaskStatusMeta(t.status);
                return (
                  <tr
                    key={t.id}
                    onClick={() => onSelectTask(t.id)}
                    className="hover:bg-slate-800/50 transition-colors cursor-pointer"
                  >
                    <td className="py-2.5 px-4 max-w-[340px]">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs text-slate-400 shrink-0">
                          {t.parent_id ? t.key : 'Gốc'}
                        </span>
                        <span className="font-medium text-slate-100 truncate">{t.title}</span>
                      </div>
                      <div className="font-mono text-[11px] text-slate-400 truncate mt-0.5">
                        {t.id}
                        {t.project_path ? ` · ${t.project_path}` : ''}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span className="inline-flex items-center gap-2 text-xs font-medium">
                        <span className={`w-2 h-2 rounded-full ${meta.dotClass}`} />
                        <span className={meta.textClass}>{meta.label}</span>
                      </span>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap text-xs text-slate-300">
                      <span>{t.assigned_bot_name || t.assigned_bot_id}</span>
                      <span className="mx-1.5 text-slate-600" aria-hidden="true">/</span>
                      <span className="font-mono text-slate-400">{t.assigned_model || '—'}</span>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap text-right font-mono text-xs text-slate-300 tabular-nums">
                      {formatDuration(t.started_at, t.finished_at)}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap text-right font-mono text-xs font-medium text-slate-100 tabular-nums">
                      {formatUsd(t.cost_usd)}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap text-right font-mono text-xs text-slate-400 tabular-nums">
                      {formatGmt7(t.updated_at)}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
