import React, { useState } from 'react';
import { ChevronDown, ChevronUp, Keyboard, Map as MapIcon, SlidersHorizontal } from 'lucide-react';
import type { DashboardSection } from './TopBar.tsx';

interface DashboardMiniMapProps {
  activeSection: DashboardSection;
  scrollProgress: number;
  pendingApprovals: number;
  botsCount: number;
  budgetAlertCount: number;
  warnPercent: number;
  onJumpSection: (section: DashboardSection) => void;
  onOpenBudgetSettings: () => void;
  onOpenShortcuts: () => void;
}

interface MiniMapItem {
  id: DashboardSection;
  code: string;
  label: string;
  shortcut: string;
  blocks: number[];
}

const MINI_MAP_ITEMS: MiniMapItem[] = [
  { id: 'top', code: '01', label: 'Overview', shortcut: '1', blocks: [34, 22, 22, 22] },
  { id: 'new-request', code: '02', label: 'Giao việc', shortcut: '2', blocks: [42, 58] },
  { id: 'architecture', code: '03', label: 'Architecture', shortcut: '3', blocks: [100] },
  { id: 'approvals', code: '04', label: 'Approvals', shortcut: '4', blocks: [72, 28] },
  { id: 'bots', code: '05', label: 'Bots', shortcut: '5', blocks: [33, 33, 34] },
];

export const DashboardMiniMap: React.FC<DashboardMiniMapProps> = ({
  activeSection,
  scrollProgress,
  pendingApprovals,
  botsCount,
  budgetAlertCount,
  warnPercent,
  onJumpSection,
  onOpenBudgetSettings,
  onOpenShortcuts,
}) => {
  const [collapsed, setCollapsed] = useState(() => window.matchMedia('(max-width: 639px)').matches);

  const activeItem = MINI_MAP_ITEMS.find((item) => item.id === activeSection) ?? MINI_MAP_ITEMS[0];

  if (collapsed) {
    return (
      <div className="fixed bottom-5 right-5 z-40 flex items-center gap-1.5">
        <button
          type="button"
          onClick={onOpenShortcuts}
          title="Phím tắt điều hướng (?)"
          className="h-9 px-2.5 bg-[#0C1426]/95 backdrop-blur-md border border-slate-700 hover:border-sky-400/70 rounded-xl shadow-xl text-xs font-medium text-slate-200 flex items-center gap-1.5 cursor-pointer"
        >
          <Keyboard className="w-3.5 h-3.5 text-slate-400" />
          <kbd className="font-mono text-[11px] px-1 py-0.5 bg-slate-900 border border-slate-700 rounded text-slate-200">?</kbd>
        </button>

        <button
          type="button"
          onClick={() => setCollapsed(false)}
          aria-label="Mở mini-map điều hướng"
          className="h-9 px-3 bg-[#0C1426]/95 backdrop-blur-md border border-slate-700 hover:border-sky-400/70 rounded-xl shadow-xl text-xs font-medium text-slate-100 flex items-center gap-2 cursor-pointer"
        >
          <MapIcon className="w-3.5 h-3.5 text-sky-400" />
          <span className="font-mono text-[11px] text-slate-400">{activeItem.code}</span>
          <span>{activeItem.label}</span>
          <span className="font-mono text-[11px] text-slate-400 tabular-nums">{Math.round(scrollProgress)}%</span>
          <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
        </button>
      </div>
    );
  }

  return (
    <aside
      aria-label="Mini-map điều hướng Dashboard"
      className="fixed bottom-5 right-5 z-40 w-60 bg-[#0C1426]/95 backdrop-blur-md border border-slate-700/90 rounded-xl shadow-2xl p-3 space-y-2.5"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800">
        <div className="flex items-center gap-1.5 min-w-0">
          <MapIcon className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <span className="text-xs font-semibold text-slate-100 truncate">Mini-Map</span>
          <span className="font-mono text-[11px] text-slate-400 tabular-nums shrink-0">
            {Math.round(scrollProgress)}%
          </span>
        </div>

        <button
          type="button"
          onClick={() => setCollapsed(true)}
          aria-label="Thu gọn mini-map"
          title="Thu gọn mini-map"
          className="p-1 text-slate-400 hover:text-slate-100 hover:bg-slate-800 rounded-md transition-colors cursor-pointer"
        >
          <ChevronDown className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Linear scroll progress indicator */}
      <div className="h-1 w-full bg-slate-800 rounded-full overflow-hidden" aria-hidden="true">
        <div
          className="h-full bg-sky-400 transition-[width] duration-150 ease-out"
          style={{ width: `${Math.min(100, Math.max(4, scrollProgress))}%` }}
        />
      </div>

      {/* Section map blocks */}
      <nav aria-label="Bản đồ khu vực trang" className="space-y-1">
        {MINI_MAP_ITEMS.map((item) => {
          const isActive = activeSection === item.id;
          const badge =
            item.id === 'top' && budgetAlertCount > 0
              ? { text: `${budgetAlertCount}!`, tone: 'text-rose-200 bg-rose-950/80 border-rose-500/50' }
              : item.id === 'approvals' && pendingApprovals > 0
                ? { text: `${pendingApprovals}`, tone: 'text-amber-200 bg-amber-950/80 border-amber-500/50' }
                : item.id === 'bots'
                  ? { text: `${botsCount}`, tone: 'text-slate-300 bg-slate-800 border-slate-700' }
                  : null;

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onJumpSection(item.id)}
              className={`w-full text-left px-2 py-1.5 rounded-lg border transition-colors cursor-pointer space-y-1 ${
                isActive
                  ? 'bg-sky-500/20 text-sky-100 border-sky-400/70'
                  : 'bg-slate-950/70 text-slate-300 border-slate-800 hover:bg-slate-800/80 hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between gap-1.5">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className={`font-mono text-[10px] tabular-nums ${
                      isActive ? 'text-sky-300' : 'text-slate-400'
                    }`}
                  >
                    {item.code}
                  </span>
                  <span className="text-xs font-medium truncate">{item.label}</span>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {badge && (
                    <span
                      className={`font-mono text-[10px] px-1 py-0.2 rounded border tabular-nums ${
                        isActive ? 'bg-sky-400/20 text-sky-100 border-sky-300/40' : badge.tone
                      }`}
                    >
                      {badge.text}
                    </span>
                  )}
                  <kbd
                    className={`font-mono text-[10px] px-1 rounded border ${
                      isActive
                        ? 'bg-slate-900 text-sky-200 border-sky-400/40'
                        : 'bg-slate-900 text-slate-400 border-slate-700'
                    }`}
                  >
                    {item.shortcut}
                  </kbd>
                </div>
              </div>

              {/* Miniature structural wireframe preview */}
              <div className="flex items-center gap-1" aria-hidden="true">
                {item.blocks.map((widthPct, idx) => (
                  <span
                    key={idx}
                    className={`h-1 rounded-sm ${
                      isActive
                        ? 'bg-sky-300/70'
                        : item.id === 'top' && budgetAlertCount > 0
                          ? 'bg-rose-500/70'
                          : 'bg-slate-700'
                    }`}
                    style={{ width: `${widthPct}%` }}
                  />
                ))}
              </div>
            </button>
          );
        })}
      </nav>

      {/* Footer quick actions */}
      <div className="pt-2 border-t border-slate-800 flex items-center justify-between gap-1.5">
        <button
          type="button"
          onClick={onOpenBudgetSettings}
          title="Cấu hình ngưỡng cảnh báo ngân sách (Phím B)"
          className={`flex-1 px-2 py-1 text-[11px] font-medium rounded-md border flex items-center justify-between gap-1 transition-colors cursor-pointer ${
            budgetAlertCount > 0
              ? 'bg-rose-950/70 text-rose-200 border-rose-500/50 hover:bg-rose-900/70'
              : 'bg-slate-950/80 text-slate-200 border-slate-700 hover:bg-slate-800'
          }`}
        >
          <span className="flex items-center gap-1 truncate">
            <SlidersHorizontal className="w-3 h-3 shrink-0" />
            <span className="truncate">Ngưỡng {warnPercent}%</span>
          </span>
          <kbd className="font-mono text-[10px] px-1 bg-slate-900/90 border border-current/25 rounded">B</kbd>
        </button>

        <button
          type="button"
          onClick={onOpenShortcuts}
          title="Xem phím tắt điều hướng (?)"
          className="px-2 py-1 text-[11px] font-medium text-slate-200 bg-slate-950/80 hover:bg-slate-800 border border-slate-700 rounded-md flex items-center gap-1 cursor-pointer shrink-0"
        >
          <Keyboard className="w-3 h-3 text-slate-400" />
          <kbd className="font-mono text-[10px] px-1 bg-slate-900 border border-slate-700 rounded">?</kbd>
        </button>
      </div>
    </aside>
  );
};
