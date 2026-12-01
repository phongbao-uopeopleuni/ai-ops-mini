import React from 'react';

export type AppPage = 'dashboard' | 'providers';
export type DashboardSection = 'top' | 'new-request' | 'architecture' | 'approvals' | 'bots';

interface TopBarProps {
  currentPage: AppPage;
  activeSection: DashboardSection;
  onNavigate: (page: AppPage, section?: DashboardSection) => void;
  pendingApprovals: number;
}

export const TopBar: React.FC<TopBarProps> = ({
  currentPage,
  activeSection,
  onNavigate,
  pendingApprovals,
}) => {
  const navItems: Array<{ id: string; label: string; page: AppPage; section?: DashboardSection }> = [
    { id: 'overview', label: 'Tổng quan', page: 'dashboard', section: 'top' },
    { id: 'new-request', label: 'Giao việc', page: 'dashboard', section: 'new-request' },
    { id: 'architecture', label: 'Kiến trúc', page: 'dashboard', section: 'architecture' },
    {
      id: 'approvals',
      label: pendingApprovals > 0 ? `Phê duyệt (${pendingApprovals})` : 'Phê duyệt',
      page: 'dashboard',
      section: 'approvals',
    },
    { id: 'providers', label: 'Kết nối API', page: 'providers' },
  ];

  const isNavActive = (item: (typeof navItems)[number]) => {
    if (item.page === 'providers') return currentPage === 'providers';
    if (currentPage !== 'dashboard') return false;
    return activeSection === (item.section ?? 'top');
  };

  return (
    <header className="sticky top-0 z-30 bg-[#0A1222]/95 backdrop-blur-xl border-b border-slate-800/90 shadow-[0_10px_30px_-24px_rgba(0,0,0,0.9)]">
      <div className="max-w-[1480px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-2 sm:gap-4 lg:gap-8">
        {/* Zone 1: Brand Wordmark */}
        <button
          type="button"
          onClick={() => onNavigate('dashboard', 'top')}
          className="flex items-center gap-2.5 font-display text-base font-bold tracking-tight text-slate-50 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-sky-400 rounded"
        >
          <img src="/logo.svg" alt="" width="36" height="36" className="shrink-0" />
          <span>AI Ops <span className="text-sky-300">Mini</span></span>
        </button>

        {/* Zone 2: Concise single-line navigation links */}
        <nav className="hidden md:flex self-stretch items-center gap-2 lg:gap-3 text-sm font-medium">
          {navItems.map((item) => {
            const active = isNavActive(item);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.page, item.section)}
                className={`relative self-stretch px-3 inline-flex items-center whitespace-nowrap shrink-0 transition-colors cursor-pointer border-b-2 ${
                  active
                    ? 'text-sky-300 border-sky-400 bg-sky-400/[0.04]'
                    : 'text-slate-400 border-transparent hover:text-slate-100 hover:bg-slate-800/30'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single primary CTA */}
        <div className="shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('dashboard', 'new-request')}
            className="px-4 py-2.5 text-xs sm:text-sm font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg shadow-[0_8px_22px_-12px_rgba(56,189,248,0.9)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Giao việc mới
          </button>
        </div>
      </div>

      {/* Compact mobile navigation row */}
      <nav className="md:hidden border-t border-slate-800/80 px-3 py-1.5 flex items-center gap-4 overflow-x-auto text-xs font-medium bg-[#0B1222]">
        {navItems.map((item) => {
          const active = isNavActive(item);
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.page, item.section)}
              className={`py-1.5 px-1 whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                active ? 'text-sky-300 border-sky-400' : 'text-slate-400 border-transparent'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>
    </header>
  );
};
