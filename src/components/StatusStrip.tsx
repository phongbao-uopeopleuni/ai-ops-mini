import React from 'react';
import type { SummaryData, TaskGroup } from '../shared/types.ts';
import { formatUsd } from '../utils/format.ts';

interface StatusStripProps {
  summary: SummaryData | null;
  activeGroupFilter: TaskGroup | 'all';
  onSelectGroupFilter: (group: TaskGroup | 'all') => void;
}

export const StatusStrip: React.FC<StatusStripProps> = ({
  summary,
  activeGroupFilter,
  onSelectGroupFilter,
}) => {
  const counts = summary?.counts ?? { doing: 0, waiting: 0, blocked: 0, done: 0, cancelled: 0 };

  const statusGroups: Array<{
    key: TaskGroup;
    label: string;
    count: number;
    dotClass: string;
    activeRing: string;
  }> = [
    {
      key: 'doing',
      label: 'Đang làm',
      count: counts.doing,
      dotClass: 'bg-sky-400',
      activeRing: 'border-sky-400/80 bg-sky-950/50',
    },
    {
      key: 'waiting',
      label: 'Chờ phản hồi',
      count: counts.waiting,
      dotClass: 'bg-amber-400',
      activeRing: 'border-amber-400/80 bg-amber-950/45',
    },
    {
      key: 'blocked',
      label: 'Kẹt',
      count: counts.blocked,
      dotClass: 'bg-rose-500',
      activeRing: 'border-rose-500/80 bg-rose-950/50',
    },
    {
      key: 'done',
      label: 'Hoàn thành',
      count: counts.done,
      dotClass: 'bg-emerald-400',
      activeRing: 'border-emerald-400/80 bg-emerald-950/45',
    },
  ];

  const slots = summary?.slots ?? [];

  return (
    <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
      {/* 4-color clickable status strip */}
      <div className="lg:col-span-6 bg-[#0C1426] border border-slate-800 rounded-xl p-4">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-xs font-semibold text-slate-400 tracking-tight">Trạng thái nhiệm vụ</h2>
          {activeGroupFilter !== 'all' && (
            <button
              type="button"
              onClick={() => onSelectGroupFilter('all')}
              className="text-xs text-sky-300 hover:text-sky-200 underline cursor-pointer whitespace-nowrap shrink-0"
            >
              Xóa lọc
            </button>
          )}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {statusGroups.map((g) => {
            const isActive = activeGroupFilter === g.key;
            return (
              <button
                key={g.key}
                type="button"
                onClick={() => onSelectGroupFilter(isActive ? 'all' : g.key)}
                className={`text-left px-3 py-2.5 rounded-lg border transition-colors cursor-pointer ${
                  isActive
                    ? g.activeRing
                    : 'border-slate-800 bg-slate-950/60 hover:bg-slate-800/70 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center gap-2">
                  <span className={`w-2 h-2 rounded-full shrink-0 ${g.dotClass}`} />
                  <span className="text-xs font-medium text-slate-300 whitespace-nowrap truncate">{g.label}</span>
                </div>
                <div className="mt-1.5 font-mono text-xl font-semibold text-slate-50 tabular-nums">
                  {g.count}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Monthly budget rings per active slot */}
      <div className="lg:col-span-4 bg-[#0C1426] border border-slate-800 rounded-xl p-4 flex flex-col justify-between">
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-xs font-semibold text-slate-400 tracking-tight">Ngân sách tháng theo slot</h2>
          <span className="text-xs text-slate-400 tabular-nums">{slots.length} slot hoạt động</span>
        </div>

        {slots.length === 0 ? (
          <div className="text-xs text-slate-400 py-3">Chưa có slot nào ở trạng thái sẵn sàng.</div>
        ) : (
          <div className="flex items-center gap-4 overflow-x-auto py-1">
            {slots.map((slot) => {
              const radius = 20;
              const circumference = 2 * Math.PI * radius;
              const offset = circumference - (Math.min(100, slot.percent_used) / 100) * circumference;
              const strokeColor =
                slot.status === 'paused' || slot.percent_used >= 100
                  ? '#F43F5E'
                  : slot.warning
                    ? '#FBBF24'
                    : '#38BDF8';

              return (
                <div key={slot.id} className="flex items-center gap-2.5 shrink-0 min-w-[140px]">
                  <div className="relative w-12 h-12 shrink-0 flex items-center justify-center">
                    <svg className="w-12 h-12 -rotate-90" viewBox="0 0 48 48" aria-hidden="true">
                      <circle
                        cx="24"
                        cy="24"
                        r={radius}
                        fill="none"
                        stroke="#1E293B"
                        strokeWidth="4"
                      />
                      <circle
                        cx="24"
                        cy="24"
                        r={radius}
                        fill="none"
                        stroke={strokeColor}
                        strokeWidth="4"
                        strokeDasharray={circumference}
                        strokeDashoffset={offset}
                        strokeLinecap="round"
                      />
                    </svg>
                    <span className="absolute font-mono text-[10px] font-semibold text-slate-100 tabular-nums">
                      {Math.round(slot.percent_used)}%
                    </span>
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-slate-100 truncate max-w-[100px]">{slot.name}</div>
                    <div className="font-mono text-[11px] text-slate-400 tabular-nums">
                      {formatUsd(slot.monthly_spent_usd)} / ${slot.monthly_budget_usd.toFixed(2)}
                    </div>
                    {slot.status === 'paused' && (
                      <div className="text-[11px] font-medium text-rose-400">Tạm dừng</div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Manual approval queue */}
      <div className="lg:col-span-2 bg-[#0C1426] border border-slate-800 rounded-xl p-4 flex flex-col justify-between">
        <div className="text-xs font-semibold text-slate-400 tracking-tight">Chờ phê duyệt</div>
        <div className="my-2">
          <div className="font-mono text-2xl font-semibold text-slate-50 tabular-nums">
            {summary?.pending_approvals ?? 0}
          </div>
          <div className="text-xs text-slate-400 mt-1">Yêu cầu cần quyết định thủ công</div>
        </div>
      </div>
    </section>
  );
};
