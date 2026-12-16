/**
 * The workout being logged right now. A plain reducer so every change can be saved to the device
 * the moment it happens: a killed app or a dead battery loses nothing.
 *
 * Set values are kept as the text the user typed, in their units, and only turned into metric
 * numbers when the workout is saved.
 */
import type { Exercise, PlannedExercise, PlannedWorkout, SetIn, Tracking, Workout } from '../api/types';
import { clock } from './dates';
import { fromMeters, parseNumber, showLoad, toKg, toMeters, type Units } from './units';

export type SetField = 'weight' | 'reps' | 'rir' | 'time' | 'distance';
export type LiveSet = { key: string; warmup: boolean; done: boolean; weight: string; reps: string; rir: string; time: string; distance: string };
export type Target = { sets: number; repMin: number; repMax: number; rir: number | null; note: string; reason: string };
export type LiveExercise = {
  key: string; exerciseId: string; name: string; tracking: Tracking; equipment: string[];
  target: Target | null; restSec: number; last: SetIn[]; lastDate: string | null;
  bar: string; showRir: boolean; sets: LiveSet[];
};
export type ActiveWorkout = {
  id: string; name: string; programId: string | null; dayIndex: number | null;
  date: string; startedAt: string; units: Units; note: string; exercises: LiveExercise[];
  rest: { endsAt: number; total: number } | null;
};

let counter = 0;
const newKey = () => `${Date.now().toString(36)}-${(counter++).toString(36)}`;
const blank = (): LiveSet => ({ key: newKey(), warmup: false, done: false, weight: '', reps: '', rir: '', time: '', distance: '' });

export const usesWeight = (t: Tracking) => t === 'weight_reps' || t === 'bodyweight_reps';
export const usesReps = (t: Tracking) => t === 'weight_reps' || t === 'reps' || t === 'bodyweight_reps';
export const usesTime = (t: Tracking) => t === 'time' || t === 'distance_time';

/** "90", "1:30" and "1:02:03" all read as seconds. */
export function parseDuration(text: string): number | null {
  const t = text.trim();
  if (!t) return null;
  if (!t.includes(':')) {
    const n = parseNumber(t);
    return n === null ? null : Math.round(n);
  }
  const parts = t.split(':');
  if (parts.length > 3 || parts.some((p, i) => !/^\d+$/.test(p) || (i > 0 && p.length !== 2))) return null;
  return parts.reduce((s, p) => s * 60 + Number(p), 0);
}

const distanceText = (m: number | null | undefined, u: Units) => (m == null ? '' : String(Number(fromMeters(m, u).toFixed(2))));

/** One logged set as short text, e.g. "185 × 8", "+25 × 10", "0:45", "1.5 mi in 12:00". */
export function describeSet(s: Pick<SetIn, 'weight_kg' | 'reps' | 'seconds' | 'distance_m'>, tracking: Tracking, u: Units): string {
  const w = s.weight_kg ? showLoad(s.weight_kg, u) : '';
  switch (tracking) {
    case 'weight_reps': return `${w || 0} × ${s.reps ?? 0}`;
    case 'bodyweight_reps': return w ? `+${w} × ${s.reps ?? 0}` : `${s.reps ?? 0} reps`;
    case 'reps': return `${s.reps ?? 0} reps`;
    case 'time': return clock(s.seconds ?? 0);
    case 'distance_time': return [s.distance_m ? `${distanceText(s.distance_m, u)} ${u === 'us' ? 'mi' : 'km'}` : '', s.seconds ? clock(s.seconds) : ''].filter(Boolean).join(' in ');
  }
}

/** Fills a row from a logged set. */
function fromLogged(s: SetIn | undefined, tracking: Tracking, u: Units): LiveSet {
  const row = blank();
  if (!s) return row;
  row.warmup = s.kind === 'warmup';
  if (usesWeight(tracking) && s.weight_kg) row.weight = showLoad(s.weight_kg, u);
  if (usesReps(tracking) && s.reps != null) row.reps = String(s.reps);
  if (usesTime(tracking) && s.seconds) row.time = clock(s.seconds);
  if (tracking === 'distance_time') row.distance = distanceText(s.distance_m, u);
  if (s.rir != null) row.rir = String(s.rir);
  return row;
}

/**
 * Rows for a planned exercise, so doing it as planned is one tap per set.
 * Weight comes from the plan's suggestion, else last time's same set. Reps repeat last time's,
 * kept inside the target range; when the weight changed they start at the bottom of the range.
 */
export function plannedSets(p: Pick<PlannedExercise, 'sets' | 'rep_min' | 'rep_max' | 'suggested_weight_kg' | 'last_sets'>, tracking: Tracking, u: Units): LiveSet[] {
  const last = p.last_sets.filter((s) => s.kind !== 'warmup');
  const count = Math.max(1, p.sets);
  return Array.from({ length: count }, (_, i) => {
    const prev = last[i] ?? last[last.length - 1];
    const row = blank();
    const suggested = p.suggested_weight_kg ?? null;
    const weightKg = suggested ?? prev?.weight_kg ?? null;
    if (usesWeight(tracking) && weightKg) row.weight = showLoad(weightKg, u);
    if (usesReps(tracking)) {
      const changed = suggested !== null && prev?.weight_kg != null && Math.abs(suggested - prev.weight_kg) > 0.01;
      const reps = !changed && prev?.reps ? Math.min(p.rep_max, Math.max(p.rep_min, prev.reps)) : p.rep_min;
      row.reps = String(reps);
    }
    if (usesTime(tracking)) row.time = clock(prev?.seconds || p.rep_min);
    if (tracking === 'distance_time') row.distance = distanceText(prev?.distance_m, u);
    return row;
  });
}

type CatalogRow = Pick<Exercise, 'id' | 'name' | 'tracking' | 'equipment' | 'compound'>;
/** What we know about an exercise id, even if the catalog hasn't loaded or the id is unknown. */
export function catalogInfo(id: string, catalog: readonly CatalogRow[] | null | undefined): CatalogRow {
  return catalog?.find((e) => e.id === id) ?? { id, name: id.replace(/^custom-/, '').replace(/[-_]/g, ' ').replace(/^\w/, (c) => c.toUpperCase()), tracking: 'weight_reps', equipment: [], compound: false };
}

export const barbellLike = (equipment: readonly string[]) => equipment.some((e) => e === 'barbell' || e === 'trap_bar' || e === 'ez_bar');
export function defaultBar(equipment: readonly string[], u: Units): string {
  if (equipment.includes('ez_bar')) return u === 'us' ? '25' : '10';
  if (equipment.includes('trap_bar')) return u === 'us' ? '55' : '25';
  return u === 'us' ? '45' : '20';
}

function exerciseShell(info: CatalogRow, u: Units): Omit<LiveExercise, 'sets' | 'target' | 'last' | 'lastDate'> {
  return { key: newKey(), exerciseId: info.id, name: info.name, tracking: info.tracking, equipment: info.equipment,
    restSec: info.compound ? 150 : 90, bar: defaultBar(info.equipment, u), showRir: false };
}

export function fromPlan(p: PlannedExercise, info: CatalogRow, u: Units): LiveExercise {
  return {
    ...exerciseShell(info, u), restSec: p.rest_sec || (info.compound ? 150 : 90),
    target: { sets: p.sets, repMin: p.rep_min, repMax: p.rep_max, rir: p.rir ?? null, note: p.note, reason: p.reason },
    last: p.last_sets, lastDate: p.last_date ?? null, showRir: p.rir != null,
    sets: plannedSets(p, info.tracking, u),
  };
}

/** An exercise added by hand: rows copy last time, or three empty rows. */
export function fromLast(info: CatalogRow, last: SetIn[], lastDate: string | null, u: Units): LiveExercise {
  const work = last.filter((s) => s.kind !== 'warmup');
  return { ...exerciseShell(info, u), target: null, last: work, lastDate,
    sets: work.length ? work.map((s) => fromLogged(s, info.tracking, u)) : [blank(), blank(), blank()] };
}

/** Groups a flat list of sets into exercises, keeping their first-seen order. */
export function groupSets(sets: SetIn[]): { exerciseId: string; sets: SetIn[] }[] {
  const out: { exerciseId: string; sets: SetIn[] }[] = [];
  for (const s of sets) {
    const g = out.find((x) => x.exerciseId === s.exercise_id);
    if (g) g.sets.push(s);
    else out.push({ exerciseId: s.exercise_id, sets: [s] });
  }
  return out;
}

/** Exercises from logged sets: a past workout to repeat (done false) or to edit (done true). */
export function fromSets(sets: SetIn[], catalog: readonly CatalogRow[] | null | undefined, u: Units, done: boolean, lastDate: string | null = null): LiveExercise[] {
  return groupSets(sets).map((g) => {
    const info = catalogInfo(g.exerciseId, catalog);
    return { ...exerciseShell(info, u), target: null, last: done ? [] : g.sets.filter((s) => s.kind !== 'warmup'), lastDate, showRir: g.sets.some((s) => s.rir != null),
      sets: g.sets.map((s) => ({ ...fromLogged(s, info.tracking, u), done })) };
  });
}

type Start = { id: string; now: Date; date: string; units: Units };
export function newWorkout({ id, now, date, units }: Start, name: string, exercises: LiveExercise[], plan?: Pick<PlannedWorkout, 'program_id' | 'day_index'>): ActiveWorkout {
  return { id, name, programId: plan?.program_id ?? null, dayIndex: plan ? plan.day_index : null, date, startedAt: now.toISOString(), units, note: '', exercises, rest: null };
}

export function repeatWorkout(start: Start, past: Workout, catalog: readonly CatalogRow[] | null | undefined): ActiveWorkout {
  return newWorkout(start, past.name, fromSets(past.sets, catalog, start.units, false, past.date),
    past.program_id ? { program_id: past.program_id, day_index: past.day_index ?? 0 } : undefined);
}

// --- checking and saving ------------------------------------------------------------------------------
const okNumber = (t: string, max: number) => { const n = parseNumber(t); return n !== null && n <= max; };

/** Why a row can't be ticked yet, in words for the user, or null if it's fine. */
export function setProblem(tracking: Tracking, s: LiveSet): string | null {
  if (s.rir.trim() && !okNumber(s.rir, 10)) return 'Reps in reserve should be a number from 0 to 10.';
  switch (tracking) {
    case 'weight_reps':
      if (!okNumber(s.weight, 2500)) return 'Enter the weight first.';
      if (!okNumber(s.reps, 1000)) return 'Enter the reps first.';
      return null;
    case 'bodyweight_reps':
      if (s.weight.trim() && !okNumber(s.weight, 2500)) return 'Added weight should be a number, or leave it empty.';
      return okNumber(s.reps, 1000) ? null : 'Enter the reps first.';
    case 'reps': return okNumber(s.reps, 1000) ? null : 'Enter the reps first.';
    case 'time': return (parseDuration(s.time) ?? 0) > 0 ? null : 'Enter the time first, like 45 or 1:30.';
    case 'distance_time': {
      const dist = s.distance.trim() ? okNumber(s.distance, 600) : null;
      const time = s.time.trim() ? parseDuration(s.time) !== null : null;
      if (dist === false) return 'Distance should be a number.';
      if (time === false) return 'Time should look like 25:00 or 1:05:00.';
      return dist || time ? null : 'Enter a distance or a time first.';
    }
  }
}

const round = (n: number, places: number) => Number(n.toFixed(places));

/** A row as the server wants it, metric. Values that don't parse are left out, never NaN. */
export function toSetIn(exerciseId: string, tracking: Tracking, s: LiveSet, u: Units): SetIn {
  const w = usesWeight(tracking) ? parseNumber(s.weight) : null;
  const reps = usesReps(tracking) ? parseNumber(s.reps) : null;
  const rir = parseNumber(s.rir);
  const secs = usesTime(tracking) ? parseDuration(s.time) : null;
  const dist = tracking === 'distance_time' ? parseNumber(s.distance) : null;
  return {
    exercise_id: exerciseId, kind: s.warmup ? 'warmup' : 'work',
    weight_kg: w === null ? null : Math.min(1000, round(toKg(w, u), 2)),
    reps: reps === null ? null : Math.min(1000, Math.round(reps)),
    rir: rir === null ? null : Math.min(10, rir),
    seconds: secs === null ? null : Math.min(86400, secs),
    distance_m: dist === null ? null : Math.min(1_000_000, round(toMeters(dist, u), 1)),
  };
}

/** Ticked rows only (or every row, with `all`), in order. */
export function finishedSets(exercises: LiveExercise[], u: Units, all = false): SetIn[] {
  return exercises.flatMap((e) => e.sets.filter((s) => (s.done || all) && !setProblem(e.tracking, s)).map((s) => toSetIn(e.exerciseId, e.tracking, s, u)));
}

/** The first ticked row (or any row, with `all`) that doesn't make sense, e.g. its reps were cleared after ticking. */
export function tickedProblem(exercises: LiveExercise[], all = false): string | null {
  for (const e of exercises) for (const s of e.sets) {
    const p = s.done || all ? setProblem(e.tracking, s) : null;
    if (p) return `${e.name}: ${p}`;
  }
  return null;
}

/** The server's limit per workout (models.WorkoutIn). A queued save over it would be refused and lost, so check first. */
export const MAX_SETS = 200;
export const tooManySets = (sets: readonly SetIn[]) =>
  sets.length > MAX_SETS ? `A workout can hold up to ${MAX_SETS} sets and this one has ${sets.length}. Remove some, or log the rest as a second workout.` : null;

/** Same sum the server uses: weight × reps over work sets. */
export const volumeKg = (sets: SetIn[]) => round(sets.reduce((t, s) => t + (s.kind === 'work' ? (s.weight_kg ?? 0) * (s.reps ?? 0) : 0), 0), 1);

export function counts(w: Pick<ActiveWorkout, 'exercises'>): { done: number; total: number } {
  const all = w.exercises.flatMap((e) => e.sets);
  return { done: all.filter((s) => s.done).length, total: all.length };
}

/** Last time's set to show beside row i: rows count work sets only, so warm-ups don't shift it. */
export function previousFor(e: LiveExercise, i: number): SetIn | undefined {
  if (e.sets[i]?.warmup) return undefined;
  const n = e.sets.slice(0, i).filter((s) => !s.warmup).length;
  return e.last[n];
}

// --- reducer ------------------------------------------------------------------------------------------
export type Action =
  | { type: 'set'; ex: string; i: number; field: SetField; text: string }
  | { type: 'tick'; ex: string; i: number; now: number }
  | { type: 'warmup'; ex: string; i: number }
  | { type: 'addSet'; ex: string }
  | { type: 'removeSet'; ex: string; i: number }
  | { type: 'addExercise'; exercise: LiveExercise }
  | { type: 'swapExercise'; ex: string; exercise: LiveExercise }
  | { type: 'removeExercise'; ex: string }
  | { type: 'move'; ex: string; by: -1 | 1 }
  | { type: 'bar'; ex: string; text: string }
  | { type: 'showRir'; ex: string }
  | { type: 'note'; text: string }
  | { type: 'name'; text: string }
  | { type: 'restAdjust'; by: number; now: number }
  | { type: 'restStop' };

function mapEx(w: ActiveWorkout, key: string, f: (e: LiveExercise) => LiveExercise): ActiveWorkout {
  return { ...w, exercises: w.exercises.map((e) => (e.key === key ? f(e) : e)) };
}
const mapSet = (e: LiveExercise, i: number, f: (s: LiveSet) => LiveSet): LiveExercise => ({ ...e, sets: e.sets.map((s, j) => (j === i ? f(s) : s)) });

export function reducer(w: ActiveWorkout, a: Action): ActiveWorkout {
  switch (a.type) {
    case 'set':
      return mapEx(w, a.ex, (e) => {
        const edited = e.sets[a.i];
        if (!edited) return e;
        // A new weight on a work set usually means the rest of the sets change too.
        const carry = a.field === 'weight' && !edited.warmup;
        return { ...e, sets: e.sets.map((s, j) => (j === a.i || (carry && j > a.i && !s.done && !s.warmup) ? { ...s, [a.field]: a.text } : s)) };
      });
    case 'tick': {
      const e = w.exercises.find((x) => x.key === a.ex);
      const s = e?.sets[a.i];
      if (!e || !s) return w;
      const next = mapEx(w, a.ex, (x) => mapSet(x, a.i, (y) => ({ ...y, done: !y.done })));
      if (s.done) return next;
      return { ...next, rest: e.restSec > 0 ? { endsAt: a.now + e.restSec * 1000, total: e.restSec } : null };
    }
    case 'warmup':
      return mapEx(w, a.ex, (e) => mapSet(e, a.i, (s) => ({ ...s, warmup: !s.warmup })));
    case 'addSet':
      return mapEx(w, a.ex, (e) => {
        const from = e.sets[e.sets.length - 1];
        const row = { ...(from ?? blank()), key: newKey(), done: false, warmup: false, rir: '' };
        return { ...e, sets: [...e.sets, row] };
      });
    case 'removeSet':
      return mapEx(w, a.ex, (e) => ({ ...e, sets: e.sets.filter((_, j) => j !== a.i) }));
    case 'addExercise':
      return { ...w, exercises: [...w.exercises, a.exercise] };
    case 'swapExercise':
      return mapEx(w, a.ex, (e) => ({ ...a.exercise, key: e.key, target: e.target, restSec: e.target ? e.restSec : a.exercise.restSec,
        // Keep the planned number of sets; values come from the new exercise's history.
        sets: e.target ? Array.from({ length: Math.max(1, e.sets.length) }, (_, j) => ({ ...(a.exercise.sets[j] ?? a.exercise.sets[a.exercise.sets.length - 1] ?? blank()), key: newKey() })) : a.exercise.sets }));
    case 'removeExercise':
      return { ...w, exercises: w.exercises.filter((e) => e.key !== a.ex) };
    case 'move': {
      const i = w.exercises.findIndex((e) => e.key === a.ex);
      const j = i + a.by;
      if (i < 0 || j < 0 || j >= w.exercises.length) return w;
      const list = [...w.exercises];
      [list[i], list[j]] = [list[j]!, list[i]!];
      return { ...w, exercises: list };
    }
    case 'bar':
      return mapEx(w, a.ex, (e) => ({ ...e, bar: a.text }));
    case 'showRir':
      return mapEx(w, a.ex, (e) => ({ ...e, showRir: !e.showRir }));
    case 'note':
      return { ...w, note: a.text };
    case 'name':
      return { ...w, name: a.text };
    case 'restAdjust': {
      if (!w.rest) return w;
      const endsAt = Math.max(a.now, w.rest.endsAt + a.by * 1000);
      return { ...w, rest: { endsAt, total: Math.max(0, w.rest.total + a.by) } };
    }
    case 'restStop':
      return { ...w, rest: null };
  }
}

// --- searching exercises ------------------------------------------------------------------------------
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Ids of exercises in the order they were last done, newest first. */
export function recentIds(workouts: Pick<Workout, 'sets'>[]): string[] {
  const seen = new Set<string>();
  for (const w of workouts) for (const s of w.sets) seen.add(s.exercise_id);
  return [...seen];
}

/** Filter by name or alias, main muscle and equipment. Best name matches first, then what was done recently. */
export function findExercises<E extends Pick<Exercise, 'id' | 'name' | 'aliases' | 'primary' | 'equipment'>>(
  list: readonly E[], query: string, muscle: string | null, equipment: string | null, recent: readonly string[] = [],
): E[] {
  const words = norm(query).split(' ').filter(Boolean);
  const rank = (e: E): number | null => {
    if (muscle && !e.primary.includes(muscle)) return null;
    if (equipment && !e.equipment.includes(equipment)) return null;
    if (!words.length) return 0;
    const name = norm(e.name);
    const q = words.join(' ');
    if (name.startsWith(q)) return 0;
    if (words.every((w) => name.includes(w))) return 1;
    if (e.aliases.some((a) => words.every((w) => norm(a).includes(w)))) return 2;
    return null;
  };
  const order = new Map(recent.map((id, i) => [id, i]));
  return list
    .map((e) => ({ e, r: rank(e) }))
    .filter((x): x is { e: E; r: number } => x.r !== null)
    .sort((a, b) => a.r - b.r || (order.get(a.e.id) ?? Infinity) - (order.get(b.e.id) ?? Infinity) || a.e.name.localeCompare(b.e.name))
    .map((x) => x.e);
}

// --- on the device ------------------------------------------------------------------------------------
// storage.ts pulls in native modules, so it is loaded lazily and this file stays testable in node.
const KEY = 'raven.workout';
export async function loadActive(): Promise<ActiveWorkout | null> {
  const { load } = await import('./storage');
  return load<ActiveWorkout>(KEY);
}
// Saves happen on every keystroke; keep them in order so an older one can't land last.
let saving: Promise<void> = Promise.resolve();
export function saveActive(w: ActiveWorkout | null): Promise<void> {
  saving = saving.catch(() => {}).then(async () => {
    const { save } = await import('./storage');
    await save(KEY, w);
  });
  return saving;
}

/** Makes `w` the workout in progress. If one is already going, `replace` decides. Resolves false if kept. */
export async function startActive(w: ActiveWorkout, replace: (current: ActiveWorkout) => Promise<boolean>): Promise<boolean> {
  const current = await loadActive();
  if (current && counts(current).done > 0 && !(await replace(current))) return false;
  await saveActive(w);
  return true;
}
