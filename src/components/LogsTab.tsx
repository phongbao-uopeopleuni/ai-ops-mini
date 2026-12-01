import React from 'react';
import type { BotConfig, BotLatencyPoint, TaskEventRecord } from '../shared/types.ts';
import { formatGmt7, type TimeRangeFilter } from '../utils/format.ts';
import { PerformanceTrendChart } from './PerformanceTrendChart.tsx';

interface LogsTabProps {
  events: TaskEventRecord[];
  latencyPoints: BotLatencyPoint[];
  bots: BotConfig[];
  timeRange: TimeRangeFilter;
  projectFilter: string;
  searchQuery?: string;
  onSelectTask: (taskId: string) => void;
}

function getEventMeta(type: string): { label: string; dotClass: string; textClass: string } {
  if (type.includes('error') || type.includes('blocked') || type.includes('denied') || type.includes('rejected') || type.includes('paused')) {
    return { label: type, dotClass: 'bg-rose-500', textClass: 'text-rose-300' };
  }
  if (type.includes('approval') || type.includes('warning') || type.includes('invalid')) {
    return { label: type, dotClass: 'bg-amber-400', textClass: 'text-amber-300' };
  }
  if (type.includes('done') || type.includes('approved') || type.includes('ok')) {
    return { label: type, dotClass: 'bg-emerald-400', textClass: 'text-emerald-300' };
  }
  return { label: type, dotClass: 'bg-sky-400', textClass: 'text-sky-300' };
}

export const LogsTab: React.FC<LogsTabProps> = ({
  events,
  latencyPoints,
  bots,
  timeRange,
  projectFilter,
  searchQuery,
  onSelectTask,
}) => {
  return (
    <div className="space-y-4">
      <PerformanceTrendChart
        points={latencyPoints}
        bots={bots}
        timeRange={timeRange}
        projectFilter={projectFilter}
        searchQuery={searchQuery}
        onSelectTask={onSelectTask}
      />

      <div className="bg-[#0C1426] border border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-400">Dòng sự kiện realtime (SSE · GMT+7)</span>
          <span className="font-mono text-xs text-slate-400 tabular-nums">{events.length} sự kiện gần nhất</span>
        </div>

        {events.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-400">Chưa có sự kiện nào được ghi nhận.</div>
        ) : (
          <div className="divide-y divide-slate-800/80">
            {events.map((ev) => {
              const meta = getEventMeta(ev.type);
              const payloadSummary = Object.entries(ev.payload || {})
                .map(([k, v]) => `${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`)
                .join(' · ');

              return (
                <div
                  key={ev.id}
                  onClick={() => onSelectTask(ev.task_id)}
                  className="px-4 py-2.5 hover:bg-slate-800/50 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 cursor-pointer"
                >
                  <div className="min-w-0 flex items-start gap-2.5">
                    <span className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${meta.dotClass}`} />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className={`font-mono text-xs font-medium ${meta.textClass}`}>{meta.label}</span>
                        {ev.task_title && (
                          <>
                            <span className="text-slate-600" aria-hidden="true">·</span>
                            <span className="text-xs font-medium text-slate-100 truncate max-w-[260px]">
                              {ev.task_title}
                            </span>
                          </>
                        )}
                      </div>
                      {payloadSummary && (
                        <div className="mt-0.5 font-mono text-xs text-slate-400 truncate max-w-3xl">
                          {payloadSummary}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="font-mono text-xs text-slate-400 shrink-0 tabular-nums pl-4 sm:pl-0">
                    {formatGmt7(ev.ts)}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
