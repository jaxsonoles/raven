import { describe, expect, it } from 'vitest';

import { daysBetween, leftText, recommendationRoute, reviewDue } from './day-summary';
import { showWater, waterStep } from './units';

describe('leftText', () => {
  it('states what is left or over, plainly', () => {
    expect(leftText(1380, 2000, 'kcal')).toBe('620 kcal left');
    expect(leftText(2120.4, 2000, 'kcal')).toBe('120 kcal over');
    expect(leftText(150, 150, 'g')).toBe('On target');
    expect(leftText(100, 150, 'g')).toBe('50 g left');
  });
});

describe('recommendationRoute', () => {
  it('opens the screen the server names, or stays on Today', () => {
    expect(recommendationRoute({ to: 'log_food' })).toBe('/log-food');
    expect(recommendationRoute({ to: 'programs' })).toBe('/programs');
    expect(recommendationRoute({ to: null })).toBeNull();
  });
});

describe('reviewDue', () => {
  const week = ['2026-12-09', '2026-12-10', '2026-12-12', '2026-12-14'];
  it('needs a week of data', () => {
    expect(daysBetween('2026-12-09', '2026-12-15')).toBe(6);
    expect(reviewDue(null, week, '2026-12-15')).toBe(true);
    expect(reviewDue(null, ['2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15'], '2026-12-15')).toBe(false);
    expect(reviewDue(null, ['2026-12-01', '2026-12-14'], '2026-12-15')).toBe(false);
  });
  it('waits a week after the last review', () => {
    expect(reviewDue('2026-12-10', week, '2026-12-15')).toBe(false);
    expect(reviewDue('2026-12-08', week, '2026-12-15')).toBe(true);
  });
});

describe('water', () => {
  it('steps by 8 oz or 250 ml', () => {
    expect(waterStep('us')).toBe(237);
    expect(waterStep('metric')).toBe(250);
    expect(showWater(237 * 4, 'us')).toBe('32 oz');
  });
});
