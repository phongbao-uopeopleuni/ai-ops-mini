import React from 'react';
import type { AdapterType, ProviderStatus } from '../shared/types.ts';
import { getProviderStatusMeta } from '../utils/format.ts';

interface ProviderIdentityProps {
  name: string;
  adapter: AdapterType;
  status: ProviderStatus;
  compact?: boolean;
  titleAs?: 'h2' | 'span';
}

export function getAdapterDisplayLabel(adapter: AdapterType): string {
  if (adapter === 'anthropic') return 'Anthropic';
  if (adapter === 'openai_compatible') return 'OpenAI-compatible';
  return 'Mock';
}

export const ProviderIdentity: React.FC<ProviderIdentityProps> = ({
  name,
  adapter,
  status,
  compact = false,
  titleAs = 'span',
}) => {
  const meta = getProviderStatusMeta(status);
  const Title = titleAs;

  return (
    <div className="min-w-0">
      <div className="flex items-center gap-2 min-w-0">
        <span
          className={`${compact ? 'w-2 h-2' : 'w-2.5 h-2.5'} rounded-full shrink-0 ${meta.dotClass}`}
          aria-hidden="true"
        />
        <Title className={`${compact ? 'text-xs' : 'text-sm'} font-semibold text-slate-100 truncate`}>
          {name}
        </Title>
        <span className="text-slate-600" aria-hidden="true">·</span>
        <span className={`${compact ? 'text-[11px]' : 'text-xs'} font-mono text-slate-400 shrink-0`}>
          {getAdapterDisplayLabel(adapter)}
        </span>
      </div>
      <div className={`${compact ? 'mt-0.5 pl-4 text-[11px]' : 'mt-1 pl-[18px] text-xs'} font-medium ${meta.textClass}`}>
        {meta.label}
      </div>
    </div>
  );
};

interface ProviderConnectionActionProps {
  canTest: boolean;
  testing: boolean;
  disabled?: boolean;
  compact?: boolean;
  onTest: () => void;
  onConfigure: () => void;
}

export const ProviderConnectionAction: React.FC<ProviderConnectionActionProps> = ({
  canTest,
  testing,
  disabled = false,
  compact = false,
  onTest,
  onConfigure,
}) => {
  const sizeClass = compact ? 'px-2.5 py-1 text-[11px]' : 'py-2 px-3 text-xs';

  if (!canTest) {
    return (
      <button
        type="button"
        onClick={onConfigure}
        className={`${sizeClass} font-semibold text-sky-300 bg-slate-950/60 hover:bg-slate-900 border border-slate-700 hover:border-sky-400/60 rounded-lg transition-colors cursor-pointer whitespace-nowrap`}
      >
        Cắm API key
      </button>
    );
  }

  return (
    <button
      type="button"
      disabled={testing || disabled}
      onClick={onTest}
      className={`${sizeClass} font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 disabled:opacity-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap`}
    >
      {testing ? 'Đang kiểm tra...' : 'Kiểm tra kết nối'}
    </button>
  );
};
