import * as Crypto from 'expo-crypto';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { api, useQuery } from '@/api/client';
import type { Exercise, Workout, WorkoutIn } from '@/api/types';
import {
  catalogInfo, counts, finishedSets, tooManySets, fromSets, groupSets, reducer, repeatWorkout, startActive, tickedProblem, describeSet,
  type Action, type LiveExercise,
} from '@/lib/active-workout';
import { niceDay, today } from '@/lib/dates';
import { goBack } from '@/lib/nav';
import { useUnits } from '@/lib/session';
import { showVolume } from '@/lib/units';
import { SetsEditor } from '@/ui/exercise-picker';
import { Button, Card, Field, ListRow, Loaded, Notice, Row, Screen, Text, attempt, confirm, tell } from '@/ui/kit';
import { space } from '@/ui/theme';

type Draft = { name: string; note: string; exercises: LiveExercise[] };

export default function WorkoutLog() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const units = useUnits();
  // There's no GET for one workout. Train lists the last 30, so the one tapped is in that same, usually cached, list; the
  // longer one is only asked for if more were logged since and pushed it out.
  const recent = useQuery<Workout[]>('/workouts', { limit: 30 });
  const [older, setOlder] = useState(false); // stays, so a refetch of the 30 doesn't flash "not found"
  if (!older && recent.data !== null && !recent.loading && !recent.data.some((x) => x.id === id)) setOlder(true);
  const long = useQuery<Workout[]>(older ? '/workouts' : null, { limit: 200 });
  const list = older ? long : recent;
  const catalog = useQuery<Exercise[]>('/exercises');
  const [draft, setDraft] = useState<Draft | null>(null);

  const repeat = (w: Workout) => attempt(async () => {
    const live = repeatWorkout({ id: Crypto.randomUUID(), now: new Date(), date: today(), units }, w, catalog.data);
    const ok = await startActive(live, (current) => confirm('Replace the workout in progress?',
      `${current.name} has ${counts(current).done} ticked sets. Starting this one deletes them.`, 'Replace'));
    if (ok) router.push('/workout');
  });

  const remove = (w: Workout) => attempt(async () => {
    if (!(await confirm('Delete this workout?', `${w.name} on ${niceDay(w.date)} will be deleted.`, 'Delete'))) return;
    await api.offline('DELETE', `/workouts/${w.id}`);
    goBack('/train');
  });

  const save = (w: Workout, d: Draft) => attempt(async () => {
    const problem = tickedProblem(d.exercises, true);
    if (problem) return tell('Check a set', problem);
    const sets = finishedSets(d.exercises, units, true);
    if (!sets.length) return tell('No sets left', 'To remove the whole workout, use Delete instead.');
    const many = tooManySets(sets);
    if (many) return tell('Too many sets', many);
    const body: WorkoutIn = { date: w.date, started_at: w.started_at, finished_at: w.finished_at ?? w.started_at, name: d.name.trim().slice(0, 120) || w.name,
      program_id: w.program_id ?? null, day_index: w.day_index ?? null, note: d.note.trim(), sets };
    const reached = await api.offline('PUT', `/workouts/${w.id}`, body);
    setDraft(null);
    if (!reached) tell('Saved on this phone', 'The change will reach your server when you have signal.');
  });

  return (
    <Screen query={list}>
      <Loaded query={list}>
        {(all) => {
          const w = all.find((x) => x.id === id);
          if (!w) return <Notice>Workout not found.</Notice>;
          if (draft) return <Editing w={w} draft={draft} setDraft={setDraft} onSave={() => save(w, draft)} />;
          const minutes = w.finished_at ? Math.round((Date.parse(w.finished_at) - Date.parse(w.started_at)) / 60000) : null;
          return (
            <>
              <Stack.Screen options={{ title: w.name }} />
              <Card>
                <Text size="title">{w.name}</Text>
                <Text tone="dim">
                  {[niceDay(w.date), minutes ? `${minutes} min` : '', w.volume_kg ? `${showVolume(w.volume_kg, units)} lifted` : ''].filter(Boolean).join(' · ')}
                </Text>
                {w.note ? <Text>{w.note}</Text> : null}
              </Card>
              {groupSets(w.sets).map((g) => {
                const info = catalogInfo(g.exerciseId, catalog.data);
                let work = 0;
                return (
                  <Card key={g.exerciseId}>
                    <ListRow title={info.name} label={`${info.name}, open exercise`} onPress={() => router.push(`/exercise/${g.exerciseId}`)} />
                    {g.sets.map((s, i) => {
                      if (s.kind === 'work') work++;
                      return (
                        <Row key={i}>
                          <Text tone="dim" style={{ width: 72 }}>{s.kind === 'warmup' ? 'Warm-up' : `Set ${work}`}</Text>
                          <Text>{describeSet(s, info.tracking, units)}{s.rir != null ? `, ${s.rir} RIR` : ''}</Text>
                        </Row>
                      );
                    })}
                  </Card>
                );
              })}
              <Button title="Do again" label={`Do ${w.name} again`} onPress={() => repeat(w)} />
              <Row>
                <View style={{ flex: 1 }}>
                  <Button title="Edit" kind="secondary" onPress={() => setDraft({ name: w.name, note: w.note, exercises: fromSets(w.sets, catalog.data, units, true) })} />
                </View>
                <View style={{ flex: 1 }}><Button title="Delete" kind="danger" onPress={() => remove(w)} /></View>
              </Row>
            </>
          );
        }}
      </Loaded>
    </Screen>
  );
}

function Editing({ w, draft, setDraft, onSave }: { w: Workout; draft: Draft; setDraft: (f: (d: Draft | null) => Draft | null) => void; onSave: () => Promise<unknown> }) {
  const units = useUnits();
  // The set reducer works on a whole workout; borrow it for the exercise list.
  const edit = (a: Action) => setDraft((d) => d && {
    ...d, exercises: reducer({ id: w.id, name: d.name, programId: null, dayIndex: null, date: w.date, startedAt: w.started_at, units, note: d.note, exercises: d.exercises, rest: null }, a).exercises,
  });
  return (
    <>
      <Stack.Screen options={{ title: 'Edit workout' }} />
      <Card>
        <Field label="Name" value={draft.name} onChangeText={(t) => setDraft((d) => d && { ...d, name: t })} maxLength={120} />
        <Field label="Notes" value={draft.note} onChangeText={(t) => setDraft((d) => d && { ...d, note: t })} multiline />
      </Card>
      <SetsEditor exercises={draft.exercises} units={units} dispatch={edit} />
      <Row gap={space.s}>
        <View style={{ flex: 1 }}><Button title="Cancel" kind="secondary" onPress={() => setDraft(() => null)} /></View>
        <View style={{ flex: 1 }}><Button title="Save" label="Save workout changes" onPress={onSave} /></View>
      </Row>
    </>
  );
}
