/** Small decisions behind the Today screen. */
import type { Recommendation } from '@/api/types';

/** "620 kcal left", or neutral "120 kcal over". */
export function leftText(eaten: number, target: number, unit: string): string {
  const diff = Math.round(target - eaten);
  if (diff === 0) return `On target`;
  const sep = unit === 'g' ? '' : ' ';
  return diff > 0 ? `${diff.toLocaleString('en-US')}${sep}${unit} left` : `${(-diff).toLocaleString('en-US')}${sep}${unit} over`;
}

const SCREENS = { programs: '/programs', train: '/train', log_food: '/log-food', supplements: '/supplements', coach: '/coach', progress: '/progress' } as const;
/** Where a recommendation is acted on, or null when it's done right on Today (the weight card). */
export const recommendationRoute = (r: Pick<Recommendation, 'to'>): string | null => (r.to ? SCREENS[r.to] : null);

const dayNumber = (day: string) => {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return Math.round(Date.UTC(y, m - 1, d) / 86400000);
};
export const daysBetween = (from: string, to: string) => dayNumber(to) - dayNumber(from);

/**
 * Suggest a review when the last one is missing or a week old, but only once there's a week to look at:
 * something logged at least six days ago and on four or more separate days.
 */
export function reviewDue(lastReviewDay: string | null, loggedDays: string[], today: string): boolean {
  if (lastReviewDay && daysBetween(lastReviewDay, today) < 7) return false;
  const days = new Set(loggedDays.filter((d) => d <= today));
  if (days.size < 4) return false;
  return [...days].some((d) => daysBetween(d, today) >= 6);
}
