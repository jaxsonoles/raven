import { describe, expect, it } from 'vitest';

import { byTier, cautions, customId, filterSupplements, monthlyCost, shortDose } from './supplement-info';

const s = (name: string, tier: 1 | 2 | 3 | 4, best_for: string[] = [], summary = '') => ({ name, tier, best_for, summary, category: 'health' });

describe('supplements', () => {
  it('lists cautions with plain prefixes', () => {
    expect(cautions({ avoid_if: ['Kidney disease'], interactions: ['Blood thinners'] })).toEqual(['Avoid if: Kidney disease', 'Interacts with: Blood thinners']);
    expect(cautions({ avoid_if: [], interactions: [] })).toEqual([]);
  });
  it('filters by words and goal', () => {
    const list = [s('Creatine', 1, ['strength']), s('Fish oil', 2, ['health'], 'Omega-3 fats'), s('Ashwagandha', 3)];
    expect(filterSupplements(list, '', null)).toHaveLength(3);
    expect(filterSupplements(list, 'omega', null).map((x) => x.name)).toEqual(['Fish oil']);
    expect(filterSupplements(list, 'CRE', 'strength').map((x) => x.name)).toEqual(['Creatine']);
    expect(filterSupplements(list, 'cre', 'health')).toEqual([]);
  });
  it('groups by tier and skips empty tiers', () => {
    const groups = byTier([s('A', 3), s('B', 1), s('C', 3)]);
    expect(groups.map((g) => [g.tier, g.items.map((x) => x.name)])).toEqual([[1, ['B']], [3, ['A', 'C']]]);
  });
  it('words cost', () => {
    expect(monthlyCost(null)).toBe('');
    expect(monthlyCost(9.6)).toBe('about $10/month');
  });
});

it('makes the same id for your own supplement as the server does', () => {
  expect(customId('  Fish oil (EPA/DHA)! ')).toBe('custom-fish-oil-epa-dha');
  expect(customId('Magnesium glycinate')).toBe('custom-magnesium-glycinate');
  expect(customId('!!!')).toBe('custom-item');
  expect(customId(`${'a'.repeat(39)} b`)).toBe(`custom-${'a'.repeat(39)}`);
});

it('shortens a catalog dose to its first clause', () => {
  expect(shortDose('3-5 g/day (about 0.1 g/kg); very large people 5-10 g/day.')).toBe('3-5 g/day');
  expect(shortDose('1-2 g EPA+DHA daily. Take with food.')).toBe('1-2 g EPA+DHA daily');
  expect(shortDose('200 mg')).toBe('200 mg');
  expect(shortDose('')).toBe('');
});
