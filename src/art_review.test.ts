import { describe, expect, test } from 'bun:test';

import { makeResponse, runOneShotReview } from './art_review';

describe('art_review deterministic heuristics', () => {
  test('borderline thesis downgrades with non-empty challenge points', () => {
    const out = makeResponse({
      mode: 'a11_5_review',
      thesis: {
        thesis_id: 'borderline-1',
        scope_key: 'equity:AAA',
        direction: 'bullish',
        conviction: 0.47,
        primary_horizon_days: 21,
        drivers: ['single catalyst'],
        quant_signals: [{ signal_id: 'trend_20_50', value: 0.5 }],
        risks: ['market risk'],
        narrative: 'Potential setup but limited depth in evidence.',
      },
      max_iterations: 2,
    });

    expect(out.recommendation).toBe('downgrade');
    expect(out.adjusted_confidence_multiplier).toBeLessThan(1);
    expect(out.challenge_points.length).toBeGreaterThan(0);
    expect(out.challenge_points.join(' ')).toContain('Conviction is below 0.50');
  });

  test('strong thesis can keep', () => {
    const out = makeResponse({
      mode: 'a11_5_review',
      thesis: {
        thesis_id: 'strong-1',
        scope_key: 'equity:MSFT',
        direction: 'bullish',
        conviction: 0.82,
        primary_horizon_days: 5,
        drivers: ['earnings momentum', 'relative strength'],
        quant_signals: [
          { signal_id: 'trend_20_50', value: 0.9 },
          { signal_id: 'momentum_63', value: 0.8 },
        ],
        risks: ['macro reversal', 'valuation compression'],
        narrative: 'Multiple aligned catalysts and strong trend confirmation support the thesis.',
      },
      max_iterations: 2,
    });

    expect(out.recommendation).toBe('keep');
    expect(out.adjusted_confidence_multiplier).toBe(1);
    expect(out.supporting_points.length).toBeGreaterThan(0);
    expect(out.challenge_points).toEqual([]);
  });

  test('output is stable across repeated runs', async () => {
    const payload = JSON.stringify({
      mode: 'a11_5_review',
      thesis: {
        thesis_id: 'stable-1',
        scope_key: 'equity:AAPL',
        direction: 'bearish',
        conviction: 0.41,
        primary_horizon_days: 21,
        drivers: [],
        quant_signals: [],
        risks: [],
        narrative: 'sparse',
      },
      window: { start: null, end: null },
      max_iterations: 2,
    });

    const out1 = await runOneShotReview(payload);
    const out2 = await runOneShotReview(payload);
    expect(out1).toEqual(out2);
  });
});
