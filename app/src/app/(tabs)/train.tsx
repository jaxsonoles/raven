import * as Crypto from 'expo-crypto';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, View } from 'react-native';

import { api, useQuery } from '@/api/client';
import type { Exercise, PlannedWorkout, Program, Workout, WorkoutDraft, WorkoutIn } from '@/api/types';
import {
  catalogInfo, counts, finishedSets, tooManySets, fromPlan, fromSets, loadActive, newWorkout, reducer, repeatWorkout, startActive, tickedProblem,
  type Action, type ActiveWorkout,
} from '@/lib/active-workout';
import { addDays, niceDay, today } from '@/lib/dates';
import { useUnits } from '@/lib/session';
import { showLoad, showVolume, weightUnit } from '@/lib/units';
import { SetsEditor } from '@/ui/exercise-picker';
import { Button, Card, Choice, Field, Loaded, Notice, Row, Screen, Text, attempt, confirm, tell } from '@/ui/kit';
import { space, useColors } from '@/ui/theme';

const askReplace = (current: ActiveWorkout) => {
  const { done } = counts(current);
  return confirm('Replace the workout in progress?', `${current.name} has ${done} ticked ${done === 1 ? 'set' : 'sets'}. Starting a new one deletes them.`, 'Replace');
};

export default function Train() {
  const units = useUnits();
  const router = useRouter();
  const [day, setDay] = useState<number | undefined>(undefined);
  const [chooseDay, setChooseDay] = useState(false);
  // `date` is required: the server uses it to judge time off since each lift was last done.
  const next = useQuery<PlannedWorkout | null>('/workouts/next', { date: today(), day_index: day });
  const programs = useQuery<{ active: string | null; programs: Program[] }>('/programs');
  const history = useQuery<Workout[]>('/workouts', { limit: 30 });
  const catalog = useQuery<Exercise[]>('/exercises');
  const [active, setActive] = useState<ActiveWorkout | null>(null);
  const [typing, setTyping] = useState(false);

  useFocusEffect(useCallback(() => { void loadActive().then(setActive); }, []));

  const stamp = () => ({ id: Crypto.randomUUID(), now: new Date(), date: today(), units });
  const go = (w: ActiveWorkout) => attempt(async () => {
    if (await startActive(w, askReplace)) router.push('/workout');
  });
  const startPlan = (p: PlannedWorkout) => go(newWorkout(stamp(), p.name, p.exercises.map((x) => fromPlan(x, catalogInfo(x.exercise_id, catalog.data), units)), p));
  const repeat = (w: Workout) => go(repeatWorkout(stamp(), w, catalog.data));

  const program = programs.data?.programs.find((p) => p.id === (next.data?.program_id ?? programs.data?.active));
  const ticked = active ? counts(active) : null;

  return (
    <Screen onRefresh={() => Promise.all([next.reload(), history.reload(), programs.reload()])}>
      {active && ticked ? (
        <Card>
          <Text size="heading">{active.name} is in progress</Text>
          <Text tone="dim">{ticked.done} of {ticked.total} sets done · started {new Date(active.startedAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</Text>
          <Button title="Resume" onPress={() => router.push('/workout')} />
        </Card>
      ) : null}

      <Loaded query={next} empty={(
        <Card title="No program yet">
          <Text tone="dim">Pick a program and Raven will plan each session, with a weight for every exercise.</Text>
          <Button title="Choose a program" kind={active ? 'secondary' : 'primary'} onPress={() => router.push('/programs')} />
        </Card>
      )}>
        {(plan) => (
          <Card>
            <Text size="small" tone="dim">{active ? 'Up next' : 'Next session'} · {plan.program_name}</Text>
            <Text size="title">{plan.name}</Text>
            {plan.exercises.map((x) => {
              const info = catalogInfo(x.exercise_id, catalog.data);
              const reps = x.rep_min === x.rep_max ? `${x.rep_min}` : `${x.rep_min}-${x.rep_max}`;
              // Rounded the way the logger shows it, so the plan and the workout agree (190 lb, not 189.9 lb).
              const weight = x.suggested_weight_kg ? ` · ${showLoad(x.suggested_weight_kg, units)} ${weightUnit(units)}` : '';
              return (
                <View key={x.exercise_id} style={{ gap: 2 }}>
                  <Text>{info.name} <Text tone="dim">{x.sets} × {reps}{info.tracking === 'time' ? ' s' : ''}{weight}</Text></Text>
                  {x.reason ? <Text size="small" tone="dim">{x.reason}</Text> : null}
                </View>
              );
            })}
            <Button title="Start" kind={active ? 'secondary' : 'primary'} onPress={() => startPlan(plan)} label={`Start ${plan.name}`} />
            {program && program.days.length > 1 ? (
              chooseDay ? (
                <Choice label="Do a different day" options={program.days.map((d, i) => ({ value: i, label: d.name }))} value={plan.day_index}
                  onChange={(i) => setDay(i)} />
              ) : <Button title="Choose a different day" kind="plain" onPress={() => setChooseDay(true)} />
            ) : null}
          </Card>
        )}
      </Loaded>

      <Row>
        <View style={{ flex: 1 }}><Button title="Empty workout" kind="secondary" onPress={() => go(newWorkout(stamp(), 'Workout', []))} /></View>
        <View style={{ flex: 1 }}><Button title="Type or say it" kind="secondary" onPress={() => setTyping(!typing)} label="Log a workout by typing or dictating it" /></View>
      </Row>
      {typing ? <TypeIt catalog={catalog.data} onDone={() => setTyping(false)} /> : null}

      <Text size="heading">History</Text>
      <Loaded query={history} empty={<Notice>Finished workouts show up here.</Notice>}>
        {(list) => list.length ? (
          <Card>{list.map((w) => <HistoryRow key={w.id} w={w} onRepeat={() => repeat(w)} />)}</Card>
        ) : <Notice>Finished workouts show up here.</Notice>}
      </Loaded>

      <Row>
        <View style={{ flex: 1 }}><Button title="Exercises" kind="plain" onPress={() => router.push('/exercises')} /></View>
        <View style={{ flex: 1 }}><Button title="Programs" kind="plain" onPress={() => router.push('/programs')} /></View>
      </Row>
    </Screen>
  );
}

function HistoryRow({ w, onRepeat }: { w: Workout; onRepeat: () => void }) {
  const c = useColors();
  const router = useRouter();
  const units = useUnits();
  const work = w.sets.filter((s) => s.kind === 'work').length;
  const detail = [niceDay(w.date), `${work} ${work === 1 ? 'set' : 'sets'}`, w.volume_kg ? showVolume(w.volume_kg, units) : ''].filter(Boolean).join(' · ');
  return (
    <Row gap={space.s} style={{ minHeight: 52 }}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${w.name}, ${detail}. Open`} onPress={() => router.push(`/workout-log/${w.id}`)}
        style={({ pressed }) => [{ flex: 1, minHeight: 44, justifyContent: 'center' }, pressed && { backgroundColor: c.field }]}>
        <Text>{w.name}</Text>
        <Text size="small" tone="dim">{detail}</Text>
      </Pressable>
      <Button title="Do it again" kind="secondary" label={`Do ${w.name} again`} onPress={onRepeat} />
    </Row>
  );
}

/** Describe a finished workout in words, check what Raven read, save it. */
function TypeIt({ catalog, onDone }: { catalog: Exercise[] | null; onDone: () => void }) {
  const units = useUnits();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<ActiveWorkout | null>(null);
  const [unmatched, setUnmatched] = useState<string[]>([]);
  const [when, setWhen] = useState<'today' | 'yesterday'>('today');
  const edit = (a: Action) => setDraft((d) => d && reducer(d, a));

  const read = () => attempt(async () => {
    setBusy(true);
    try {
      const d = await api.slowPost<WorkoutDraft>('/workouts/parse', { text });
      if (!d.sets.length) {
        tell('No sets found', d.unmatched.length ? `Raven didn't recognise ${d.unmatched.join(', ')}. Try the usual name, like "bench press".` : 'Try something like "bench 185 3x5, squat 225 5 5 4".');
        return;
      }
      const w = newWorkout({ id: Crypto.randomUUID(), now: new Date(), date: today(), units }, d.name || 'Workout', fromSets(d.sets, catalog, units, true));
      setDraft(w);
      setUnmatched(d.unmatched);
    } finally {
      setBusy(false);
    }
  });

  const save = () => attempt(async () => {
    if (!draft) return;
    const problem = tickedProblem(draft.exercises, true);
    if (problem) return tell('Check a set', problem);
    const sets = finishedSets(draft.exercises, units, true);
    if (!sets.length) return tell('Nothing to save', 'Every set was removed.');
    const many = tooManySets(sets);
    if (many) return tell('Too many sets', many);
    const at = when === 'today' ? new Date() : new Date(Date.now() - 86_400_000);
    const body: WorkoutIn = { date: when === 'today' ? today() : addDays(today(), -1), started_at: at.toISOString(), finished_at: at.toISOString(),
      name: draft.name.trim().slice(0, 120) || 'Workout', program_id: null, day_index: null, note: '', sets };
    const reached = await api.offline('PUT', `/workouts/${draft.id}`, body);
    tell('Workout saved', reached ? '' : 'It will reach your server when you have signal.');
    onDone();
  });

  if (!draft) {
    return (
      <Card>
        <Field label="What did you do?" value={text} onChangeText={setText} multiline placeholder="bench 185 3x5, squat 225 5 5 4"
          hint="Tap the microphone on the keyboard to say it instead." maxLength={5000} />
        <Button title={busy ? 'Reading your workout…' : 'Read it'} onPress={read} busy={busy} disabled={!text.trim()} />
        {busy ? <Text size="small" tone="dim">This can take up to a minute.</Text> : null}
      </Card>
    );
  }
  return (
    <>
      <Card>
        <Text size="heading">Check what Raven read</Text>
        <Text size="small" tone="dim">Fix any number, then save. Weights are in {units === 'us' ? 'lb' : 'kg'}.</Text>
        <Field label="Name" value={draft.name} onChangeText={(t) => edit({ type: 'name', text: t })} maxLength={120} />
        <Choice label="When" options={[{ value: 'today', label: 'Today' }, { value: 'yesterday', label: 'Yesterday' }]} value={when} onChange={setWhen} />
        {unmatched.length ? <Notice>Not recognised, so left out: {unmatched.join(', ')}. If one is your own exercise, create it under Exercises, then try again.</Notice> : null}
      </Card>
      <SetsEditor exercises={draft.exercises} units={units} dispatch={edit} />
      <Row>
        <View style={{ flex: 1 }}><Button title="Start over" kind="secondary" onPress={() => setDraft(null)} /></View>
        <View style={{ flex: 1 }}><Button title="Save workout" onPress={save} /></View>
      </Row>
    </>
  );
}
