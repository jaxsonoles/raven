import { describe, expect, it } from 'vitest';

import { isNearBottom, sheetDragOffset, sheetProgress, shouldDismissSheet } from './coach-sheet';

describe('sheetDragOffset', () => {
  it('tracks downward drag 1:1 and rubber-bands upward drag', () => {
    expect(sheetDragOffset(0)).toBe(0);
    expect(sheetDragOffset(120)).toBe(120);
    const smallUp = sheetDragOffset(-20);
    const bigUp = sheetDragOffset(-400);
    expect(smallUp).toBeLessThan(0);
    expect(smallUp).toBeGreaterThan(-20);
    expect(bigUp).toBeLessThan(smallUp);
    expect(bigUp).toBeGreaterThan(-28);
  });
});

describe('shouldDismissSheet', () => {
  const height = 760;

  it('dismisses past the distance threshold unless flicked back up', () => {
    expect(shouldDismissSheet(200, 0, height)).toBe(true);
    expect(shouldDismissSheet(100, 0, height)).toBe(false);
    expect(shouldDismissSheet(200, -700, height)).toBe(false);
  });

  it('dismisses on a fast downward flick, but ignores micro-jitter', () => {
    expect(shouldDismissSheet(30, 950, height)).toBe(true);
    expect(shouldDismissSheet(8, 1200, height)).toBe(false);
    expect(shouldDismissSheet(-10, 1200, height)).toBe(false);
  });

  it('projects moderate downward velocity across the threshold', () => {
    expect(shouldDismissSheet(150, 500, height)).toBe(true);
    expect(shouldDismissSheet(50, 200, height)).toBe(false);
  });

  it('handles small viewports with the minimum pixel floor', () => {
    expect(shouldDismissSheet(95, 0, 300)).toBe(false);
    expect(shouldDismissSheet(96, 0, 300)).toBe(true);
  });
});

describe('sheetProgress', () => {
  it('maps translateY to clamped [0, 1] open progress', () => {
    expect(sheetProgress(0, 800)).toBe(1);
    expect(sheetProgress(400, 800)).toBe(0.5);
    expect(sheetProgress(800, 800)).toBe(0);
    expect(sheetProgress(-30, 800)).toBe(1);
    expect(sheetProgress(900, 800)).toBe(0);
    expect(sheetProgress(100, 0)).toBe(0);
  });
});

describe('isNearBottom', () => {
  it('treats short lists and positions within threshold as at the bottom', () => {
    expect(isNearBottom(0, 600, 300, 80)).toBe(true);
    expect(isNearBottom(570, 600, 1100, 100)).toBe(true);
    expect(isNearBottom(400, 600, 1100, 100)).toBe(false);
  });
});
