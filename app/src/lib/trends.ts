/** Shaping /progress data for display. */
import type { MetricRow } from '../api/types';

export type { MetricRow };
export type MetricSeries = { metric: string; source: string; unit: string; points: { date: string; value: number }[] };

/** One series per metric and source, dates in order, last value per day wins. Works for any metric the server sends. */
export function groupMetrics(rows: readonly MetricRow[]): MetricSeries[] {
  const map = new Map<string, MetricSeries & { byDay: Map<string, number> }>();
  for (const r of rows) {
    if (!Number.isFinite(r.value)) continue;
    const key = `${r.metric}|${r.source}`;
    const s = map.get(key) ?? { metric: r.metric, source: r.source, unit: r.unit, points: [], byDay: new Map() };
    s.byDay.set(r.date, r.value);
    if (r.unit) s.unit = r.unit;
    map.set(key, s);
  }
  return [...map.values()]
    .map(({ byDay, ...s }) => ({ ...s, points: [...byDay].sort(([a], [b]) => a.localeCompare(b)).map(([date, value]) => ({ date, value })) }))
    .sort((a, b) => a.metric.localeCompare(b.metric) || a.source.localeCompare(b.source));
}

/** "hip_flexors" → "Hip flexors". */
export const humanize = (id: string) => {
  const t = id.replace(/[_-]+/g, ' ').trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
};

/** Weekly hard sets against the usual 10-20 guidance. */
export function setsGuide(sets: number, low = 10, high = 20): string {
  if (sets < low) return `${trim(low - sets)} under the usual range`;
  if (sets > high) return `${trim(sets - high)} over the usual range`;
  return 'In the usual range';
}

export function average(values: readonly number[]): number | null {
  const ok = values.filter(Number.isFinite);
  return ok.length ? ok.reduce((a, b) => a + b, 0) / ok.length : null;
}

/** "+0.4", "-1.2", "0" */
export function signed(n: number, places = 1): string {
  const r = Number(n.toFixed(places));
  return r > 0 ? `+${r}` : String(r === 0 ? 0 : r);
}

/** Bar positions in a chart `width` wide: newest on the right, at least a week of slots so a few days don't fill the chart. */
export function barLayout(count: number, width: number) {
  const slots = Math.max(7, count);
  const slot = width / slots;
  const bar = Math.min(24, slot * 0.75);
  const empty = slots - count;
  return {
    bar, empty,
    x: (i: number) => (empty + i) * slot + (slot - bar) / 2,
    at: (px: number) => Math.max(0, Math.min(count - 1, Math.floor(px / slot) - empty)),
  };
}

const trim = (n: number) => String(Number(n.toFixed(1)));
