import React, { useMemo, useState } from 'react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertCircle, ArrowUpRight } from 'lucide-react';
import type { BotConfig, BotLatencyPoint } from '../shared/types.ts';
import { formatGmt7, getTimeRangeLabel, type TimeRangeFilter } from '../utils/format.ts';

interface PerformanceTrendChartProps {
  points: BotLatencyPoint[];
  bots: BotConfig[];
  timeRange: TimeRangeFilter;
  projectFilter: string;
  searchQuery?: string;
  onSelectTask: (taskId: string) => void;
}

type TrendViewMode = 'by_bot' | 'percentile';

interface BotSeriesMeta {
  key: string;
  botId: string;
  botName: string;
  color: string;
  avgMs: number;
  maxMs: number;
  callCount: number;
  errorCount: number;
}

const BOT_COLORS = [
  '#38BDF8', // sky-400
  '#A78BFA', // violet-400
  '#34D399', // emerald-400
  '#FBBF24', // amber-400
  '#FB7185', // rose-400
  '#60A5FA', // blue-400
];

const MAX_VISIBLE_BOTS = 6;
const MAX_CALL_POINTS = 150;

function getTimeRangeCutoffMs(range: TimeRangeFilter, nowMs: number): number | null {
  if (range === '24h') return nowMs - 24 * 60 * 60 * 1000;
  if (range === '7d') return nowMs - 7 * 24 * 60 * 60 * 1000;
  if (range === '30d') return nowMs - 30 * 24 * 60 * 60 * 1000;
  return null;
}

function formatLatencyMs(ms: number): string {
  const rounded = Math.round(ms);
  if (rounded >= 10000) {
    return `${(rounded / 1000).toFixed(1)}s`;
  }
  return `${rounded}ms`;
}

function computePercentile(sortedValues: number[], p: number): number {
  if (sortedValues.length === 0) return 0;
  if (sortedValues.length === 1) return sortedValues[0];
  const idx = Math.min(sortedValues.length - 1, Math.max(0, Math.ceil(sortedValues.length * p) - 1));
  return sortedValues[idx];
}

function toGmt7Parts(ms: number): {
  year: number;
  month: string;
  day: string;
  hour: string;
  minute: string;
  second: string;
} {
  const shifted = new Date(ms + 7 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    year: shifted.getUTCFullYear(),
    month: pad(shifted.getUTCMonth() + 1),
    day: pad(shifted.getUTCDate()),
    hour: pad(shifted.getUTCHours()),
    minute: pad(shifted.getUTCMinutes()),
    second: pad(shifted.getUTCSeconds()),
  };
}

export const PerformanceTrendChart: React.FC<PerformanceTrendChartProps> = ({
  points,
  bots,
  timeRange,
  projectFilter,
  searchQuery = '',
  onSelectTask,
}) => {
  const [viewMode, setViewMode] = useState<TrendViewMode>('by_bot');
  const [selectedBotId, setSelectedBotId] = useState<string>('all');

  const botNameLookup = useMemo(() => {
    const map = new Map<string, string>();
    for (const b of bots) {
      map.set(b.id, b.name);
    }
    return map;
  }, [bots]);

  const baseFiltered = useMemo(() => {
    const nowMs = Date.now();
    const cutoff = getTimeRangeCutoffMs(timeRange, nowMs);
    const q = searchQuery.trim().toLowerCase();

    return points
      .map((p) => ({
        ...p,
        bot_name: botNameLookup.get(p.bot_id) || p.bot_name || p.bot_id,
        ms: new Date(p.ts).getTime(),
      }))
      .filter((p) => !Number.isNaN(p.ms))
      .filter((p) => (cutoff === null ? true : p.ms >= cutoff))
      .filter((p) => (projectFilter === 'all' ? true : p.project_path === projectFilter))
      .filter((p) => {
        if (!q) return true;
        return (
          p.bot_id.toLowerCase().includes(q) ||
          p.bot_name.toLowerCase().includes(q) ||
          p.model.toLowerCase().includes(q) ||
          p.task_id.toLowerCase().includes(q) ||
          p.task_title.toLowerCase().includes(q) ||
          p.provider_name.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.ms - b.ms || a.id - b.id);
  }, [points, timeRange, projectFilter, searchQuery, botNameLookup]);

  const activeBotId = useMemo(() => {
    if (selectedBotId === 'all') return 'all';
    return baseFiltered.some((p) => p.bot_id === selectedBotId) ? selectedBotId : 'all';
  }, [selectedBotId, baseFiltered]);

  const filteredCalls = useMemo(() => {
    if (activeBotId === 'all') return baseFiltered;
    return baseFiltered.filter((p) => p.bot_id === activeBotId);
  }, [baseFiltered, activeBotId]);

  const {
    allBotSummaries,
    visibleSeries,
    byBotChartData,
    percentileChartData,
    avgLatencyMs,
    p95LatencyMs,
    peakCall,
    bottleneckBot,
    errorCount,
    bottleneckThresholdMs,
    spanDescription,
  } = useMemo(() => {
    if (filteredCalls.length === 0) {
      return {
        allBotSummaries: [] as BotSeriesMeta[],
        visibleSeries: [] as BotSeriesMeta[],
        byBotChartData: [] as Array<Record<string, string | number | boolean | null>>,
        percentileChartData: [] as Array<Record<string, string | number>>,
        avgLatencyMs: 0,
        p95LatencyMs: 0,
        peakCall: null as (typeof filteredCalls)[number] | null,
        bottleneckBot: null as BotSeriesMeta | null,
        errorCount: 0,
        bottleneckThresholdMs: 0,
        spanDescription: '',
      };
    }

    // Build bot stats from baseFiltered so the bot selector stays stable when isolating a bot
    const baseStatsMap = new Map<
      string,
      { botId: string; botName: string; sum: number; max: number; count: number; errors: number }
    >();
    for (const c of baseFiltered) {
      const prev = baseStatsMap.get(c.bot_id) ?? {
        botId: c.bot_id,
        botName: c.bot_name,
        sum: 0,
        max: 0,
        count: 0,
        errors: 0,
      };
      prev.sum += c.latency_ms;
      prev.max = Math.max(prev.max, c.latency_ms);
      prev.count += 1;
      if (!c.ok) prev.errors += 1;
      baseStatsMap.set(c.bot_id, prev);
    }

    const sortedBots = Array.from(baseStatsMap.values()).sort(
      (a, b) => b.sum / b.count - a.sum / a.count || b.max - a.max,
    );

    const allSummaries: BotSeriesMeta[] = sortedBots.map((b, idx) => ({
      key: `bot_${idx}`,
      botId: b.botId,
      botName: b.botName,
      color: BOT_COLORS[idx % BOT_COLORS.length],
      avgMs: Math.round(b.sum / b.count),
      maxMs: Math.round(b.max),
      callCount: b.count,
      errorCount: b.errors,
    }));

    const seriesToRender =
      activeBotId === 'all'
        ? allSummaries.slice(0, MAX_VISIBLE_BOTS)
        : allSummaries.filter((s) => s.botId === activeBotId);

    const botKeyMap = new Map<string, string>();
    for (const s of seriesToRender) {
      botKeyMap.set(s.botId, s.key);
    }

    const recentCalls =
      filteredCalls.length > MAX_CALL_POINTS
        ? filteredCalls.slice(filteredCalls.length - MAX_CALL_POINTS)
        : filteredCalls;

    const minMs = recentCalls[0].ms;
    const maxMs = recentCalls[recentCalls.length - 1].ms;
    const spanMs = Math.max(0, maxMs - minMs);
    const includeDateInAxis = spanMs > 6 * 60 * 60 * 1000;

    // 1. Chronological per-call series for LineChart ('by_bot')
    const lineRows = recentCalls.map((call, idx) => {
      const g = toGmt7Parts(call.ms);
      const axisLabel = includeDateInAxis
        ? `${g.day}/${g.month} ${g.hour}:${g.minute}`
        : `${g.hour}:${g.minute}:${g.second}`;
      const row: Record<string, string | number | boolean | null> = {
        idx,
        axisLabel,
        fullTimeLabel: formatGmt7(call.ts, true),
        callBotId: call.bot_id,
        callBotName: call.bot_name,
        callModel: call.model,
        callProvider: call.provider_name,
        callTaskId: call.task_id,
        callTaskTitle: call.task_title,
        callLatencyMs: call.latency_ms,
        callInputTokens: call.input_tokens,
        callOutputTokens: call.output_tokens,
        callOk: call.ok,
        callError: call.error || '',
      };

      const sKey = botKeyMap.get(call.bot_id);
      if (sKey) {
        row[sKey] = call.latency_ms;
      }
      return row;
    });

    // 2. Aggregated percentile buckets for ComposedChart ('percentile')
    let bucketMode: '30s' | '5m' | 'hour' | 'day' = 'hour';
    if (spanMs <= 15 * 60 * 1000) {
      bucketMode = '30s';
    } else if (spanMs <= 4 * 60 * 60 * 1000) {
      bucketMode = '5m';
    } else if (spanMs <= 48 * 60 * 60 * 1000) {
      bucketMode = 'hour';
    } else {
      bucketMode = 'day';
    }

    const buckets = new Map<
      string,
      { sortMs: number; axisLabel: string; fullTimeLabel: string; values: number[]; errors: number }
    >();

    for (const call of filteredCalls) {
      const g = toGmt7Parts(call.ms);
      let bKey = '';
      let axisLabel = '';
      let fullTimeLabel = '';

      if (bucketMode === '30s') {
        const secSlot = Number(g.second) < 30 ? '00' : '30';
        bKey = `${g.year}-${g.month}-${g.day} ${g.hour}:${g.minute}:${secSlot}`;
        axisLabel = `${g.hour}:${g.minute}:${secSlot}`;
        fullTimeLabel = `${g.day}/${g.month} ${g.hour}:${g.minute}:${secSlot} GMT+7`;
      } else if (bucketMode === '5m') {
        const min5 = String(Math.floor(Number(g.minute) / 5) * 5).padStart(2, '0');
        bKey = `${g.year}-${g.month}-${g.day} ${g.hour}:${min5}`;
        axisLabel = `${g.hour}:${min5}`;
        fullTimeLabel = `${g.day}/${g.month} ${g.hour}:${min5} GMT+7`;
      } else if (bucketMode === 'hour') {
        bKey = `${g.year}-${g.month}-${g.day} ${g.hour}:00`;
        axisLabel = `${g.day}/${g.month} ${g.hour}h`;
        fullTimeLabel = `${g.day}/${g.month} ${g.hour}:00 GMT+7`;
      } else {
        bKey = `${g.year}-${g.month}-${g.day}`;
        axisLabel = `${g.day}/${g.month}`;
        fullTimeLabel = `Ngày ${g.day}/${g.month}/${g.year} (GMT+7)`;
      }

      let bucket = buckets.get(bKey);
      if (!bucket) {
        bucket = {
          sortMs: call.ms,
          axisLabel,
          fullTimeLabel,
          values: [],
          errors: 0,
        };
        buckets.set(bKey, bucket);
      }
      bucket.values.push(call.latency_ms);
      if (!call.ok) bucket.errors += 1;
    }

    const pRows = Array.from(buckets.values())
      .sort((a, b) => a.sortMs - b.sortMs)
      .map((b) => {
        const sorted = [...b.values].sort((x, y) => x - y);
        const avg = Math.round(sorted.reduce((acc, v) => acc + v, 0) / sorted.length);
        const p50 = Math.round(computePercentile(sorted, 0.5));
        const p95 = Math.round(computePercentile(sorted, 0.95));
        const peak = Math.round(sorted[sorted.length - 1]);
        return {
          axisLabel: b.axisLabel,
          fullTimeLabel: b.fullTimeLabel,
          avg,
          p50,
          p95,
          peak,
          count: sorted.length,
          errors: b.errors,
        };
      });

    // Global summary KPIs for active filteredCalls
    const allSorted = filteredCalls.map((c) => c.latency_ms).sort((a, b) => a - b);
    const avg = Math.round(allSorted.reduce((acc, v) => acc + v, 0) / allSorted.length);
    const p95 = Math.round(computePercentile(allSorted, 0.95));

    let slowest = filteredCalls[0];
    let errCnt = 0;
    for (const c of filteredCalls) {
      if (c.latency_ms > slowest.latency_ms) slowest = c;
      if (!c.ok) errCnt += 1;
    }

    const bottleneck = seriesToRender[0] || allSummaries[0] || null;
    const threshold = p95 > 0 && slowest.latency_ms > avg * 1.15 ? p95 : 0;

    const spanText =
      filteredCalls.length > MAX_CALL_POINTS
        ? `${MAX_CALL_POINTS}/${filteredCalls.length} lượt gọi gần nhất`
        : `${filteredCalls.length} lượt gọi model`;

    return {
      allBotSummaries: allSummaries,
      visibleSeries: seriesToRender,
      byBotChartData: lineRows,
      percentileChartData: pRows,
      avgLatencyMs: avg,
      p95LatencyMs: p95,
      peakCall: slowest,
      bottleneckBot: bottleneck,
      errorCount: errCnt,
      bottleneckThresholdMs: threshold,
      spanDescription: spanText,
    };
  }, [filteredCalls, baseFiltered, activeBotId]);

  return (
    <section
      aria-label="Performance Trend - Độ trễ bot theo thời gian"
      className="bg-[#0C1426] border border-slate-800 rounded-xl p-4 space-y-3"
    >
      {/* Header & Controls */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="font-display text-xs sm:text-sm font-semibold text-slate-100">
              Performance Trend · Độ trễ bot theo thời gian
            </h3>
            {filteredCalls.length > 0 && (
              <span className="font-mono text-xs font-semibold text-sky-300 tabular-nums">
                P95 {formatLatencyMs(p95LatencyMs)}
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-400 mt-0.5">
            {getTimeRangeLabel(timeRange)}
            {spanDescription ? ` · ${spanDescription}` : ''}
            {errorCount > 0 ? ` · ${errorCount} lượt lỗi` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {allBotSummaries.length > 1 && (
            <select
              value={activeBotId}
              onChange={(e) => setSelectedBotId(e.target.value)}
              aria-label="Lọc biểu đồ độ trễ theo bot"
              className="px-2.5 py-1 text-[11px] font-medium text-slate-200 bg-slate-950 border border-slate-800 rounded-lg focus:outline-none focus:border-sky-400 cursor-pointer max-w-[180px]"
            >
              <option value="all">Tất cả bot ({allBotSummaries.length})</option>
              {allBotSummaries.map((b) => (
                <option key={b.botId} value={b.botId}>
                  {b.botName} (avg {formatLatencyMs(b.avgMs)})
                </option>
              ))}
            </select>
          )}

          <div className="inline-flex p-0.5 bg-slate-950 border border-slate-800 rounded-lg shrink-0">
            <button
              type="button"
              onClick={() => setViewMode('by_bot')}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                viewMode === 'by_bot'
                  ? 'bg-slate-800 text-slate-50 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Theo bot (ms)
            </button>
            <button
              type="button"
              onClick={() => setViewMode('percentile')}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                viewMode === 'percentile'
                  ? 'bg-slate-800 text-slate-50 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Phân vị P50 / P95
            </button>
          </div>
        </div>
      </div>

      {/* Bottleneck KPI Strip (unboxed inline metrics) */}
      {filteredCalls.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 py-2 border-y border-slate-800/80 text-xs">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
            <div>
              <span className="text-slate-400">Trung bình: </span>
              <span className="font-mono font-semibold text-slate-100 tabular-nums">
                {formatLatencyMs(avgLatencyMs)}
              </span>
            </div>
            <div>
              <span className="text-slate-400">P95: </span>
              <span className="font-mono font-semibold text-amber-300 tabular-nums">
                {formatLatencyMs(p95LatencyMs)}
              </span>
            </div>
            {peakCall && (
              <div>
                <span className="text-slate-400">Chậm nhất: </span>
                <span
                  className={`font-mono font-semibold tabular-nums ${
                    peakCall.latency_ms >= 2500 ? 'text-rose-300' : 'text-sky-300'
                  }`}
                >
                  {formatLatencyMs(peakCall.latency_ms)}
                </span>
                <span className="text-slate-400"> ({peakCall.bot_name})</span>
              </div>
            )}
            {bottleneckBot && allBotSummaries.length > 1 && activeBotId === 'all' && (
              <div>
                <span className="text-slate-400">Điểm nghẽn: </span>
                <span className="font-semibold text-amber-200">{bottleneckBot.botName}</span>
                <span className="font-mono text-slate-400 tabular-nums">
                  {' '}
                  · avg {formatLatencyMs(bottleneckBot.avgMs)}
                </span>
              </div>
            )}
          </div>

          {peakCall && (
            <button
              type="button"
              onClick={() => onSelectTask(peakCall.task_id)}
              title={peakCall.task_title}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-300 hover:text-sky-200 underline cursor-pointer whitespace-nowrap shrink-0"
            >
              <span>Kiểm tra task chậm nhất</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Recharts Visualization or Empty State */}
      {filteredCalls.length === 0 ? (
        <div className="h-[170px] border border-dashed border-slate-800 bg-slate-950/40 rounded-lg flex flex-col items-center justify-center text-center px-4">
          <p className="text-xs font-medium text-slate-300">
            Chưa có dữ liệu độ trễ gọi API cho bộ lọc hiện tại
          </p>
          <p className="text-[11px] text-slate-400 mt-1">
            Khi các bot thực thi lệnh gọi model, biểu đồ Performance Trend sẽ tự động vẽ độ trễ (ms) theo thời gian.
          </p>
        </div>
      ) : viewMode === 'by_bot' ? (
        <div className="w-full h-[220px]">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={byBotChartData} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" vertical={false} />
              <XAxis
                dataKey="axisLabel"
                tick={{ fontSize: 11, fill: '#94A3B8', fontFamily: 'ui-monospace, monospace' }}
                axisLine={{ stroke: '#334155' }}
                tickLine={false}
                minTickGap={24}
              />
              <YAxis
                width={58}
                tickFormatter={(v: number) => formatLatencyMs(v)}
                tick={{ fontSize: 11, fill: '#94A3B8', fontFamily: 'ui-monospace, monospace' }}
                axisLine={false}
                tickLine={false}
              />
              {bottleneckThresholdMs > 0 && (
                <ReferenceLine
                  y={bottleneckThresholdMs}
                  stroke="#F59E0B"
                  strokeDasharray="4 4"
                  strokeOpacity={0.7}
                  label={{
                    value: `P95 ${formatLatencyMs(bottleneckThresholdMs)}`,
                    position: 'insideTopRight',
                    fill: '#FCD34D',
                    fontSize: 10,
                    fontFamily: 'ui-monospace, monospace',
                  }}
                />
              )}
              <Tooltip
                content={({ active, payload }) => {
                  if (!active || !payload || payload.length === 0) return null;
                  const row = payload[0]?.payload as Record<string, string | number | boolean | null> | undefined;
                  if (!row) return null;
                  const isOk = Boolean(row.callOk);
                  const latency = Number(row.callLatencyMs ?? 0);

                  return (
                    <div className="bg-slate-900 border border-slate-700 rounded-lg shadow-xl px-3 py-2.5 text-xs space-y-1.5 max-w-xs">
                      <div className="flex items-center justify-between gap-3 border-b border-slate-800 pb-1">
                        <span className="font-mono text-[11px] font-semibold text-slate-200">
                          {String(row.fullTimeLabel || row.axisLabel)}
                        </span>
                        <span
                          className={`font-mono text-[11px] font-semibold ${
                            isOk ? 'text-emerald-300' : 'text-rose-300'
                          }`}
                        >
                          {isOk ? 'OK' : 'Lỗi'}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-3">
                        <span className="font-semibold text-slate-100 truncate">
                          {String(row.callBotName || '')}
                        </span>
                        <span
                          className={`font-mono font-bold tabular-nums shrink-0 ${
                            latency >= p95LatencyMs && p95LatencyMs > 0 ? 'text-amber-300' : 'text-sky-300'
                          }`}
                        >
                          {formatLatencyMs(latency)}
                        </span>
                      </div>

                      <div className="font-mono text-[11px] text-slate-400 truncate">
                        {String(row.callModel || '')} · {String(row.callInputTokens ?? 0)}→{String(row.callOutputTokens ?? 0)} tok
                      </div>

                      {row.callTaskTitle && (
                        <div className="text-[11px] text-slate-300 truncate pt-0.5">
                          Task: {String(row.callTaskTitle)}
                        </div>
                      )}

                      {!isOk && row.callError && (
                        <div className="flex items-start gap-1 text-[11px] text-rose-300 pt-0.5">
                          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          <span className="line-clamp-2">{String(row.callError)}</span>
                        </div>
                      )}
                    </div>
                  );
                }}
              />
              {visibleSeries.map((s) => (
                <Line
                  key={s.key}
                  type="monotone"
                  dataKey={s.key}
                  name={s.botName}
                  stroke={s.color}
                  strokeWidth={2.2}
                  connectNulls
                  dot={(dotProps) => {
                    const { cx, cy, payload: ptPayload, value } = dotProps;
                    if (value === undefined || value === null || typeof cx !== 'number' || typeof cy !== 'number') {
                      return <g key={`empty-${s.key}-${dotProps.index}`} />;
                    }
                    const row = ptPayload as Record<string, unknown>;
                    const isErr = row.callBotId === s.botId && row.callOk === false;
                    const isSlow = Number(value) >= p95LatencyMs && p95LatencyMs > avgLatencyMs;
                    return (
                      <circle
                        key={`dot-${s.key}-${dotProps.index}`}
                        cx={cx}
                        cy={cy}
                        r={isErr || isSlow ? 4 : 2.8}
                        fill={isErr ? '#F43F5E' : s.color}
                        stroke={isErr || isSlow ? '#0C1426' : 'none'}
                        strokeWidth={1.5}
                      />
                    );
                  }}
                  activeDot={{ r: 5, stroke: '#0C1426', strokeWidth: 2 }}
                  isAnimationActive={false}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <div className="w-full h-[220px]">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={percentileChartData} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="p95LatencyFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#F59E0B" stopOpacity={0.28} />
                  <stop offset="95%" stopColor="#F59E0B" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" vertical={false} />
              <XAxis
                dataKey="axisLabel"
                tick={{ fontSize: 11, fill: '#94A3B8', fontFamily: 'ui-monospace, monospace' }}
                axisLine={{ stroke: '#334155' }}
                tickLine={false}
                minTickGap={24}
              />
              <YAxis
                width={58}
                tickFormatter={(v: number) => formatLatencyMs(v)}
                tick={{ fontSize: 11, fill: '#94A3B8', fontFamily: 'ui-monospace, monospace' }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                content={({ active, payload }) => {
                  if (!active || !payload || payload.length === 0) return null;
                  const row = payload[0]?.payload as Record<string, string | number> | undefined;
                  if (!row) return null;
                  return (
                    <div className="bg-slate-900 border border-slate-700 rounded-lg shadow-xl px-3 py-2.5 text-xs space-y-1.5 min-w-[190px]">
                      <div className="font-mono text-[11px] font-semibold text-slate-200 border-b border-slate-800 pb-1">
                        {row.fullTimeLabel || row.axisLabel}
                      </div>
                      <div className="flex items-center justify-between gap-4">
                        <span className="text-amber-300">P95 (Đuôi chậm)</span>
                        <span className="font-mono font-semibold text-slate-50 tabular-nums">
                          {formatLatencyMs(Number(row.p95 ?? 0))}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-4">
                        <span className="text-emerald-300">Trung bình (Avg)</span>
                        <span className="font-mono font-semibold text-slate-50 tabular-nums">
                          {formatLatencyMs(Number(row.avg ?? 0))}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-4">
                        <span className="text-sky-300">Trung vị (P50)</span>
                        <span className="font-mono font-semibold text-slate-50 tabular-nums">
                          {formatLatencyMs(Number(row.p50 ?? 0))}
                        </span>
                      </div>
                      <div className="pt-1 border-t border-slate-800 font-mono text-[11px] text-slate-400 tabular-nums flex items-center justify-between">
                        <span>{row.count} lượt gọi</span>
                        <span>Đỉnh {formatLatencyMs(Number(row.peak ?? 0))}</span>
                      </div>
                    </div>
                  );
                }}
              />
              <Area
                type="monotone"
                dataKey="p95"
                name="P95"
                stroke="#F59E0B"
                strokeWidth={2}
                fill="url(#p95LatencyFill)"
                isAnimationActive={false}
              />
              <Line
                type="monotone"
                dataKey="avg"
                name="Trung bình"
                stroke="#34D399"
                strokeWidth={2}
                strokeDasharray="4 3"
                dot={{ r: 2.5, fill: '#34D399', strokeWidth: 0 }}
                isAnimationActive={false}
              />
              <Line
                type="monotone"
                dataKey="p50"
                name="P50"
                stroke="#38BDF8"
                strokeWidth={2.2}
                dot={{ r: 2.8, fill: '#38BDF8', strokeWidth: 0 }}
                activeDot={{ r: 4.5, stroke: '#0C1426', strokeWidth: 2 }}
                isAnimationActive={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}

      {/* Interactive Legend Footer */}
      {filteredCalls.length > 0 && (
        <div className="pt-2.5 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
          {viewMode === 'by_bot' ? (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
              {allBotSummaries.slice(0, MAX_VISIBLE_BOTS).map((b) => {
                const isSelected = activeBotId === b.botId;
                return (
                  <button
                    key={b.botId}
                    type="button"
                    onClick={() => setSelectedBotId(isSelected ? 'all' : b.botId)}
                    className={`inline-flex items-center gap-1.5 text-left transition-colors cursor-pointer hover:text-slate-100 ${
                      isSelected ? 'font-semibold text-sky-300 underline' : 'text-slate-300'
                    }`}
                  >
                    <span className="w-2.5 h-0.5 inline-block shrink-0" style={{ backgroundColor: b.color }} />
                    <span className="text-[11px]">{b.botName}</span>
                    <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                      ({formatLatencyMs(b.avgMs)} · {b.callCount}x)
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-slate-300">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-0.5 bg-amber-400 inline-block" />
                <span>P95 (Ngưỡng nghẽn)</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-0.5 bg-emerald-400 inline-block" />
                <span>Trung bình (Avg)</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-0.5 bg-sky-400 inline-block" />
                <span>Trung vị (P50)</span>
              </span>
            </div>
          )}

          {allBotSummaries.length > MAX_VISIBLE_BOTS && viewMode === 'by_bot' && activeBotId === 'all' && (
            <span className="text-[11px] text-slate-400 tabular-nums">
              Hiển thị Top {MAX_VISIBLE_BOTS}/{allBotSummaries.length} bot có độ trễ trung bình cao nhất
            </span>
          )}
        </div>
      )}
    </section>
  );
};
