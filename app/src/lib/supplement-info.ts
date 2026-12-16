/** Plain wording for the supplement catalog and plan. */
import type { Supplement } from '@/api/types';

export const TIERS: Record<Supplement['tier'], { name: string; detail: string }> = {
  1: { name: 'Worth it', detail: 'Useful for most adults who train.' },
  2: { name: 'Worth it if…', detail: 'Useful when a specific situation applies to you.' },
  3: { name: 'Optional at best', detail: 'Small, mixed or unproven benefits. Most people can skip it.' },
  4: { name: 'Skip', detail: 'The evidence says it does little, or the risk outweighs it.' },
};

export const EVIDENCE: Record<Supplement['evidence'], string> = {
  Strong: 'Strong evidence: many good trials agree.',
  Moderate: 'Moderate evidence: several trials, mostly consistent.',
  Limited: 'Limited evidence: few or small studies so far.',
  Weak: 'Optional at best: little good research, or results conflict.',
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

export const monthlyCost = (usd: number | null) => (usd == null ? '' : `about $${Math.round(usd)}/month`);
