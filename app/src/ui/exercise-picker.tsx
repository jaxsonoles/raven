/** Find an exercise by name, alias, muscle or equipment, or make a custom one. Also the set inputs the training screens share. */
import * as Crypto from 'expo-crypto';
import { useMemo, useState } from 'react';
import { View } from 'react-native';

import { api, useQuery } from '@/api/client';
import type { Exercise, Tracking, Workout } from '@/api/types';
import { findExercises, recentIds, usesReps, usesTime, usesWeight, type Action, type LiveExercise, type LiveSet, type SetField } from '@/lib/active-workout';
import { distanceUnit, weightUnit, type Units } from '@/lib/units';
import { Button, Card, Choice, Divided, Field, ListRow, Loaded, Notice, Row, Text, attempt } from './kit';
import { space } from './theme';

const MUSCLES = ['chest', 'front_delts', 'side_delts', 'rear_delts', 'lats', 'upper_back', 'traps', 'lower_back', 'biceps', 'triceps', 'forearms', 'abs',
  'obliques', 'quads', 'hamstrings', 'glutes', 'calves', 'adductors', 'abductors', 'hip_flexors', 'neck', 'cardio'] as const;
const EQUIPMENT = ['barbell', 'dumbbell', 'machine', 'cable', 'smith', 'kettlebell', 'band', 'bodyweight', 'pullup_bar', 'dip_bars', 'bench', 'ez_bar',
  'trap_bar', 'cardio_machine', 'none'] as const;
const TRACKING: { value: Tracking; label: string }[] = [
  { value: 'weight_reps', label: 'Weight and reps' }, { value: 'bodyweight_reps', label: 'Bodyweight reps' }, { value: 'reps', label: 'Reps only' },
  { value: 'time', label: 'Time' }, { value: 'distance_time', label: 'Distance and time' },
];
export const words = (s: string) => s.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
const options = (list: readonly string[]) => [{ value: 'any', label: 'Any' }, ...list.map((v) => ({ value: v, label: words(v) }))];
const SHOWN = 60;

export function ExercisePicker({ onPick, suggested = [], suggestedTitle = 'Alternatives' }: {
  onPick: (e: Exercise) => void; suggested?: string[]; suggestedTitle?: string;
}) {
  const all = useQuery<Exercise[]>('/exercises');
  const history = useQuery<Workout[]>('/workouts', { limit: 30 });
  const [query, setQuery] = useState('');
  const [muscle, setMuscle] = useState('any');
  const [equipment, setEquipment] = useState('any');
  const [filters, setFilters] = useState(false);
  const [more, setMore] = useState(false);
  const [creating, setCreating] = useState(false);
  const recent = useMemo(() => recentIds(history.data ?? []), [history.data]);

  return (
    <>
      <Field placeholder="Search by name" accessibilityLabel="Search exercises" value={query} onChangeText={(t) => { setQuery(t); setMore(false); }}
        autoCorrect={false} autoCapitalize="none" returnKeyType="search" clearButtonMode="while-editing" />
      <Row wrap>
        <Button kind="secondary" title={filters ? 'Hide filters' : muscle !== 'any' || equipment !== 'any' ? 'Filters (on)' : 'Filters'} onPress={() => setFilters(!filters)} />
        <Button kind="secondary" title="New exercise" onPress={() => setCreating(!creating)} label="Create a custom exercise" />
      </Row>
      {filters ? (
        <Card>
          <Choice label="Main muscle" options={options(MUSCLES)} value={muscle} onChange={setMuscle} />
          <Choice label="Equipment" options={options(EQUIPMENT)} value={equipment} onChange={setEquipment} />
        </Card>
      ) : null}
      {creating ? <CreateExercise initialName={query} onCreated={(e) => { setCreating(false); onPick(e); }} /> : null}
      <Loaded query={all}>
        {(list) => {
          const found = findExercises(list, query, muscle === 'any' ? null : muscle, equipment === 'any' ? null : equipment, recent);
          const picks = !query && muscle === 'any' && equipment === 'any' ? suggested.map((id) => list.find((e) => e.id === id)).filter((e): e is Exercise => !!e) : [];
          const row = (e: Exercise) => (
            <ListRow key={e.id} title={e.name} detail={[e.primary.map(words).join(', '), e.equipment.map(words).join(', ')].filter(Boolean).join(' · ')}
              onPress={() => onPick(e)} label={`Choose ${e.name}`} />
          );
          return (
            <>
              {picks.length ? <Card title={suggestedTitle}><Divided>{picks.map(row)}</Divided></Card> : null}
              {found.length ? (
                <Card>
                  {!query && recent.length ? <Text size="small" tone="dim">Recent first</Text> : null}
                  <Divided>{found.slice(0, more ? found.length : SHOWN).map(row)}</Divided>
                  {found.length > SHOWN && !more ? <Button kind="plain" title={`Show all ${found.length}`} onPress={() => setMore(true)} /> : null}
                </Card>
              ) : (
                <Notice>No exercise matches that. Try another word, clear the filters, or create it with New exercise.</Notice>
              )}
            </>
          );
        }}
      </Loaded>
    </>
  );
}

function CreateExercise({ initialName, onCreated }: { initialName: string; onCreated: (e: Exercise) => void }) {
  const [name, setName] = useState(initialName.trim().slice(0, 80).replace(/^\w/, (c) => c.toUpperCase()));
  const [tracking, setTracking] = useState<Tracking>('weight_reps');
  const [muscle, setMuscle] = useState('any');
  const [equipment, setEquipment] = useState('any');
  const save = () => attempt(async () => {
    const id = `custom-${Crypto.randomUUID()}`;
    const body = { name: name.trim().slice(0, 80), primary: muscle === 'any' ? [] : [muscle], equipment: equipment === 'any' ? [] : [equipment], tracking };
    await api.offline('PUT', `/exercises/${id}`, body);
    onCreated({ id, ...body, aliases: [], secondary: [], pattern: 'isolation', unilateral: false, compound: false, level: 'beginner', cues: [], mistakes: [], alternatives: [], custom: true });
  });
  return (
    <Card title="New exercise">
      <Field label="Name" value={name} onChangeText={setName} maxLength={80} />
      <Choice label="What you log" options={TRACKING} value={tracking} onChange={setTracking} />
      <Choice label="Main muscle" options={options(MUSCLES)} value={muscle} onChange={setMuscle} />
      <Choice label="Equipment" options={options(EQUIPMENT)} value={equipment} onChange={setEquipment} />
      <Button title="Save exercise" onPress={save} disabled={!name.trim()} />
    </Card>
  );
}

/** The inputs for one set, matching how the exercise is tracked. `n` is the set's label for screen readers, e.g. "Set 2". */
/** Column names above a list of SetInputs. Widths match the boxes below. */
export function SetHeadings({ tracking, units, rir, after }: { tracking: Tracking; units: Units; rir?: boolean; after: number }) {
  const col = (t: string, width: number) => <Text size="small" tone="dim" style={{ width, textAlign: 'center' }}>{t}</Text>;
  const w = weightUnit(units);
  return (
    <View aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Row gap={space.xs} style={{ justifyContent: 'flex-end', paddingRight: after + space.xs }}>
        {usesWeight(tracking) ? col(tracking === 'bodyweight_reps' ? `+${w}` : w, 72) : null}
        {usesReps(tracking) ? col('reps', 60) : null}
        {tracking === 'distance_time' ? col(distanceUnit(units), 72) : null}
        {usesTime(tracking) ? col('time', 72) : null}
        {rir ? col('RIR', 52) : null}
      </Row>
    </View>
  );
}

export function SetInputs({ tracking, units, set, onChange, rir, n }: {
  tracking: Tracking; units: Units; set: LiveSet; onChange: (field: SetField, text: string) => void; rir?: boolean; n: string;
}) {
  const box = (field: SetField, placeholder: string, label: string, width = 72, keyboard: 'decimal-pad' | 'number-pad' | 'numbers-and-punctuation' = 'decimal-pad') => (
    <View style={{ width }}>
      <Field value={set[field]} onChangeText={(t) => onChange(field, t)} placeholder={placeholder} accessibilityLabel={`${n} ${label}`}
        keyboardType={keyboard} style={{ textAlign: 'center', paddingHorizontal: space.xs }} maxLength={8} />
    </View>
  );
  const w = weightUnit(units);
  return (
    <Row gap={space.xs}>
      {usesWeight(tracking) ? box('weight', tracking === 'bodyweight_reps' ? `+${w}` : w, tracking === 'bodyweight_reps' ? `added weight, ${w}` : `weight, ${w}`) : null}
      {usesReps(tracking) ? box('reps', 'reps', 'reps', 60, 'number-pad') : null}
      {tracking === 'distance_time' ? box('distance', distanceUnit(units), `distance, ${distanceUnit(units)}`) : null}
      {/* A colon needs the punctuation keyboard on iPhone. */}
      {usesTime(tracking) ? box('time', 'm:ss', 'time, minutes and seconds', 72, 'numbers-and-punctuation') : null}
      {rir ? box('rir', 'RIR', 'reps in reserve', 52) : null}
    </Row>
  );
}

/** Edits sets that were already done: a parsed workout before saving, or a past one. */
export function SetsEditor({ exercises, units, dispatch }: { exercises: LiveExercise[]; units: Units; dispatch: (a: Action) => void }) {
  return (
    <>
      {exercises.map((e) => {
        let work = 0;
        return (
          <Card key={e.key}>
            <Row>
              <Text size="heading" style={{ flex: 1 }}>{e.name}</Text>
              <Button title="Remove" kind="plain" label={`Remove ${e.name}`} onPress={() => dispatch({ type: 'removeExercise', ex: e.key })} />
            </Row>
            {e.sets.map((s, i) => {
              if (!s.warmup) work++;
              const n = s.warmup ? 'Warm-up' : `Set ${work}`;
              return (
                <Row key={s.key} gap={space.xs}>
                  <Button title={s.warmup ? 'W' : String(work)} kind="plain" label={`${n}. Mark as ${s.warmup ? 'a work set' : 'a warm-up'}`} onPress={() => dispatch({ type: 'warmup', ex: e.key, i })} />
                  <View style={{ flex: 1 }} />
                  <SetInputs tracking={e.tracking} units={units} set={s} n={n} rir={e.showRir} onChange={(field, text) => dispatch({ type: 'set', ex: e.key, i, field, text })} />
                  <Button title="✕" kind="plain" label={`Remove ${n} of ${e.name}`} onPress={() => dispatch({ type: 'removeSet', ex: e.key, i })} />
                </Row>
              );
            })}
            <Button title="Add set" kind="plain" label={`Add a set of ${e.name}`} onPress={() => dispatch({ type: 'addSet', ex: e.key })} />
          </Card>
        );
      })}
    </>
  );
}
