/** The program editor's form: text fields in, the server's ProgramIn out. */
import type { ProgramIn } from '@/api/types';
import { parseDuration } from './active-workout';

export type Ex = { key: string; exercise_id: string; sets: string; reps: string; rest: string };
export type Day = { key: string; name: string; exercises: Ex[] };

/** "8-10", "8–10", "8 to 10" or "5". */
export function parseReps(text: string): [number, number] | null {
  const m = text.trim().match(/^(\d{1,3})\s*(?:(?:-|–|to)\s*(\d{1,3}))?$/);
  if (!m) return null;
  const lo = Number(m[1]);
  const hi = m[2] ? Number(m[2]) : lo;
  return lo >= 1 && hi >= lo && hi <= 100 ? [lo, hi] : null;
}

/** The form as the server wants it, or the first thing to fix. */
export function toProgram(name: string, days: Day[], nameOf: (id: string) => string): { body: ProgramIn } | { problem: string } {
  if (!name.trim()) return { problem: 'Give the program a name.' };
  if (!days.length) return { problem: 'Add at least one day.' };
  const out: ProgramIn['days'] = [];
  for (const d of days) {
    const day = d.name.trim() || 'Day';
    if (!d.exercises.length) return { problem: `${day} has no exercises. Add one or remove the day.` };
    const exercises = [];
    for (const e of d.exercises) {
      const what = `${day}, ${nameOf(e.exercise_id)}`;
      const sets = Number(e.sets);
      if (!Number.isInteger(sets) || sets < 1 || sets > 10) return { problem: `${what}: sets should be a whole number from 1 to 10.` };
      const reps = parseReps(e.reps);
      if (!reps) return { problem: `${what}: write reps like 5 or 8-10.` };
      const rest = e.rest.trim() ? parseDuration(e.rest) : 120;
      if (rest === null || rest < 15 || rest > 600) return { problem: `${what}: rest should be between 0:15 and 10:00.` };
      exercises.push({ exercise_id: e.exercise_id, sets, rep_min: reps[0], rep_max: reps[1], rest_sec: rest, note: '' });
    }
    out.push({ name: day.slice(0, 60), exercises });
  }
  return { body: { name: name.trim().slice(0, 80), schedule: '', days: out } };
}
