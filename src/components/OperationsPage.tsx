import React from 'react';
import type { ApprovalRecord, BotConfig, ProviderSlot, SummaryData, TaskRecord } from '../shared/types.ts';
import { ApprovalsPage } from './ApprovalsPage.tsx';
import { ArchitecturePage } from './ArchitecturePage.tsx';
import { BotsPage } from './BotsPage.tsx';
import type { AppPage, DashboardSection } from './TopBar.tsx';

interface OperationsPageProps {
  summary: SummaryData | null;
  bots: BotConfig[];
  providers: ProviderSlot[];
  tasks: TaskRecord[];
  approvals: ApprovalRecord[];
  savedProjects?: string[];
  onNavigate: (page: AppPage, section?: DashboardSection) => void;
  onRefresh: () => void;
  onSelectTask: (taskId: string) => void;
}

export const OperationsPage: React.FC<OperationsPageProps> = ({
  summary,
  bots,
  providers,
  tasks,
  approvals,
  savedProjects = [],
  onNavigate,
  onRefresh,
  onSelectTask,
}) => {
  return (
    <div className="space-y-8">
      {/* Section 03: Architecture & Operational Flow */}
      <section id="ops-architecture" className="scroll-mt-20 space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex items-baseline gap-2">
            <span className="font-mono text-xs font-semibold text-sky-400">03.</span>
            <span className="text-xs font-semibold text-slate-300">
              Kiến trúc kết nối Galaxy & Đường truyền dữ liệu
            </span>
          </div>
          <span className="text-xs text-slate-400">
            Nhấn vào từng node để xem đường đi từ Boss → Guard → Worker → Slot API
          </span>
        </div>

        <ArchitecturePage
          summary={summary}
          bots={bots}
          providers={providers}
          tasks={tasks}
          onNavigate={onNavigate}
        />
      </section>

      {/* Section 04: Approval Inbox */}
      <section id="ops-approvals" className="scroll-mt-20 pt-6 border-t border-slate-800 space-y-3">
        <div className="flex items-baseline gap-2.5">
          <span className="font-mono text-xs font-semibold text-sky-400">04.</span>
          <span className="text-xs font-semibold text-slate-300">Cổng kiểm soát thủ công</span>
        </div>
        <ApprovalsPage
          approvals={approvals}
          onRefresh={onRefresh}
          onSelectTask={onSelectTask}
        />
      </section>

      {/* Section 05: Bot Squad & 6-Section Editor */}
      <section id="ops-bots" className="scroll-mt-20 pt-6 border-t border-slate-800 space-y-3">
        <div className="flex items-baseline gap-2.5">
          <span className="font-mono text-xs font-semibold text-sky-400">05.</span>
          <span className="text-xs font-semibold text-slate-300">Quản lý vai trò & Cấu hình 6 mục của từng Bot</span>
        </div>
        <BotsPage
          bots={bots}
          providers={providers}
          savedProjects={savedProjects}
          onRefresh={onRefresh}
          onOpenProviders={() => onNavigate('providers')}
        />
      </section>
    </div>
  );
};
