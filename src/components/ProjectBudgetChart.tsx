import React, { useMemo, useState } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { ProjectBudgetPoint } from '../shared/types.ts';
import {
  disambiguateProjectPaths,
  formatCompactMiddlePath,
  formatUsd,
  getTimeRangeLabel,
  type TimeRangeFilter,
} from '../utils/format.ts';

interface ProjectBudgetChartProps {
  points: ProjectBudgetPoint[];
  timeRange: TimeRangeFilter;
  projectFilter: string;
  onSelectProject: (projectPath: string) => void;
}

type ChartMode = 'cumulative' | 'bucket';

interface SeriesMeta {
  key: string;
  projectPath: string;
  label: string;
  fullPath: string;
  color: string;
  dashed: boolean;
  totalUsd: number;
  isOther?: boolean;
}

const SERIES_COLORS = [
  '#38BDF8', // sky-400
  '#60A5FA', // blue-400
  '#34D399', // emerald-400
  '#FBBF24', // amber-400
  '#A78BFA', // violet-400
];
const OTHER_SERIES_COLOR = '#94A3B8';
const MAX_VISIBLE_PROJECTS = 5;

function getTimeRangeCutoffMs(range: TimeRangeFilter, nowMs: number): number | null {
  if (range === '24h') return nowMs - 24 * 60 * 60 * 1000;
  if (range === '7d') return nowMs - 7 * 24 * 60 * 60 * 1000;
  if (range === '30d') return nowMs - 30 * 24 * 60 * 60 * 1000;
  return null;
}

function toGmt7Parts(ms: number): {
  year: number;
  month: string;
  day: string;
  hour: string;
  minute: string;
} {
  const shifted = new Date(ms + 7 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    year: shifted.getUTCFullYear(),
    month: pad(shifted.getUTCMonth() + 1),
    day: pad(shifted.getUTCDate()),
    hour: pad(shifted.getUTCHours()),
    minute: pad(shifted.getUTCMinutes()),
  };
}

export const ProjectBudgetChart: React.FC<ProjectBudgetChartProps> = ({
  points,
  timeRange,
  projectFilter,
  onSelectProject,
}) => {
  const [mode, setMode] = useState<ChartMode>('cumulative');

  const {
    seriesList,
    chartData,
    totalPeriodUsd,
    totalProjectCount,
    hiddenCount,
    granularityLabel,
  } = useMemo(() => {
    const nowMs = Date.now();
    const cutoff = getTimeRangeCutoffMs(timeRange, nowMs);

    const filtered = points
      .map((p) => ({
        ...p,
        ms: new Date(p.ts).getTime(),
      }))
      .filter((p) => !Number.isNaN(p.ms) && p.cost_usd > 0)
      .filter((p) => (cutoff === null ? true : p.ms >= cutoff))
      .filter((p) => (projectFilter === 'all' ? true : p.project_path === projectFilter))
      .sort((a, b) => a.ms - b.ms);

    if (filtered.length === 0) {
      return {
        seriesList: [] as SeriesMeta[],
        chartData: [] as Array<Record<string, string | number>>,
        totalPeriodUsd: 0,
        totalProjectCount: 0,
        hiddenCount: 0,
        granularityLabel: '',
      };
    }

    const minMs = filtered[0].ms;
    const maxMs = filtered[filtered.length - 1].ms;
    const spanMs = Math.max(0, maxMs - minMs);

    let granularity: 'minute' | 'hour' | 'day' = 'day';
    if (spanMs <= 3 * 60 * 60 * 1000) {
      granularity = 'minute';
    } else if (timeRange === '24h' || spanMs <= 36 * 60 * 60 * 1000) {
      granularity = 'hour';
    }

    const granularityText =
      granularity === 'minute'
        ? 'Theo phút (GMT+7)'
        : granularity === 'hour'
          ? 'Theo giờ (GMT+7)'
          : 'Theo ngày (GMT+7)';

    // Aggregate spend by project path
    const spendByProject = new Map<string, number>();
    let sumAll = 0;
    for (const p of filtered) {
      spendByProject.set(p.project_path, (spendByProject.get(p.project_path) ?? 0) + p.cost_usd);
      sumAll += p.cost_usd;
    }

    const rankedProjects = Array.from(spendByProject.entries()).sort((a, b) => b[1] - a[1]);
    const labelMap = disambiguateProjectPaths(rankedProjects.map(([path]) => path));

    const topProjects =
      projectFilter === 'all' ? rankedProjects.slice(0, MAX_VISIBLE_PROJECTS) : rankedProjects;
    const overflowProjects =
      projectFilter === 'all' && rankedProjects.length > MAX_VISIBLE_PROJECTS
        ? rankedProjects.slice(MAX_VISIBLE_PROJECTS)
        : [];

    const series: SeriesMeta[] = topProjects.map(([projPath, total], idx) => ({
      key: `p_${idx}`,
      projectPath: projPath,
      label: labelMap.get(projPath) || projPath || 'Chung (chưa gắn dự án)',
      fullPath: projPath || 'Chung (chưa gắn dự án)',
      color: SERIES_COLORS[idx % SERIES_COLORS.length],
      dashed: false,
      totalUsd: Number(total.toFixed(6)),
    }));

    const projectToKey = new Map<string, string>();
    series.forEach((s) => projectToKey.set(s.projectPath, s.key));

    if (overflowProjects.length > 0) {
      const overflowSum = overflowProjects.reduce((acc, [, v]) => acc + v, 0);
      series.push({
        key: 'p_others',
        projectPath: '__others__',
        label: `Khác (${overflowProjects.length} dự án)`,
        fullPath: overflowProjects.map(([p]) => p || 'Chung').join(', '),
        color: OTHER_SERIES_COLOR,
        dashed: true,
        totalUsd: Number(overflowSum.toFixed(6)),
        isOther: true,
      });
      for (const [p] of overflowProjects) {
        projectToKey.set(p, 'p_others');
      }
    }

    // Group points into time buckets
    const buckets = new Map<
      string,
      { sortMs: number; label: string; fullTimeLabel: string; values: Record<string, number> }
    >();

    for (const pt of filtered) {
      const g = toGmt7Parts(pt.ms);
      let bucketKey = '';
      let axisLabel = '';
      let fullTimeLabel = '';

      if (granularity === 'minute') {
        bucketKey = `${g.year}-${g.month}-${g.day} ${g.hour}:${g.minute}`;
        axisLabel = `${g.hour}:${g.minute}`;
        fullTimeLabel = `${g.day}/${g.month} ${g.hour}:${g.minute} GMT+7`;
      } else if (granularity === 'hour') {
        bucketKey = `${g.year}-${g.month}-${g.day} ${g.hour}:00`;
        axisLabel = `${g.day}/${g.month} ${g.hour}h`;
        fullTimeLabel = `${g.day}/${g.month} ${g.hour}:00 GMT+7`;
      } else {
        bucketKey = `${g.year}-${g.month}-${g.day}`;
        axisLabel = `${g.day}/${g.month}`;
        fullTimeLabel = `Ngày ${g.day}/${g.month}/${g.year} (GMT+7)`;
      }

      let bucket = buckets.get(bucketKey);
      if (!bucket) {
        bucket = {
          sortMs: pt.ms,
          label: axisLabel,
          fullTimeLabel,
          values: {},
        };
        for (const s of series) bucket.values[s.key] = 0;
        buckets.set(bucketKey, bucket);
      }

      const seriesKey = projectToKey.get(pt.project_path);
      if (seriesKey) {
        bucket.values[seriesKey] = (bucket.values[seriesKey] ?? 0) + pt.cost_usd;
      }
    }

    const sortedBuckets = Array.from(buckets.values()).sort((a, b) => a.sortMs - b.sortMs);
    const runningTotals: Record<string, number> = {};
    for (const s of series) runningTotals[s.key] = 0;

    const rows: Array<Record<string, string | number>> = [];

    // Prepend a clean zero baseline when there is only 1 point in cumulative mode so LineChart draws a slope
    if (sortedBuckets.length === 1 && mode === 'cumulative') {
      const zeroRow: Record<string, string | number> = {
        label: 'Bắt đầu',
        fullTimeLabel: 'Mốc khởi đầu',
      };
      for (const s of series) zeroRow[s.key] = 0;
      rows.push(zeroRow);
    }

    for (const b of sortedBuckets) {
      const row: Record<string, string | number> = {
        label: b.label,
        fullTimeLabel: b.fullTimeLabel,
      };
      for (const s of series) {
        const val = b.values[s.key] ?? 0;
        if (mode === 'cumulative') {
          runningTotals[s.key] = Number((runningTotals[s.key] + val).toFixed(6));
          row[s.key] = runningTotals[s.key];
        } else {
          row[s.key] = Number(val.toFixed(6));
        }
      }
      rows.push(row);
    }

    return {
      seriesList: series,
      chartData: rows,
      totalPeriodUsd: Number(sumAll.toFixed(6)),
      totalProjectCount: rankedProjects.length,
      hiddenCount: overflowProjects.length,
      granularityLabel: granularityText,
    };
  }, [points, timeRange, projectFilter, mode]);

  const activeSingleLabel = useMemo(() => {
    if (projectFilter === 'all') return '';
    return seriesList[0]?.label || formatCompactMiddlePath(projectFilter, 36);
  }, [projectFilter, seriesList]);

  return (
    <div className="bg-[#0C1426] border border-slate-800 rounded-xl p-4 space-y-3">
      {/* Header & Mode Switcher */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-xs sm:text-sm font-semibold text-slate-100">
              Tiêu thụ ngân sách theo thời gian {projectFilter !== 'all' ? `· ${activeSingleLabel}` : 'theo dự án'}
            </h3>
            {totalPeriodUsd > 0 && (
              <span className="font-mono text-xs font-semibold text-sky-300 tabular-nums">
                {formatUsd(totalPeriodUsd)}
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-400 mt-0.5">
            {getTimeRangeLabel(timeRange)}
            {granularityLabel ? ` · ${granularityLabel}` : ''}
            {projectFilter !== 'all' && (
              <span className="font-mono text-slate-300 ml-1.5" title={projectFilter}>
                ({formatCompactMiddlePath(projectFilter, 44)})
              </span>
            )}
          </p>
        </div>

        <div className="inline-flex p-0.5 bg-slate-950 border border-slate-800 rounded-lg shrink-0">
          <button
            type="button"
            onClick={() => setMode('cumulative')}
            className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              mode === 'cumulative' ? 'bg-slate-800 text-slate-50 shadow-sm' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Tích lũy ($)
          </button>
          <button
            type="button"
            onClick={() => setMode('bucket')}
            className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              mode === 'bucket' ? 'bg-slate-800 text-slate-50 shadow-sm' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Theo mốc ($)
          </button>
        </div>
      </div>

      {/* Recharts LineChart or Empty State */}
      {chartData.length === 0 ? (
        <div className="h-[150px] border border-dashed border-slate-800 bg-slate-950/40 rounded-lg flex flex-col items-center justify-center text-center px-4">
          <p className="text-xs font-medium text-slate-300">
            Chưa có dữ liệu chi phí API cho bộ lọc hiện tại
          </p>
          <p className="text-[11px] text-slate-400 mt-1">
            Khi bot chạy nhiệm vụ gắn với đường dẫn dự án, đường tiêu thụ ngân sách sẽ tự động vẽ theo thời gian.
          </p>
        </div>
      ) : (
        <>
          <div className="w-full h-[210px]">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11, fill: '#94A3B8', fontFamily: 'ui-monospace, monospace' }}
                  axisLine={{ stroke: '#334155' }}
                  tickLine={false}
                  minTickGap={20}
                />
                <YAxis
                  width={58}
                  tickFormatter={(v: number) => (v === 0 ? '$0' : formatUsd(v, 4))}
                  tick={{ fontSize: 11, fill: '#94A3B8', fontFamily: 'ui-monospace, monospace' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const row = payload[0]?.payload as Record<string, string | number> | undefined;
                    return (
                      <div className="bg-slate-900 border border-slate-700 rounded-lg shadow-xl px-3 py-2.5 text-xs space-y-1.5 max-w-xs">
                        <div className="font-mono text-[11px] font-semibold text-slate-200 border-b border-slate-800 pb-1">
                          {row?.fullTimeLabel || row?.label}
                        </div>
                        {payload.map((entry) => {
                          const sMeta = seriesList.find((s) => s.key === entry.dataKey);
                          const val = Number(entry.value ?? 0);
                          return (
                            <div key={String(entry.dataKey)} className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span
                                    className="w-2 h-2 rounded-full shrink-0"
                                    style={{ backgroundColor: entry.color || sMeta?.color }}
                                  />
                                  <span className="font-medium text-slate-100 truncate">
                                    {sMeta?.label || entry.name}
                                  </span>
                                </div>
                                {sMeta && sMeta.fullPath !== sMeta.label && !sMeta.isOther && (
                                  <div className="font-mono text-[10px] text-slate-400 truncate pl-3.5">
                                    {sMeta.fullPath}
                                  </div>
                                )}
                              </div>
                              <span className="font-mono font-semibold text-slate-50 tabular-nums shrink-0">
                                {formatUsd(val, 4)}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    );
                  }}
                />
                {seriesList.map((s) => (
                  <Line
                    key={s.key}
                    type="monotone"
                    dataKey={s.key}
                    name={s.label}
                    stroke={s.color}
                    strokeWidth={s.isOther ? 1.8 : 2.2}
                    strokeDasharray={s.dashed ? '4 4' : undefined}
                    dot={{ r: 2.8, fill: s.color, strokeWidth: 0 }}
                    activeDot={{ r: 4.5, stroke: '#0C1426', strokeWidth: 2 }}
                    isAnimationActive={false}
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>

          {/* Interactive Disambiguated Project Legend */}
          <div className="pt-2.5 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
              {seriesList.map((s) => {
                const isClickable = !s.isOther;
                const isSelected = projectFilter === s.projectPath;
                return (
                  <button
                    key={s.key}
                    type="button"
                    disabled={!isClickable}
                    title={s.fullPath}
                    onClick={() => {
                      if (!isClickable) return;
                      onSelectProject(isSelected ? 'all' : s.projectPath);
                    }}
                    className={`inline-flex items-center gap-1.5 text-left transition-colors ${
                      isClickable ? 'cursor-pointer hover:text-slate-100' : 'cursor-default'
                    } ${isSelected ? 'font-semibold text-sky-300 underline' : 'text-slate-300'}`}
                  >
                    <span
                      className="w-2.5 h-0.5 inline-block shrink-0"
                      style={{
                        backgroundColor: s.color,
                        borderTop: s.dashed ? `2px dashed ${s.color}` : undefined,
                      }}
                    />
                    <span className="font-mono text-[11px]">{s.label}</span>
                    <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                      ({formatUsd(s.totalUsd, 4)})
                    </span>
                  </button>
                );
              })}
            </div>

            {hiddenCount > 0 && (
              <span className="text-[11px] text-slate-400 tabular-nums">
                Top {MAX_VISIBLE_PROJECTS}/{totalProjectCount} dự án chi tiêu cao nhất · {hiddenCount} dự án gộp vào "Khác"
              </span>
            )}
          </div>
        </>
      )}
    </div>
  );
};
