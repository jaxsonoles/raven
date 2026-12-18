import { describe, expect, it } from 'vitest';

import type { FoodIdea, FoodItem, NextMeal, Recommendation } from '@/api/types';
import { readPrefill } from './food';
import { currentMeal, IDEA_BASIS, ideaLabel, ideaMacros, ideaPrefill, mealAim, upNextPlan, visibleIdeas } from './next-meal';

const item: FoodItem = {
  name: 'Chicken breast', food_id: 'chicken_breast', grams: 170, kcal: 280, protein_g: 52, carbs_g: 0, fat_g: 6, fiber_g: 0, confidence: 'high',
};

const makeIdea = (title: string, source: FoodIdea['source'] = 'idea'): FoodIdea => ({
  title,
  portions: '6 oz chicken breast, 1 cup rice',
  why: source === 'yours' ? "You've had this 3 times" : '52 g protein, quick',
  source,
  items: [item],
  kcal: 540.4,
  protein_g: 52.2,
  carbs_g: 45,
  fat_g: 7,
  fiber_g: 2,
});

const meal: NextMeal = {
  slot: 'dinner',
  hour: 19,
  title: 'Dinner',
  note: 'You have 650 kcal and 45 g protein left for today.',
  kcal: 650,
  protein_g: 45,
  ideas: [makeIdea('Chicken and rice', 'yours'), makeIdea('Salmon bowl')],
};

const rec = (kind: Recommendation['kind'], title: string = kind): Recommendation => ({ kind, title, detail: `${title} detail`, to: null });

describe('upNextPlan', () => {
  it('places safety first, hides workout and food when next_meal is shown on today', () => {
    const recs = [rec('weight'), rec('food'), rec('workout'), rec('safety', 'Check intake'), rec('supplement')];
    const plan = upNextPlan(recs, meal, true);
    expect(plan.visible).toBe(true);
    expect(plan.meal).toBe(meal);
    expect(plan.safety.map((r) => r.kind)).toEqual(['safety']);
    expect(plan.other.map((r) => r.kind)).toEqual(['weight', 'supplement']);
  });

  it('shows the card when only next_meal is present', () => {
    const plan = upNextPlan([rec('workout'), rec('food')], meal, true);
    expect(plan).toEqual({ safety: [], meal, other: [], visible: true });
  });

  it('keeps food recs when next_meal is null or missing on today', () => {
    const recs = [rec('food'), rec('workout'), rec('weight')];
    const withNull = upNextPlan(recs, null, true);
    expect(withNull.meal).toBeNull();
    expect(withNull.other.map((r) => r.kind)).toEqual(['food', 'weight']);
    expect(withNull.visible).toBe(true);

    const withUndefined = upNextPlan(recs, undefined, true);
    expect(withUndefined.other.map((r) => r.kind)).toEqual(['food', 'weight']);
  });

  it('keeps food and workout recs and hides next_meal on past days', () => {
    const recs = [rec('workout'), rec('food'), rec('weight')];
    const plan = upNextPlan(recs, meal, false);
    expect(plan.meal).toBeNull();
    expect(plan.other.map((r) => r.kind)).toEqual(['workout', 'food', 'weight']);
    expect(plan.visible).toBe(true);
  });

  it('hides the card when nothing would appear in it', () => {
    expect(upNextPlan([], null, true).visible).toBe(false);
    expect(upNextPlan([rec('workout')], null, true).visible).toBe(false);
  });
});

describe('currentMeal', () => {
  it('shows a meal worked out for this hour', () => {
    expect(currentMeal(meal, 19, false)).toBe(meal);
  });

  it('hides a copy from another hour, so breakfast is not suggested at dinner', () => {
    expect(currentMeal({ ...meal, slot: 'breakfast', hour: 8 }, 19, false)).toBeNull();
  });

  it('hides a copy saved before the hour was sent', () => {
    const { hour: _hour, ...old } = meal;
    expect(currentMeal(old as NextMeal, 19, false)).toBeNull();
  });

  it('hides the meal when the refresh failed, and when there is none', () => {
    expect(currentMeal(meal, 19, true)).toBeNull();
    expect(currentMeal(null, 19, false)).toBeNull();
    expect(currentMeal(undefined, 19, false)).toBeNull();
  });
});

describe('mealAim', () => {
  it('formats kcal and protein, omitting zero values', () => {
    expect(mealAim({ kcal: 650, protein_g: 45 })).toBe('Aim for about 650 kcal · 45 g protein');
    expect(mealAim({ kcal: 0, protein_g: 0 })).toBeNull();
    expect(mealAim({ kcal: 400, protein_g: 0 })).toBe('Aim for about 400 kcal');
    expect(mealAim({ kcal: 0, protein_g: 35 })).toBe('Aim for about 35 g protein');
  });
});

describe('visibleIdeas', () => {
  const six = ['A', 'B', 'C', 'D', 'E', 'F'].map((t) => makeIdea(t));

  it('shows up to three ideas by default and all when expanded', () => {
    expect(visibleIdeas([], false)).toEqual({ items: [], hasMore: false });
    expect(visibleIdeas(six.slice(0, 3), false)).toEqual({ items: six.slice(0, 3), hasMore: false });
    expect(visibleIdeas(six, false)).toEqual({ items: six.slice(0, 3), hasMore: true });
    expect(visibleIdeas(six, true)).toEqual({ items: six, hasMore: true });
  });
});

describe('ideaPrefill', () => {
  it('maps yours to repeat and idea to manual with the suggested slot and basis', () => {
    const yours = ideaPrefill(makeIdea('Chicken and rice', 'yours'), 'dinner');
    expect(yours).toEqual({
      title: 'Chicken and rice',
      slot: 'dinner',
      items: [item],
      source: 'repeat',
      basis: IDEA_BASIS,
    });

    const builtIn = ideaPrefill(makeIdea('Greek yogurt bowl', 'idea'), 'snack');
    expect(builtIn.source).toBe('manual');
    expect(builtIn.slot).toBe('snack');
    expect(builtIn.basis).toBe(IDEA_BASIS);

    // Round-trip through readPrefill keeps the suggested slot regardless of current hour.
    const parsed = readPrefill(JSON.stringify(yours), 9);
    expect(parsed?.slot).toBe('dinner');
    expect(parsed?.source).toBe('repeat');
    expect(parsed?.basis).toBe(IDEA_BASIS);
  });
});

describe('ideaLabel', () => {
  it('says everything the row shows', () => {
    expect(ideaLabel(makeIdea('Chicken and rice'))).toBe('Chicken and rice. 6 oz chicken breast, 1 cup rice. 540 kcal, 52 g protein. 52 g protein, quick');
  });
});

it('writes thousands with a comma', () => {
  expect(ideaMacros({ kcal: 1014.6, protein_g: 88 })).toBe('1,015 kcal · 88 g protein');
  expect(mealAim({ kcal: 1240, protein_g: 60 })).toBe('Aim for about 1,240 kcal · 60 g protein');
});
