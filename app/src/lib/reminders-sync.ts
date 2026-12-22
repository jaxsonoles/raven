/**
 * Puts the server's reminder plan on the phone as local notifications, and handles taps on them. Nothing on web.
 * The plan is asked for again on launch, on return to the app and after each change, so what's scheduled follows the data.
 */
import * as Notifications from 'expo-notifications';
import { router, type Href } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';

import { api, getConnection, onWrite } from '@/api/client';
import type { PlannedReminder } from '@/api/types';
import { today } from './dates';
import { syncGym } from './gym-arrival';
import { debounce, fireDate, isOurs, notificationId, nowTime, oneAtATime, onResponse, planChanges, SUPPLEMENT_CATEGORY, TOOK_ACTION } from './reminders';

const web = Platform.OS === 'web';

const scheduledOurs = async () => (await Notifications.getAllScheduledNotificationsAsync()).filter((n) => isOurs(n.identifier));
async function cancelOurs() {
  await Promise.all((await scheduledOurs()).map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)));
}

/** A planned reminder as the phone schedules it. `key` goes in its data, so the next sync can tell whether it changed. */
function toRequest(p: PlannedReminder) {
  const date = fireDate(p);
  // iOS refuses a notification whose data holds a null, so `to` is left out instead.
  const content = { title: p.title, body: p.body, sound: true, data: { ...(p.to ? { to: p.to } : null), date: p.date, supplement_ids: p.supplement_ids ?? [] },
    ...(p.kind === 'supplement' ? { categoryIdentifier: SUPPLEMENT_CATEGORY } : {}) };
  return { id: notificationId(p), key: JSON.stringify([content, date.getTime()]), content, date };
}

const sync = oneAtATime(async () => {
  if (!getConnection()) return cancelOurs(); // disconnected
  let plan: PlannedReminder[];
  try {
    plan = await api.get<PlannedReminder[]>('/reminders/plan', { date: today(), time: nowTime() });
  } catch {
    return; // can't reach the server: what's already scheduled is the best there is
  }
  if (!(await Notifications.getPermissionsAsync()).granted) return cancelOurs();
  const wanted = plan.map(toRequest).filter((r) => r.date.getTime() > Date.now());
  const { cancel, schedule } = planChanges((await scheduledOurs()).map((n) => ({ id: n.identifier, key: n.content.data?.key })), wanted);
  await Promise.all(cancel.map((id) => Notifications.cancelScheduledNotificationAsync(id).catch(() => {})));
  for (const r of schedule) {
    await Notifications.scheduleNotificationAsync({
      identifier: r.id,
      content: { ...r.content, data: { ...r.content.data, key: r.key } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: r.date },
    }).catch(() => {});
  }
});

/** Plan again now. With no connection it only takes our notifications off the phone. */
export const syncReminders = (): Promise<void> => (web ? Promise.resolve() : Promise.all([sync(), syncGym()]).then(() => {}));
const soon = debounce(() => void syncReminders(), 1500);

let asked = false;
/** Asks for permission once, when it's first needed: a reminder turned on, or the Reminders screen opened. */
export async function askPermission(): Promise<boolean> {
  if (web) return false;
  const now = await Notifications.getPermissionsAsync();
  if (now.granted || !now.canAskAgain || asked) return now.granted;
  asked = true;
  const granted = (await Notifications.requestPermissionsAsync()).granted;
  if (granted) void syncReminders();
  return granted;
}

export type Permission = 'granted' | 'denied' | 'undetermined' | 'web';
/** Read again on return to the app, since it changes in iOS Settings. */
export function usePermission(): [Permission, () => void] {
  const [state, setState] = useState<Permission>(web ? 'web' : 'undetermined');
  useEffect(() => {
    if (web) return;
    const read = () => void Notifications.getPermissionsAsync().then((p) => setState(p.granted ? 'granted' : p.canAskAgain ? 'undetermined' : 'denied'));
    read();
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') read(); });
    return () => sub.remove();
  }, []);
  const ask = useCallback(() => void askPermission().then((ok) => setState(ok ? 'granted' : 'denied')), []);
  return [state, ask];
}

const handled = new Set<string>();
function respond(r: Notifications.NotificationResponse) {
  const req = r.notification.request;
  const key = `${req.identifier}@${r.notification.date}@${r.actionIdentifier}`;
  if (handled.has(key)) return; // a cold start can deliver the same tap twice
  handled.add(key);
  Notifications.clearLastNotificationResponse();
  const what = onResponse({ id: req.identifier, action: r.actionIdentifier, data: req.content.data });
  if (!what) return;
  void (async () => {
    for (const id of what.tick?.ids ?? []) await api.offline('PUT', `/stack/${encodeURIComponent(id)}/taken`, undefined, { date: what.tick!.date, taken: true }).catch(() => {});
  })();
  setTimeout(() => router.navigate(what.href as Href), 0); // after the navigator has mounted, on a cold start
}

/** Keeps the phone's reminders in step with the server while connected and set up. Call once, at the root. */
export function useReminderSync(enabled: boolean): void {
  useEffect(() => {
    if (web || !enabled) return;
    // In the foreground ours show as a banner; the rest timer keeps the sound it always had.
    Notifications.setNotificationHandler({ handleNotification: async (n) => ({
      shouldShowBanner: true, shouldShowList: true, shouldPlaySound: !isOurs(n.request.identifier), shouldSetBadge: false }) });
    // Opening the app makes the tick reliable: a background action is dropped if iOS has closed the app.
    void Notifications.setNotificationCategoryAsync(SUPPLEMENT_CATEGORY, [{ identifier: TOOK_ACTION, buttonTitle: 'Took them', options: { opensAppToForeground: true } }]).catch(() => {});
    const last = Notifications.getLastNotificationResponse();
    if (last) respond(last);
    const tap = Notifications.addNotificationResponseReceivedListener(respond);
    const back = AppState.addEventListener('change', (s) => { if (s === 'active') void syncReminders(); });
    const off = onWrite(soon);
    void syncReminders();
    return () => { tap.remove(); back.remove(); off(); };
  }, [enabled]);
}
