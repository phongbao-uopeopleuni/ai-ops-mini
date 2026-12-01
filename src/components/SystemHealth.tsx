import React, { useMemo, useState } from 'react';
import { Activity, RefreshCw, Server, Wifi, WifiOff } from 'lucide-react';
import type { OrchestratorHealthMetric, ProviderHealthMetric, SystemHealthData } from '../shared/types.ts';
import { formatGmt7 } from '../utils/format.ts';
import { ProviderConnectionAction, ProviderIdentity } from './ProviderConnectionUi.tsx';

interface SystemHealthProps {
  health: SystemHealthData | null;
  sseConnected: boolean;
  onRefresh: () => void;
  onOpenProviders: () => void;
}

function formatMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || Number.isNaN(ms)) return '—';
  if (ms >= 10000) return `${(ms / 1000).toFixed(1)}s`;
  if (ms < 10 && ms % 1 !== 0) return `${ms.toFixed(1)}ms`;
  return `${Math.round(ms)}ms`;
}

function getLatencyBarClass(ms: number | null): string {
  if (ms === null) return 'bg-slate-700';
  if (ms >= 3000) return 'bg-rose-500';
  if (ms >= 1500) return 'bg-amber-400';
  if (ms >= 700) return 'bg-sky-400';
  return 'bg-emerald-400';
}

function getLatencyTextClass(ms: number | null): string {
  if (ms === null) return 'text-slate-400';
  if (ms >= 3000) return 'text-rose-300';
  if (ms >= 1500) return 'text-amber-300';
  return 'text-slate-100';
}

export const SystemHealth: React.FC<SystemHealthProps> = ({
  health,
  sseConnected,
  onRefresh,
  onOpenProviders,
}) => {
  const [probingAll, setProbingAll] = useState(false);
  const [probingId, setProbingId] = useState<string | null>(null);
  const [orchestratorScope, setOrchestratorScope] = useState<'core' | 'all'>('core');
  const [probeMessage, setProbeMessage] = useState<string | null>(null);

  const providers = health?.providers ?? [];
  const orchestrators = health?.orchestrators ?? [];
  const dispatcher = health?.dispatcher;

  const readyProvidersCount = useMemo(
    () => providers.filter((p) => p.status === 'ok').length,
    [providers],
  );
  const errorProvidersCount = useMemo(
    () => providers.filter((p) => p.status === 'error' || p.status === 'paused').length,
    [providers],
  );

  const displayedOrchestrators = useMemo(() => {
    if (orchestratorScope === 'all') return orchestrators;
    // Show Main Agents (Boss) + active orchestrator/pipeline bots that have latency telemetry
    const core = orchestrators.filter((o) => o.role === 'boss' || o.call_count > 0);
    return core.length > 0 ? core : orchestrators.slice(0, 4);
  }, [orchestrators, orchestratorScope]);

  const maxOrchestratorLatencyMs = useMemo(() => {
    let maxVal = 600;
    for (const o of displayedOrchestrators) {
      const candidate = o.p95_latency_ms ?? o.avg_latency_ms ?? o.last_latency_ms ?? 0;
      if (candidate > maxVal) maxVal = candidate;
    }
    return maxVal;
  }, [displayedOrchestrators]);

  const handleProbeAll = async () => {
    setProbingAll(true);
    setProbeMessage(null);
    try {
      const res = await fetch('/api/system-health/check', { method: 'POST' });
      const data = (await res.json()) as {
        results?: Array<{ id: string; name: string; ok: boolean; message: string }>;
      };
      const tested = data.results ?? [];
      const passed = tested.filter((r) => r.ok).length;
      setProbeMessage(
        tested.length === 0
          ? 'Chưa có slot nào cắm API key để kiểm tra.'
          : `Đã kiểm tra ${tested.length} slot: ${passed} kết nối sẵn sàng.`,
      );
      onRefresh();
    } catch {
      setProbeMessage('Không thể kiểm tra kết nối lúc này.');
    } finally {
      setProbingAll(false);
    }
  };

  const handleProbeOne = async (provider: ProviderHealthMetric) => {
    setProbingId(provider.id);
    setProbeMessage(null);
    try {
      const res = await fetch(`/api/providers/${encodeURIComponent(provider.id)}/test`, {
        method: 'POST',
      });
      const data = (await res.json()) as { ok?: boolean; message?: string };
      setProbeMessage(
        `${provider.name}: ${data.message || (data.ok ? 'Kết nối thành công' : 'Kiểm tra thất bại')}`,
      );
      onRefresh();
    } catch {
      setProbeMessage(`${provider.name}: Lỗi gọi endpoint kiểm tra.`);
    } finally {
      setProbingId(null);
    }
  };

  return (
    <section
      aria-label="System Health - Trạng thái kết nối Provider và Độ trễ điều phối"
      className="bg-[#0C1426] border border-slate-800 rounded-xl p-4 space-y-4"
    >
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h2 className="font-display text-sm font-semibold text-slate-100 tracking-tight">
              System Health · Kết nối AI Provider &amp; Độ trễ điều phối
            </h2>
            <span className="text-slate-600" aria-hidden="true">·</span>
            <span
              className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                sseConnected ? 'text-emerald-300' : 'text-amber-300'
              }`}
            >
              {sseConnected ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
              <span>{sseConnected ? 'SSE trực tiếp' : 'Đang nối lại SSE'}</span>
            </span>
          </div>

          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-400 tabular-nums">
            <span>
              <span className="font-mono font-semibold text-slate-200">
                {readyProvidersCount}/{providers.length}
              </span>{' '}
              provider sẵn sàng
            </span>
            {errorProvidersCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-rose-300 font-medium">{errorProvidersCount} slot gặp lỗi/tạm dừng</span>
              </>
            )}
            {dispatcher && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono">
                  Dispatcher {formatMs(dispatcher.last_tick_ms)} · DB {formatMs(health?.db_ping_ms)}
                </span>
              </>
            )}
            {health?.checked_at && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono">Cập nhật {formatGmt7(health.checked_at, false)}</span>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            disabled={probingAll || !health}
            onClick={() => void handleProbeAll()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-100 bg-slate-900 hover:bg-slate-800 border border-slate-700 disabled:opacity-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${probingAll ? 'animate-spin' : ''}`} />
            <span>{probingAll ? 'Đang kiểm tra...' : 'Kiểm tra kết nối'}</span>
          </button>

          <button
            type="button"
            onClick={onOpenProviders}
            className="text-xs font-medium text-sky-300 hover:text-sky-200 underline cursor-pointer whitespace-nowrap"
          >
            Cấu hình API
          </button>
        </div>
      </div>

      {probeMessage && (
        <div className="text-xs text-sky-200 bg-slate-950/70 border border-slate-800 rounded-lg px-3 py-2">
          {probeMessage}
        </div>
      )}

      {/* 2-Column Split: Primary AI Providers (Left) | Core API Orchestrators (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-3 border-t border-slate-800/80">
        {/* Left: Primary AI Providers Connectivity */}
        <div className="lg:col-span-6 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Server className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              <h3 className="text-xs font-semibold text-slate-300">Trạng thái kết nối AI Providers chính</h3>
            </div>
            <span className="font-mono text-[11px] text-slate-400 tabular-nums">
              {providers.length} slot đã khai báo
            </span>
          </div>

          {!health ? (
            <div className="py-6 text-xs text-slate-400">Đang tải trạng thái kết nối provider...</div>
          ) : providers.length === 0 ? (
            <div className="py-6 text-xs text-slate-400 border border-dashed border-slate-800 rounded-lg text-center">
              Chưa có AI provider nào được cấu hình.
            </div>
          ) : (
            <div className="divide-y divide-slate-800/80">
              {providers.map((prov) => {
                const isTestable = prov.adapter === 'mock' || prov.has_key;
                const isTesting = probingId === prov.id;

                return (
                  <div
                    key={prov.id}
                    className="py-2.5 first:pt-1 last:pb-1 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      <ProviderIdentity
                        name={prov.name}
                        adapter={prov.adapter}
                        status={prov.status}
                        compact
                      />

                      <div className="mt-0.5 pl-4 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
                        {prov.last_error && (
                          <span className="text-rose-300 truncate max-w-[230px]" title={prov.last_error}>
                            {prov.last_error}
                          </span>
                        )}
                        {!prov.last_error && prov.last_checked_at && (
                          <>
                            <span className="text-slate-600" aria-hidden="true">·</span>
                            <span className="font-mono text-slate-400 tabular-nums">
                              Ping lúc {formatGmt7(prov.last_checked_at, false)}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <div className="text-right font-mono tabular-nums">
                        <div className={`text-xs font-semibold ${getLatencyTextClass(prov.last_latency_ms)}`}>
                          {formatMs(prov.last_latency_ms)}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {prov.call_count > 0
                            ? `avg ${formatMs(prov.avg_latency_ms)} · ${prov.success_rate}%`
                            : `${prov.models_count} model`}
                        </div>
                      </div>

                      <ProviderConnectionAction
                        canTest={isTestable}
                        testing={isTesting}
                        disabled={probingAll}
                        compact
                        onTest={() => void handleProbeOne(prov)}
                        onConfigure={onOpenProviders}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Core API Orchestrators Latency */}
        <div className="lg:col-span-6 space-y-2.5 lg:border-l lg:border-slate-800/80 lg:pl-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Activity className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              <h3 className="text-xs font-semibold text-slate-300">Độ trễ bộ điều phối API cốt lõi</h3>
            </div>

            <div className="inline-flex p-0.5 bg-slate-950 border border-slate-800 rounded-lg shrink-0">
              <button
                type="button"
                onClick={() => setOrchestratorScope('core')}
                className={`px-2 py-0.5 text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  orchestratorScope === 'core'
                    ? 'bg-slate-800 text-slate-50'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Điều phối chính
              </button>
              <button
                type="button"
                onClick={() => setOrchestratorScope('all')}
                className={`px-2 py-0.5 text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  orchestratorScope === 'all'
                    ? 'bg-slate-800 text-slate-50'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Tất cả bot ({orchestrators.length})
              </button>
            </div>
          </div>

          {!health ? (
            <div className="py-6 text-xs text-slate-400">Đang tải độ trễ bộ điều phối...</div>
          ) : (
            <div className="divide-y divide-slate-800/80">
              {/* Pinned Core Task Dispatcher Runtime Row */}
              {dispatcher && (
                <div className="py-2.5 first:pt-1 flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          dispatcher.running ? 'bg-emerald-400' : 'bg-rose-500'
                        }`}
                      />
                      <span className="text-xs font-semibold text-slate-100 truncate">
                        Core Dispatcher Loop
                      </span>
                      <span className="text-slate-600" aria-hidden="true">·</span>
                      <span className="text-[11px] text-sky-300 font-medium shrink-0">Runtime</span>
                    </div>
                    <div className="mt-0.5 pl-4 font-mono text-[11px] text-slate-400 tabular-nums">
                      {dispatcher.active_tasks}/{dispatcher.max_concurrent} luồng chạy · {dispatcher.queued_tasks} chờ · SQLite {formatMs(health.db_ping_ms)}
                    </div>
                  </div>

                  <div className="text-right font-mono tabular-nums shrink-0">
                    <div className="text-xs font-semibold text-emerald-300">
                      {formatMs(dispatcher.last_tick_ms)}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {dispatcher.running ? 'Chu kỳ 1s' : 'Đã dừng'}
                    </div>
                  </div>
                </div>
              )}

              {/* Orchestrator / Bot Rows */}
              {displayedOrchestrators.map((orch: OrchestratorHealthMetric) => {
                const refLatency = orch.avg_latency_ms ?? orch.last_latency_ms;
                const barWidthPct =
                  refLatency !== null && maxOrchestratorLatencyMs > 0
                    ? Math.min(100, Math.max(8, Math.round((refLatency / maxOrchestratorLatencyMs) * 100)))
                    : 0;

                return (
                  <div
                    key={orch.bot_id}
                    className="py-2.5 last:pb-1 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            orch.status === 'ok' ? 'bg-emerald-400' : 'bg-rose-500'
                          }`}
                        />
                        <span className="text-xs font-semibold text-slate-100 truncate">{orch.bot_name}</span>
                        <span className="text-slate-600" aria-hidden="true">·</span>
                        <span
                          className={`text-[11px] font-medium shrink-0 ${
                            orch.role === 'boss' ? 'text-sky-300' : 'text-slate-400'
                          }`}
                        >
                          {orch.role === 'boss' ? 'Main Agent' : 'Sub-agent'}
                        </span>
                      </div>

                      <div className="mt-0.5 pl-4 flex items-center gap-2 text-[11px] text-slate-400 min-w-0">
                        <span className="font-mono truncate">
                          {orch.provider_name} · {orch.model}
                        </span>
                        {orch.error_count > 0 && (
                          <span className="font-mono text-rose-300 shrink-0 tabular-nums">
                            · {orch.error_count} lỗi
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Visual latency bar + tabular readouts */}
                    <div className="flex items-center gap-3 shrink-0">
                      <div className="hidden sm:block w-20 h-1.5 bg-slate-800 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${getLatencyBarClass(refLatency)}`}
                          style={{ width: `${barWidthPct}%` }}
                        />
                      </div>

                      <div className="text-right font-mono tabular-nums min-w-[108px]">
                        <div className={`text-xs font-semibold ${getLatencyTextClass(orch.avg_latency_ms)}`}>
                          {orch.call_count > 0 ? `avg ${formatMs(orch.avg_latency_ms)}` : 'Chưa gọi API'}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {orch.call_count > 0
                            ? `p95 ${formatMs(orch.p95_latency_ms)} · ${orch.call_count}x`
                            : orch.status === 'ok'
                              ? 'Sẵn sàng'
                              : 'Đang tạm dừng'}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
