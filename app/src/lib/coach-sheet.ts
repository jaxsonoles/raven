/** Pure gesture, progress and scroll math for the coach sheet. Worklet-safe so UI-thread gestures call it directly. */

export const SHEET_OPEN_SPRING = { duration: 460, dampingRatio: 0.96 } as const;
export const SHEET_SNAP_SPRING = { duration: 320, dampingRatio: 0.95 } as const;
export const SHEET_CLOSE_DURATION = 250;
export const SHEET_REDUCED_DURATION = 180;
export const SHEET_FOCUS_DELAY_MS = 340;

const OVERDRAG_LIMIT = 28;
const DISMISS_FRACTION = 0.22;
const DISMISS_MIN_PX = 96;
const FLICK_VELOCITY = 800;
const CANCEL_UP_VELOCITY = -500;
const PROJECT_SECONDS = 0.14;

/** Follows the finger 1:1 going down; resists gently with rubber-banding going up. */
export function sheetDragOffset(translationY: number): number {
  'worklet';
  if (translationY >= 0) return translationY;
  const pull = -translationY;
  return -(OVERDRAG_LIMIT * pull) / (pull + OVERDRAG_LIMIT * 2);
}

/** Whether releasing a sheet drag should glide away or spring back open. */
export function shouldDismissSheet(translationY: number, velocityY: number, sheetHeight: number): boolean {
  'worklet';
  if (translationY <= 0 || sheetHeight <= 0) return false;
  if (velocityY < CANCEL_UP_VELOCITY) return false;
  if (velocityY >= FLICK_VELOCITY && translationY > 16) return true;
  const threshold = Math.max(DISMISS_MIN_PX, sheetHeight * DISMISS_FRACTION);
  if (translationY >= threshold) return true;
  if (velocityY > 150) {
    const projected = translationY + velocityY * PROJECT_SECONDS;
    if (projected >= Math.max(120, sheetHeight * 0.28)) return true;
  }
  return false;
}

/** Open progress in [0, 1] from current downward translation. */
export function sheetProgress(translateY: number, sheetHeight: number): number {
  'worklet';
  if (sheetHeight <= 0) return 0;
  const raw = 1 - translateY / sheetHeight;
  return raw < 0 ? 0 : raw > 1 ? 1 : raw;
}

/** True when the scroll view is already at (or near) the newest message. */
export function isNearBottom(
  offsetY: number,
  layoutHeight: number,
  contentHeight: number,
  bottomInset = 0,
  threshold = 48,
): boolean {
  const scrollable = contentHeight + bottomInset - layoutHeight;
  if (scrollable <= threshold) return true;
  return offsetY >= scrollable - threshold;
}
