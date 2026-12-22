/** Reminder helpers with no device code, so they can be tested. Scheduling is in reminders-sync.ts. */
import type { PlannedReminder, Recommendation } from '@/api/types';
import { recommendationRoute } from './day-summary';

/** Every notification the plan schedules has this id prefix. The rest timer's `raven-rest` is never touched. */
export const PLAN_PREFIX = 'raven-plan-';
export const SUPPLEMENT_CATEGORY = 'raven_supplement';
export const TOOK_ACTION = 'took';
export const notificationId = (p: Pick<PlannedReminder, 'id'>) => `${PLAN_PREFIX}${p.id}`;
export const isOurs = (id: string) => id.startsWith(PLAN_PREFIX);

const pad = (n: number) => String(n).padStart(2, '0');

/** "8:30 PM" for US units, "20:30" otherwise. */
export function showTime(hhmm: string, units: 'us' | 'metric' = 'us'): string {
  const [h = 0, m = 0] = hhmm.split(':').map(Number);
  return units === 'us' ? `${((h + 11) % 12) + 1}:${pad(m)} ${h < 12 ? 'AM' : 'PM'}` : `${pad(h)}:${pad(m)}`;
}

/** A typed time as HH:MM: "8", "830", "8:30", "8.30pm", "8 am", "20:30". Null if it isn't a time. */
export function parseTime(text: string): string | null {
  const m = text.trim().toLowerCase().replace(/\s+|\./g, (x) => (x === '.' ? ':' : '')).match(/^(\d{1,2})(?::?(\d{2}))?(am?|pm?)?$/);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  if (min > 59) return null;
  if (m[3]) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (m[3][0] === 'p' ? 12 : 0);
  } else if (h > 23) return null;
  return `${pad(h)}:${pad(min)}`;
}

/** The phone's own clock as HH:MM, which is what the server plans from. */
export const nowTime = (d = new Date()) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** When a planned reminder goes off, in the phone's time zone. */
export function fireDate(p: Pick<PlannedReminder, 'date' | 'time'>): Date {
  const [y, mo, d] = p.date.split('-').map(Number) as [number, number, number];
  const [h, m] = p.time.split(':').map(Number) as [number, number];
  return new Date(y, mo - 1, d, h, m);
}

/**
 * What a tap on a notification does: the screen to open and, for "Took them", which supplements to tick on which day.
 * Null for anything that isn't a planned reminder, such as the rest timer.
 */
export function onResponse(r: { id: string; action: string; data: Record<string, unknown> | null | undefined }): { href: string; tick: { date: string; ids: string[] } | null } | null {
  if (!isOurs(r.id)) return null;
  const data = r.data ?? {};
  const to = typeof data.to === 'string' ? (data.to as Recommendation['to']) : null;
  const ids = Array.isArray(data.supplement_ids) ? data.supplement_ids.filter((x): x is string => typeof x === 'string') : [];
  const date = typeof data.date === 'string' ? data.date : '';
  return { href: (to && recommendationRoute({ to })) || '/today', tick: r.action === TOOK_ACTION && ids.length && date ? { date, ids } : null };
}

/**
 * What a sync has to do to the phone: cancel what's gone or changed, schedule what's new or changed. `key` stands for a
 * notification's whole content and time, so one that reads the same is left alone and there's never a gap with nothing set.
 */
export function planChanges<T extends { id: string; key: string }>(scheduled: readonly { id: string; key: unknown }[], wanted: readonly T[]): { cancel: string[]; schedule: T[] } {
  const want = new Map(wanted.map((w) => [w.id, w.key]));
  const have = new Map(scheduled.map((s) => [s.id, s.key]));
  return {
    cancel: scheduled.filter((s) => want.get(s.id) !== s.key).map((s) => s.id),
    schedule: wanted.filter((w) => have.get(w.id) !== w.key),
  };
}

/** Runs `work` one at a time. A call made while it runs gets one more run afterwards, so the last call always sees the latest state. */
export function oneAtATime(work: () => Promise<void>): () => Promise<void> {
  let running: Promise<void> | null = null;
  let again = false;
  return () => {
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      do {
        again = false;
        await work().catch(() => {});
      } while (again);
    })().finally(() => { running = null; });
    return running;
  };
}

/** Calls `fn` once calls have stopped for `ms`. */
export function debounce(fn: () => void, ms: number): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return () => {
    clearTimeout(timer);
    timer = setTimeout(fn, ms);
  };
}
