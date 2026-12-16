/** What to do on arriving at the gym. No device code, so it can be tested. The geofence is in gym-arrival.ts. */

export type Place = { latitude: number; longitude: number };
/** Kept on this phone only: the gym's location is never sent to the server. */
export type Gym = { on: boolean; place: Place };
/** Saved at each sync, so arriving needs no signal. `enabled` is the switch for all reminders. */
export type Brief = { enabled: boolean; next: string | null; trainedOn: string | null };

export const GYM_RADIUS_M = 150; // iOS is unreliable much under 100 m
/** A fix vaguer than this could put the gym in the wrong place. With Precise Location off it's several km. */
export const MAX_ERROR_M = 100;

export type Arrival = {
  day: string;
  brief: Brief | null;
  /** The day of the last arrival that counted. */
  seen: string | null;
  /** The day of the workout in progress, if there is one. */
  activeOn: string | null;
};

/** The notification for an arrival, or null when there's nothing to remind about. One a day at most. */
export function arrivalNotice({ day, brief, seen, activeOn }: Arrival): { title: string; body: string } | null {
  if (brief?.enabled === false || seen === day || activeOn === day || brief?.trainedOn === day) return null;
  return { title: 'At the gym?', body: brief?.next ? `Next up: ${brief.next}. Tap to log it.` : 'Tap to log your workout.' };
}
