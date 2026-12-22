/**
 * The rest timer. Its state is just an end time kept in the active workout, so it is right after the
 * app was in the background or killed. A local notification covers a locked phone.
 */
import * as Haptics from 'expo-haptics';
import * as Notifications from 'expo-notifications';
import { useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

const ID = 'raven-rest';
let asked = false;
// Scheduling and cancelling are async; run them in order so a quick +15 can't leave a stale alert.
let chain: Promise<unknown> = Promise.resolve();
const inOrder = (work: () => Promise<unknown>) => { chain = chain.then(work, work).catch(() => {}); return chain; };

async function allowed(): Promise<boolean> {
  const now = await Notifications.getPermissionsAsync();
  if (now.granted || !now.canAskAgain || asked) return now.granted;
  asked = true;
  return (await Notifications.requestPermissionsAsync()).granted;
}

/** Alerts at `endsAt` even when the phone is locked. Replaces any earlier one. Does nothing on web. */
export function scheduleRestAlert(endsAt: number) {
  if (Platform.OS === 'web') return Promise.resolve();
  return inOrder(async () => {
    await Notifications.cancelScheduledNotificationAsync(ID).catch(() => {});
    const seconds = Math.round((endsAt - Date.now()) / 1000);
    if (seconds < 2 || !(await allowed())) return;
    await Notifications.scheduleNotificationAsync({
      identifier: ID,
      content: { title: 'Rest is over', body: 'Time for your next set.', sound: true },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds },
    });
  });
}

export function cancelRestAlert() {
  if (Platform.OS === 'web') return Promise.resolve();
  return inOrder(() => Notifications.cancelScheduledNotificationAsync(ID));
}

/** Seconds left, checked a few times a second but changed only when the second does. Buzzes once when it reaches zero while on screen. */
export function useRestLeft(endsAt: number | null): number | null {
  const secondsLeft = () => (endsAt === null ? null : Math.ceil((endsAt - Date.now()) / 1000));
  const [shown, setShown] = useState<{ endsAt: number | null; left: number | null }>(() => ({ endsAt, left: secondsLeft() }));
  const buzzed = useRef<number | null>(null);
  useEffect(() => {
    if (endsAt === null) return;
    const read = () => { const left = Math.ceil((endsAt - Date.now()) / 1000); setShown((s) => (s.endsAt === endsAt && s.left === left ? s : { endsAt, left })); };
    read();
    const t = setInterval(read, 250);
    return () => clearInterval(t);
  }, [endsAt]);
  const left = shown.endsAt === endsAt ? shown.left : secondsLeft(); // a new end time shows at once, not a tick later
  useEffect(() => {
    if (endsAt === null || left === null || left > 0 || buzzed.current === endsAt) return;
    buzzed.current = endsAt;
    // Coming back to the app long after the timer ended shouldn't buzz.
    if (Platform.OS !== 'web' && Date.now() - endsAt < 3000) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
  }, [endsAt, left]);
  return left;
}
