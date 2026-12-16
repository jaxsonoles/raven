import { describe, expect, it } from 'vitest';

import { average, groupMetrics, humanize, setsGuide, signed } from './trends';

describe('groupMetrics', () => {
  it('makes one sorted series per metric and source', () => {
    const rows = [
      { date: '2026-12-02', source: 'whoop', metric: 'recovery', value: 70, unit: '%' },
      { date: '2026-12-01', source: 'whoop', metric: 'recovery', value: 50, unit: '%' },
      { date: '2026-12-01', source: 'manual', metric: 'sleep_hours', value: 7, unit: 'h' },
      { date: '2026-12-01', source: 'manual', metric: 'sleep_hours', value: 7.5, unit: 'h' },
      { date: '2026-12-03', source: 'whoop', metric: 'recovery', value: Number.NaN, unit: '%' },
    ];
    expect(groupMetrics(rows)).toEqual([
      { metric: 'recovery', source: 'whoop', unit: '%', points: [{ date: '2026-12-01', value: 50 }, { date: '2026-12-02', value: 70 }] },
      { metric: 'sleep_hours', source: 'manual', unit: 'h', points: [{ date: '2026-12-01', value: 7.5 }] },
    ]);
  });
});

describe('helpers', () => {
  it('humanizes ids', () => expect(humanize('hip_flexors')).toBe('Hip flexors'));
  it('words sets against the range', () => {
    expect(setsGuide(4)).toBe('6 under the usual range');
    expect(setsGuide(10)).toBe('In the usual range');
    expect(setsGuide(22.5)).toBe('2.5 over the usual range');
  });
  it('averages and signs', () => {
    expect(average([])).toBeNull();
    expect(average([1, 2, Number.NaN])).toBe(1.5);
    expect(signed(0.44)).toBe('+0.4');
    expect(signed(-1.25, 1)).toBe('-1.3');
    expect(signed(-0.01)).toBe('0');
  });
});
