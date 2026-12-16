import { describe, expect, it } from 'vitest';

import { handledKey, readActions } from './coach-actions';

const egg = { name: 'Egg', grams: 100, kcal: 143, protein_g: 12.6, carbs_g: 0.7, fat_g: 9.5, fiber_g: 0, confidence: 'high' };

describe('readActions', () => {
  it('reads food and weight actions', () => {
    const out = readActions([{ type: 'log_food', title: 'Eggs', slot: 'breakfast', items: [egg] }, { type: 'log_weight', kg: 82.7 }]);
    expect(out).toEqual([{ type: 'log_food', title: 'Eggs', slot: 'breakfast', items: [egg] }, { type: 'log_weight', kg: 82.7 }]);
  });
  it('drops malformed entries and fills gaps', () => {
    const out = readActions([{ type: 'log_food', items: [] }, { type: 'log_weight', kg: 'x' }, { type: 'log_weight', kg: 900 }, { type: 'log_food', slot: 'brunch', items: [egg, { name: 1 }] }, { type: 'other' }]);
    expect(out).toEqual([{ type: 'log_food', title: 'Egg', slot: 'snack', items: [egg] }]);
    expect(readActions(undefined)).toEqual([]);
  });
  it('fills missing macros with 0 so the server accepts the meal', () => {
    const [food] = readActions([{ type: 'log_food', title: 'Toast', slot: 'breakfast', items: [{ name: 'Toast', grams: 40, kcal: 110 }] }]);
    expect(food).toMatchObject({ items: [{ name: 'Toast', grams: 40, kcal: 110, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: 0 }] });
  });
});

it('keys handled actions by message and time', () => {
  expect(handledKey({ id: 4, created_at: '2026-12-15T10:00:00' }, 'log_food')).toBe('4@2026-12-15T10:00:00:log_food');
});
