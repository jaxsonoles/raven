import { describe, expect, it } from 'vitest';

import { parseReps, toProgram, type Day } from './program-form';

const day = (exercises: Partial<Day['exercises'][number]>[], name = 'Push'): Day => ({
  key: name, name, exercises: exercises.map((e, i) => ({ key: String(i), exercise_id: 'bench-press', sets: '4', reps: '5', rest: '3:00', ...e })),
});
const nameOf = () => 'Bench Press';

describe('parseReps', () => {
  it('reads single counts and ranges', () => {
    expect(parseReps('5')).toEqual([5, 5]);
    expect(parseReps('8-10')).toEqual([8, 10]);
    expect(parseReps('8 – 10')).toEqual([8, 10]);
    expect(parseReps('8 to 12')).toEqual([8, 12]);
  });
  it('refuses backwards, zero and junk', () => {
    expect(parseReps('10-8')).toBeNull();
    expect(parseReps('0')).toBeNull();
    expect(parseReps('lots')).toBeNull();
    expect(parseReps('101')).toBeNull();
  });
});

describe('toProgram', () => {
  it('builds the body the server takes', () => {
    expect(toProgram(' My Split ', [day([{}, { reps: '8-10', sets: '3', rest: '' }])], nameOf)).toEqual({ body: {
      name: 'My Split', schedule: '', days: [{ name: 'Push', exercises: [
        { exercise_id: 'bench-press', sets: 4, rep_min: 5, rep_max: 5, rest_sec: 180, note: '' },
        { exercise_id: 'bench-press', sets: 3, rep_min: 8, rep_max: 10, rest_sec: 120, note: '' }] }] } });
  });
  it('names the first problem in words', () => {
    expect(toProgram('', [day([{}])], nameOf)).toEqual({ problem: 'Give the program a name.' });
    expect(toProgram('A', [], nameOf)).toEqual({ problem: 'Add at least one day.' });
    expect(toProgram('A', [day([])], nameOf)).toEqual({ problem: 'Push has no exercises. Add one or remove the day.' });
    expect(toProgram('A', [day([{ sets: '12' }])], nameOf)).toEqual({ problem: 'Push, Bench Press: sets should be a whole number from 1 to 10.' });
    expect(toProgram('A', [day([{ reps: 'x' }])], nameOf)).toEqual({ problem: 'Push, Bench Press: write reps like 5 or 8-10.' });
    expect(toProgram('A', [day([{ rest: '5' }])], nameOf)).toEqual({ problem: 'Push, Bench Press: rest should be between 0:15 and 10:00.' });
  });
});
