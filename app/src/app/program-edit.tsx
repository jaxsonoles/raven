/** Write, paste or say the program you already follow. Raven plans each session from it the same way as one of its own. */
import * as Crypto from 'expo-crypto';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { Modal, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api, useQuery } from '@/api/client';
import type { Exercise, Program, ProgramDraft } from '@/api/types';
import { catalogInfo } from '@/lib/active-workout';
import { clock } from '@/lib/dates';
import { goBack } from '@/lib/nav';
import { toProgram, type Day, type Ex } from '@/lib/program-form';
import { ExercisePicker } from '@/ui/exercise-picker';
import { Button, Card, Field, Notice, Row, Screen, Spacer, Text, attempt, confirm, tell } from '@/ui/kit';
import { space, useColors } from '@/ui/theme';

type Source = Pick<Program, 'name' | 'days'> | ProgramDraft;

const MAX_DAYS = 7;
const MAX_EXERCISES = 15;
const newKey = () => Crypto.randomUUID();
const repsText = (min: number, max: number) => (min === max ? String(min) : `${min}-${max}`);
const blankDay = (n: number): Day => ({ key: newKey(), name: `Day ${n}`, exercises: [] });

function toDays(p: Source): Day[] {
  return p.days.map((d) => ({
    key: newKey(), name: d.name,
    exercises: d.exercises.map((e) => ({ key: newKey(), exercise_id: e.exercise_id, sets: String(e.sets), reps: repsText(e.rep_min, e.rep_max), rest: clock(e.rest_sec ?? 120) })),
  }));
}

export default function ProgramEdit() {
  const c = useColors();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const list = useQuery<{ active: string | null; programs: Program[] }>(id ? '/programs' : null);
  const catalog = useQuery<Exercise[]>('/exercises');
  const [pid] = useState(() => id ?? `custom-${Crypto.randomUUID()}`);
  const [name, setName] = useState('');
  const [days, setDays] = useState<Day[]>([]);
  const [loaded, setLoaded] = useState(!id);
  const [text, setText] = useState('');
  const [reading, setReading] = useState(false);
  const [unmatched, setUnmatched] = useState<string[]>([]);
  const [picking, setPicking] = useState<string | null>(null); // the day getting an exercise

  useEffect(() => {
    const p = list.data?.programs.find((x) => x.id === id);
    if (!loaded && p) {
      setName(p.name);
      setDays(toDays(p));
      setLoaded(true);
    }
  }, [list.data, id, loaded]);

  const nameOf = (eid: string) => catalogInfo(eid, catalog.data).name;
  const editDay = (key: string, f: (d: Day) => Day) => setDays((all) => all.map((d) => (d.key === key ? f(d) : d)));
  const editEx = (day: string, key: string, patch: Partial<Ex>) => editDay(day, (d) => ({ ...d, exercises: d.exercises.map((e) => (e.key === key ? { ...e, ...patch } : e)) }));

  const read = () => attempt(async () => {
    setReading(true);
    try {
      const d = await api.slowPost<ProgramDraft>('/programs/parse', { text });
      if (!d.days.length) {
        tell('No days found', d.unmatched.length ? `Raven didn't recognise ${d.unmatched.join(', ')}. Try the usual names, like "bench press".` : 'Try something like "Push: bench 4x5, incline db 3x8-10. Pull: rows 4x8".');
        return;
      }
      if (days.some((x) => x.exercises.length) && !(await confirm('Replace what you have?', 'The days below will be replaced with what Raven read.', 'Replace'))) return;
      setName((n) => n.trim() || d.name);
      setDays(toDays(d));
      setUnmatched(d.unmatched);
    } finally {
      setReading(false);
    }
  });

  const save = () => attempt(async () => {
    const r = toProgram(name, days, nameOf);
    if ('problem' in r) return tell('Check your program', r.problem);
    await api.put(`/programs/${pid}`, r.body);
    if (!id) await api.post(`/programs/${pid}/activate`);
    tell(id ? 'Program saved' : 'Program saved and in use', id ? '' : 'Your next session on the Train tab now comes from it.');
    goBack('/programs');
  });

  const remove = () => attempt(async () => {
    if (!(await confirm('Delete this program?', 'Your logged workouts stay. Only the plan is deleted.', 'Delete'))) return;
    await api.del(`/programs/${pid}`);
    goBack('/programs');
  });

  if (!loaded) return <Screen query={list}><Text tone="dim">Opening your program…</Text></Screen>;

  return (
    <>
      <Stack.Screen options={{ title: id ? 'Edit program' : 'Your program' }} />
      <Screen footer={(
        <Row>
          {id ? <Button title="Delete" kind="danger" onPress={remove} label="Delete this program" /> : null}
          <View style={{ flex: 1 }}><Button title={id ? 'Save' : 'Save and use it'} onPress={save} /></View>
        </Row>
      )}>
        <Card title="Paste, type or say it">
          <Field value={text} onChangeText={setText} multiline maxLength={5000} accessibilityLabel="Your program as text"
            placeholder={'Push A: bench 4x5, incline db 3x8-10, ohp 3x6-8\nPull A: deadlift 3x5, rows 4x8, pulldowns 3x10'}
            hint="Any format works. Tap the microphone on the keyboard to say it." />
          <Button title={reading ? 'Reading your program…' : 'Read it'} kind="secondary" onPress={read} busy={reading} disabled={!text.trim()} />
          {reading ? <Text size="small" tone="dim">This can take up to a minute.</Text> : null}
          {unmatched.length ? <Notice>Not recognised, so left out: {unmatched.join(', ')}. Add them below, or create them under Exercises first.</Notice> : null}
        </Card>

        <Field label="Program name" value={name} onChangeText={setName} placeholder="My Split" maxLength={80} />

        {days.map((d, n) => (
          <Card key={d.key}>
            <Row style={{ alignItems: 'flex-end' }}>
              <View style={{ flex: 1 }}><Field label={`Day ${n + 1}`} value={d.name} onChangeText={(t) => editDay(d.key, (x) => ({ ...x, name: t }))} maxLength={60} /></View>
              <Button title="Remove" kind="plain" small onPress={() => setDays((all) => all.filter((x) => x.key !== d.key))} label={`Remove ${d.name || `day ${n + 1}`}`} />
            </Row>
            {d.exercises.map((e) => {
              const ex = nameOf(e.exercise_id);
              return (
                <View key={e.key} style={{ gap: space.xs, paddingTop: space.s, borderTopWidth: 1, borderColor: c.line }}>
                  <Row>
                    <Text bold style={{ flex: 1 }}>{ex}</Text>
                    <Button title="Remove" kind="plain" small label={`Remove ${ex}`} onPress={() => editDay(d.key, (x) => ({ ...x, exercises: x.exercises.filter((y) => y.key !== e.key) }))} />
                  </Row>
                  <Row gap={space.s}>
                    <View style={{ flex: 1 }}><Field label="Sets" value={e.sets} onChangeText={(t) => editEx(d.key, e.key, { sets: t })} keyboardType="number-pad" accessibilityLabel={`${ex} sets`} style={cell} /></View>
                    <View style={{ flex: 1 }}><Field label="Reps" value={e.reps} onChangeText={(t) => editEx(d.key, e.key, { reps: t })} keyboardType="numbers-and-punctuation" accessibilityLabel={`${ex} reps`} style={cell} /></View>
                    <View style={{ flex: 1 }}><Field label="Rest" value={e.rest} onChangeText={(t) => editEx(d.key, e.key, { rest: t })} keyboardType="numbers-and-punctuation" accessibilityLabel={`${ex} rest`} style={cell} /></View>
                  </Row>
                </View>
              );
            })}
            {d.exercises.length < MAX_EXERCISES ? <Button title="+ Add exercise" kind="secondary" small onPress={() => setPicking(d.key)} label={`Add an exercise to ${d.name}`} /> : null}
          </Card>
        ))}
        {days.length < MAX_DAYS ? <Button title={days.length ? '+ Add a day' : '+ Build it day by day'} kind="secondary" onPress={() => setDays((all) => [...all, blankDay(all.length + 1)])} /> : null}
        <Text size="small" tone="dim">Rest is minutes:seconds. Raven suggests each session's weights from your last workouts: it adds weight once every set reaches the top of the rep range.</Text>
      </Screen>

      <Modal visible={picking !== null} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setPicking(null)}>
        <Sheet title="Add exercise" onClose={() => setPicking(null)}>
          <ExercisePicker onPick={(e) => {
            const day = picking;
            setPicking(null);
            if (day) editDay(day, (x) => ({ ...x, exercises: [...x.exercises, { key: newKey(), exercise_id: e.id, sets: '3', reps: '8-12', rest: '2:00' }] }));
          }} />
        </Sheet>
      </Modal>
    </>
  );
}

const cell = { minHeight: 42, paddingVertical: 8, textAlign: 'center' } as const;

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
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
