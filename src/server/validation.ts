import type { ProviderModelConfig } from '../shared/types.ts';

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

interface NumberOptions {
  field: string;
  defaultValue?: number;
  min?: number;
  max?: number;
  integer?: boolean;
}

export function parseFiniteNumber(value: unknown, options: NumberOptions): ValidationResult<number> {
  const candidate = value === undefined || value === null || value === '' ? options.defaultValue : Number(value);
  if (candidate === undefined || !Number.isFinite(candidate)) {
    return { ok: false, error: `${options.field} phải là số hữu hạn.` };
  }

  let normalized = candidate;
  if (options.integer) normalized = Math.trunc(normalized);
  if (options.min !== undefined && normalized < options.min) {
    return { ok: false, error: `${options.field} phải lớn hơn hoặc bằng ${options.min}.` };
  }
  if (options.max !== undefined && normalized > options.max) {
    return { ok: false, error: `${options.field} phải nhỏ hơn hoặc bằng ${options.max}.` };
  }
  return { ok: true, value: normalized };
}

export function validateProviderModels(value: unknown): ValidationResult<ProviderModelConfig[]> {
  if (!Array.isArray(value) || value.length === 0) {
    return { ok: false, error: 'Cần khai báo ít nhất 1 model và đơn giá.' };
  }

  const models: ProviderModelConfig[] = [];
  const seenIds = new Set<string>();
  for (const [index, raw] of value.entries()) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { ok: false, error: `Model #${index + 1} không hợp lệ.` };
    }
    const item = raw as Record<string, unknown>;
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    if (!id) return { ok: false, error: `Model #${index + 1} thiếu id.` };
    if (seenIds.has(id)) return { ok: false, error: `Model id "${id}" bị trùng.` };

    const inputPrice = parseFiniteNumber(item.input_price_per_mtok, {
      field: `input_price_per_mtok của ${id}`,
      min: 0,
    });
    if (!inputPrice.ok) return inputPrice;
    const outputPrice = parseFiniteNumber(item.output_price_per_mtok, {
      field: `output_price_per_mtok của ${id}`,
      min: 0,
    });
    if (!outputPrice.ok) return outputPrice;
    const contextWindow = parseFiniteNumber(item.context_window, {
      field: `context_window của ${id}`,
      min: 1,
      integer: true,
    });
    if (!contextWindow.ok) return contextWindow;

    seenIds.add(id);
    models.push({
      id,
      input_price_per_mtok: inputPrice.value,
      output_price_per_mtok: outputPrice.value,
      context_window: contextWindow.value,
    });
  }

  return { ok: true, value: models };
}
