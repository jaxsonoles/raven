/** Plain wording for the supplement catalog and plan. */
import type { Supplement } from '@/api/types';

export const TIERS: Record<Supplement['tier'], { name: string; detail: string }> = {
  1: { name: 'Worth it', detail: 'For most adults who train.' },
  2: { name: 'Worth it if…', detail: 'Only in certain situations.' },
  3: { name: 'Optional at best', detail: 'Small or unproven benefit.' },
  4: { name: 'Skip', detail: 'Does little, or the risk outweighs it.' },
};

export const EVIDENCE: Record<Supplement['evidence'], string> = {
  Strong: 'Strong evidence: many good trials agree.',
  Moderate: 'Moderate evidence: several mostly consistent trials.',
  Limited: 'Limited evidence: few or small studies.',
  Weak: 'Weak evidence: little research, or it conflicts.',
};

export const PRIORITY: Record<'start_now' | 'consider' | 'ask_doctor_first', string> = {
  start_now: 'Start now',
  consider: 'Worth considering',
  ask_doctor_first: 'Ask your doctor first',
};

export const GOALS = [
  { value: 'lose_fat', label: 'Lose fat' }, { value: 'build_muscle', label: 'Build muscle' }, { value: 'recomp', label: 'Recomp' },
  { value: 'strength', label: 'Strength' }, { value: 'endurance', label: 'Endurance' }, { value: 'health', label: 'Health' },
] as const;

/** Everything a person should read before adding it. Empty when there's nothing to warn about. */
export function cautions(s: Pick<Supplement, 'avoid_if' | 'interactions'>): string[] {
  return [...s.avoid_if.map((x) => `Avoid if: ${x}`), ...s.interactions.map((x) => `Interacts with: ${x}`)];
}

export function filterSupplements<T extends Pick<Supplement, 'name' | 'category' | 'summary' | 'best_for'>>(list: readonly T[], query: string, goal: string | null): T[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return list.filter((s) => (!goal || s.best_for.includes(goal)) && words.every((w) => `${s.name} ${s.category} ${s.summary}`.toLowerCase().includes(w)));
}

export function byTier<T extends Pick<Supplement, 'tier'>>(list: readonly T[]): { tier: Supplement['tier']; items: T[] }[] {
  return ([1, 2, 3, 4] as const).map((tier) => ({ tier, items: list.filter((s) => s.tier === tier) })).filter((g) => g.items.length);
}

/** A catalog dose can be a paragraph. For a one-line row: "3-5 g/day (about 0.1 g/kg); …" → "3-5 g/day". */
export const shortDose = (dose: string) => dose.split(/[;(]|\.\s/)[0]!.trim().replace(/[.,]$/, '');

/** The id for a supplement of your own. Same rule as custom_id() on the server, so a name always gives the same id. */
export function customId(name: string): string {
  return `custom-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '') || 'item'}`;
}

export const monthlyCost = (usd: number | null) => (usd == null ? '' : `about $${Math.round(usd)}/month`);
