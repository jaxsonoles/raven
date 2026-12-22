/** The live logger. Every change is saved on the phone at once; the server gets the workout when it's finished. */
import { Stack } from 'expo-router';
import { useKeepAwake } from 'expo-keep-awake';
import { memo, useCallback, useEffect, useReducer, useRef, useState, type ReactNode } from 'react';
import { Modal, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api, useQuery } from '@/api/client';
import type { Exercise, SetIn, Workout, WorkoutIn } from '@/api/types';
import {
  barbellLike, catalogInfo, counts, tooManySets, describeSet, finishedSets, fromLast, loadActive, previousFor, reducer, saveActive, setProblem, tickedProblem, volumeKg,
  type Action, type ActiveWorkout, type LiveExercise,
} from '@/lib/active-workout';
import { clock, niceDay } from '@/lib/dates';
import { goBack } from '@/lib/nav';
import { cancelRestAlert, scheduleRestAlert, useRestLeft } from '@/lib/rest-timer';
import { parseNumber, platesPerSide, showVolume, showWeight, weightUnit, type Units } from '@/lib/units';
import { ExercisePicker, SetHeadings, SetInputs } from '@/ui/exercise-picker';
import { Button, Card, Check, Divided, Field, Notice, Row, Screen, Spacer, Text, attempt, confirm, tell } from '@/ui/kit';
import { space, useColors } from '@/ui/theme';

type State = ActiveWorkout | null | undefined; // undefined while reading the phone's storage
type Summary = { name: string; sets: SetIn[]; minutes: number; volume: number; reached: boolean; records: Workout['records'] | null };
type Picker = { mode: 'add' } | { mode: 'swap'; ex: LiveExercise } | null;

function wrapped(s: State, a: Action | { type: 'load'; w: ActiveWorkout | null }): State {
  if (a.type === 'load') return a.w;
  return s ? reducer(s, a) : s;
}

/** Last time's sets for an exercise, without making the user wait long when there's no signal. */
async function lastTime(id: string): Promise<{ date: string | null; sets: SetIn[] }> {
  const none = { date: null, sets: [] };
  const timeout = new Promise<typeof none>((r) => setTimeout(() => r(none), 2500));
  return Promise.race([api.get<{ date: string | null; sets: SetIn[] }>(`/exercises/${id}/last`).catch(() => none), timeout]);
}

export default function WorkoutScreen() {
  useKeepAwake(undefined, { suppressDeactivateWarnings: true });
  const catalog = useQuery<Exercise[]>('/exercises');
  const [w, dispatch] = useReducer(wrapped, undefined);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [picker, setPicker] = useState<Picker>(null);
  const [adding, setAdding] = useState('');
  const closed = useRef(false);

  useEffect(() => { void loadActive().then((x) => dispatch({ type: 'load', w: x })); }, []);
  useEffect(() => { if (w && !closed.current) void saveActive(w); }, [w]);

  const endsAt = w?.rest?.endsAt ?? null;
  useEffect(() => {
    if (closed.current) return;
    if (endsAt !== null && endsAt > Date.now()) void scheduleRestAlert(endsAt).catch(() => {});
    else void cancelRestAlert().catch(() => {});
  }, [endsAt]);
  const swap = useCallback((ex: LiveExercise) => setPicker({ mode: 'swap', ex }), []);

  if (summary) return <Done summary={summary} units={w?.units ?? 'us'} catalog={catalog.data} onClose={() => goBack('/train')} />;
  if (w === undefined) return <Screen><Text tone="dim">Opening your workout…</Text></Screen>;
  if (w === null) {
    return (
      <Screen>
        <Card><Text>No workout in progress.</Text><Button title="Back to Train" kind="secondary" onPress={() => goBack('/train')} /></Card>
      </Screen>
    );
  }

  const units = w.units;
  const { done, total } = counts(w);

  const pick = async (e: Exercise) => {
    const target = picker;
    setPicker(null);
    setAdding(e.name);
    const last = await lastTime(e.id);
    setAdding('');
    const ex = fromLast(e, last.sets, last.date, units);
    if (target?.mode === 'swap') dispatch({ type: 'swapExercise', ex: target.ex.key, exercise: ex });
    else dispatch({ type: 'addExercise', exercise: ex });
  };

  const finish = () => attempt(async () => {
    const problem = tickedProblem(w.exercises);
    if (problem) return tell('Check a set', problem);
    if (!done) return tell('Nothing ticked yet', 'Tick the sets you did, then finish. To throw this workout away, use Discard at the bottom.');
    if (done < total && !(await confirm('Finish workout?', `${total - done} unticked ${total - done === 1 ? 'set' : 'sets'} won't be saved.`, 'Finish'))) return;
    const sets = finishedSets(w.exercises, units);
    const many = tooManySets(sets);
    if (many) return tell('Too many sets', many);
    const finishedAt = new Date();
    const body: WorkoutIn = { date: w.date, started_at: w.startedAt, finished_at: finishedAt.toISOString(), name: w.name.trim().slice(0, 120) || 'Workout',
      program_id: w.programId, day_index: w.dayIndex, note: w.note.trim(), sets };
    const reached = await api.offline('PUT', `/workouts/${w.id}`, body);
    closed.current = true;
    await cancelRestAlert().catch(() => {});
    await saveActive(null);
    const minutes = Math.round((finishedAt.getTime() - Date.parse(w.startedAt)) / 60000);
    setSummary({ name: body.name, sets, minutes, volume: volumeKg(sets), reached, records: null });
    if (reached) {
      // The queue doesn't hand back the server's answer. Saving again is harmless and returns the records.
      const saved = await api.put<Workout>(`/workouts/${w.id}`, body).catch(() => null);
      if (saved) setSummary((s) => s && { ...s, volume: saved.volume_kg, records: saved.records });
    }
  });

  const discard = () => attempt(async () => {
    if (!(await confirm('Discard workout?', 'Everything logged in this workout will be deleted from this phone.', 'Discard'))) return;
    closed.current = true;
    await cancelRestAlert().catch(() => {});
    await saveActive(null);
    goBack('/train');
  });

  const footer = (
    <View style={{ gap: space.s }}>
      {endsAt !== null ? <RestBar endsAt={endsAt} total={w.rest?.total ?? 0} dispatch={dispatch} /> : null}
      <Button title={`Finish · ${done}/${total}`} label={`Finish workout. ${done} of ${total} sets ticked.`} onPress={finish} />
    </View>
  );

  const swapFor = picker?.mode === 'swap' ? catalog.data?.find((e) => e.id === picker.ex.exerciseId) : undefined;
  return (
    <>
      <Stack.Screen options={{ title: w.name || 'Workout' }} />
      <Screen footer={footer}>
        <Text size="small" tone="dim">Started {new Date(w.startedAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</Text>
        {w.exercises.map((e, i) => (
          <ExerciseCard key={e.key} e={e} units={units} info={catalog.data?.find((x) => x.id === e.exerciseId)} first={i === 0} last={i === w.exercises.length - 1}
            dispatch={dispatch} onSwap={swap} />
        ))}
        {adding ? <Notice>Adding {adding}…</Notice> : null}
        <Button title="Add exercise" kind={w.exercises.length ? 'secondary' : 'primary'} onPress={() => setPicker({ mode: 'add' })} />
        <Card>
          <Field label="Name" value={w.name} onChangeText={(t) => dispatch({ type: 'name', text: t })} maxLength={120} />
          <Field label="Notes" value={w.note} onChangeText={(t) => dispatch({ type: 'note', text: t })} multiline placeholder="Notes" />
        </Card>
        <Button title="Discard" label="Discard workout" kind="danger" onPress={discard} />
      </Screen>
      <Modal visible={picker !== null} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setPicker(null)}>
        <PickerSheet title={picker?.mode === 'swap' ? `Swap ${picker.ex.name}` : 'Add exercise'} onClose={() => setPicker(null)}>
          <ExercisePicker onPick={(e) => void pick(e)} suggested={swapFor?.alternatives ?? []} />
        </PickerSheet>
      </Modal>
    </>
  );
}

function PickerSheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const c = useColors();
  const inset = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: inset.top > 30 ? 0 : space.s }}>
      <Row style={{ paddingHorizontal: space.l, paddingTop: space.m }}>
        <Text size="heading">{title}</Text><Spacer /><Button title="Close" kind="plain" onPress={onClose} />
      </Row>
      <Screen>{children}</Screen>
    </View>
  );
}

/** Ticks on its own, so the exercises above don't redraw every second of rest. */
function RestBar({ endsAt, total, dispatch }: { endsAt: number; total: number; dispatch: (a: Action) => void }) {
  const left = useRestLeft(endsAt) ?? 0;
  useEffect(() => { if (left <= -5) dispatch({ type: 'restStop' }); }, [left, dispatch]);
  const over = left <= 0;
  return (
    <Row gap={space.s} style={{ flexWrap: 'wrap' }}>
      <View accessible accessibilityLiveRegion="polite" accessibilityLabel={over ? 'Rest is over' : `Rest, ${clock(left)} left of ${clock(total)}`} style={{ minWidth: 96 }}>
        <Text size="small" tone="dim">{over ? 'Rest is over' : 'Rest'}</Text>
        <Text size="title" style={{ fontVariant: ['tabular-nums'] }}>{over ? 'Go' : clock(left)}</Text>
      </View>
      <Spacer />
      {!over ? <Button title="−15" kind="secondary" label="15 seconds less rest" onPress={() => dispatch({ type: 'restAdjust', by: -15, now: Date.now() })} /> : null}
      {!over ? <Button title="+15" kind="secondary" label="15 seconds more rest" onPress={() => dispatch({ type: 'restAdjust', by: 15, now: Date.now() })} /> : null}
      <Button title={over ? 'OK' : 'Skip'} kind="secondary" label={over ? 'Dismiss the rest timer' : 'Skip rest'} onPress={() => { dispatch({ type: 'restStop' }); void cancelRestAlert().catch(() => {}); }} />
    </Row>
  );
}

function targetText(e: LiveExercise): string | null {
  const t = e.target;
  if (!t) return null;
  const timed = e.tracking === 'time';
  const one = (n: number) => (timed ? clock(n) : String(n));
  const range = t.repMin === t.repMax ? one(t.repMin) : `${one(t.repMin)}-${one(t.repMax)}`;
  return `${t.sets} × ${range}${timed ? '' : ' reps'}${t.rir != null ? `, ${t.rir} RIR` : ''} · rest ${clock(e.restSec)}`;
}

/** Memoized: with stable props (the reducer keeps untouched exercises as they were), a change to one card leaves the rest alone. */
const ExerciseCard = memo(function ExerciseCard({ e, units, info, first, last, dispatch, onSwap }: {
  e: LiveExercise; units: Units; info?: Exercise; first: boolean; last: boolean; dispatch: (a: Action) => void; onSwap: (e: LiveExercise) => void;
}) {
  const c = useColors();
  const [cues, setCues] = useState(false);
  const [editing, setEditing] = useState(false);
  const target = targetText(e);
  const lastText = e.last.length ? `Last time${e.lastDate ? ` (${niceDay(e.lastDate)})` : ''}: ${e.last.map((s) => describeSet(s, e.tracking, units)).join(', ')}` : null;
  let work = 0;

  const tick = (i: number) => {
    const s = e.sets[i]!;
    const problem = s.done ? null : setProblem(e.tracking, s);
    if (problem) return tell('Almost', problem);
    dispatch({ type: 'tick', ex: e.key, i, now: Date.now() });
  };

  return (
    <Card>
      <Row>
        <Pressable accessibilityRole="button" accessibilityLabel={`${e.name}. ${cues ? 'Hide' : 'Show'} how to do it`} onPress={() => setCues(!cues)} style={{ flex: 1, minHeight: 44, justifyContent: 'center' }}>
          <Text size="heading">{e.name}</Text>
        </Pressable>
        <Button title={editing ? 'Done' : 'Edit'} kind="plain" label={editing ? `Done editing ${e.name}` : `Edit ${e.name}`} onPress={() => setEditing(!editing)} />
      </Row>
      {cues ? (
        <View style={{ gap: space.xs }}>
          {info?.cues.length ? info.cues.map((q) => <Text key={q} size="small">• {q}</Text>) : <Text size="small" tone="dim">No cues saved for this exercise.</Text>}
          {info?.mistakes.length ? <Text size="small" tone="dim">Avoid: {info.mistakes.join(' ')}</Text> : null}
        </View>
      ) : null}
      {target ? <Text size="small" tone="dim">{target}</Text> : null}
      {e.target?.note ? <Text size="small">{e.target.note}</Text> : null}
      {e.target?.reason ? <Text size="small" tone="dim">{e.target.reason}</Text> : null}
      {lastText ? <Text size="small" tone="dim">{lastText}</Text> : null}

      {editing ? (
        <View style={{ gap: space.s }}>
          <Row wrap>
            <Button title="Move up" kind="secondary" disabled={first} onPress={() => dispatch({ type: 'move', ex: e.key, by: -1 })} label={`Move ${e.name} up`} />
            <Button title="Move down" kind="secondary" disabled={last} onPress={() => dispatch({ type: 'move', ex: e.key, by: 1 })} label={`Move ${e.name} down`} />
            <Button title="Swap" kind="secondary" onPress={() => onSwap(e)} label={`Swap ${e.name} for another exercise`} />
            <Button title={e.showRir ? 'Hide RIR' : 'Log RIR'} kind="secondary" onPress={() => dispatch({ type: 'showRir', ex: e.key })} label={e.showRir ? 'Hide reps in reserve' : 'Log reps in reserve'} />
            <Button title="Remove" kind="danger" label={`Remove ${e.name}`} onPress={async () => {
              if (!e.sets.some((s) => s.done) || (await confirm(`Remove ${e.name}?`, 'Its ticked sets will be removed too.', 'Remove'))) dispatch({ type: 'removeExercise', ex: e.key });
            }} />
          </Row>
          {barbellLike(e.equipment) ? (
            <View style={{ width: 160 }}>
              <Field label={`Bar weight, ${weightUnit(units)}`} value={e.bar} onChangeText={(t) => dispatch({ type: 'bar', ex: e.key, text: t })} keyboardType="decimal-pad" />
            </View>
          ) : null}
          <Text size="small" tone="dim">Tap set # for warm-up · RIR = reps in reserve</Text>
        </View>
      ) : null}

      <View>
        {e.sets.length ? <SetHeadings tracking={e.tracking} units={units} rir={e.showRir} after={44} /> : null}
        {e.sets.map((s, i) => {
          if (!s.warmup) work++;
          const n = s.warmup ? 'Warm-up' : `Set ${work}`;
          const prev = previousFor(e, i);
          return (
            <Row key={s.key} gap={space.xs} style={{ paddingVertical: 2, backgroundColor: s.done ? c.field : undefined, borderRadius: 8 }}>
              <Pressable accessibilityRole="button" accessibilityLabel={`${n}. Mark as ${s.warmup ? 'a work set' : 'a warm-up'}`} onPress={() => dispatch({ type: 'warmup', ex: e.key, i })}
                style={{ width: 40, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
                <Text bold tone={s.warmup ? 'dim' : 'text'}>{s.warmup ? 'W' : work}</Text>
              </Pressable>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text size="small" tone="dim" lines={2}>{prev ? describeSet(prev, e.tracking, units) : ''}</Text>
              </View>
              <SetInputs tracking={e.tracking} units={units} set={s} n={n} rir={e.showRir} onChange={(field, text) => dispatch({ type: 'set', ex: e.key, i, field, text })} />
              {editing ? <Button title="✕" kind="plain" label={`Remove ${n}`} onPress={() => dispatch({ type: 'removeSet', ex: e.key, i })} />
                : <Check size={44} on={s.done} onPress={() => tick(i)} label={`${n} done`} />}
            </Row>
          );
        })}
      </View>
      <Plates e={e} units={units} />
      <Button title="Add set" kind="plain" label={`Add a set of ${e.name}`} onPress={() => dispatch({ type: 'addSet', ex: e.key })} />
    </Card>
  );
});

/** Plates for the next set to do, so there's no maths between sets. */
function Plates({ e, units }: { e: LiveExercise; units: Units }) {
  if (!barbellLike(e.equipment) || e.tracking !== 'weight_reps') return null;
  const next = e.sets.find((s) => !s.done) ?? e.sets[e.sets.length - 1];
  const total = next ? parseNumber(next.weight) : null;
  const bar = parseNumber(e.bar);
  if (total === null || bar === null) return null;
  const u = weightUnit(units);
  if (total < bar) return <Text size="small" tone="dim">{total} {u} is less than the {bar} {u} bar.</Text>;
  const { plates, missing } = platesPerSide(total, bar, units);
  return (
    <Text size="small" tone="dim">
      {total} {u}: {plates.length ? `${plates.join('+')} / side` : 'bar only'} ({bar} {u}){missing > 0 ? ` · ${missing} ${u} short` : ''}
    </Text>
  );
}

function Done({ summary, units, catalog, onClose }: { summary: Summary; units: Units; catalog: Exercise[] | null; onClose: () => void }) {
  const work = summary.sets.filter((s) => s.kind === 'work').length;
  return (
    <Screen footer={<Button title="Done" onPress={onClose} />}>
      <Stack.Screen options={{ title: 'Workout saved' }} />
      <Card>
        <Text size="title">{summary.name}</Text>
        <Text tone="dim">{summary.reached ? 'Saved.' : 'Saved offline. Will sync when online.'}</Text>
      </Card>
      <Card>
        <Divided>
          <Row style={{ minHeight: 40 }}><Text>Sets</Text><Spacer /><Text bold>{work}</Text></Row>
          <Row style={{ minHeight: 40 }}><Text>Time</Text><Spacer /><Text bold>{summary.minutes < 60 ? `${summary.minutes} min` : `${Math.floor(summary.minutes / 60)} h ${summary.minutes % 60} min`}</Text></Row>
          {summary.volume > 0 ? <Row style={{ minHeight: 40 }}><Text>Volume</Text><Spacer /><Text bold>{showVolume(summary.volume, units)}</Text></Row> : null}
        </Divided>
      </Card>
      {summary.records?.length ? (
        <Card title="New bests">
          {summary.records.map((r) => (
            <Text key={r.exercise_id}>
              {catalogInfo(r.exercise_id, catalog).name}: {showWeight(r.e1rm_kg, units)} est. 1RM (was {showWeight(r.previous_kg, units)})
            </Text>
          ))}
        </Card>
      ) : null}
    </Screen>
  );
}
