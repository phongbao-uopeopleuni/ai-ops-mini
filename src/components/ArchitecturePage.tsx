import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';
import { TBQC_COMMON_ERRORS, TBQC_PIPELINE_STEPS } from '../shared/rolePresets.ts';
import type { BotConfig, ProviderSlot, SummaryData, TaskRecord } from '../shared/types.ts';
import { formatUsd, getProviderStatusMeta } from '../utils/format.ts';
import { GalaxyBackdrop } from './GalaxyBackdrop.tsx';
import type { AppPage, DashboardSection } from './TopBar.tsx';

interface ArchitecturePageProps {
  summary: SummaryData | null;
  bots: BotConfig[];
  providers: ProviderSlot[];
  tasks: TaskRecord[];
  onNavigate: (page: AppPage, section?: DashboardSection) => void;
}

type FlowSectionTab = 'topology' | 'orchestration' | 'lifecycle';

interface EdgePath {
  id: string;
  d: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  stroke: string;
  glowColor: string;
  packetColor: string;
  dashed: boolean;
  active: boolean;
  dimmed: boolean;
  isLiveTraffic: boolean;
  durationSec: number;
}

export const ArchitecturePage: React.FC<ArchitecturePageProps> = ({
  summary,
  bots,
  providers,
  tasks,
  onNavigate,
}) => {
  const [sectionTab, setSectionTab] = useState<FlowSectionTab>('topology');
  const [galaxyMode, setGalaxyMode] = useState<boolean>(true);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [showEmptySlots, setShowEmptySlots] = useState<boolean>(false);
  const [selectedNode, setSelectedNode] = useState<{ kind: 'bot' | 'provider' | 'boss'; id: string } | null>(null);
  const [hoveredNode, setHoveredNode] = useState<{ kind: 'bot' | 'provider' | 'boss'; id: string } | null>(null);
  const [selectedStateNode, setSelectedStateNode] = useState<string>('running');

  const navigateAndExit = (page: AppPage, section?: DashboardSection) => {
    setIsFullscreen(false);
    onNavigate(page, section);
  };

  useEffect(() => {
    if (!isFullscreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setIsFullscreen(false);
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [isFullscreen]);

  useEffect(() => {
    if (sectionTab !== 'topology' && isFullscreen) {
      setIsFullscreen(false);
    }
  }, [sectionTab, isFullscreen]);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const dashRef = useRef<HTMLDivElement | null>(null);
  const bossRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const guardRef = useRef<HTMLDivElement | null>(null);
  const botRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const providerRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [edges, setEdges] = useState<EdgePath[]>([]);

  const bossBots = useMemo(() => {
    const list = bots.filter((b) => b.role === 'boss');
    return list.length > 0 ? list : bots.slice(0, 1);
  }, [bots]);
  const workers = useMemo(() => bots.filter((b) => b.role === 'worker'), [bots]);

  const pluggedProviders = useMemo(
    () => providers.filter((p) => p.status !== 'empty' && (p.has_key || p.adapter === 'mock')),
    [providers],
  );
  const emptyProviders = useMemo(
    () => providers.filter((p) => p.status === 'empty' || (!p.has_key && p.adapter !== 'mock')),
    [providers],
  );
  const referencedEmptyProviders = useMemo(
    () => emptyProviders.filter((p) => bots.some((b) => b.engine.provider_id === p.id)),
    [emptyProviders, bots],
  );
  const readyProvidersCount = useMemo(
    () => pluggedProviders.filter((p) => p.status === 'ok').length,
    [pluggedProviders],
  );

  const liveCounts = useMemo(() => {
    const map: Record<string, number> = {
      queued: 0,
      running: 0,
      waiting: 0,
      blocked: 0,
      done: 0,
      cancelled: 0,
    };
    for (const t of tasks) {
      map[t.status] = (map[t.status] ?? 0) + 1;
    }
    return map;
  }, [tasks]);

  const runningByBot = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of tasks) {
      if (t.status === 'running' || t.status === 'queued') {
        map.set(t.assigned_bot_id, (map.get(t.assigned_bot_id) ?? 0) + 1);
      }
    }
    return map;
  }, [tasks]);

  const runningByProvider = useMemo(() => {
    const map = new Map<string, number>();
    for (const b of bots) {
      const count = runningByBot.get(b.id) ?? 0;
      if (count > 0) {
        map.set(b.engine.provider_id, (map.get(b.engine.provider_id) ?? 0) + count);
      }
    }
    return map;
  }, [bots, runningByBot]);

  const focusNode = hoveredNode || selectedNode;

  // Compute exact SVG bezier curves between Dashboard -> Boss -> Guard -> Workers -> Provider Slots
  useEffect(() => {
    if (sectionTab !== 'topology') return;

    const computeEdges = () => {
      const container = containerRef.current;
      if (!container) return;
      const cRect = container.getBoundingClientRect();
      if (cRect.width < 768) {
        setEdges([]);
        return;
      }

      const nextEdges: EdgePath[] = [];

      const makeHorizontalCurve = (elA: HTMLElement | null | undefined, elB: HTMLElement | null | undefined) => {
        if (!elA || !elB) return null;
        const a = elA.getBoundingClientRect();
        const b = elB.getBoundingClientRect();
        const x1 = a.right - cRect.left;
        const y1 = a.top + a.height / 2 - cRect.top;
        const x2 = b.left - cRect.left;
        const y2 = b.top + b.height / 2 - cRect.top;
        const dx = Math.max(28, (x2 - x1) * 0.52);
        return {
          d: `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`,
          x1,
          y1,
          x2,
          y2,
        };
      };

      const makeVerticalCurve = (elA: HTMLElement | null | undefined, elB: HTMLElement | null | undefined) => {
        if (!elA || !elB) return null;
        const a = elA.getBoundingClientRect();
        const b = elB.getBoundingClientRect();
        const x1 = a.left + a.width / 2 - cRect.left;
        const y1 = a.bottom - cRect.top;
        const x2 = b.left + b.width / 2 - cRect.left;
        const y2 = b.top - cRect.top;
        const dy = Math.max(10, (y2 - y1) * 0.5);
        return {
          d: `M ${x1} ${y1} C ${x1} ${y1 + dy}, ${x2} ${y2 - dy}, ${x2} ${y2}`,
          x1,
          y1,
          x2,
          y2,
        };
      };

      const hasSystemTraffic = liveCounts.running + liveCounts.queued > 0;

      // Dashboard/SSE -> First Main Agent (vertical uplink inside Column 1)
      const primaryBoss = bossBots[0];
      const primaryBossEl = primaryBoss ? bossRefs.current[primaryBoss.id] : null;
      if (dashRef.current && primaryBossEl) {
        const geom = makeVerticalCurve(dashRef.current, primaryBossEl);
        if (geom) {
          const bossFocus = focusNode === null || focusNode.kind === 'boss';
          nextEdges.push({
            id: 'dash-boss',
            ...geom,
            stroke: '#38BDF8',
            glowColor: '#38BDF8',
            packetColor: '#E0F2FE',
            dashed: false,
            active: bossFocus,
            dimmed: focusNode !== null && !bossFocus,
            isLiveTraffic: hasSystemTraffic,
            durationSec: hasSystemTraffic ? 1.4 : 3.2,
          });
        }
      }

      // Each Main Agent (Boss) -> Guard
      for (const b of bossBots) {
        const bEl = bossRefs.current[b.id];
        if (!bEl || !guardRef.current) continue;
        const geom = makeHorizontalCurve(bEl, guardRef.current);
        if (geom) {
          const bossActive =
            focusNode === null ||
            (focusNode.kind === 'boss' && focusNode.id === b.id) ||
            (focusNode.kind === 'provider' && b.engine.provider_id === focusNode.id);
          const ok = b.status === 'ok';
          nextEdges.push({
            id: `boss-guard-${b.id}`,
            ...geom,
            stroke: ok ? '#38BDF8' : '#F43F5E',
            glowColor: ok ? '#38BDF8' : '#F43F5E',
            packetColor: ok ? '#BAE6FD' : '#FDA4AF',
            dashed: !ok,
            active: bossActive,
            dimmed: focusNode !== null && !bossActive,
            isLiveTraffic: ok && hasSystemTraffic,
            durationSec: hasSystemTraffic ? 1.3 : 3.0,
          });
        }
      }

      // Guard -> Each Worker
      for (const w of workers) {
        const wEl = botRefs.current[w.id];
        const geom = makeHorizontalCurve(guardRef.current, wEl);
        if (geom) {
          const isHighlighted =
            focusNode === null ||
            focusNode.kind === 'boss' ||
            (focusNode.kind === 'bot' && focusNode.id === w.id) ||
            (focusNode.kind === 'provider' && w.engine.provider_id === focusNode.id);
          const ok = w.status === 'ok';
          const botBusy = (runningByBot.get(w.id) ?? 0) > 0;
          nextEdges.push({
            id: `guard-${w.id}`,
            ...geom,
            stroke: ok ? '#60A5FA' : '#F43F5E',
            glowColor: ok ? '#3B82F6' : '#F43F5E',
            packetColor: ok ? '#DBEAFE' : '#FDA4AF',
            dashed: !ok,
            active: isHighlighted && focusNode !== null,
            dimmed: focusNode !== null && !isHighlighted,
            isLiveTraffic: ok && botBusy,
            durationSec: botBusy ? 1.15 : 3.4,
          });
        }
      }

      // Guard -> Boss Providers (Boss planning/review route)
      for (const b of bossBots) {
        if (!guardRef.current) continue;
        const pEl = providerRefs.current[b.engine.provider_id];
        const geom = makeHorizontalCurve(guardRef.current, pEl);
        if (geom) {
          const isHighlighted =
            focusNode === null ||
            (focusNode.kind === 'boss' && focusNode.id === b.id) ||
            (focusNode.kind === 'provider' && b.engine.provider_id === focusNode.id);
          const bossProv = providers.find((p) => p.id === b.engine.provider_id);
          const ok = b.status === 'ok' && bossProv?.status === 'ok';
          nextEdges.push({
            id: `guard-boss-prov-${b.id}`,
            ...geom,
            stroke: ok ? '#818CF8' : '#F43F5E',
            glowColor: '#818CF8',
            packetColor: '#E0E7FF',
            dashed: true,
            active: isHighlighted && focusNode !== null,
            dimmed: focusNode !== null && !isHighlighted,
            isLiveTraffic: ok && hasSystemTraffic,
            durationSec: hasSystemTraffic ? 1.8 : 4.2,
          });
        }
      }

      // Each Worker -> Its Provider Slot
      for (const w of workers) {
        const wEl = botRefs.current[w.id];
        const pEl = providerRefs.current[w.engine.provider_id];
        const geom = makeHorizontalCurve(wEl, pEl);
        if (geom) {
          const prov = providers.find((p) => p.id === w.engine.provider_id);
          const ok = w.status === 'ok' && prov?.status === 'ok';
          const botBusy = (runningByBot.get(w.id) ?? 0) > 0;
          const isHighlighted =
            focusNode === null ||
            (focusNode.kind === 'bot' && focusNode.id === w.id) ||
            (focusNode.kind === 'provider' && w.engine.provider_id === focusNode.id);
          nextEdges.push({
            id: `${w.id}-${w.engine.provider_id}`,
            ...geom,
            stroke: ok ? '#34D399' : '#F43F5E',
            glowColor: ok ? '#10B981' : '#F43F5E',
            packetColor: ok ? '#A7F3D0' : '#FDA4AF',
            dashed: !ok,
            active: isHighlighted && focusNode !== null,
            dimmed: focusNode !== null && !isHighlighted,
            isLiveTraffic: ok && botBusy,
            durationSec: botBusy ? 1.05 : 3.2,
          });
        }
      }

      setEdges(nextEdges);
    };

    computeEdges();
    const rafId = window.requestAnimationFrame(computeEdges);
    const settleTimer = window.setTimeout(computeEdges, 60);
    const ro = new ResizeObserver(computeEdges);
    if (containerRef.current) ro.observe(containerRef.current);
    window.addEventListener('resize', computeEdges);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(settleTimer);
      ro.disconnect();
      window.removeEventListener('resize', computeEdges);
    };
  }, [
    sectionTab,
    workers,
    providers,
    pluggedProviders,
    showEmptySlots,
    bossBots,
    focusNode,
    galaxyMode,
    isFullscreen,
    liveCounts,
    runningByBot,
  ]);

  const inspectedBot =
    selectedNode?.kind === 'bot' || selectedNode?.kind === 'boss'
      ? bots.find((b) => b.id === selectedNode.id)
      : null;
  const inspectedProvider =
    selectedNode?.kind === 'provider' ? providers.find((p) => p.id === selectedNode.id) : null;

  return (
    <div className="space-y-5">
      {/* Header & Section Switcher */}
      <div className="bg-[#0C1426] border border-slate-800 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-lg font-semibold text-slate-50">
            Sơ đồ kết nối & Luồng vận hành
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Toàn cảnh kiến trúc 4 lớp theo thời gian thực: từ yêu cầu gốc, Main Agent lập kế hoạch, lớp kiểm tra quyền & ngân sách, đội Sub-agent cho đến các API đã cắm.
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-300 tabular-nums">
            <span>
              API đã cắm:{' '}
              <span className="font-mono font-semibold text-slate-50">{pluggedProviders.length}</span>{' '}
              <span className="text-slate-400">({readyProvidersCount} sẵn sàng)</span>
            </span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span>
              Main Agent: <span className="font-mono font-semibold text-slate-50">{bossBots.length}</span>
            </span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span>
              Sub-agent: <span className="font-mono font-semibold text-slate-50">{workers.length}</span>
            </span>
            {emptyProviders.length > 0 && (
              <>
                <span aria-hidden="true" className="text-slate-600">·</span>
                <span className="text-slate-400">{emptyProviders.length} slot trống chưa cắm key</span>
              </>
            )}
            <span aria-hidden="true" className="text-slate-600">·</span>
            <button
              type="button"
              onClick={() => onNavigate('providers')}
              className="font-medium text-sky-300 hover:text-sky-200 underline cursor-pointer"
            >
              Quản lý / cắm thêm API
            </button>
          </div>
        </div>

        <div className="inline-flex p-1 bg-slate-950 border border-slate-800 rounded-lg self-start shrink-0 overflow-x-auto max-w-full">
          {[
            { id: 'topology' as const, label: '1. Sơ đồ kết nối thực tế' },
            { id: 'orchestration' as const, label: '2. Luồng điều phối TBQC (6 vai)' },
            { id: 'lifecycle' as const, label: '3. Vòng đời & Chặn 3 lớp' },
          ].map((tab) => {
            const active = sectionTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSectionTab(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-sky-500/20 text-sky-200 border border-sky-400/50'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* SECTION 1: LIVE CONNECTION TOPOLOGY */}
      {sectionTab === 'topology' && (
        <div className="space-y-4">
          <div
            className={`${
              isFullscreen
                ? 'fixed inset-0 z-50 overflow-y-auto'
                : 'relative rounded-xl overflow-hidden border'
            } transition-colors ${
              galaxyMode
                ? isFullscreen
                  ? 'bg-[#050917] text-slate-100'
                  : 'bg-[#050917] border-slate-800 text-slate-100'
                : isFullscreen
                  ? 'bg-[#0B1222] text-slate-100'
                  : 'bg-[#0B1222] border-slate-800 text-slate-100'
            }`}
          >
            {/* Dynamic Galaxy Starfield & Nebula Canvas */}
            {galaxyMode && <GalaxyBackdrop activeTraffic={liveCounts.running + liveCounts.queued} />}

            <div
              className={`relative z-10 ${
                isFullscreen
                  ? 'min-h-full max-w-[1680px] mx-auto p-6 sm:p-8 lg:p-10 flex flex-col justify-between gap-6'
                  : 'p-5 sm:p-6'
              }`}
            >
              <div>
                {isFullscreen && (
                  <div className="flex flex-wrap items-baseline justify-between gap-3 mb-4">
                    <div>
                      <h2 className="font-display text-lg sm:text-xl font-semibold text-white">
                        Sơ đồ kết nối & Luồng vận hành
                      </h2>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums text-slate-300">
                        <span>
                          API đã cắm:{' '}
                          <span className="font-mono font-semibold text-slate-50">{pluggedProviders.length}</span>{' '}
                          <span className="text-slate-400">
                            ({readyProvidersCount} sẵn sàng)
                          </span>
                        </span>
                        <span aria-hidden="true" className="text-slate-600">·</span>
                        <span>
                          Main Agent: <span className="font-mono font-semibold text-slate-50">{bossBots.length}</span>
                        </span>
                        <span aria-hidden="true" className="text-slate-600">·</span>
                        <span>
                          Sub-agent: <span className="font-mono font-semibold text-slate-50">{workers.length}</span>
                        </span>
                        <span aria-hidden="true" className="text-slate-600">·</span>
                        <span>
                          Đang chạy: <span className="font-mono font-semibold text-sky-300">{liveCounts.running}</span>
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                {/* Topology Legend & Mode Controls */}
                <div className="flex flex-wrap items-center justify-between gap-3 pb-4 mb-6 border-b border-slate-800/80">
                  <div className="text-xs flex flex-wrap items-center gap-x-5 gap-y-1.5 text-slate-300 tracking-[0.01em]">
                    <span className="inline-flex items-center gap-2">
                      <span
                        className={`w-5 h-0.5 inline-block bg-sky-400 ${
                          galaxyMode ? 'shadow-[0_0_8px_#38bdf8]' : ''
                        }`}
                      />
                      Tín hiệu điều phối (Boss)
                    </span>
                    <span className="inline-flex items-center gap-2">
                      <span
                        className={`w-5 h-0.5 inline-block bg-blue-400 ${
                          galaxyMode ? 'shadow-[0_0_8px_#60a5fa]' : ''
                        }`}
                      />
                      Luồng giao việc Worker
                    </span>
                    <span className="inline-flex items-center gap-2">
                      <span
                        className={`w-5 h-0.5 inline-block bg-emerald-400 ${
                          galaxyMode ? 'shadow-[0_0_8px_#34d399]' : ''
                        }`}
                      />
                      Kết nối Slot API (ok)
                    </span>
                    <span className="inline-flex items-center gap-2">
                      <span className="w-5 h-0.5 border-t-2 border-dashed border-rose-400 inline-block" />
                      Tạm dừng / Thiếu key
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                    {selectedNode && (
                      <button
                        type="button"
                        onClick={() => setSelectedNode(null)}
                        className="text-xs font-medium underline cursor-pointer whitespace-nowrap shrink-0 text-sky-300 hover:text-sky-200"
                      >
                        Bỏ chọn
                      </button>
                    )}

                    <div className="inline-flex p-0.5 rounded-lg border bg-slate-900/90 border-slate-700">
                      <button
                        type="button"
                        onClick={() => setGalaxyMode(true)}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                          galaxyMode
                            ? 'bg-sky-500/20 text-sky-200 border border-sky-400/40'
                            : 'text-slate-400 hover:text-slate-100'
                        }`}
                      >
                        Không gian Galaxy
                      </button>
                      <button
                        type="button"
                        onClick={() => setGalaxyMode(false)}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                          !galaxyMode
                            ? 'bg-slate-800 text-slate-100 border border-slate-600'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        Nền Slate tối
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => setIsFullscreen((v) => !v)}
                      aria-expanded={isFullscreen}
                      aria-label={isFullscreen ? 'Thu gọn sơ đồ toàn màn hình' : 'Mở rộng toàn màn hình'}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        isFullscreen
                          ? 'bg-sky-500/20 border-sky-400/60 text-sky-100 hover:bg-sky-500/30'
                          : 'bg-slate-900/90 border-slate-700 text-slate-200 hover:border-sky-400/70 hover:text-white'
                      }`}
                    >
                      {isFullscreen ? (
                        <>
                          <Minimize2 className="w-3.5 h-3.5 shrink-0" />
                          <span>Thu gọn (Esc)</span>
                        </>
                      ) : (
                        <>
                          <Maximize2 className="w-3.5 h-3.5 shrink-0" />
                          <span>Mở rộng toàn màn hình</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

              {/* 4-Column Live Topology Canvas with Fiber SVG Connectors & Traveling Data Packets */}
              <div ref={containerRef} className="relative">
                <svg
                  className="hidden md:block absolute inset-0 w-full h-full pointer-events-none z-0 overflow-visible"
                  aria-hidden="true"
                >
                  <defs>
                    <filter id="fiber-glow" x="-20%" y="-20%" width="140%" height="140%">
                      <feGaussianBlur stdDeviation="3.2" result="blur" />
                      <feMerge>
                        <feMergeNode in="blur" />
                        <feMergeNode in="SourceGraphic" />
                      </feMerge>
                    </filter>
                  </defs>

                  {edges.map((e) => {
                    const baseOpacity = e.dimmed ? 0.14 : e.active ? 0.98 : galaxyMode ? 0.68 : 0.65;
                    const showPackets = !e.dashed && !e.dimmed;
                    const packetCount = e.isLiveTraffic ? 2 : 1;

                    return (
                      <g key={e.id} opacity={baseOpacity}>
                        {/* Outer fiber glow halo in Galaxy mode */}
                        {galaxyMode && !e.dashed && (
                          <path
                            d={e.d}
                            fill="none"
                            stroke={e.glowColor}
                            strokeWidth={e.active || e.isLiveTraffic ? 5.5 : 3.5}
                            strokeOpacity={e.isLiveTraffic ? 0.28 : 0.14}
                            filter="url(#fiber-glow)"
                          />
                        )}

                        {/* Core transmission line */}
                        <path
                          d={e.d}
                          fill="none"
                          stroke={e.stroke}
                          strokeWidth={e.active || e.isLiveTraffic ? 2.2 : 1.4}
                          strokeDasharray={e.dashed ? '6 5' : undefined}
                          className={e.dashed && e.isLiveTraffic ? 'animate-dash-flow' : undefined}
                        />

                        {/* Animated flow overlay for live active links */}
                        {!e.dashed && (e.isLiveTraffic || e.active) && (
                          <path
                            d={e.d}
                            fill="none"
                            stroke={e.packetColor}
                            strokeWidth={1.3}
                            strokeDasharray="6 18"
                            strokeOpacity={e.isLiveTraffic ? 0.85 : 0.45}
                            className="animate-dash-flow"
                          />
                        )}

                        {/* Port terminal rings */}
                        <circle
                          cx={e.x1}
                          cy={e.y1}
                          r={2.8}
                          fill={galaxyMode ? '#091024' : '#0B1222'}
                          stroke={e.stroke}
                          strokeWidth={1.6}
                        />
                        <circle
                          cx={e.x2}
                          cy={e.y2}
                          r={3.2}
                          fill={e.dashed ? 'transparent' : e.stroke}
                          stroke={e.stroke}
                          strokeWidth={1.4}
                        />

                        {/* Traveling telemetry data packets */}
                        {showPackets &&
                          Array.from({ length: packetCount }).map((_, idx) => (
                            <g key={`${e.id}-pkt-${idx}`}>
                              <circle
                                r={e.isLiveTraffic ? 3.8 : 2.6}
                                fill={e.packetColor}
                                filter={galaxyMode ? 'url(#fiber-glow)' : undefined}
                              >
                                <animateMotion
                                  dur={`${e.durationSec}s`}
                                  begin={`${(idx * e.durationSec) / packetCount}s`}
                                  repeatCount="indefinite"
                                  path={e.d}
                                />
                              </circle>
                            </g>
                          ))}
                      </g>
                    );
                  })}
                </svg>

                <div
                  className={`relative z-10 grid grid-cols-1 md:grid-cols-12 items-start ${
                    isFullscreen ? 'gap-8 lg:gap-12' : 'gap-6'
                  }`}
                >
                  {/* Column 1: Dashboard & Boss */}
                  <div className="md:col-span-3 space-y-5">
                    <div
                      className={`text-xs font-semibold ${
                        galaxyMode ? 'text-sky-300/90 tracking-[0.01em]' : 'text-sky-300'
                      }`}
                    >
                      Lớp 1 · Giao diện & Boss
                    </div>

                    <div
                      ref={dashRef}
                      className={`border rounded-xl p-3.5 transition-colors ${
                        galaxyMode
                          ? 'bg-slate-950/75 backdrop-blur-md border-slate-700/80 text-slate-100'
                          : 'bg-[#0C1426] border-slate-800 text-slate-100'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-50">Bảng điều khiển & SSE</span>
                        <span className="font-mono text-[11px] text-sky-300">realtime</span>
                      </div>
                      <div className="mt-1.5 text-xs space-y-0.5 font-mono tabular-nums text-slate-300">
                        <div>Đang làm: {summary?.counts.doing ?? 0}</div>
                        <div>Chờ duyệt: {summary?.pending_approvals ?? 0}</div>
                        <div>Chi tuần: {formatUsd(summary?.weekly_cost_usd ?? 0, 4)}</div>
                      </div>
                    </div>

                    {bossBots.map((bossItem) => (
                      <button
                        key={bossItem.id}
                        ref={(el) => {
                          bossRefs.current[bossItem.id] = el;
                        }}
                        type="button"
                        onMouseEnter={() => setHoveredNode({ kind: 'boss', id: bossItem.id })}
                        onMouseLeave={() => setHoveredNode(null)}
                        onClick={() =>
                          setSelectedNode(
                            selectedNode?.id === bossItem.id ? null : { kind: 'boss', id: bossItem.id },
                          )
                        }
                        className={`w-full text-left border rounded-xl p-3.5 transition-all cursor-pointer ${
                          galaxyMode
                            ? selectedNode?.id === bossItem.id || hoveredNode?.id === bossItem.id
                              ? 'bg-slate-900/95 backdrop-blur-md border-sky-400 ring-1 ring-sky-400/60 shadow-[0_0_24px_rgba(56,189,248,0.2)]'
                              : 'bg-slate-950/80 backdrop-blur-md border-slate-700/80 hover:border-sky-400/70'
                            : selectedNode?.id === bossItem.id || hoveredNode?.id === bossItem.id
                              ? 'bg-slate-900 border-sky-400 ring-1 ring-sky-400/50'
                              : 'bg-[#0C1426] border-slate-800 hover:border-sky-400/60'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-2 text-sm font-semibold text-white">
                            <span
                              className={`w-2 h-2 rounded-full ${
                                bossItem.status === 'ok' ? 'bg-emerald-400' : 'bg-rose-500'
                              }`}
                            />
                            {bossItem.name}
                          </span>
                          <span className="font-mono text-[11px] text-sky-300">@{bossItem.id}</span>
                        </div>
                        <div className="mt-1 font-mono text-xs truncate text-slate-300">
                          {bossItem.engine.provider_id} / {bossItem.engine.model}
                        </div>
                        <div className="mt-1 text-[11px] text-slate-400">
                          Main Agent · Lập kế hoạch TBQC · Chia ≤ 6 việc · Nghiệm thu
                        </div>
                      </button>
                    ))}
                  </div>

                  {/* Column 2: Dispatcher & Permission/Budget Guard */}
                  <div className="md:col-span-3 space-y-5">
                    <div
                      className={`text-xs font-semibold ${
                        galaxyMode ? 'text-indigo-300/90 tracking-[0.01em]' : 'text-indigo-300'
                      }`}
                    >
                      Lớp 2 · Điều phối & Kiểm soát
                    </div>

                    <div
                      ref={guardRef}
                      className={`border rounded-xl p-4 space-y-3 transition-colors ${
                        galaxyMode
                          ? 'bg-slate-950/80 backdrop-blur-md border-indigo-400/40 shadow-[0_0_28px_rgba(99,102,241,0.14)] text-slate-100'
                          : 'bg-[#0C1426] border-indigo-500/40 text-slate-100'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-50">Dispatcher nền (SQLite)</span>
                          {liveCounts.running > 0 && (
                            <span className="font-mono text-[11px] tabular-nums text-sky-300">
                              {liveCounts.running} đang chạy
                            </span>
                          )}
                        </div>
                        <div className="text-xs mt-0.5 text-slate-400">
                          Quét mỗi 1s · Tối đa 3 việc song song · Tối đa 3 lần thử
                        </div>
                      </div>

                      <div className="pt-2.5 border-t border-slate-800">
                        <div className="text-xs font-semibold text-slate-100">Lớp Guard (Bắt buộc)</div>
                        <ul className="mt-1.5 space-y-1 text-xs text-slate-300">
                          <li>· Phân quyền: allow / ask / deny</li>
                          <li>· Ngân sách: Yêu cầu · Slot · Lần gọi</li>
                          <li>· Sandbox: Chỉ đọc/ghi trong workspace/</li>
                        </ul>
                      </div>

                      <div className="pt-2.5 border-t border-slate-800 flex items-center justify-between text-xs">
                        <span className="text-slate-400">Hộp Phê duyệt</span>
                        <button
                          type="button"
                          onClick={() => navigateAndExit('dashboard', 'approvals')}
                          className="font-mono font-semibold underline cursor-pointer tabular-nums text-amber-300 hover:text-amber-200"
                        >
                          {summary?.pending_approvals ?? 0} đang chờ
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Column 3: Worker Bots */}
                  <div className="md:col-span-3 space-y-2.5">
                    <div
                      className={`text-xs font-semibold ${
                        galaxyMode ? 'text-blue-300/90 tracking-[0.01em]' : 'text-blue-300'
                      }`}
                    >
                      Lớp 3 · Đội Bot phụ ({workers.length})
                    </div>
                    {workers.map((w) => {
                      const isSelected = selectedNode?.id === w.id;
                      const isHovered = hoveredNode?.id === w.id;
                      const isConnectedToSelectedProv =
                        focusNode?.kind === 'provider' && w.engine.provider_id === focusNode.id;
                      const activeTaskCount = runningByBot.get(w.id) ?? 0;

                      return (
                        <button
                          key={w.id}
                          ref={(el) => {
                            botRefs.current[w.id] = el;
                          }}
                          type="button"
                          onMouseEnter={() => setHoveredNode({ kind: 'bot', id: w.id })}
                          onMouseLeave={() => setHoveredNode(null)}
                          onClick={() =>
                            setSelectedNode(isSelected ? null : { kind: 'bot', id: w.id })
                          }
                          className={`w-full text-left border rounded-xl p-3 transition-all cursor-pointer ${
                            galaxyMode
                              ? isSelected || isHovered || isConnectedToSelectedProv
                                ? 'bg-slate-900/95 backdrop-blur-md border-blue-400 ring-1 ring-blue-400/60 shadow-[0_0_20px_rgba(96,165,250,0.22)]'
                                : activeTaskCount > 0
                                  ? 'bg-slate-950/85 backdrop-blur-md border-blue-500/60'
                                  : 'bg-slate-950/80 backdrop-blur-md border-slate-700/80 hover:border-blue-400/70'
                              : isSelected || isHovered || isConnectedToSelectedProv
                                ? 'bg-slate-900 border-blue-400 ring-1 ring-blue-400/50'
                                : activeTaskCount > 0
                                  ? 'bg-[#0C1426] border-blue-500/60'
                                  : 'bg-[#0C1426] border-slate-800 hover:border-blue-400/60'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-2 text-sm font-semibold truncate text-white">
                              <span
                                className={`w-2 h-2 rounded-full shrink-0 ${
                                  w.status === 'ok' ? 'bg-emerald-400' : 'bg-rose-500'
                                }`}
                              />
                              {w.name}
                            </span>
                            <span className="font-mono text-[11px] shrink-0 text-blue-300">@{w.id}</span>
                          </div>
                          <div className="mt-1 font-mono text-xs truncate flex items-center justify-between gap-2 text-slate-300">
                            <span className="truncate">{w.engine.model}</span>
                            {activeTaskCount > 0 && (
                              <span className="shrink-0 tabular-nums text-sky-300">
                                {activeTaskCount} đang xử lý
                              </span>
                            )}
                          </div>
                          <div className="mt-1 text-[11px] truncate text-slate-400">
                            Skills: {w.skills.join(', ') || '—'}
                          </div>
                          {w.project_path && (
                            <div
                              className="mt-0.5 font-mono text-[11px] truncate text-sky-300/85"
                              title={`Dự án trên máy: ${w.project_path}`}
                            >
                              Dự án: {w.project_path}
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {/* Column 4: Plugged-in Provider Slots */}
                  <div className="md:col-span-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div
                        className={`text-xs font-semibold tabular-nums ${
                          galaxyMode ? 'text-emerald-300/90 tracking-[0.01em]' : 'text-emerald-300'
                        }`}
                      >
                        Lớp 4 · API đã cắm ({pluggedProviders.length})
                      </div>
                      <button
                        type="button"
                        onClick={() => navigateAndExit('providers')}
                        className="text-[11px] font-medium underline cursor-pointer shrink-0 text-emerald-300 hover:text-emerald-200"
                      >
                        + Cắm API
                      </button>
                    </div>

                    {pluggedProviders.length === 0 ? (
                      <div className="border border-dashed rounded-xl p-4 text-xs space-y-2 bg-slate-950/60 border-slate-700 text-slate-300">
                        <div>Chưa có API nào được cắm key.</div>
                        <button
                          type="button"
                          onClick={() => navigateAndExit('providers')}
                          className="px-3 py-1.5 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg cursor-pointer"
                        >
                          Mở Kết nối API
                        </button>
                      </div>
                    ) : (
                      pluggedProviders.map((p) => {
                        const meta = getProviderStatusMeta(p.status);
                        const isSelected = selectedNode?.id === p.id;
                        const isHovered = hoveredNode?.id === p.id;
                        const isConnectedToSelectedBot =
                          (focusNode?.kind === 'bot' || focusNode?.kind === 'boss') &&
                          bots.find((b) => b.id === focusNode.id)?.engine.provider_id === p.id;
                        const pct =
                          p.monthly_budget_usd > 0
                            ? Math.min(100, (p.monthly_spent_usd / p.monthly_budget_usd) * 100)
                            : 0;
                        const activeTraffic = runningByProvider.get(p.id) ?? 0;
                        const attachedCount = bots.filter((b) => b.engine.provider_id === p.id).length;

                        return (
                          <button
                            key={p.id}
                            ref={(el) => {
                              providerRefs.current[p.id] = el;
                            }}
                            type="button"
                            onMouseEnter={() => setHoveredNode({ kind: 'provider', id: p.id })}
                            onMouseLeave={() => setHoveredNode(null)}
                            onClick={() =>
                              setSelectedNode(isSelected ? null : { kind: 'provider', id: p.id })
                            }
                            className={`w-full text-left border rounded-xl p-3 transition-all cursor-pointer ${
                              galaxyMode
                                ? isSelected || isHovered || isConnectedToSelectedBot
                                  ? 'bg-slate-900/95 backdrop-blur-md border-emerald-400 ring-1 ring-emerald-400/60 shadow-[0_0_22px_rgba(16,185,129,0.22)]'
                                  : 'bg-slate-950/80 backdrop-blur-md border-slate-700/80 hover:border-emerald-400/70'
                                : isSelected || isHovered || isConnectedToSelectedBot
                                  ? 'bg-slate-900 border-emerald-400 ring-1 ring-emerald-400/50'
                                  : 'bg-[#0C1426] border-slate-800 hover:border-emerald-400/60'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-2 text-sm font-semibold truncate text-white">
                                <span className={`w-2 h-2 rounded-full shrink-0 ${meta.dotClass}`} />
                                {p.name}
                              </span>
                              <span className="font-mono text-[11px] shrink-0 text-slate-400">{p.adapter}</span>
                            </div>
                            <div className="mt-0.5 flex items-center justify-between gap-2">
                              <span
                                className={`text-[11px] font-medium ${
                                  p.status === 'ok'
                                    ? 'text-emerald-300'
                                    : p.status === 'untested'
                                      ? 'text-amber-300'
                                      : p.status === 'paused' || p.status === 'error'
                                        ? 'text-rose-300'
                                        : 'text-slate-400'
                                }`}
                              >
                                {p.status === 'untested' ? 'Đã cắm key · Chưa kiểm tra' : meta.label}
                              </span>
                              <span className="font-mono text-[11px] tabular-nums shrink-0 text-slate-300">
                                {attachedCount} Agent
                                {activeTraffic > 0 ? ` · ${activeTraffic} luồng` : ''}
                              </span>
                            </div>
                            <div className="mt-1.5 font-mono text-[11px] tabular-nums flex items-center justify-between text-slate-300">
                              <span>
                                {formatUsd(p.monthly_spent_usd)} / ${p.monthly_budget_usd.toFixed(2)}
                              </span>
                              <span>{pct.toFixed(1)}%</span>
                            </div>
                          </button>
                        );
                      })
                    )}

                    {/* Referenced or toggled empty slots (kept separate from plugged count) */}
                    {emptyProviders.length > 0 && (
                      <div className="pt-1 space-y-2">
                        {(showEmptySlots ? emptyProviders : referencedEmptyProviders).map((p) => {
                          const isSelected = selectedNode?.id === p.id;
                          const isHovered = hoveredNode?.id === p.id;
                          return (
                            <button
                              key={p.id}
                              ref={(el) => {
                                providerRefs.current[p.id] = el;
                              }}
                              type="button"
                              onMouseEnter={() => setHoveredNode({ kind: 'provider', id: p.id })}
                              onMouseLeave={() => setHoveredNode(null)}
                              onClick={() =>
                                setSelectedNode(isSelected ? null : { kind: 'provider', id: p.id })
                              }
                              className={`w-full text-left border border-dashed rounded-xl p-2.5 transition-all cursor-pointer ${
                                isSelected || isHovered
                                  ? 'bg-slate-900/90 border-amber-400 text-slate-100'
                                  : 'bg-slate-950/50 border-slate-700 text-slate-400 hover:border-slate-500'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2 text-xs">
                                <span className="font-medium truncate">{p.name}</span>
                                <span className="font-mono text-[10px] shrink-0">chưa cắm key</span>
                              </div>
                            </button>
                          );
                        })}

                        <button
                          type="button"
                          onClick={() => setShowEmptySlots((v) => !v)}
                          className="text-[11px] underline cursor-pointer text-slate-400 hover:text-slate-200"
                        >
                          {showEmptySlots
                            ? 'Ẩn các slot trống chưa cắm key'
                            : `Hiện ${emptyProviders.length} slot trống chưa cắm key`}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>

              {isFullscreen && (inspectedBot || inspectedProvider) && (
                <div className="border rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-slate-950/90 border-slate-700/90 text-slate-100">
                  {inspectedBot && (
                    <div className="space-y-1 min-w-0">
                      <div className="text-xs font-semibold text-slate-400">
                        Chi tiết kết nối Bot ({inspectedBot.role} · @{inspectedBot.id})
                      </div>
                      <div className="text-sm font-semibold text-white">
                        {inspectedBot.name} → Slot <span className="font-mono">{inspectedBot.engine.provider_id}</span> · Model{' '}
                        <span className="font-mono">{inspectedBot.engine.model}</span>
                      </div>
                      {inspectedBot.project_path && (
                        <div className="text-xs font-mono break-all text-sky-300">
                          Dự án trên máy: {inspectedBot.project_path}
                        </div>
                      )}
                      <div className="text-xs font-mono text-slate-300">
                        Quyền đáng chú ý:{' '}
                        {Object.entries(inspectedBot.permissions)
                          .map(([k, v]) => `${k}=${v}`)
                          .join(' · ')}
                      </div>
                    </div>
                  )}

                  {inspectedProvider && (
                    <div className="space-y-1 min-w-0">
                      <div className="text-xs font-semibold text-slate-400">
                        Chi tiết kết nối Slot API
                      </div>
                      <div className="text-sm font-semibold text-white">
                        {inspectedProvider.name} ({inspectedProvider.adapter}) · Key:{' '}
                        <span className="font-mono">
                          {inspectedProvider.adapter === 'mock'
                            ? 'Mock nội bộ'
                            : inspectedProvider.api_key_masked || 'Chưa cắm key'}
                        </span>
                      </div>
                      <div className="text-xs text-slate-300">
                        Bot đang trỏ tới slot này:{' '}
                        {bots
                          .filter((b) => b.engine.provider_id === inspectedProvider.id)
                          .map((b) => `${b.name} (@${b.id})`)
                          .join(', ') || 'Chưa có bot nào'}
                      </div>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() =>
                      inspectedBot ? navigateAndExit('dashboard', 'bots') : navigateAndExit('providers')
                    }
                    className="px-4 py-2 text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-center bg-sky-400 hover:bg-sky-300 text-slate-950 transition-colors"
                  >
                    {inspectedBot ? 'Mở cấu hình Bot' : 'Mở cấu hình Slot API'}
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Selected Node Inspector (embedded view) */}
          {!isFullscreen && (inspectedBot || inspectedProvider) && (
            <div className="bg-[#0C1426] border border-slate-800 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              {inspectedBot && (
                <div className="space-y-1 min-w-0">
                  <div className="text-xs font-semibold text-slate-400">
                    Chi tiết kết nối Bot ({inspectedBot.role} · @{inspectedBot.id})
                  </div>
                  <div className="text-sm font-semibold text-slate-50">
                    {inspectedBot.name} → Slot <span className="font-mono">{inspectedBot.engine.provider_id}</span> · Model{' '}
                    <span className="font-mono">{inspectedBot.engine.model}</span>
                  </div>
                  {inspectedBot.project_path && (
                    <div className="text-xs font-mono text-sky-300 break-all">
                      Dự án trên máy: {inspectedBot.project_path}
                    </div>
                  )}
                  <div className="text-xs text-slate-300 font-mono">
                    Quyền đáng chú ý:{' '}
                    {Object.entries(inspectedBot.permissions)
                      .map(([k, v]) => `${k}=${v}`)
                      .join(' · ')}
                  </div>
                </div>
              )}

              {inspectedProvider && (
                <div className="space-y-1 min-w-0">
                  <div className="text-xs font-semibold text-slate-400">Chi tiết kết nối Slot API</div>
                  <div className="text-sm font-semibold text-slate-50">
                    {inspectedProvider.name} ({inspectedProvider.adapter}) · Key:{' '}
                    <span className="font-mono">
                      {inspectedProvider.adapter === 'mock'
                        ? 'Mock nội bộ'
                        : inspectedProvider.api_key_masked || 'Chưa cắm key'}
                    </span>
                  </div>
                  <div className="text-xs text-slate-300">
                    Bot đang trỏ tới slot này:{' '}
                    {bots
                      .filter((b) => b.engine.provider_id === inspectedProvider.id)
                      .map((b) => `${b.name} (@${b.id})`)
                      .join(', ') || 'Chưa có bot nào'}
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={() =>
                  inspectedBot ? onNavigate('dashboard', 'bots') : onNavigate('providers')
                }
                className="px-4 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-center transition-colors"
              >
                {inspectedBot ? 'Mở cấu hình Bot' : 'Mở cấu hình Slot API'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* SECTION 2: TBQC 6-ROLE ORCHESTRATION FLOW */}
      {sectionTab === 'orchestration' && (
        <div className="bg-[#0C1426] border border-slate-800 rounded-xl p-5 sm:p-6 space-y-6">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-50">
              Luồng điều phối TBQC (6 vai trò · 2 cổng duyệt Chủ hệ thống)
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              Chủ hệ thống → @lap-ke-hoach → @ra-soat (plan) → Chủ hệ thống duyệt phạm vi → @thuc-thi → @ra-soat (diff) → @kiem-thu → Chủ hệ thống duyệt merge/deploy → @trien-khai → @giam-sat.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {TBQC_PIPELINE_STEPS.map((item) => (
              <div key={item.step} className="bg-slate-950/60 border border-slate-800 rounded-lg p-4 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs font-mono text-sky-300">
                    <span>Bước {item.step}</span>
                    <span className="truncate text-slate-400">{item.actor}</span>
                  </div>
                  <h3 className="mt-2 text-sm font-semibold text-slate-50">{item.title}</h3>
                  <p className="mt-1.5 text-xs text-slate-300 leading-relaxed">{item.detail}</p>
                </div>

                {item.gate && (
                  <div className="mt-4 pt-3 border-t border-amber-500/40 text-xs text-amber-300">
                    <span className="font-semibold">Quy tắc cổng:</span> {item.gate}
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Contract JSON Payloads */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 pt-4 border-t border-slate-800">
            <div>
              <div className="text-xs font-semibold text-slate-200 mb-2">Kế hoạch @lap-ke-hoach trả về (JSON)</div>
              <pre className="text-[11px] font-mono bg-slate-950 border border-slate-800 rounded-lg p-3 overflow-x-auto text-slate-200">
{`{
  "goal": "...",
  "subtasks": [{
    "key": "t1",
    "bot": "thuc-thi",
    "acceptance": ["1-5 tiêu chí kiểm được"],
    "depends_on": [],
    "max_cost_usd": 0.02
  }],
  "estimated_cost_usd": 0.08
}`}
              </pre>
            </div>
            <div>
              <div className="text-xs font-semibold text-slate-200 mb-2">Kết quả Sub-agent trả về (JSON)</div>
              <pre className="text-[11px] font-mono bg-slate-950 border border-slate-800 rounded-lg p-3 overflow-x-auto text-slate-200">
{`{
  "status": "done | need_input | failed",
  "output": "...",
  "self_check": [
    {"criterion": "...", "met": true}
  ],
  "notes_for_boss": "",
  "memory_suggestion": null
}`}
              </pre>
            </div>
            <div>
              <div className="text-xs font-semibold text-slate-200 mb-2">Nghiệm thu của @lap-ke-hoach (JSON)</div>
              <pre className="text-[11px] font-mono bg-slate-950 border border-slate-800 rounded-lg p-3 overflow-x-auto text-slate-200">
{`{
  "task_key": "t2",
  "verdict": "accept | revise",
  "feedback": "Diff thiếu test bất biến cho endpoint mới (C4)."
}`}
              </pre>
            </div>
          </div>

          {/* 8 Common Errors C1-C8 */}
          <div className="pt-4 border-t border-slate-800 space-y-2.5">
            <div className="text-xs font-semibold text-slate-200">
              8 lỗi lặp lại cần chặn trong mọi vòng phối hợp (C1–C8)
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              {TBQC_COMMON_ERRORS.map((err) => (
                <div key={err.code} className="bg-slate-950/60 border border-slate-800 rounded-lg p-3 space-y-1">
                  <div className="font-semibold text-slate-100">
                    <span className="font-mono text-rose-400 mr-1.5">{err.code}</span>
                    {err.title}
                  </div>
                  <div className="text-slate-300 leading-relaxed">{err.prevention}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* SECTION 3: TASK LIFECYCLE & 3-LAYER GUARDRAILS */}
      {sectionTab === 'lifecycle' && (
        <div className="space-y-4">
          {/* 5 states -> 4 color groups */}
          <div className="bg-[#0C1426] border border-slate-800 rounded-xl p-5 sm:p-6 space-y-5">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-50">
                Vòng đời nhiệm vụ (5 trạng thái → 4 nhóm màu trên Dashboard)
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                Bấm vào từng trạng thái bên dưới để xem điều kiện chuyển trạng thái và số lượng việc thực tế hiện tại.
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              {[
                {
                  id: 'queued',
                  label: 'queued',
                  group: 'Đang làm',
                  dot: 'bg-sky-400',
                  desc: 'Việc mới tạo, việc đang chờ phụ thuộc depends_on hoàn tất, hoặc việc Kẹt được Phong bấm Chạy lại.',
                },
                {
                  id: 'running',
                  label: 'running',
                  group: 'Đang làm',
                  dot: 'bg-sky-400',
                  desc: 'Dispatcher đang thực thi (tối đa 3 việc song song). Nếu quá 10 phút không có sự kiện mới → chuyển sang blocked.',
                },
                {
                  id: 'waiting',
                  label: 'waiting',
                  group: 'Chờ phản hồi',
                  dot: 'bg-amber-400',
                  desc: 'Đang chờ Phong duyệt hành động mức ask, vượt ngân sách kế hoạch, hoặc need_input. Hết hạn sau 24 giờ → blocked.',
                },
                {
                  id: 'blocked',
                  label: 'blocked',
                  group: 'Kẹt',
                  dot: 'bg-rose-500',
                  desc: 'Lỗi 3 lần liên tiếp, quá 10 phút không phản hồi, từ chối phê duyệt, hết hạn 24h, hoặc slot chạm 100% ngân sách. Chỉ quay lại queued khi bấm Chạy lại.',
                },
                {
                  id: 'done',
                  label: 'done',
                  group: 'Hoàn thành',
                  dot: 'bg-emerald-400',
                  desc: 'Worker hoàn thành và được Boss nghiệm thu đạt đủ tiêu chí, hoặc Boss đã trả báo cáo tổng hợp cuối cùng.',
                },
                {
                  id: 'cancelled',
                  label: 'cancelled',
                  group: 'Ẩn (chỉ hiện khi lọc)',
                  dot: 'bg-slate-500',
                  desc: 'Hủy được ở mọi trạng thái chưa done. Hủy việc gốc sẽ tự động hủy toàn bộ việc con chưa hoàn thành.',
                },
              ].map((st) => {
                const active = selectedStateNode === st.id;
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setSelectedStateNode(st.id)}
                    className={`text-left border rounded-lg p-3 transition-colors cursor-pointer ${
                      active
                        ? 'border-sky-400 bg-sky-500/15 ring-1 ring-sky-400/40'
                        : 'border-slate-800 bg-slate-950/60 hover:bg-slate-900/80 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-slate-100">
                        <span className={`w-2 h-2 rounded-full ${st.dot}`} />
                        {st.label}
                      </span>
                      <span className="font-mono text-sm font-semibold text-slate-50 tabular-nums">
                        {liveCounts[st.id] ?? 0}
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] text-slate-400">{st.group}</div>
                  </button>
                );
              })}
            </div>

            {(() => {
              const info: Record<string, string> = {
                queued:
                  'Trạng thái queued (nhóm Đang làm): Việc mới gửi, việc con đang chờ depends_on hoàn thành, hoặc việc blocked vừa được Phong bấm Chạy lại (attempts reset về 0).',
                running:
                  'Trạng thái running (nhóm Đang làm): Tối đa 3 việc chạy song song. Nếu không phát sinh sự kiện nào trong 10 phút → tự động chuyển sang blocked.',
                waiting:
                  'Trạng thái waiting (nhóm Chờ phản hồi): Tạo bản ghi trong hộp Phê duyệt. Nếu Phong bấm Duyệt / Sửa rồi duyệt (hiệu lực đúng 1 lần) → quay lại queued. Nếu Từ chối hoặc quá 24 giờ → blocked.',
                blocked:
                  'Trạng thái blocked (nhóm Kẹt): Xảy ra khi worker thất bại 3 lần (attempts = 3), Boss lập JSON sai quá 2 lần, timeout 10 phút, hết hạn duyệt 24h, hoặc slot hết 100% ngân sách tháng. Cần Phong kiểm tra và bấm Chạy lại.',
                done:
                  'Trạng thái done (nhóm Hoàn thành): Trạng thái kết thúc thành công; không thể hủy sau khi đã done.',
                cancelled:
                  'Trạng thái cancelled (không tính vào 4 nhóm trên thanh trạng thái): Có thể hủy ở mọi trạng thái chưa done; hủy việc gốc kéo theo hủy toàn bộ việc con chưa done.',
              };
              return (
                <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-3.5 text-xs text-slate-200 leading-relaxed">
                  {info[selectedStateNode]}
                </div>
              );
            })()}
          </div>

          {/* 3-Layer Budget & Security Matrix */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-[#0C1426] border border-slate-800 rounded-xl p-5 space-y-3">
              <h3 className="font-display text-sm font-semibold text-slate-50">
                Ba lớp chặn chi phí & ngân sách
              </h3>
              <div className="divide-y divide-slate-800/80 text-xs">
                <div className="py-2.5">
                  <div className="font-semibold text-slate-100">Lớp 1 · Theo yêu cầu (mặc định $0.50)</div>
                  <div className="text-slate-300 mt-0.5">
                    Kế hoạch Boss ước tính vượt ngân sách còn lại của yêu cầu → tạo yêu cầu duyệt trước khi sinh việc con.
                  </div>
                </div>
                <div className="py-2.5">
                  <div className="font-semibold text-slate-100">Lớp 2 · Theo slot API hàng tháng</div>
                  <div className="text-slate-300 mt-0.5">
                    Chạm 80% phát cảnh báo trên Nhật ký & vòng ngân sách; chạm 100% chuyển slot sang paused và đưa các việc chờ slot đó sang Kẹt.
                  </div>
                </div>
                <div className="py-2.5">
                  <div className="font-semibold text-slate-100">Lớp 3 · Ước tính trước mỗi lần gọi model</div>
                  <div className="text-slate-300 mt-0.5">
                    Trước khi gọi adapter, tính chi phí tối đa từ input hiện tại + max_tokens. Nếu vượt phần ngân sách còn lại của việc thì chặn gọi.
                  </div>
                </div>
              </div>
            </div>

            <div className="bg-[#0C1426] border border-slate-800 rounded-xl p-5 space-y-3">
              <h3 className="font-display text-sm font-semibold text-slate-50">
                Bảng phân quyền mặc định & Bảo mật
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400">
                      <th className="py-2 pr-3">Hành động</th>
                      <th className="py-2 px-3 font-mono">Boss</th>
                      <th className="py-2 pl-3 font-mono">Worker</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80 font-mono">
                    {[
                      ['create_subtask', 'allow', 'deny'],
                      ['call_model', 'allow', 'allow'],
                      ['read_file (workspace/)', 'allow', 'allow'],
                      ['write_draft (workspace/drafts/)', 'allow', 'allow'],
                      ['web_fetch', 'ask', 'ask'],
                      ['overwrite_file', 'ask', 'deny'],
                      ['exceed_task_budget', 'ask', 'deny'],
                      ['send_message ra ngoài', 'deny', 'deny'],
                    ].map(([act, b, w]) => (
                      <tr key={act}>
                        <td className="py-1.5 pr-3 font-sans text-slate-200">{act}</td>
                        <td className="py-1.5 px-3 text-slate-300">{b}</td>
                        <td className="py-1.5 pl-3 text-slate-300">{w}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="text-[11px] text-slate-400 pt-1">
                API key mã hóa AES-256-GCM (chỉ hiện 4 ký tự cuối); đường dẫn ngoài <span className="font-mono text-slate-300">workspace/</span> bị từ chối.
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
