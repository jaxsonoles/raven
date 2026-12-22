/**
 * A reminder to log the workout on arriving at the gym. iOS watches the place and wakes the app, even a closed one.
 * Nothing on web. Imported by index.ts, because the task has to exist before any screen does.
 */
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import { useCallback, useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';

import { api, getConnection } from '@/api/client';
import type { PlannedWorkout, Reminders, Workout } from '@/api/types';
import { loadActive } from './active-workout';
import { today } from './dates';
import { arrivalNotice, GYM_RADIUS_M, MAX_ERROR_M, type Brief, type Gym } from './gym';
import { notificationId, oneAtATime } from './reminders';
import { load, save } from './storage';

const web = Platform.OS === 'web';
const TASK = 'raven-gym';
// One key per writer (the screen, the sync, the task), so none can undo another's change.
const GYM = 'raven.gym';
const BRIEF = 'raven.gym.brief';
const SEEN = 'raven.gym.seen';

async function arrived(appOpen: boolean): Promise<void> {
  const day = today();
  const [brief, seen, active] = await Promise.all([load<Brief>(BRIEF), load<string>(SEEN), loadActive()]);
  const notice = arrivalNotice({ day, brief, seen, activeOn: active?.date ?? null });
  if (!notice) return;
  // Already looking at Raven, or saving the gym's location right now: that counts as reminded.
  if (!appOpen) {
    await Notifications.scheduleNotificationAsync({
      identifier: notificationId({ id: `gym:${day}` }),
      content: { ...notice, sound: true, data: { to: 'train' } },
      trigger: null,
    });
  }
  await save(SEEN, day);
}

if (!web) {
  // iOS can report one arrival twice. In order, the second sees that the first was handled.
  let chain: Promise<void> = Promise.resolve();
  TaskManager.defineTask<{ eventType?: Location.GeofencingEventType } | null>(TASK, ({ data, error }) => {
    if (error || data?.eventType !== Location.GeofencingEventType.Enter) return Promise.resolve();
    const appOpen = AppState.currentState !== 'background';
    chain = chain.then(() => arrived(appOpen)).catch(() => {});
    return chain;
  });
}

const sync = oneAtATime(async () => {
  const gym = await load<Gym>(GYM);
  if (gym?.on && getConnection()) {
    try {
      const [r, next, last] = await Promise.all([
        api.get<Reminders>('/reminders'),
        api.get<PlannedWorkout | null>('/workouts/next', { date: today() }),
        api.get<Workout[]>('/workouts', { limit: 1 }),
      ]);
      const brief: Brief = { enabled: r.enabled, next: next?.name ?? null, trainedOn: last[0]?.date ?? null };
      if (JSON.stringify(brief) !== JSON.stringify(await load<Brief>(BRIEF))) await save(BRIEF, brief);
    } catch { /* can't reach the server: the last one saved will do */ }
  }
  const want = !!gym?.on && (await load<Brief>(BRIEF))?.enabled !== false;
  const watching = await Location.hasStartedGeofencingAsync(TASK);
  if (want === watching) return;
  if (!want) return Location.stopGeofencingAsync(TASK);
  if (!(await Location.getBackgroundPermissionsAsync()).granted) return;
  // Leaving has to be reported too: until it is, expo-location takes the next arrival for a repeat and drops it.
  await Location.startGeofencingAsync(TASK, [{ identifier: 'gym', ...gym!.place, radius: GYM_RADIUS_M, notifyOnEnter: true, notifyOnExit: true }]);
});

/** Watches the gym or stops, whichever the settings now call for, and saves what the reminder will say. */
export const syncGym = (): Promise<void> => (web ? Promise.resolve() : sync());

/** iOS only offers "Always" after "While Using", and asks for each once. After that it's up to iOS Settings. */
async function askAlways(): Promise<boolean> {
  return (await Location.requestForegroundPermissionsAsync()).granted && (await Location.requestBackgroundPermissionsAsync()).granted;
}

async function saveHere(): Promise<void> {
  if (!(await Location.requestForegroundPermissionsAsync()).granted) throw new Error('Allow location for Raven in iOS Settings, then try again.');
  const { coords } = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
  if (coords.accuracy === null || coords.accuracy > MAX_ERROR_M) {
    throw new Error('Your location is too rough to use. Check that Precise Location is on for Raven, or try again near a window.');
  }
  if (await Location.hasStartedGeofencingAsync(TASK)) await Location.stopGeofencingAsync(TASK); // so the sync starts it at the new place
  await save(GYM, { on: true, place: { latitude: coords.latitude, longitude: coords.longitude } } satisfies Gym);
  await askAlways();
}

/** Takes the gym off this phone. The next sync stops watching it. */
export const forgetGym = () => Promise.all([GYM, BRIEF, SEEN].map((k) => save(k, null)));

/** The gym reminder's settings. `gym` is null until a place is saved, `always` is null until iOS has answered. */
export function useGym() {
  const [gym, setGym] = useState<Gym | null>(null);
  const [always, setAlways] = useState<boolean | null>(null);
  const read = useCallback(async () => {
    if (web) return;
    setGym(await load<Gym>(GYM));
    setAlways((await Location.getBackgroundPermissionsAsync()).granted);
  }, []);
  useEffect(() => {
    void read();
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') void read(); }); // it changes in iOS Settings
    return () => sub.remove();
  }, [read]);

  const setHere = useCallback(async () => {
    await saveHere();
    await read();
    void syncGym();
  }, [read]);
  const setOn = useCallback(async (on: boolean) => {
    const now = await load<Gym>(GYM);
    if (!now) return;
    setGym({ ...now, on });
    await save(GYM, { ...now, on });
    if (on) await askAlways();
    await read();
    void syncGym();
  }, [read]);
  return { gym, always, setHere, setOn };
}
