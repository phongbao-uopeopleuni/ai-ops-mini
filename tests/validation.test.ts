import assert from 'node:assert/strict';
import test from 'node:test';

import { parseFiniteNumber, validateProviderModels } from '../src/server/validation.ts';

test('parseFiniteNumber rejects NaN and infinity', () => {
  assert.equal(parseFiniteNumber('abc', { field: 'budget', min: 0 }).ok, false);
  assert.equal(parseFiniteNumber(Infinity, { field: 'budget', min: 0 }).ok, false);
});

test('parseFiniteNumber applies defaults and numeric boundaries', () => {
  assert.deepEqual(parseFiniteNumber(undefined, { field: 'limit', defaultValue: 120, min: 10, max: 300 }), {
    ok: true,
    value: 120,
  });
  assert.equal(parseFiniteNumber(0, { field: 'budget', min: 0.01 }).ok, false);
  assert.equal(parseFiniteNumber(301, { field: 'limit', max: 300 }).ok, false);
});

test('validateProviderModels normalizes valid model configuration', () => {
  const result = validateProviderModels([
    {
      id: ' model-a ',
      input_price_per_mtok: '0.15',
      output_price_per_mtok: 0.6,
      context_window: 128000.9,
    },
  ]);

  assert.deepEqual(result, {
    ok: true,
    value: [
      {
        id: 'model-a',
        input_price_per_mtok: 0.15,
        output_price_per_mtok: 0.6,
        context_window: 128000,
      },
    ],
  });
});

test('validateProviderModels rejects invalid prices and duplicate ids', () => {
  assert.equal(
    validateProviderModels([
      { id: 'bad', input_price_per_mtok: -1, output_price_per_mtok: 1, context_window: 1000 },
    ]).ok,
    false,
  );
  assert.equal(
    validateProviderModels([
      { id: 'same', input_price_per_mtok: 0, output_price_per_mtok: 0, context_window: 1000 },
      { id: 'same', input_price_per_mtok: 0, output_price_per_mtok: 0, context_window: 1000 },
    ]).ok,
    false,
  );
});
