import { describe, expect, it } from 'vitest';

import type { Food, FoodItem, Meal } from '../api/types';
import { bySlot, checkMeal, itemFromFood, kcalEstimate, numText, repeatMeal, scaleItem, slotForHour, totals } from './food';

const egg: FoodItem = { name: 'Egg', grams: 50, kcal: 72, protein_g: 6.3, carbs_g: 0.4, fat_g: 4.8, fiber_g: 0, confidence: 'high' };

describe('scaleItem', () => {
  it('scales every macro with the grams', () => {
    const two = scaleItem(egg, 100);
    expect(two.grams).toBe(100);
    expect(two.kcal).toBeCloseTo(144);
    expect(two.protein_g).toBeCloseTo(12.6);
    expect(two.name).toBe('Egg');
  });
  it('keeps macros when there is nothing to scale from', () => {
    expect(scaleItem({ ...egg, grams: 0 }, 80)).toMatchObject({ grams: 80, kcal: 72 });
  });
  it('ignores NaN', () => {
    expect(scaleItem(egg, NaN)).toBe(egg);
  });
});

it('totals items', () => {
  expect(totals([egg, egg])).toMatchObject({ kcal: 144, fiber_g: 0 });
  expect(totals([]).kcal).toBe(0);
});

it('guesses the slot from the hour', () => {
  expect([3, 7, 12, 16, 19, 23].map(slotForHour)).toEqual(['snack', 'breakfast', 'lunch', 'snack', 'dinner', 'snack']);
});

it('builds an item from a per-100 g food row', () => {
  const rice = { id: 'rice', name: 'White rice', kcal: 130, protein_g: 2.7, carbs_g: 28, fat_g: 0.3, fiber_g: 0.4 } as Food;
  expect(itemFromFood(rice, 150)).toMatchObject({ food_id: 'rice', grams: 150, kcal: 195, carbs_g: 42, confidence: 'high' });
});

describe('kcalEstimate', () => {
  it('states the range', () => expect(kcalEstimate(640, 520, 800, 640)).toBe('about 640 kcal, likely 520-800'));
  it('moves the range with edits', () => expect(kcalEstimate(320, 520, 800, 640)).toBe('about 320 kcal, likely 260-400'));
  it('drops an empty range', () => expect(kcalEstimate(0, 0, 0, 0)).toBe('about 0 kcal'));
});

it('repeats a meal as a new log', () => {
  const m = { id: 'a', logged_at: 'x', date: '2026-01-01', slot: 'lunch', title: 'Bowl', source: 'photo', note: '', photo: 'p.jpg', items: [egg], ...totals([egg]) } as Meal;
  const r = repeatMeal(m, '2026-12-15');
  expect(r).toEqual({ date: '2026-12-15', slot: 'lunch', title: 'Bowl', source: 'repeat', note: '', photo: 'p.jpg', items: [egg] });
  expect(bySlot([m]).map((g) => g.slot)).toEqual(['lunch']);
});

describe('checkMeal', () => {
  it('passes a normal meal', () => expect(checkMeal('Eggs', [egg])).toEqual({ errors: [], warnings: [] }));
  it('blocks what the server would refuse', () => {
    expect(checkMeal(' ', [])).toEqual({ errors: ['Give the meal a name.', 'Add at least one food.'], warnings: [] });
    expect(checkMeal('X', [{ ...egg, kcal: 20000 }]).errors).toEqual(['Egg: calories can be at most 10000.']);
  });
  it('flags unlikely numbers', () => {
    expect(checkMeal('X', [{ ...egg, kcal: 900 }]).warnings).toHaveLength(1);
    expect(checkMeal('X', [{ ...egg, protein_g: 60 }]).warnings).toEqual(['Egg: the macros weigh more than the food.']);
  });
});

it('formats numbers for inputs', () => {
  expect(numText(152.40000001)).toBe('152.4');
  expect(numText(150)).toBe('150');
});
