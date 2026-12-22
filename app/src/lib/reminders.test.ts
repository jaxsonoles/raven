import { afterEach, describe, expect, it, vi } from 'vitest';

import { debounce, fireDate, isOurs, notificationId, nowTime, oneAtATime, onResponse, parseTime, planChanges, showTime, TOOK_ACTION } from './reminders';

describe('times', () => {
  it('reads what people type', () => {
    const cases: [string, string | null][] = [
      ['8', '08:00'], ['830', '08:30'], ['8:30', '08:30'], ['8.30pm', '20:30'], ['8 am', '08:00'], ['12am', '00:00'], ['12:15 PM', '12:15'],
      ['20:30', '20:30'], ['2030', '20:30'], ['0705', '07:05'], ['7p', '19:00'],
      ['24:00', null], ['8:60', null], ['13pm', null], ['0am', null], ['noon', null], ['', null], ['8:3', null],
    ];
    for (const [text, want] of cases) expect([text, parseTime(text)]).toEqual([text, want]);
  });
  it('shows them the way the user counts', () => {
    expect(['00:05', '08:30', '12:00', '20:30'].map((t) => showTime(t))).toEqual(['12:05 AM', '8:30 AM', '12:00 PM', '8:30 PM']);
    expect(showTime('08:30', 'metric')).toBe('08:30');
  });
  it('fires on the phone clock', () => {
    expect(fireDate({ date: '2026-12-16', time: '08:30' }).getTime()).toBe(new Date(2026, 11, 16, 8, 30).getTime());
    expect(nowTime(new Date(2026, 0, 1, 7, 5))).toBe('07:05');
  });
});

describe('taps', () => {
  const ours = notificationId({ id: 'supplement:2026-12-16:08:00' });
  it('opens the right screen and ticks only for Took them', () => {
    const data = { to: null, date: '2026-12-16', supplement_ids: ['creatine', 'custom-zinc', 3] };
    expect(onResponse({ id: ours, action: TOOK_ACTION, data })).toEqual({ href: '/today', tick: { date: '2026-12-16', ids: ['creatine', 'custom-zinc'] } });
    expect(onResponse({ id: ours, action: 'expo.modules.notifications.actions.DEFAULT', data })).toEqual({ href: '/today', tick: null });
    expect(onResponse({ id: notificationId({ id: 'behind:x:y' }), action: 'x', data: { to: 'log_food' } })?.href).toBe('/log-food');
    expect(onResponse({ id: notificationId({ id: 'w' }), action: 'x', data: { to: 'train' } })?.href).toBe('/train');
  });
  it('leaves the rest timer alone', () => {
    expect(isOurs('raven-rest')).toBe(false);
    expect(onResponse({ id: 'raven-rest', action: TOOK_ACTION, data: {} })).toBeNull();
  });
});

describe('syncing the plan', () => {
  it('touches only what changed', () => {
    const scheduled = [{ id: 'same', key: 'a' }, { id: 'moved', key: 'b' }, { id: 'gone', key: 'c' }, { id: 'old', key: undefined }];
    const wanted = [{ id: 'same', key: 'a' }, { id: 'moved', key: 'b2' }, { id: 'new', key: 'd' }, { id: 'old', key: 'e' }];
    const { cancel, schedule } = planChanges(scheduled, wanted);
    expect(cancel).toEqual(['moved', 'gone', 'old']);
    expect(schedule.map((s) => s.id)).toEqual(['moved', 'new', 'old']);
  });
  it('leaves a settled plan alone', () => {
    const plan = [{ id: 'x', key: '1' }, { id: 'y', key: '2' }];
    expect(planChanges(plan, plan)).toEqual({ cancel: [], schedule: [] });
    expect(planChanges(plan, [])).toEqual({ cancel: ['x', 'y'], schedule: [] });
  });
});

describe('running syncs', () => {
  afterEach(() => { vi.useRealTimers(); });
  it('runs one at a time and once more for calls made meanwhile', async () => {
    let live = 0;
    let most = 0;
    let runs = 0;
    const work = oneAtATime(async () => {
      live++;
      most = Math.max(most, live);
      runs++;
      await new Promise((r) => setTimeout(r, 5));
      live--;
    });
    await Promise.all([work(), work(), work(), work()]);
    expect([most, runs]).toEqual([1, 2]);
    await work();
    expect(runs).toBe(3);
  });
  it('keeps going after a failed run', async () => {
    let n = 0;
    const work = oneAtATime(async () => { n++; throw new Error('offline'); });
    await work();
    await work();
    expect(n).toBe(2);
  });
  it('waits for quiet', () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    const soon = debounce(fn, 1500);
    soon();
    vi.advanceTimersByTime(1000);
    soon();
    vi.advanceTimersByTime(1000);
    expect(fn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(600);
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
