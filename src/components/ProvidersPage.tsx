import React, { useEffect, useRef, useState } from 'react';
import type { AdapterType, BotConfig, ProviderModelConfig, ProviderSlot } from '../shared/types.ts';
import {
  disambiguateProjectPaths,
  formatCompactMiddlePath,
  formatGmt7,
  formatUsd,
  getProjectShortName,
} from '../utils/format.ts';
import { ProviderConnectionAction, ProviderIdentity } from './ProviderConnectionUi.tsx';
import { RoleApiAssignments } from './RoleApiAssignments.tsx';

interface ProvidersPageProps {
  providers: ProviderSlot[];
  bots?: BotConfig[];
  onRefresh: () => void;
  onBackToDashboard?: () => void;
  onOpenBots: () => void;
}

export const ProvidersPage: React.FC<ProvidersPageProps> = ({
  providers,
  bots = [],
  onRefresh,
  onBackToDashboard,
  onOpenBots,
}) => {
  const [editingSlot, setEditingSlot] = useState<ProviderSlot | null>(null);
  const [creating, setCreating] = useState(false);
  const slotFormRef = useRef<HTMLFormElement | null>(null);
  const slotNameRef = useRef<HTMLInputElement | null>(null);
  const apiKeyRef = useRef<HTMLInputElement | null>(null);

  // Slot form states
  const [name, setName] = useState('');
  const [adapter, setAdapter] = useState<AdapterType>('openai_compatible');
  const [baseUrl, setBaseUrl] = useState('');
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [monthlyBudget, setMonthlyBudget] = useState('10');
  const [models, setModels] = useState<ProviderModelConfig[]>([
    { id: '', input_price_per_mtok: 0, output_price_per_mtok: 0, context_window: 128000 },
  ]);

  const [testingId, setTestingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  // Security & threshold settings
  const [warnPercent, setWarnPercent] = useState('80');
  const [defaultBudget, setDefaultBudget] = useState('0.5');
  const [projectBudgets, setProjectBudgets] = useState<Record<string, string>>({});
  const [knownProjects, setKnownProjects] = useState<string[]>([]);
  const [authEnabled, setAuthEnabled] = useState(false);
  const [newPassword, setNewPassword] = useState('');

  useEffect(() => {
    void Promise.all([
      fetch('/api/settings').then((r) => r.json()),
      fetch('/api/projects').then((r) => r.json()),
    ])
      .then(([s, p]) => {
        const ratio = Math.min(0.99, Math.max(0.1, Number(s.budget_warn_ratio ?? 0.8)));
        setWarnPercent(String(Math.round(ratio * 100)));
        setDefaultBudget(String(s.default_task_budget_usd ?? 0.5));
        setAuthEnabled(Boolean(s.auth_enabled));

        const budgetsMap = (s.project_budgets || {}) as Record<string, number>;
        const projSet = new Set<string>([...(p?.projects || []), ...Object.keys(budgetsMap)]);
        const nextKnown = Array.from(projSet);
        setKnownProjects(nextKnown);
        const inputs: Record<string, string> = {};
        for (const proj of nextKnown) {
          inputs[proj] = budgetsMap[proj] > 0 ? String(budgetsMap[proj]) : '';
        }
        setProjectBudgets(inputs);
      })
      .catch(() => {});
  }, []);

  const showSlotForm = (focusKey: boolean) => {
    requestAnimationFrame(() => {
      slotFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      (focusKey ? apiKeyRef.current : slotNameRef.current)?.focus({ preventScroll: true });
    });
  };

  const openEdit = (slot: ProviderSlot) => {
    setCreating(false);
    setEditingSlot(slot);
    setName(slot.name);
    setAdapter(slot.adapter);
    setBaseUrl(slot.base_url || (slot.adapter === 'anthropic' ? 'https://api.anthropic.com' : 'https://api.deepseek.com/v1'));
    setApiKeyInput('');
    setMonthlyBudget(String(slot.monthly_budget_usd));
    setModels(
      slot.models.length > 0
        ? JSON.parse(JSON.stringify(slot.models))
        : [{ id: '', input_price_per_mtok: 0, output_price_per_mtok: 0, context_window: 128000 }],
    );
    setBanner(null);
    showSlotForm(slot.adapter !== 'mock');
  };

  const openCreate = () => {
    setEditingSlot(null);
    setCreating(true);
    setName('');
    setAdapter('openai_compatible');
    setBaseUrl('');
    setApiKeyInput('');
    setMonthlyBudget('10');
    setModels([{ id: '', input_price_per_mtok: 0, output_price_per_mtok: 0, context_window: 128000 }]);
    setBanner(null);
    showSlotForm(false);
  };

  const handleSaveSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setBanner(null);
    try {
      const cleanModels = models.filter((m) => m.id.trim());
      if (cleanModels.length === 0) throw new Error('Cần ít nhất 1 model.');

      const payload: Record<string, unknown> = {
        name: name.trim(),
        adapter,
        base_url: baseUrl.trim(),
        monthly_budget_usd: Number(monthlyBudget) || 10,
        models: cleanModels,
      };
      if (apiKeyInput.trim()) {
        payload.api_key = apiKeyInput.trim();
      }

      const url = editingSlot ? `/api/providers/${encodeURIComponent(editingSlot.id)}` : '/api/providers';
      const method = editingSlot ? 'PATCH' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể lưu slot');

      setBanner({
        type: 'ok',
        msg: 'Đã lưu cấu hình slot API. Key được mã hóa và chỉ hiện 4 ký tự cuối.',
      });
      setEditingSlot(null);
      setCreating(false);
      onRefresh();
    } catch (err) {
      setBanner({ type: 'err', msg: err instanceof Error ? err.message : 'Lỗi lưu slot' });
    } finally {
      setSaving(false);
    }
  };

  const handleTestSlot = async (id: string) => {
    setTestingId(id);
    setBanner(null);
    try {
      const res = await fetch(`/api/providers/${encodeURIComponent(id)}/test`, { method: 'POST' });
      const data = await res.json();
      setBanner({
        type: data.ok ? 'ok' : 'err',
        msg: `${data.ok ? 'Thành công' : 'Thất bại'}: ${data.message}${data.cost_usd > 0 ? ` (chi phí thử: ${formatUsd(data.cost_usd, 6)})` : ''}`,
      });
      onRefresh();
    } catch {
      setBanner({ type: 'err', msg: 'Không kết nối được tới máy chủ.' });
    } finally {
      setTestingId(null);
    }
  };

  const handleClearKey = async (id: string) => {
    try {
      await fetch(`/api/providers/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ clear_key: true }),
      });
      setEditingSlot(null);
      onRefresh();
    } catch {
      // ignore
    }
  };

  const handleDeleteSlot = async (id: string) => {
    setBanner(null);
    const res = await fetch(`/api/providers/${encodeURIComponent(id)}`, { method: 'DELETE' });
    const data = await res.json();
    if (!res.ok) {
      setBanner({ type: 'err', msg: data.error || 'Không thể xóa slot' });
      return;
    }
    setEditingSlot(null);
    onRefresh();
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const clampedPct = Math.min(99, Math.max(10, Number(warnPercent) || 80));
    const cleanProjectBudgets: Record<string, number> = {};
    for (const [proj, rawVal] of Object.entries(projectBudgets)) {
      const parsed = Number(String(rawVal).trim());
      if (Number.isFinite(parsed) && parsed > 0) {
        cleanProjectBudgets[proj] = Number(parsed.toFixed(4));
      }
    }

    const res = await fetch('/api/settings', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        budget_warn_ratio: Number((clampedPct / 100).toFixed(2)),
        default_task_budget_usd: Number(defaultBudget),
        project_budgets: cleanProjectBudgets,
        ...(newPassword !== '' ? { new_password: newPassword } : {}),
      }),
    });
    const data = await res.json();
    setAuthEnabled(Boolean(data.auth_enabled));
    setWarnPercent(String(Math.round(Number(data.budget_warn_ratio ?? 0.8) * 100)));
    setNewPassword('');
    setBanner({ type: 'ok', msg: 'Đã cập nhật ngưỡng cảnh báo ngân sách, hạn mức dự án & bảo mật.' });
    onRefresh();
  };

  const handleRemovePassword = async () => {
    const res = await fetch('/api/settings', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ new_password: '' }),
    });
    const data = await res.json();
    setAuthEnabled(Boolean(data.auth_enabled));
    setBanner({ type: 'ok', msg: 'Đã tắt khóa mật khẩu cục bộ.' });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          {onBackToDashboard && (
            <div className="text-xs text-slate-400 mb-1 flex items-center gap-1.5">
              <button
                type="button"
                onClick={onBackToDashboard}
                className="text-sky-300 hover:text-sky-200 underline cursor-pointer"
              >
                Tổng quan
              </button>
              <span aria-hidden="true" className="text-slate-600">/</span>
              <span className="text-slate-200 font-medium">Kết nối API</span>
            </div>
          )}
          <h1 className="font-display text-lg font-semibold text-slate-50">Khu vực cắm API (Provider Slots)</h1>
          <p className="text-xs text-slate-400 mt-0.5 tabular-nums">
            Đã cắm{' '}
            <span className="font-mono font-semibold text-slate-100">
              {providers.filter((p) => p.status !== 'empty' && (p.has_key || p.adapter === 'mock')).length}
            </span>{' '}
            /{' '}
            <span className="font-mono text-slate-300">{providers.length}</span> API ·{' '}
            <span className="font-mono font-semibold text-emerald-300">
              {providers.filter((p) => p.status === 'ok').length} sẵn sàng
            </span>{' '}
            · Bot chỉ trỏ tới slot + model. API key được mã hóa trước khi lưu.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start shrink-0">
          <button
            type="button"
            onClick={onOpenBots}
            className="px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-200 bg-slate-900 border border-slate-700 hover:bg-slate-800 rounded-lg cursor-pointer whitespace-nowrap transition-colors"
          >
            Quản lý Đội Bot
          </button>

          <button
            type="button"
            onClick={openCreate}
            className="px-4 py-2 text-xs sm:text-sm font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg cursor-pointer whitespace-nowrap transition-colors"
          >
            Thêm slot API mới
          </button>
        </div>
      </div>

      {banner && !(banner.type === 'err' && (creating || editingSlot)) && (
        <div
          className={`text-xs px-4 py-3 rounded-xl border ${
            banner.type === 'ok'
              ? 'bg-emerald-950/60 border-emerald-500/50 text-emerald-200'
              : 'bg-rose-950/70 border-rose-500/50 text-rose-200'
          }`}
        >
          {banner.msg}
        </div>
      )}

      <RoleApiAssignments
        bots={bots}
        providers={providers}
        onRefresh={onRefresh}
        onAddProvider={openCreate}
      />

      {/* Slots Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {providers.map((slot) => {
          const isEmpty = slot.status === 'empty';
          const slotBots = bots.filter((b) => b.engine.provider_id === slot.id);
          const mainAgents = slotBots.filter((b) => b.role === 'boss');
          const subAgents = slotBots.filter((b) => b.role === 'worker');

          if (isEmpty) {
            return (
              <div
                key={slot.id}
                className="border-2 border-dashed border-slate-700 rounded-xl p-5 bg-slate-950/50 flex flex-col justify-between"
              >
                <div>
                  <ProviderIdentity
                    name={slot.name}
                    adapter={slot.adapter}
                    status={slot.status}
                    titleAs="h2"
                  />
                  <p className="text-xs text-slate-400 mt-2">
                    Slot trống · Ngưỡng tháng ${slot.monthly_budget_usd.toFixed(2)} · {slot.models.length} model khai báo
                  </p>
                  {slot.base_url && (
                    <div className="mt-1 font-mono text-[11px] text-slate-400 truncate">{slot.base_url}</div>
                  )}
                  <div className="mt-3 pt-2.5 border-t border-slate-800 text-xs text-slate-400">
                    {slotBots.length > 0 ? (
                      <span>
                        Đang gắn:{' '}
                        <span className="font-medium text-slate-200">
                          {slotBots.map((b) => `${b.name} (${b.role === 'boss' ? 'Main' : 'Sub'})`).join(', ')}
                        </span>
                      </span>
                    ) : (
                      <span>Chưa có Main Agent hoặc Sub-agent nào gắn vào API này.</span>
                    )}
                  </div>
                </div>

                <div className="mt-5 flex items-center gap-2">
                  <div className="flex-1 [&>button]:w-full [&>button]:py-2.5">
                    <ProviderConnectionAction
                      canTest={false}
                      testing={false}
                      onTest={() => {}}
                      onConfigure={() => openEdit(slot)}
                    />
                  </div>
                </div>
              </div>
            );
          }

          return (
            <div key={slot.id} className="bg-[#0C1426] border border-slate-800 rounded-xl p-5 flex flex-col justify-between">
              <div>
                <ProviderIdentity
                  name={slot.name}
                  adapter={slot.adapter}
                  status={slot.status}
                  titleAs="h2"
                />

                {slot.last_error && (
                  <div className="mt-2 text-xs text-rose-200 bg-rose-950/70 border border-rose-500/40 rounded px-2.5 py-1.5">
                    {slot.last_error}
                  </div>
                )}

                <div className="mt-3 space-y-1 text-xs text-slate-400 font-mono tabular-nums">
                  <div>
                    Key:{' '}
                    <span className="text-slate-100">
                      {slot.adapter === 'mock' ? 'Giả lập (không cần key)' : slot.api_key_masked || 'Chưa có'}
                    </span>
                  </div>
                  <div>
                    Chi tháng: <span className="text-slate-100">{formatUsd(slot.monthly_spent_usd)}</span> / $
                    {slot.monthly_budget_usd.toFixed(2)}
                  </div>
                  <div>Kiểm tra gần nhất: {formatGmt7(slot.last_checked_at)}</div>
                </div>

                <div className="mt-3 pt-3 border-t border-slate-800">
                  <div className="text-[11px] font-semibold text-slate-400 mb-1">Model & đơn giá ($ / 1M token)</div>
                  <div className="space-y-1">
                    {slot.models.map((m) => (
                      <div key={m.id} className="flex items-center justify-between text-xs font-mono tabular-nums">
                        <span className="text-slate-200 truncate max-w-[160px]">{m.id}</span>
                        <span className="text-slate-400">
                          ${m.input_price_per_mtok} / ${m.output_price_per_mtok}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Attached Main Agents & Sub-agents */}
                <div className="mt-3 pt-3 border-t border-slate-800 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-slate-400">
                      Agent đang dùng API này ({slotBots.length})
                    </span>
                  </div>
                  {slotBots.length === 0 ? (
                    <div className="text-xs text-slate-500">Chưa gắn Main Agent hoặc Sub-agent nào.</div>
                  ) : (
                    <div className="space-y-1 text-xs text-slate-300">
                      {mainAgents.length > 0 && (
                        <div className="truncate" title={mainAgents.map((b) => `${b.name} (@${b.id})`).join(', ')}>
                          <span className="font-semibold text-sky-300">Main điều phối:</span>{' '}
                          {mainAgents.map((b) => `${b.name} (@${b.id})`).join(', ')}
                        </div>
                      )}
                      {subAgents.length > 0 && (
                        <div className="truncate" title={subAgents.map((b) => `${b.name} (@${b.id})`).join(', ')}>
                          <span className="font-semibold text-slate-200">Sub-agent:</span>{' '}
                          {subAgents.map((b) => `${b.name} (@${b.id})`).join(', ')}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              <div className="mt-5 pt-3 border-t border-slate-800 flex flex-wrap items-center gap-2">
                <div className="flex-1 [&>button]:w-full">
                  <ProviderConnectionAction
                    canTest={slot.adapter === 'mock' || slot.has_key}
                    testing={testingId === slot.id}
                    onTest={() => void handleTestSlot(slot.id)}
                    onConfigure={() => openEdit(slot)}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => openEdit(slot)}
                  className="px-3 py-2 text-xs font-medium text-slate-200 bg-slate-900 border border-slate-700 hover:bg-slate-800 rounded-lg cursor-pointer whitespace-nowrap transition-colors"
                >
                  Sửa
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Add / Edit Slot Panel */}
      {(creating || editingSlot) && (
        <form ref={slotFormRef} onSubmit={handleSaveSlot} className="scroll-mt-28 bg-[#0C1426] border border-slate-800 rounded-xl p-5 sm:p-6 space-y-5">
          <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-800">
            <h2 className="font-display text-base font-semibold text-slate-50">
              {creating ? 'Thêm slot API mới' : `Cấu hình slot: ${editingSlot?.name}`}
            </h2>
            <button
              type="button"
              onClick={() => {
                setCreating(false);
                setEditingSlot(null);
              }}
              className="text-xs text-sky-300 hover:text-sky-200 underline cursor-pointer"
            >
              Đóng
            </button>
          </div>

          {banner?.type === 'err' && (
            <div role="alert" className="text-xs px-4 py-3 rounded-xl border bg-rose-950/70 border-rose-500/50 text-rose-200">
              {banner.msg}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label htmlFor="slot-name" className="block text-xs font-medium text-slate-300 mb-1">Tên slot</label>
              <input
                ref={slotNameRef}
                id="slot-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="api-san-xuat"
                className="w-full px-3 py-2 text-sm bg-slate-950 border border-slate-700 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-sky-400"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Loại adapter</label>
              <select
                value={adapter}
                onChange={(e) => setAdapter(e.target.value as AdapterType)}
                className="w-full px-3 py-2 text-sm border border-slate-700 rounded-lg bg-slate-950 text-slate-100 focus:outline-none focus:border-sky-400"
              >
                <option value="openai_compatible">OpenAI-compatible (OpenAI, DeepSeek, Groq, Ollama...)</option>
                <option value="anthropic">Anthropic Messages API</option>
                <option value="mock">Mock nội bộ</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Base URL {adapter === 'openai_compatible' ? '(bắt buộc)' : '(tùy chọn)'}
              </label>
              <input
                type="text"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="https://api.provider.com/v1"
                className="w-full px-3 py-2 text-sm font-mono bg-slate-950 border border-slate-700 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-sky-400"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Ngân sách tháng (USD)</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={monthlyBudget}
                onChange={(e) => setMonthlyBudget(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-slate-950 border border-slate-700 text-slate-100 rounded-lg focus:outline-none focus:border-sky-400"
              />
            </div>
          </div>

          {adapter !== 'mock' && (
            <div>
              <label htmlFor="slot-api-key" className="block text-xs font-medium text-slate-300 mb-1">
                API Key {editingSlot?.has_key ? `(đang lưu: ${editingSlot.api_key_masked} — để trống nếu giữ nguyên)` : ''}
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  ref={apiKeyRef}
                  id="slot-api-key"
                  type="password"
                  autoComplete="new-password"
                  value={apiKeyInput}
                  onChange={(e) => setApiKeyInput(e.target.value)}
                  placeholder="Nhập API key mới..."
                  className="flex-1 px-3 py-2 text-sm font-mono bg-slate-950 border border-slate-700 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-sky-400"
                />
                {editingSlot?.has_key && (
                  <button
                    type="button"
                    onClick={() => handleClearKey(editingSlot.id)}
                    className="px-3.5 py-2 text-xs font-medium text-rose-300 border border-rose-500/50 hover:bg-rose-950/60 rounded-lg cursor-pointer whitespace-nowrap"
                  >
                    Rút key (về empty)
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Manual model pricing table */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-semibold text-slate-300">
                Danh sách model & đơn giá nhập tay ($ / 1 triệu token)
              </label>
              <button
                type="button"
                onClick={() =>
                  setModels([
                    ...models,
                    { id: '', input_price_per_mtok: 0, output_price_per_mtok: 0, context_window: 128000 },
                  ])
                }
                className="text-xs font-medium text-sky-300 hover:text-sky-200 underline cursor-pointer"
              >
                + Thêm model
              </button>
            </div>
            <div className="space-y-2">
              {models.map((m, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                  <input
                    type="text"
                    placeholder="Model ID do nhà cung cấp công bố"
                    value={m.id}
                    onChange={(e) => {
                      const next = [...models];
                      next[idx] = { ...next[idx], id: e.target.value };
                      setModels(next);
                    }}
                    className="col-span-12 sm:col-span-5 px-2.5 py-1.5 text-xs font-mono bg-slate-950 border border-slate-700 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-sky-400"
                  />
                  <input
                    type="number"
                    step="0.01"
                    placeholder="In $/1M"
                    value={m.input_price_per_mtok}
                    onChange={(e) => {
                      const next = [...models];
                      next[idx] = { ...next[idx], input_price_per_mtok: Number(e.target.value) };
                      setModels(next);
                    }}
                    className="col-span-4 sm:col-span-2 px-2.5 py-1.5 text-xs font-mono tabular-nums bg-slate-950 border border-slate-700 text-slate-100 rounded-lg focus:outline-none focus:border-sky-400"
                  />
                  <input
                    type="number"
                    step="0.01"
                    placeholder="Out $/1M"
                    value={m.output_price_per_mtok}
                    onChange={(e) => {
                      const next = [...models];
                      next[idx] = { ...next[idx], output_price_per_mtok: Number(e.target.value) };
                      setModels(next);
                    }}
                    className="col-span-4 sm:col-span-2 px-2.5 py-1.5 text-xs font-mono tabular-nums bg-slate-950 border border-slate-700 text-slate-100 rounded-lg focus:outline-none focus:border-sky-400"
                  />
                  <input
                    type="number"
                    placeholder="Context"
                    value={m.context_window}
                    onChange={(e) => {
                      const next = [...models];
                      next[idx] = { ...next[idx], context_window: Number(e.target.value) };
                      setModels(next);
                    }}
                    className="col-span-3 sm:col-span-2 px-2.5 py-1.5 text-xs font-mono tabular-nums bg-slate-950 border border-slate-700 text-slate-100 rounded-lg focus:outline-none focus:border-sky-400"
                  />
                  <button
                    type="button"
                    onClick={() => setModels(models.filter((_, i) => i !== idx))}
                    className="col-span-1 text-xs text-rose-400 hover:text-rose-300 hover:underline cursor-pointer text-right"
                  >
                    Xóa
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-800">
            {editingSlot && editingSlot.adapter !== 'mock' ? (
              <button
                type="button"
                onClick={() => handleDeleteSlot(editingSlot.id)}
                className="text-xs font-medium text-rose-400 hover:text-rose-300 hover:underline cursor-pointer"
              >
                Xóa slot này
              </button>
            ) : (
              <span />
            )}
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 text-xs sm:text-sm font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg cursor-pointer transition-colors"
            >
              {saving ? 'Đang lưu...' : 'Lưu slot API'}
            </button>
          </div>
        </form>
      )}

      {/* System Budget & Security Settings */}
      <form onSubmit={handleSaveSettings} className="bg-[#0C1426] border border-slate-800 rounded-xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-display text-sm font-semibold text-slate-50">
            Cài đặt ngưỡng cảnh báo ngân sách & bảo mật cục bộ
          </h2>
          <span className="text-xs text-slate-400">
            Cảnh báo đỏ sẽ hiện trên Dashboard khi chi phí vượt ngưỡng này
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="settings-warn-percent" className="block text-xs text-slate-300">
                Ngưỡng cảnh báo ngân sách (%)
              </label>
              <span className="font-mono text-xs font-semibold text-rose-300 tabular-nums">
                {Math.min(99, Math.max(10, Number(warnPercent) || 80))}%
              </span>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="range"
                min="10"
                max="99"
                step="1"
                value={Math.min(99, Math.max(10, Number(warnPercent) || 80))}
                onChange={(e) => setWarnPercent(e.target.value)}
                aria-label="Thanh trượt ngưỡng cảnh báo ngân sách"
                className="flex-1 accent-rose-500 cursor-pointer"
              />
              <input
                id="settings-warn-percent"
                type="number"
                step="1"
                min="10"
                max="99"
                value={warnPercent}
                onChange={(e) => setWarnPercent(e.target.value)}
                className="w-16 px-2 py-1.5 text-sm font-mono text-right tabular-nums bg-slate-950 border border-slate-700 text-slate-100 rounded-lg focus:outline-none focus:border-sky-400"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1">Ngân sách mặc định mỗi yêu cầu (USD)</label>
            <input
              type="number"
              step="0.05"
              min="0.05"
              value={defaultBudget}
              onChange={(e) => setDefaultBudget(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-slate-950 border border-slate-700 text-slate-100 rounded-lg focus:outline-none focus:border-sky-400"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1">
              Mật khẩu đăng nhập {authEnabled ? '(đang bật — nhập để đổi)' : '(tùy chọn)'}
            </label>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Để trống nếu không đổi"
              className="w-full px-3 py-2 text-sm bg-slate-950 border border-slate-700 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-sky-400"
            />
          </div>
        </div>

        {knownProjects.length > 0 && (() => {
          const labels = disambiguateProjectPaths(knownProjects);
          return (
            <div className="pt-3 border-t border-slate-800 space-y-2.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-xs font-semibold text-slate-200">
                  Hạn mức ngân sách theo dự án code (USD)
                </span>
                <span className="text-[11px] text-slate-400">
                  Để trống để tự động cộng từ ngân sách các task của dự án
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {knownProjects.map((proj) => {
                  const shortLabel = labels.get(proj) || getProjectShortName(proj);
                  return (
                    <div
                      key={proj}
                      className="flex items-center justify-between gap-3 px-3 py-2 bg-slate-950/70 border border-slate-800 rounded-lg"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-slate-100 truncate">{shortLabel}</div>
                        <div className="font-mono text-[11px] text-slate-400 truncate" title={proj}>
                          {formatCompactMiddlePath(proj, 36)}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <span className="font-mono text-xs text-slate-400">$</span>
                        <input
                          type="number"
                          min="0"
                          step="0.1"
                          placeholder="Tự động"
                          value={projectBudgets[proj] ?? ''}
                          onChange={(e) =>
                            setProjectBudgets((prev) => ({
                              ...prev,
                              [proj]: e.target.value,
                            }))
                          }
                          aria-label={`Hạn mức USD cho ${shortLabel}`}
                          className="w-24 px-2 py-1 text-xs font-mono tabular-nums bg-slate-900 border border-slate-700 text-slate-100 placeholder:text-slate-500 rounded-md focus:outline-none focus:border-sky-400"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })()}

        <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-800">
          {authEnabled ? (
            <button
              type="button"
              onClick={handleRemovePassword}
              className="text-xs text-rose-400 hover:text-rose-300 hover:underline cursor-pointer"
            >
              Tắt khóa mật khẩu
            </button>
          ) : (
            <span className="text-xs text-slate-400">Mật khẩu được lưu dưới dạng scrypt hash trong bảng settings.</span>
          )}
          <button
            type="submit"
            className="px-4 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg cursor-pointer whitespace-nowrap transition-colors"
          >
            Lưu cài đặt
          </button>
        </div>
      </form>
    </div>
  );
};
