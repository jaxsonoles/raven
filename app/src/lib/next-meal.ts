/** Pure decisions for the "Up next" card on Today. */
import type { FoodIdea, NextMeal, Recommendation, Slot } from '@/api/types';
import type { MealPrefill } from './food';

export const INITIAL_IDEAS = 3;
export const IDEA_BASIS = 'Suggested portions. Change them to what you had.';

/**
 * Decides what the "Up next" card shows and in what order:
 * safety items first, then the next meal (today only), then other recommendations.
 * Food recommendations are hidden only when the next-meal block replaces them.
 */
export function upNextPlan(
  recommendations: readonly Recommendation[],
  nextMeal: NextMeal | null | undefined,
  isToday: boolean,
): { safety: Recommendation[]; meal: NextMeal | null; other: Recommendation[]; visible: boolean } {
  const meal = isToday && nextMeal ? nextMeal : null;
  const kept = recommendations.filter((r) => {
    if (isToday && r.kind === 'workout') return false;
    if (meal && r.kind === 'food') return false;
    return true;
  });
  const safety = kept.filter((r) => r.kind === 'safety');
  const other = kept.filter((r) => r.kind !== 'safety');
  return { safety, meal, other, visible: safety.length > 0 || meal !== null || other.length > 0 };
}

/**
 * The meal to show, or null when it was worked out for another hour or the refresh failed. A saved copy shows first while
 * the day reloads, and one from this morning would suggest breakfast at dinner time and log dinner as breakfast.
 */
export function currentMeal(nextMeal: NextMeal | null | undefined, hour: number, failed: boolean): NextMeal | null {
  return nextMeal && !failed && nextMeal.hour === hour ? nextMeal : null;
}

/** "Aim for about 650 kcal · 45 g protein", or null when both targets are 0. */
export function mealAim(meal: Pick<NextMeal, 'kcal' | 'protein_g'>): string | null {
  const kcal = Math.round(meal.kcal);
  const protein = Math.round(meal.protein_g);
  const parts: string[] = [];
  if (kcal > 0) parts.push(`${kcal.toLocaleString('en-US')} kcal`);
  if (protein > 0) parts.push(`${protein} g protein`);
  return parts.length ? `Aim for about ${parts.join(' · ')}` : null;
}

/** Shows the first three ideas until expanded. */
export function visibleIdeas<T>(ideas: readonly T[] | null | undefined, expanded: boolean): { items: readonly T[]; hasMore: boolean } {
  const list = ideas ?? [];
  return { items: expanded ? list : list.slice(0, INITIAL_IDEAS), hasMore: list.length > INITIAL_IDEAS };
}

/** Turns a suggested food into a review prefill for /log-food. */
export function ideaPrefill(idea: FoodIdea, slot: Slot): MealPrefill {
  return {
    title: idea.title,
    slot,
    items: idea.items,
    source: idea.source === 'yours' ? 'repeat' : 'manual',
    basis: IDEA_BASIS,
  };
}

/** "1,015 kcal · 88 g protein" */
export const ideaMacros = (idea: Pick<FoodIdea, 'kcal' | 'protein_g'>): string =>
  `${Math.round(idea.kcal).toLocaleString('en-US')} kcal · ${Math.round(idea.protein_g)} g protein`;

/** Spoken label for an idea row. It replaces the row's own text, so it says everything the row shows. */
export function ideaLabel(idea: Pick<FoodIdea, 'title' | 'portions' | 'why' | 'kcal' | 'protein_g'>): string {
  return [idea.title, idea.portions, ideaMacros(idea).replace(' ·', ','), idea.why].filter(Boolean).join('. ');
}
