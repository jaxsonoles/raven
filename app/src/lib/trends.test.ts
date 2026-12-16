import { describe, expect, it } from 'vitest';

import { average, barLayout, groupMetrics, humanize, setsGuide, signed } from './trends';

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

describe('barLayout', () => {
  it('keeps a single day slim and on the right', () => {
    const l = barLayout(1, 350);
    expect(l.bar).toBe(24);
    expect(l.empty).toBe(6);
    expect(l.x(0)).toBe(313);
    expect(l.at(0)).toBe(0);
    expect(l.at(349)).toBe(0);
  });

  it('fits every bar in the chart and finds the one tapped', () => {
    for (const n of [1, 3, 7, 30, 90, 365]) {
      const l = barLayout(n, 330);
      expect(l.x(0)).toBeGreaterThanOrEqual(0);
      expect(l.x(n - 1) + l.bar).toBeLessThanOrEqual(330);
      for (let i = 0; i < n; i++) expect(l.at(l.x(i) + l.bar / 2)).toBe(i);
    }
  });
});
