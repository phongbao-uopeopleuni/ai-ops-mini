import React, { useMemo } from 'react';
import { Activity, Bot, CheckCircle2, CircleDollarSign, Gauge } from 'lucide-react';
import type { BotConfig, SummaryData, SystemHealthData } from '../shared/types.ts';
import { formatUsd } from '../utils/format.ts';

interface OverviewMetricsProps {
  summary: SummaryData | null;
  bots: BotConfig[];
  health: SystemHealthData | null;
}

interface MetricItem {
  label: string;
  value: string;
  detail: string;
  icon: React.ComponentType<{ className?: string }>;
  tone: string;
  iconSurface: string;
}

function formatLatency(ms: number | null): string {
  if (ms === null || Number.isNaN(ms)) return '—';
  if (ms >= 1000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.round(ms)}ms`;
}

export const OverviewMetrics: React.FC<OverviewMetricsProps> = ({ summary, bots, health }) => {
  const metrics = useMemo<MetricItem[]>(() => {
    const activeBots = bots.filter((bot) => bot.status === 'ok').length;
    const orchestratorsWithCalls = (health?.orchestrators ?? []).filter(
      (orchestrator) => orchestrator.call_count > 0 && orchestrator.avg_latency_ms !== null,
    );
    const totalCalls = orchestratorsWithCalls.reduce((sum, orchestrator) => sum + orchestrator.call_count, 0);
    const weightedLatency = totalCalls
      ? orchestratorsWithCalls.reduce(
          (sum, orchestrator) => sum + (orchestrator.avg_latency_ms ?? 0) * orchestrator.call_count,
          0,
        ) / totalCalls
      : null;

    const providersWithCalls = (health?.providers ?? []).filter(
      (provider) => provider.call_count > 0 && provider.success_rate !== null,
    );
    const providerCalls = providersWithCalls.reduce((sum, provider) => sum + provider.call_count, 0);
    const weightedSuccessRate = providerCalls
      ? providersWithCalls.reduce(
          (sum, provider) => sum + (provider.success_rate ?? 0) * provider.call_count,
          0,
        ) / providerCalls
      : null;
    const connectedProviders = (health?.providers ?? []).filter((provider) => provider.status === 'ok').length;

    return [
      {
        label: 'Bot đang hoạt động',
        value: String(activeBots),
        detail: `${bots.length} bot đã cấu hình`,
        icon: Bot,
        tone: 'text-sky-300',
        iconSurface: 'bg-sky-400/10 border-sky-400/20',
      },
      {
        label: 'Nhiệm vụ hoàn thành',
        value: String(summary?.counts.done ?? 0),
        detail: `${summary?.counts.doing ?? 0} đang thực thi`,
        icon: CheckCircle2,
        tone: 'text-emerald-300',
        iconSurface: 'bg-emerald-400/10 border-emerald-400/20',
      },
      {
        label: 'Phản hồi trung bình',
        value: formatLatency(weightedLatency),
        detail: totalCalls > 0 ? `${totalCalls} lượt gọi model` : 'Chưa có lượt gọi model',
        icon: Activity,
        tone: 'text-amber-300',
        iconSurface: 'bg-amber-400/10 border-amber-400/20',
      },
      {
        label: 'Chi phí tuần này',
        value: formatUsd(summary?.weekly_cost_usd ?? 0, 4),
        detail: 'Theo sổ gọi API',
        icon: CircleDollarSign,
        tone: 'text-violet-300',
        iconSurface: 'bg-violet-400/10 border-violet-400/20',
      },
      {
        label: 'Tỉ lệ gọi thành công',
        value: weightedSuccessRate === null ? '—' : `${weightedSuccessRate.toFixed(1)}%`,
        detail: `${connectedProviders}/${health?.providers.length ?? 0} provider sẵn sàng`,
        icon: Gauge,
        tone: 'text-cyan-300',
        iconSurface: 'bg-cyan-400/10 border-cyan-400/20',
      },
    ];
  }, [bots, health, summary]);

  return (
    <section
      aria-label="Chỉ số vận hành chính"
      className="overflow-hidden rounded-xl border border-slate-800/90 bg-[#10192c]/95 shadow-[0_18px_50px_-32px_rgba(14,165,233,0.35)]"
    >
      <div className="grid grid-cols-2 lg:grid-cols-5">
        {metrics.map((metric, index) => {
          const Icon = metric.icon;
          return (
            <div
              key={metric.label}
              className={`group relative min-w-0 px-4 py-4 sm:px-5 ${
                index % 2 === 0 ? '' : 'border-l border-slate-800/90'
              } ${index >= 2 ? 'border-t lg:border-t-0' : ''} ${
                index > 0 ? 'lg:border-l lg:border-slate-800/90' : ''
              } ${index === metrics.length - 1 ? 'col-span-2 lg:col-span-1' : ''}`}
            >
              <div className="flex items-center gap-3.5">
                <span
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border ${metric.iconSurface}`}
                >
                  <Icon className={`h-5 w-5 ${metric.tone}`} />
                </span>
                <div className="min-w-0">
                  <div className="font-display text-xl font-bold leading-none tracking-tight text-slate-50 tabular-nums sm:text-2xl">
                    {metric.value}
                  </div>
                  <div className="mt-1.5 min-h-6 text-[9px] font-semibold uppercase leading-[1.35] tracking-[0.07em] text-slate-400 sm:min-h-0 sm:text-[10px]">
                    {metric.label}
                  </div>
                  <div className={`mt-1 truncate text-[11px] font-medium ${metric.tone}`}>{metric.detail}</div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};
