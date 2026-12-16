import { describe, expect, it } from 'vitest';

import type { Exercise, SetIn } from '../api/types';
import {
  describeSet, findExercises, finishedSets, fromLast, newWorkout, parseDuration, plannedSets, previousFor, reducer, recentIds, setProblem,
  tickedProblem, tooManySets, volumeKg, type ActiveWorkout, type LiveExercise,
} from './active-workout';

const LB = 0.45359237;
const work = (weight_kg: number | null, reps: number | null, extra: Partial<SetIn> = {}): SetIn => ({ exercise_id: 'bench', kind: 'work', weight_kg, reps, ...extra });
const info = { id: 'bench', name: 'Bench press', tracking: 'weight_reps' as const, equipment: ['barbell'], compound: true };

function workout(ex: LiveExercise[]): ActiveWorkout {
  return newWorkout({ id: 'w1', now: new Date('2026-12-15T17:00:00Z'), date: '2026-12-15', units: 'us' }, 'Push', ex);
}

describe('parseDuration', () => {
  it('reads seconds and clock text', () => {
    expect(parseDuration('90')).toBe(90);
    expect(parseDuration('1:30')).toBe(90);
    expect(parseDuration('1:02:03')).toBe(3723);
    expect(parseDuration('1:5')).toBeNull();
    expect(parseDuration('abc')).toBeNull();
    expect(parseDuration('')).toBeNull();
  });
});

describe('plannedSets', () => {
  it('uses the suggested weight and starts at the bottom of the range when it went up', () => {
    const rows = plannedSets({ sets: 3, rep_min: 8, rep_max: 12, suggested_weight_kg: 190 * LB, last_sets: [work(185 * LB, 12), work(185 * LB, 12)] }, 'weight_reps', 'us');
    expect(rows).toHaveLength(3);
    expect(rows.map((r) => [r.weight, r.reps])).toEqual([['190', '8'], ['190', '8'], ['190', '8']]);
  });
  it('repeats last time\'s reps at the same weight, kept in range', () => {
    const rows = plannedSets({ sets: 2, rep_min: 8, rep_max: 12, suggested_weight_kg: 185 * LB, last_sets: [work(185 * LB, 10), work(185 * LB, 14)] }, 'weight_reps', 'us');
    expect(rows.map((r) => r.reps)).toEqual(['10', '12']);
  });
  it('falls back to last time with no suggestion, and to empty with no history', () => {
    expect(plannedSets({ sets: 1, rep_min: 5, rep_max: 5, suggested_weight_kg: null, last_sets: [work(100, 5)] }, 'weight_reps', 'metric')[0]!.weight).toBe('100');
    const fresh = plannedSets({ sets: 1, rep_min: 5, rep_max: 8, suggested_weight_kg: null, last_sets: [] }, 'weight_reps', 'us')[0]!;
    expect([fresh.weight, fresh.reps]).toEqual(['', '5']);
  });
  it('treats rep numbers as seconds for timed exercises', () => {
    expect(plannedSets({ sets: 1, rep_min: 30, rep_max: 60, suggested_weight_kg: null, last_sets: [] }, 'time', 'us')[0]!.time).toBe('0:30');
  });
});

describe('reducer', () => {
  const start = () => workout([fromLast(info, [work(135 * LB, 8), work(135 * LB, 8), work(135 * LB, 8)], '2026-12-10', 'us')]);

  it('carries a new weight to later unticked work sets only', () => {
    let w = start();
    const key = w.exercises[0]!.key;
    w = reducer(w, { type: 'tick', ex: key, i: 0, now: 0 });
    w = reducer(w, { type: 'set', ex: key, i: 1, field: 'weight', text: '145' });
    expect(w.exercises[0]!.sets.map((s) => s.weight)).toEqual(['135', '145', '145']);
    w = reducer(w, { type: 'warmup', ex: key, i: 2 });
    w = reducer(w, { type: 'set', ex: key, i: 1, field: 'weight', text: '155' });
    expect(w.exercises[0]!.sets.map((s) => s.weight)).toEqual(['135', '155', '145']);
  });

  it('starts the rest timer on tick and not on untick', () => {
    let w = start();
    const key = w.exercises[0]!.key;
    w = reducer(w, { type: 'tick', ex: key, i: 0, now: 1000 });
    expect(w.rest).toEqual({ endsAt: 1000 + 150_000, total: 150 });
    w = reducer(w, { type: 'restAdjust', by: -15, now: 2000 });
    expect(w.rest?.endsAt).toBe(1000 + 135_000);
    w = reducer(w, { type: 'restStop' });
    w = reducer(w, { type: 'tick', ex: key, i: 0, now: 5000 });
    expect(w.rest).toBeNull();
  });

  it('adds a set copying the last one, removes and reorders', () => {
    let w = workout([fromLast(info, [work(100, 5)], null, 'metric'), fromLast({ ...info, id: 'row', name: 'Row' }, [], null, 'metric')]);
    const [a, b] = w.exercises.map((e) => e.key) as [string, string];
    w = reducer(w, { type: 'addSet', ex: a });
    expect(w.exercises[0]!.sets.map((s) => [s.weight, s.reps, s.done])).toEqual([['100', '5', false], ['100', '5', false]]);
    w = reducer(w, { type: 'move', ex: b, by: -1 });
    expect(w.exercises.map((e) => e.name)).toEqual(['Row', 'Bench press']);
    w = reducer(w, { type: 'removeExercise', ex: b });
    expect(w.exercises.map((e) => e.name)).toEqual(['Bench press']);
  });
});

describe('saving', () => {
  it('keeps ticked rows only and converts to metric', () => {
    let w = workout([fromLast(info, [work(225 * LB, 5), work(225 * LB, 5)], null, 'us')]);
    const key = w.exercises[0]!.key;
    w = reducer(w, { type: 'tick', ex: key, i: 0, now: 0 });
    const sets = finishedSets(w.exercises, 'us');
    expect(sets).toHaveLength(1);
    expect(sets[0]!.weight_kg).toBeCloseTo(102.06, 2);
    expect(sets[0]!.reps).toBe(5);
    expect(volumeKg(sets)).toBeCloseTo(510.3, 1);
  });

  it('never saves NaN and flags rows that stopped making sense', () => {
    let w = workout([fromLast(info, [work(100, 5)], null, 'metric')]);
    const key = w.exercises[0]!.key;
    w = reducer(w, { type: 'tick', ex: key, i: 0, now: 0 });
    w = reducer(w, { type: 'set', ex: key, i: 0, field: 'reps', text: 'x' });
    expect(tickedProblem(w.exercises)).toMatch(/reps/);
    expect(finishedSets(w.exercises, 'metric')).toEqual([]);
  });

  it('checks each tracking type', () => {
    const row = { key: 'k', warmup: false, done: false, weight: '', reps: '', rir: '', time: '', distance: '' };
    expect(setProblem('bodyweight_reps', { ...row, reps: '10' })).toBeNull();
    expect(setProblem('weight_reps', { ...row, reps: '10' })).toMatch(/weight/);
    expect(setProblem('time', { ...row, time: '1:00' })).toBeNull();
    expect(setProblem('distance_time', { ...row, distance: '3.1' })).toBeNull();
    expect(setProblem('distance_time', row)).not.toBeNull();
    expect(setProblem('reps', { ...row, reps: '8', rir: '11' })).toMatch(/0 to 10/);
  });
});

describe('previousFor and describeSet', () => {
  it('skips warm-ups when matching last time', () => {
    let w = workout([fromLast(info, [work(100, 5), work(105, 5)], null, 'metric')]);
    const key = w.exercises[0]!.key;
    w = reducer(w, { type: 'warmup', ex: key, i: 0 });
    w = reducer(w, { type: 'addSet', ex: key });
    const e = w.exercises[0]!;
    expect(previousFor(e, 0)).toBeUndefined();
    expect(previousFor(e, 1)?.weight_kg).toBe(100);
    expect(describeSet(work(185 * LB, 8), 'weight_reps', 'us')).toBe('185 × 8');
    expect(describeSet({ seconds: 720, distance_m: 1609.344 }, 'distance_time', 'us')).toBe('1 mi in 12:00');
  });
});

describe('findExercises', () => {
  const ex = (id: string, name: string, aliases: string[] = [], primary = ['chest'], equipment = ['barbell']) =>
    ({ id, name, aliases, primary, equipment } as Pick<Exercise, 'id' | 'name' | 'aliases' | 'primary' | 'equipment'>);
  const list = [ex('bench', 'Bench press'), ex('db-bench', 'Dumbbell bench press', ['db bench'], ['chest'], ['dumbbell']), ex('squat', 'Back squat', ['squat'], ['quads'])];

  it('matches names and aliases, best match first', () => {
    expect(findExercises(list, 'bench', null, null).map((e) => e.id)).toEqual(['bench', 'db-bench']);
    expect(findExercises(list, 'db bench', null, null).map((e) => e.id)).toEqual(['db-bench']);
  });
  it('filters by muscle and equipment', () => {
    expect(findExercises(list, '', 'chest', 'dumbbell').map((e) => e.id)).toEqual(['db-bench']);
  });
  it('puts recent ones first when there is no search', () => {
    const recent = recentIds([{ sets: [work(1, 1, { exercise_id: 'squat' })] }, { sets: [work(1, 1, { exercise_id: 'db-bench' })] }]);
    expect(findExercises(list, '', null, null, recent).map((e) => e.id)).toEqual(['squat', 'db-bench', 'bench']);
  });
});

it('stops a workout over the server limit before it is queued', () => {
  expect(tooManySets(Array.from({ length: 200 }, () => work(100, 5)))).toBeNull();
  expect(tooManySets(Array.from({ length: 201 }, () => work(100, 5)))).toMatch(/up to 200 sets/);
});
