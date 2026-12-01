import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Keyboard, Search, SlidersHorizontal, X } from 'lucide-react';
import { BudgetThresholdModal } from './components/BudgetThresholdModal.tsx';
import { DashboardMiniMap } from './components/DashboardMiniMap.tsx';
import { ListTab } from './components/ListTab.tsx';
import { LogsTab } from './components/LogsTab.tsx';
import { NewRequestPage } from './components/NewRequestPage.tsx';
import { OperationsPage } from './components/OperationsPage.tsx';
import { OverviewMetrics } from './components/OverviewMetrics.tsx';
import { ProjectBudgetChart } from './components/ProjectBudgetChart.tsx';
import { ProvidersPage } from './components/ProvidersPage.tsx';
import { ShortcutsHelpModal } from './components/ShortcutsHelpModal.tsx';
import { StatusStrip } from './components/StatusStrip.tsx';
import { SystemHealth } from './components/SystemHealth.tsx';
import { TaskDetailDrawer } from './components/TaskDetailDrawer.tsx';
import { TopBar, type AppPage, type DashboardSection } from './components/TopBar.tsx';
import { TreeTab } from './components/TreeTab.tsx';
import {
  disambiguateProjectPaths,
  formatCompactMiddlePath,
  formatUsd,
  getProjectShortName,
  getTaskStatusMeta,
  getTimeRangeLabel,
  matchesTaskQuery,
  matchesTimeRange,
  type TimeRangeFilter,
} from './utils/format.ts';
import type {
  ApprovalRecord,
  BotConfig,
  BotLatencyPoint,
  ProjectBudgetPoint,
  ProviderSlot,
  SummaryData,
  SystemHealthData,
  TaskEventRecord,
  TaskGroup,
  TaskRecord,
} from './shared/types.ts';

type DashboardTab = 'tree' | 'list' | 'logs';

export default function App() {
  const [authLocked, setAuthLocked] = useState(false);
  const [authChecked, setAuthChecked] = useState(false);
  const [loginPassword, setLoginPassword] = useState('');
  const [loginError, setLoginError] = useState<string | null>(null);

  const [currentPage, setCurrentPage] = useState<AppPage>('dashboard');
  const [activeSection, setActiveSection] = useState<DashboardSection>('top');
  const [activeTab, setActiveTab] = useState<DashboardTab>('tree');
  const [groupFilter, setGroupFilter] = useState<TaskGroup | 'all'>('all');
  const [quickSearch, setQuickSearch] = useState<string>('');
  const [timeRange, setTimeRange] = useState<TimeRangeFilter>('all');
  const [projectFilter, setProjectFilter] = useState<string>('all');
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [exportingCsv, setExportingCsv] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const [summary, setSummary] = useState<SummaryData | null>(null);
  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [providers, setProviders] = useState<ProviderSlot[]>([]);
  const [bots, setBots] = useState<BotConfig[]>([]);
  const [approvals, setApprovals] = useState<ApprovalRecord[]>([]);
  const [events, setEvents] = useState<TaskEventRecord[]>([]);
  const [savedProjects, setSavedProjects] = useState<string[]>([]);
  const [projectBudgetPoints, setProjectBudgetPoints] = useState<ProjectBudgetPoint[]>([]);
  const [botLatencyPoints, setBotLatencyPoints] = useState<BotLatencyPoint[]>([]);
  const [systemHealth, setSystemHealth] = useState<SystemHealthData | null>(null);
  const [sseConnected, setSseConnected] = useState(false);
  const [defaultBudgetUsd, setDefaultBudgetUsd] = useState(0.5);
  const [scrollProgress, setScrollProgress] = useState(0);
  const [budgetModalOpen, setBudgetModalOpen] = useState(false);
  const [shortcutsModalOpen, setShortcutsModalOpen] = useState(false);

  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const programmaticScrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isProgrammaticScrollRef = useRef(false);
  const quickSearchInputRef = useRef<HTMLInputElement | null>(null);

  const availableProjects = useMemo(() => {
    const set = new Set<string>(savedProjects);
    for (const t of tasks) {
      if (t.project_path) set.add(t.project_path);
    }
    for (const b of bots) {
      if (b.project_path) set.add(b.project_path);
    }
    return Array.from(set);
  }, [savedProjects, tasks, bots]);

  const projectLabels = useMemo(() => disambiguateProjectPaths(availableProjects), [availableProjects]);

  const timeFilteredTasks = useMemo(() => {
    return tasks.filter((t) => {
      if (timeRange !== 'all' && !matchesTimeRange(t, timeRange)) return false;
      if (projectFilter !== 'all' && t.project_path !== projectFilter) return false;
      return true;
    });
  }, [tasks, timeRange, projectFilter]);

  const quickSearchMatches = useMemo(() => {
    const q = quickSearch.trim();
    if (!q) return [];
    return timeFilteredTasks.filter((t) => matchesTaskQuery(t, q));
  }, [timeFilteredTasks, quickSearch]);

  const warnRatio = summary?.budget_warn_ratio ?? 0.8;
  const warnPercent = Math.round(warnRatio * 100);
  const warningProjects = useMemo(
    () => (summary?.project_alerts ?? []).filter((item) => item.warning),
    [summary],
  );
  const warningSlots = useMemo(
    () => (summary?.slots ?? []).filter((slot) => slot.warning),
    [summary],
  );
  const totalBudgetAlerts = warningProjects.length + warningSlots.length;

  const scrollToDashboardSection = useCallback((section: DashboardSection) => {
    setActiveSection(section);
    isProgrammaticScrollRef.current = true;
    if (programmaticScrollTimerRef.current) {
      clearTimeout(programmaticScrollTimerRef.current);
    }
    programmaticScrollTimerRef.current = setTimeout(() => {
      isProgrammaticScrollRef.current = false;
    }, 600);

    if (section === 'top') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const targetId =
      section === 'new-request'
        ? 'sec-new-request'
        : section === 'architecture'
          ? 'ops-architecture'
          : section === 'approvals'
            ? 'ops-approvals'
            : 'ops-bots';

    setTimeout(() => {
      const el = document.getElementById(targetId);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      if (section === 'new-request') {
        const textarea = document.getElementById('req-prompt') as HTMLTextAreaElement | null;
        textarea?.focus({ preventScroll: true });
      }
    }, 60);
  }, []);

  const navigateTo = useCallback(
    (page: AppPage, section?: DashboardSection) => {
      setCurrentPage(page);
      if (page === 'dashboard') {
        scrollToDashboardSection(section ?? 'top');
      } else {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
    [scrollToDashboardSection],
  );

  const loadAll = useCallback(async () => {
    try {
      const [sumRes, taskRes, provRes, botRes, aprRes, logRes, setRes, projRes, metricRes, latencyRes, healthRes] = await Promise.all([
        fetch('/api/summary'),
        fetch('/api/tasks'),
        fetch('/api/providers'),
        fetch('/api/bots'),
        fetch('/api/approvals'),
        fetch('/api/logs?limit=120'),
        fetch('/api/settings'),
        fetch('/api/projects'),
        fetch('/api/metrics/project-budget'),
        fetch('/api/metrics/bot-latency'),
        fetch('/api/system-health'),
      ]);

      if (sumRes.status === 401) {
        setAuthLocked(true);
        return;
      }

      const responses = [
        sumRes,
        taskRes,
        provRes,
        botRes,
        aprRes,
        logRes,
        setRes,
        projRes,
        metricRes,
        latencyRes,
        healthRes,
      ];
      const [sumData, taskData, provData, botData, aprData, logData, setData, projData, metricData, latencyData, healthData] = await Promise.all(
        responses.map(async (response) => {
          if (!response.ok) return null;
          try {
            return await response.json();
          } catch {
            return null;
          }
        }),
      );

      if (sumData) setSummary(sumData);
      if (taskData) setTasks(taskData.tasks || []);
      if (provData) setProviders(provData.providers || []);
      if (botData) setBots(botData.bots || []);
      if (aprData) setApprovals(aprData.approvals || []);
      if (logData) setEvents(logData.events || []);
      if (projData) setSavedProjects(projData.projects || []);
      if (metricData) setProjectBudgetPoints(metricData.points || []);
      if (latencyData) setBotLatencyPoints(latencyData.points || []);
      if (healthData) setSystemHealth(healthData);
      if (setData?.default_task_budget_usd) {
        setDefaultBudgetUsd(Number(setData.default_task_budget_usd));
      }
    } catch {
      // Transient network error; SSE or next refresh will recover
    }
  }, []);

  const scheduleRefresh = useCallback(() => {
    if (refreshTimerRef.current) return;
    refreshTimerRef.current = setTimeout(() => {
      refreshTimerRef.current = null;
      void loadAll();
    }, 150);
  }, [loadAll]);

  useEffect(() => {
    void fetch('/api/auth/status')
      .then((r) => r.json())
      .then((d) => {
        setAuthLocked(Boolean(d.locked));
        setAuthChecked(true);
        if (!d.locked) {
          void loadAll();
        }
      })
      .catch(() => {
        setAuthChecked(true);
        void loadAll();
      });
  }, [loadAll]);

  useEffect(() => {
    if (!authChecked || authLocked) return;

    const es = new EventSource('/events');
    es.onopen = () => {
      setSseConnected(true);
    };
    es.onerror = () => {
      setSseConnected(false);
    };
    const onRealtime = () => {
      setSseConnected(true);
      scheduleRefresh();
    };

    const onTaskEvent = (e: MessageEvent) => {
      setSseConnected(true);
      try {
        const parsed = JSON.parse(e.data) as TaskEventRecord;
        setEvents((prev) => [parsed, ...prev.filter((p) => p.id !== parsed.id)].slice(0, 120));
      } catch {
        // ignore
      }
      scheduleRefresh();
    };

    es.addEventListener('task.updated', onRealtime);
    es.addEventListener('task.event', onTaskEvent);
    es.addEventListener('approval.created', onRealtime);
    es.addEventListener('approval.updated', onRealtime);
    es.addEventListener('budget.updated', onRealtime);
    es.addEventListener('provider.updated', onRealtime);
    es.addEventListener('bot.updated', onRealtime);

    return () => {
      es.close();
      setSseConnected(false);
      if (refreshTimerRef.current) {
        clearTimeout(refreshTimerRef.current);
        refreshTimerRef.current = null;
      }
    };
  }, [authChecked, authLocked, scheduleRefresh]);

  // Scroll-spy for Dashboard Mini-Map & Top Navigation
  useEffect(() => {
    if (!authChecked || authLocked || currentPage !== 'dashboard') return;

    const sectionSpecs: Array<{ section: DashboardSection; elementId: string }> = [
      { section: 'top', elementId: 'sec-overview' },
      { section: 'new-request', elementId: 'sec-new-request' },
      { section: 'architecture', elementId: 'ops-architecture' },
      { section: 'approvals', elementId: 'ops-approvals' },
      { section: 'bots', elementId: 'ops-bots' },
    ];

    let rafId = 0;
    const updateScrollState = () => {
      rafId = 0;
      const doc = document.documentElement;
      const scrollable = Math.max(1, doc.scrollHeight - window.innerHeight);
      const progress = Math.min(100, Math.max(0, (window.scrollY / scrollable) * 100));
      setScrollProgress(progress);

      if (isProgrammaticScrollRef.current) return;

      if (window.scrollY < 80) {
        setActiveSection('top');
        return;
      }

      const anchorLine = window.innerHeight * 0.34;
      let detected: DashboardSection = 'top';
      for (const spec of sectionSpecs) {
        const el = document.getElementById(spec.elementId);
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (rect.top <= anchorLine) {
          detected = spec.section;
        }
      }
      setActiveSection(detected);
    };

    const onScrollOrResize = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(updateScrollState);
    };

    updateScrollState();
    window.addEventListener('scroll', onScrollOrResize, { passive: true });
    window.addEventListener('resize', onScrollOrResize, { passive: true });

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', onScrollOrResize);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [authChecked, authLocked, currentPage]);

  // Global keyboard navigation shortcuts
  useEffect(() => {
    if (!authChecked || authLocked) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      const isTyping =
        tag === 'input' ||
        tag === 'textarea' ||
        tag === 'select' ||
        Boolean(target?.isContentEditable);

      if (e.key === 'Escape') {
        if (shortcutsModalOpen) {
          setShortcutsModalOpen(false);
          return;
        }
        if (budgetModalOpen) {
          setBudgetModalOpen(false);
          return;
        }
        if (selectedTaskId) {
          setSelectedTaskId(null);
          return;
        }
        if (isTyping && target === quickSearchInputRef.current) {
          if (quickSearch) {
            setQuickSearch('');
          } else {
            quickSearchInputRef.current?.blur();
          }
        }
        return;
      }

      if (isTyping) return;

      const lower = e.key.toLowerCase();
      if (e.key === '?') {
        e.preventDefault();
        setShortcutsModalOpen((prev) => !prev);
        return;
      }
      if (e.key === '/') {
        e.preventDefault();
        if (currentPage !== 'dashboard') {
          setCurrentPage('dashboard');
        }
        setTimeout(() => {
          quickSearchInputRef.current?.focus();
          quickSearchInputRef.current?.select();
        }, 40);
        return;
      }
      if (lower === 'b') {
        e.preventDefault();
        setBudgetModalOpen(true);
        return;
      }
      if (e.key === '1') {
        e.preventDefault();
        navigateTo('dashboard', 'top');
      } else if (e.key === '2') {
        e.preventDefault();
        navigateTo('dashboard', 'new-request');
      } else if (e.key === '3') {
        e.preventDefault();
        navigateTo('dashboard', 'architecture');
      } else if (e.key === '4') {
        e.preventDefault();
        navigateTo('dashboard', 'approvals');
      } else if (e.key === '5') {
        e.preventDefault();
        navigateTo('dashboard', 'bots');
      } else if (e.key === '6' || lower === 'a') {
        e.preventDefault();
        navigateTo('providers');
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    authChecked,
    authLocked,
    budgetModalOpen,
    currentPage,
    navigateTo,
    quickSearch,
    selectedTaskId,
    shortcutsModalOpen,
  ]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password: loginPassword }),
    });
    if (!res.ok) {
      setLoginError('Mật khẩu không đúng.');
      return;
    }
    setAuthLocked(false);
    setLoginPassword('');
    void loadAll();
  };

  const handleExportCsv = async () => {
    setExportingCsv(true);
    setExportError(null);
    try {
      const res = await fetch('/api/reports/export.csv');
      if (!res.ok) {
        throw new Error('Không thể xuất báo cáo CSV');
      }
      const blob = await res.blob();
      const disposition = res.headers.get('Content-Disposition') || '';
      const nameMatch = disposition.match(/filename="([^"]+)"/);
      const filename = nameMatch ? nameMatch[1] : 'aiops-bao-cao.csv';

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Lỗi xuất CSV');
    } finally {
      setExportingCsv(false);
    }
  };

  if (!authChecked) {
    return (
      <div className="min-h-screen bg-[#060B18] flex items-center justify-center text-xs text-slate-400">
        Đang khởi động AI Ops Mini...
      </div>
    );
  }

  if (authLocked) {
    return (
      <div className="min-h-screen bg-[#060B18] flex items-center justify-center p-4">
        <form onSubmit={handleLogin} className="w-full max-w-sm bg-[#0C1426] border border-slate-800 rounded-xl p-6 space-y-4 shadow-2xl">
          <div>
            <h1 className="flex items-center gap-2.5 font-display text-lg font-bold text-slate-50">
              <img src="/logo.svg" alt="" width="36" height="36" />
              <span>AI Ops <span className="text-sky-300">Mini</span></span>
            </h1>
            <p className="text-xs text-slate-400 mt-1">Nhập mật khẩu để truy cập bảng điều khiển.</p>
          </div>
          <input
            type="password"
            required
            autoFocus
            value={loginPassword}
            onChange={(e) => setLoginPassword(e.target.value)}
            placeholder="Mật khẩu..."
            className="w-full px-3 py-2 text-sm bg-slate-950 border border-slate-700 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-sky-400"
          />
          {loginError && <div className="text-xs text-rose-400">{loginError}</div>}
          <button
            type="submit"
            className="w-full py-2.5 text-sm font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg cursor-pointer transition-colors"
          >
            Đăng nhập
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="app-shell min-h-screen bg-[#060B18] text-slate-100 flex flex-col">
      <TopBar
        currentPage={currentPage}
        activeSection={activeSection}
        onNavigate={navigateTo}
        pendingApprovals={summary?.pending_approvals ?? 0}
      />

      <main className="relative flex-1 w-full max-w-[1480px] mx-auto px-4 sm:px-6 py-5 sm:py-6 space-y-8">
        {currentPage === 'dashboard' && (
          <>
            {/* 0. Overview Orientation Header & Quick Stage Stepper */}
            <section aria-label="Định hướng bố cục Tổng quan" className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-4 border-b border-slate-800">
              <div>
                <h1 className="font-display text-lg sm:text-xl font-semibold text-slate-50 tracking-tight">
                  Trung tâm điều phối AI Ops
                </h1>
                <p className="text-xs text-slate-400 mt-0.5">
                  Theo dõi ngân sách · Giao việc cho Boss bên trái · Quan sát luồng thực thi bên phải · Kiểm tra kiến trúc & phê duyệt bên dưới
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <nav aria-label="Chuyển nhanh khu vực" className="inline-flex flex-wrap items-center gap-1 p-1 bg-[#0C1426] border border-slate-800 rounded-lg text-xs">
                  <button
                    type="button"
                    onClick={() => scrollToDashboardSection('top')}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      activeSection === 'top' ? 'bg-sky-500/20 text-sky-200 border border-sky-400/40' : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    01. Trạng thái
                  </button>
                  <button
                    type="button"
                    onClick={() => scrollToDashboardSection('new-request')}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      activeSection === 'new-request' ? 'bg-sky-500/20 text-sky-200 border border-sky-400/40' : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    02. Giao việc
                  </button>
                  <button
                    type="button"
                    onClick={() => scrollToDashboardSection('architecture')}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      activeSection === 'architecture' ? 'bg-sky-500/20 text-sky-200 border border-sky-400/40' : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    03. Kiến trúc
                  </button>
                  <button
                    type="button"
                    onClick={() => scrollToDashboardSection('approvals')}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                      activeSection === 'approvals'
                        ? 'bg-sky-500/20 text-sky-200 border border-sky-400/40'
                        : (summary?.pending_approvals ?? 0) > 0
                          ? 'text-amber-300 hover:bg-amber-950/50'
                          : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    04. Phê duyệt ({summary?.pending_approvals ?? 0})
                  </button>
                  <button
                    type="button"
                    onClick={() => scrollToDashboardSection('bots')}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                      activeSection === 'bots' ? 'bg-sky-500/20 text-sky-200 border border-sky-400/40' : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    05. Đội Bot ({bots.length})
                  </button>
                </nav>

                <button
                  type="button"
                  onClick={() => setBudgetModalOpen(true)}
                  title="Cài đặt ngưỡng cảnh báo ngân sách (Phím B)"
                  className={`px-2.5 py-1.5 text-xs font-medium border rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                    totalBudgetAlerts > 0
                      ? 'text-rose-200 bg-rose-950/70 border-rose-500/60 hover:bg-rose-900/70'
                      : 'text-slate-200 bg-[#0C1426] border-slate-700 hover:bg-slate-800'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span className="tabular-nums">Ngưỡng {warnPercent}%</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShortcutsModalOpen(true)}
                  title="Phím tắt điều hướng (?)"
                  className="px-2.5 py-1.5 text-xs font-medium text-slate-200 bg-[#0C1426] border border-slate-700 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 flex items-center gap-1.5"
                >
                  <Keyboard className="w-3.5 h-3.5 text-slate-400" />
                  <span className="hidden sm:inline">Phím tắt</span>
                  <kbd className="font-mono text-[10px] px-1 bg-slate-900 border border-slate-700 rounded text-slate-300">?</kbd>
                </button>

                <button
                  type="button"
                  disabled={exportingCsv}
                  onClick={handleExportCsv}
                  className="px-3 py-1.5 text-xs font-medium text-slate-200 bg-[#0C1426] border border-slate-700 hover:bg-slate-800 disabled:opacity-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  {exportingCsv ? 'Đang xuất CSV...' : 'Xuất báo cáo CSV'}
                </button>
              </div>
            </section>

            {/* Prominent Red Budget Alert Banner */}
            {totalBudgetAlerts > 0 && (
              <section
                role="alert"
                aria-label="Cảnh báo vượt ngưỡng ngân sách"
                className="bg-red-950/75 border border-red-500/60 text-red-100 rounded-xl p-4 shadow-lg space-y-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div className="w-8 h-8 rounded-lg bg-red-600 text-white flex items-center justify-center shrink-0 mt-0.5">
                      <AlertTriangle className="w-4 h-4" />
                    </div>
                    <div>
                      <h2 className="font-display text-sm sm:text-base font-semibold text-red-50">
                        Cảnh báo ngân sách vượt ngưỡng {warnPercent}%
                      </h2>
                      <p className="text-xs text-red-200 mt-0.5">
                        Có {warningProjects.length > 0 ? `${warningProjects.length} dự án` : ''}
                        {warningProjects.length > 0 && warningSlots.length > 0 ? ' và ' : ''}
                        {warningSlots.length > 0 ? `${warningSlots.length} slot API` : ''} đang tiệm cận hoặc vượt mức chi tiêu cho phép.
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setBudgetModalOpen(true)}
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-500 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Cấu hình ngưỡng ({warnPercent}%)
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {warningProjects.map((alert) => {
                    const shortLabel = projectLabels.get(alert.project_path) || getProjectShortName(alert.project_path);
                    const isSelected = projectFilter === alert.project_path;
                    return (
                      <button
                        key={alert.project_path}
                        type="button"
                        onClick={() => {
                          setProjectFilter(isSelected ? 'all' : alert.project_path);
                          scrollToDashboardSection('new-request');
                        }}
                        className={`text-left px-3 py-2.5 rounded-lg border transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-red-700 text-white border-red-400'
                            : 'bg-slate-950/70 text-red-100 border-red-500/40 hover:bg-red-900/50 hover:border-red-400'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold truncate">{shortLabel}</span>
                          <span
                            className={`font-mono text-xs font-bold tabular-nums shrink-0 ${
                              isSelected ? 'text-white' : 'text-red-300'
                            }`}
                          >
                            {alert.percent_used.toFixed(1)}%
                          </span>
                        </div>
                        <div
                          className={`font-mono text-[11px] truncate mt-0.5 ${
                            isSelected ? 'text-red-100' : 'text-red-300/80'
                          }`}
                          title={alert.project_path}
                        >
                          {formatCompactMiddlePath(alert.project_path, 34)}
                        </div>
                        <div
                          className={`font-mono text-[11px] tabular-nums mt-1 ${
                            isSelected ? 'text-red-50' : 'text-red-200'
                          }`}
                        >
                          {formatUsd(alert.spent_usd, 4)} / {formatUsd(alert.budget_usd, 2)}
                          {alert.exceeded ? ' · Đã vượt 100%' : ` · Vượt ${warnPercent}%`}
                        </div>
                      </button>
                    );
                  })}

                  {warningSlots.map((slot) => (
                    <button
                      key={slot.id}
                      type="button"
                      onClick={() => navigateTo('providers')}
                      className="text-left px-3 py-2.5 rounded-lg border bg-slate-950/70 text-red-100 border-red-500/40 hover:bg-red-900/50 hover:border-red-400 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold truncate">Slot API: {slot.name}</span>
                        <span className="font-mono text-xs font-bold text-red-300 tabular-nums shrink-0">
                          {slot.percent_used.toFixed(1)}%
                        </span>
                      </div>
                      <div className="font-mono text-[11px] text-red-200 tabular-nums mt-1">
                        {formatUsd(slot.monthly_spent_usd, 4)} / {formatUsd(slot.monthly_budget_usd, 2)} · Nhấn để kiểm tra slot
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {exportError && (
              <div className="bg-rose-950/70 border border-rose-500/50 text-rose-200 text-xs px-3 py-2 rounded-lg">
                {exportError}
              </div>
            )}

            {/* 1. Primary KPI Anchor: Status Strip & Budget Rings */}
            <section id="sec-overview" aria-label="Tình hình trạng thái và ngân sách" className="scroll-mt-20 space-y-2.5">
              <div className="flex items-baseline gap-2">
                <span className="font-mono text-xs font-semibold text-sky-400">01.</span>
                <span className="text-xs font-semibold text-slate-300">Tình hình nhiệm vụ & Ngân sách slot API</span>
              </div>
              <OverviewMetrics summary={summary} bots={bots} health={systemHealth} />
              <StatusStrip
                summary={summary}
                activeGroupFilter={groupFilter}
                onSelectGroupFilter={(g) => setGroupFilter(g)}
              />
              <SystemHealth
                health={systemHealth}
                sseConnected={sseConnected}
                onRefresh={() => void loadAll()}
                onOpenProviders={() => navigateTo('providers')}
              />
            </section>

            {/* 2. Interactive 2-Column Workbench: Giao việc (Left) + Theo dõi trực tiếp (Right) */}
            <section aria-label="Bàn làm việc Giao việc và Theo dõi" className="space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="flex items-baseline gap-2">
                  <span className="font-mono text-xs font-semibold text-sky-400">02.</span>
                  <h2 className="font-display text-base font-semibold text-slate-50">
                    Giao việc & Theo dõi thực thi trực tiếp
                  </h2>
                </div>
                <span className="text-xs text-slate-400">
                  Nhập lệnh cho Boss ở cột trái, kết quả phân rã và tiến độ cập nhật ngay ở cột phải
                </span>
              </div>

              <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                {/* Left Column: Giao việc cho Boss */}
                <div id="sec-new-request" className="xl:col-span-5 scroll-mt-20">
                  <NewRequestPage
                    bots={bots}
                    savedProjects={availableProjects}
                    defaultBudgetUsd={defaultBudgetUsd}
                    onSubmitted={(taskId) => {
                      void loadAll();
                      setActiveTab('tree');
                      setSelectedTaskId(taskId);
                    }}
                  />
                </div>

                {/* Right Column: Search + 3 Monitoring Tabs */}
                <div className="xl:col-span-7 space-y-3.5">
                  {/* Search & View Switcher Toolbar */}
                  <div className="bg-[#0C1426] border border-slate-800 rounded-xl p-4 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                      <div className="relative flex-1 min-w-[180px]">
                        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          ref={quickSearchInputRef}
                          id="quick-search-input"
                          type="search"
                          value={quickSearch}
                          onChange={(e) => setQuickSearch(e.target.value)}
                          placeholder="Tìm mã task, tên bot hoặc đường dẫn dự án... (phím /)"
                          aria-label="Tìm nhanh theo mã task, tên bot hoặc đường dẫn dự án"
                          className="w-full pl-9 pr-8 py-2 text-xs sm:text-sm bg-slate-950 border border-slate-700 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-sky-400"
                        />
                        {quickSearch && (
                          <button
                            type="button"
                            onClick={() => setQuickSearch('')}
                            aria-label="Xóa từ khóa tìm kiếm"
                            className="p-1 text-slate-400 hover:text-slate-100 absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        )}
                      </div>

                      <select
                        value={timeRange}
                        onChange={(e) => setTimeRange(e.target.value as TimeRangeFilter)}
                        aria-label="Lọc theo phạm vi thời gian"
                        className="px-3 py-2 text-xs sm:text-sm font-medium text-slate-100 bg-slate-950 border border-slate-700 rounded-lg focus:outline-none focus:border-sky-400 cursor-pointer shrink-0"
                      >
                        <option value="all">Mọi thời gian</option>
                        <option value="24h">24 giờ qua</option>
                        <option value="7d">7 ngày qua</option>
                        <option value="30d">30 ngày qua</option>
                      </select>

                      {availableProjects.length > 0 && (
                        <select
                          value={projectFilter}
                          onChange={(e) => setProjectFilter(e.target.value)}
                          aria-label="Lọc theo dự án trên máy"
                          className="px-3 py-2 text-xs sm:text-sm font-medium text-slate-100 bg-slate-950 border border-slate-700 rounded-lg focus:outline-none focus:border-sky-400 cursor-pointer max-w-[200px] shrink-0"
                        >
                          <option value="all">Tất cả dự án ({availableProjects.length})</option>
                          {availableProjects.map((proj) => {
                            const shortLabel = projectLabels.get(proj) || getProjectShortName(proj);
                            return (
                              <option key={proj} value={proj} title={proj}>
                                {shortLabel} ({formatCompactMiddlePath(proj, 26)})
                              </option>
                            );
                          })}
                        </select>
                      )}

                      <div className="flex items-center gap-1 flex-wrap shrink-0">
                        {bots.slice(0, 5).map((b) => {
                          const active = quickSearch.trim().toLowerCase() === b.name.toLowerCase();
                          return (
                            <button
                              key={b.id}
                              type="button"
                              onClick={() => setQuickSearch(active ? '' : b.name)}
                              className={`px-2 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                                active
                                  ? 'bg-sky-500/20 text-sky-200 border-sky-400/60'
                                  : 'bg-slate-950/70 text-slate-300 border-slate-700 hover:bg-slate-800 hover:text-slate-100'
                              }`}
                            >
                              {b.name}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {quickSearch.trim() && (
                      <div className="pt-2.5 border-t border-slate-800 space-y-2">
                        <div className="flex items-center justify-between text-xs text-slate-400">
                          <span className="tabular-nums">
                            Khớp <span className="font-semibold text-slate-100">{quickSearchMatches.length}</span> task với "{quickSearch.trim()}"
                          </span>
                          <button
                            type="button"
                            onClick={() => setQuickSearch('')}
                            className="text-sky-300 hover:text-sky-200 underline cursor-pointer"
                          >
                            Xóa lọc
                          </button>
                        </div>
                        {quickSearchMatches.length > 0 && (
                          <div className="divide-y divide-slate-800/80 border border-slate-800 bg-slate-950/60 rounded-lg max-h-40 overflow-y-auto">
                            {quickSearchMatches.slice(0, 6).map((t) => {
                              const meta = getTaskStatusMeta(t.status);
                              return (
                                <button
                                  key={t.id}
                                  type="button"
                                  onClick={() => setSelectedTaskId(t.id)}
                                  className="w-full text-left px-3 py-2 hover:bg-slate-800/70 transition-colors flex items-center justify-between gap-3 cursor-pointer"
                                >
                                  <div className="min-w-0 flex items-center gap-2">
                                    <span className={`w-2 h-2 rounded-full shrink-0 ${meta.dotClass}`} />
                                    <span className="font-mono text-xs text-slate-400 shrink-0">{t.id}</span>
                                    <span className="text-xs font-medium text-slate-100 truncate">{t.title}</span>
                                    {t.project_path && (
                                      <span className="font-mono text-[11px] text-slate-400 truncate hidden sm:inline">
                                        · {projectLabels.get(t.project_path) || getProjectShortName(t.project_path)}
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-2.5 shrink-0 text-xs text-slate-400 font-mono tabular-nums">
                                    <span className="font-sans text-slate-300">{t.assigned_bot_name || t.assigned_bot_id}</span>
                                    <span className="text-slate-100">{formatUsd(t.cost_usd)}</span>
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Recharts Project Budget Consumption LineChart (directly below project filter) */}
                  <ProjectBudgetChart
                    points={projectBudgetPoints}
                    timeRange={timeRange}
                    projectFilter={projectFilter}
                    onSelectProject={(proj) => setProjectFilter(proj)}
                  />

                  {/* Monitoring Tab Strip */}
                  <div className="bg-[#0C1426] border border-slate-800 rounded-xl px-4 pt-3 pb-2 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-5" role="tablist">
                      {[
                        { id: 'tree' as const, label: 'Sơ đồ việc' },
                        { id: 'list' as const, label: 'Danh sách' },
                        { id: 'logs' as const, label: 'Nhật ký' },
                      ].map((tab) => {
                        const active = activeTab === tab.id;
                        return (
                          <button
                            key={tab.id}
                            type="button"
                            role="tab"
                            aria-selected={active}
                            onClick={() => setActiveTab(tab.id)}
                            className={`pb-1.5 text-xs sm:text-sm font-semibold border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                              active
                                ? 'text-sky-300 border-sky-400'
                                : 'text-slate-400 border-transparent hover:text-slate-100'
                            }`}
                          >
                            {tab.label}
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex items-center gap-3 shrink-0 pb-1">
                      {(timeRange !== 'all' || projectFilter !== 'all') && (
                        <span className="text-xs text-slate-400 tabular-nums whitespace-nowrap">
                          {timeRange !== 'all' ? getTimeRangeLabel(timeRange) : 'Tất cả'}
                          {projectFilter !== 'all'
                            ? ` · ${projectLabels.get(projectFilter) || getProjectShortName(projectFilter)}`
                            : ''}{' '}
                          · {timeFilteredTasks.length} việc
                        </span>
                      )}
                      {summary && summary.pending_approvals > 0 && (
                        <button
                          type="button"
                          onClick={() => scrollToDashboardSection('approvals')}
                          className="text-xs font-medium text-amber-300 hover:text-amber-200 underline cursor-pointer whitespace-nowrap shrink-0"
                        >
                          {summary.pending_approvals} chờ duyệt
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Active Monitoring View */}
                  {activeTab === 'tree' && (
                    <TreeTab
                      tasks={timeFilteredTasks}
                      groupFilter={groupFilter}
                      searchQuery={quickSearch}
                      onSelectTask={(id) => setSelectedTaskId(id)}
                      onGoNewRequest={() => scrollToDashboardSection('new-request')}
                    />
                  )}
                  {activeTab === 'list' && (
                    <ListTab
                      tasks={timeFilteredTasks}
                      bots={bots}
                      groupFilter={groupFilter}
                      searchQuery={quickSearch}
                      onSelectTask={(id) => setSelectedTaskId(id)}
                    />
                  )}
                  {activeTab === 'logs' && (
                    <LogsTab
                      events={events}
                      latencyPoints={botLatencyPoints}
                      bots={bots}
                      timeRange={timeRange}
                      projectFilter={projectFilter}
                      searchQuery={quickSearch}
                      onSelectTask={(id) => setSelectedTaskId(id)}
                    />
                  )}
                </div>
              </div>
            </section>

            {/* 3. Embedded Vận hành (03. Kiến trúc · 04. Phê duyệt · 05. Đội Bot) */}
            <section id="sec-operations" className="scroll-mt-20 pt-8 border-t border-slate-800">
              <OperationsPage
                summary={summary}
                bots={bots}
                providers={providers}
                tasks={tasks}
                approvals={approvals}
                savedProjects={availableProjects}
                onNavigate={navigateTo}
                onRefresh={() => void loadAll()}
                onSelectTask={(id) => setSelectedTaskId(id)}
              />
            </section>
          </>
        )}

        {currentPage === 'providers' && (
          <ProvidersPage
            providers={providers}
            bots={bots}
            onRefresh={() => void loadAll()}
            onBackToDashboard={() => navigateTo('dashboard', 'top')}
            onOpenBots={() => navigateTo('dashboard', 'bots')}
          />
        )}
      </main>

      <TaskDetailDrawer
        taskId={selectedTaskId}
        onClose={() => setSelectedTaskId(null)}
        onSelectTask={(id) => setSelectedTaskId(id)}
        onRefresh={() => void loadAll()}
      />

      {currentPage === 'dashboard' && (
        <DashboardMiniMap
          activeSection={activeSection}
          scrollProgress={scrollProgress}
          pendingApprovals={summary?.pending_approvals ?? 0}
          botsCount={bots.length}
          budgetAlertCount={totalBudgetAlerts}
          warnPercent={warnPercent}
          onJumpSection={(sec) => scrollToDashboardSection(sec)}
          onOpenBudgetSettings={() => setBudgetModalOpen(true)}
          onOpenShortcuts={() => setShortcutsModalOpen(true)}
        />
      )}

      <BudgetThresholdModal
        open={budgetModalOpen}
        onClose={() => setBudgetModalOpen(false)}
        availableProjects={availableProjects}
        projectAlerts={summary?.project_alerts ?? []}
        initialWarnRatio={warnRatio}
        initialDefaultBudgetUsd={defaultBudgetUsd}
        initialProjectBudgets={summary?.project_budgets ?? {}}
        onSaved={() => void loadAll()}
      />

      <ShortcutsHelpModal
        open={shortcutsModalOpen}
        onClose={() => setShortcutsModalOpen(false)}
      />
    </div>
  );
}
