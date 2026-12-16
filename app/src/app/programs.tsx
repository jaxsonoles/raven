import { useRouter, type Href } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { api, useQuery } from '@/api/client';
import type { Exercise, Profile, Program } from '@/api/types';
import { catalogInfo } from '@/lib/active-workout';
import { articleHref } from '@/lib/citations';
import { clock } from '@/lib/dates';
import { useSession } from '@/lib/session';
import { words } from '@/ui/exercise-picker';
import { Button, Card, Loaded, Notice, Row, Screen, Text, attempt, tell } from '@/ui/kit';
import { space } from '@/ui/theme';

const GOALS: Record<string, string> = {
  lose_fat: 'losing fat', build_muscle: 'building muscle', recomp: 'losing fat while building muscle', strength: 'strength', endurance: 'endurance', health: 'general health',
};
const KIT: Record<string, string> = { gym: 'a full gym', dumbbells: 'dumbbells', bodyweight: 'no equipment' };

/** The parts of the user's settings this program matches. The server already sorted the list by fit. */
function fitReasons(p: Program, me: Profile | null): string[] {
  if (!me) return [];
  const out: string[] = [];
  if (p.days_per_week === me.days_per_week) out.push(`${p.days_per_week} days a week, as you planned`);
  if (p.goals.includes(me.goal)) out.push(`Built for ${GOALS[me.goal] ?? words(me.goal)}`);
  if (p.level === me.experience) out.push(`Made for ${p.level} lifters`);
  if (p.equipment === me.equipment) out.push(`Uses ${KIT[p.equipment] ?? p.equipment}, like you have`);
  if (p.minutes <= me.session_minutes) out.push(`Fits in your ${me.session_minutes} minutes`);
  return out;
}

export default function Programs() {
  const router = useRouter();
  const list = useQuery<{ active: string | null; programs: Program[] }>('/programs');
  return (
    <Screen query={list}>
      <Loaded query={list}>
        {({ active, programs }) => {
          const mine = programs.filter((p) => p.custom);
          const built = programs.filter((p) => !p.custom);
          return (
            <>
              <Text size="heading">Your own</Text>
              {mine.map((p) => <ProgramCard key={p.id} p={p} active={p.id === active} best={false} />)}
              <Card>
                <Text tone="dim">Already follow a program? Paste it, say it or build it day by day. Raven still suggests a weight for every set.</Text>
                <Button title={mine.length ? 'Add another program' : 'Add my own program'} kind={mine.length ? 'secondary' : 'primary'} onPress={() => router.push('/program-edit')} />
              </Card>
              <Text size="heading" style={{ marginTop: space.m }}>Raven's programs</Text>
              <Text size="small" tone="dim">Best fit for your goal, schedule and equipment first.</Text>
              {built.length
                ? built.map((p, i) => <ProgramCard key={p.id} p={p} active={p.id === active} best={i === 0 && !active} />)
                : <Notice>No programs on your server yet.</Notice>}
            </>
          );
        }}
      </Loaded>
    </Screen>
  );
}

function ProgramCard({ p, active, best }: { p: Program; active: boolean; best: boolean }) {
  const router = useRouter();
  const { profile } = useSession();
  const catalog = useQuery<Exercise[]>('/exercises');
  const [open, setOpen] = useState(false);
  const why = p.custom ? [] : fitReasons(p, profile);

  const use = () => attempt(async () => {
    await api.post(`/programs/${p.id}/activate`);
    tell('Program set', `Your next session on the Train tab now comes from ${p.name}.`);
  });

  return (
    <Card>
      {active ? <Text size="small" tone="accent" bold>Your program</Text> : best ? <Text size="small" tone="dim" bold>Best fit</Text> : null}
      <Text size="heading">{p.name}</Text>
      <Text size="small" tone="dim">{[`${p.days_per_week} days a week`, `about ${p.minutes} min`, p.schedule, p.custom ? '' : words(p.level)].filter(Boolean).join(' · ')}</Text>
      {p.custom ? <Text>{p.days.map((d) => d.name).join(' · ')}</Text> : <Text>{p.summary}</Text>}
      {why.length ? <View style={{ gap: 2 }}>{why.map((r) => <Text key={r} size="small">✓ {r}</Text>)}</View> : null}
      {open ? (
        <View style={{ gap: space.m }}>
          {p.days.map((d) => (
            <View key={d.name} style={{ gap: 2 }}>
              <Text bold>{d.name}</Text>
              {d.exercises.map((x) => {
                const info = catalogInfo(x.exercise_id, catalog.data);
                const timed = info.tracking === 'time';
                const one = (n: number) => (timed ? clock(n) : String(n));
                const range = x.rep_min === x.rep_max ? one(x.rep_min) : `${one(x.rep_min)}-${one(x.rep_max)}`;
                return (
                  <Text key={x.exercise_id} size="small">
                    {info.name} <Text size="small" tone="dim">{x.sets} × {range}{x.rir != null ? `, ${x.rir} RIR` : ''}</Text>
                  </Text>
                );
              })}
            </View>
          ))}
          <View style={{ gap: 2 }}><Text bold>How it progresses</Text><Text size="small">{p.progression}</Text></View>
          {p.deload ? <View style={{ gap: 2 }}><Text bold>Deloads</Text><Text size="small">{p.deload}</Text></View> : null}
          {p.doc ? <Button title="Read why it works" kind="plain" onPress={() => router.push(articleHref(p.doc) as Href)} label={`Read about ${p.name} in the library`} /> : null}
        </View>
      ) : null}
      <Row>
        <View style={{ flex: 1 }}>
          {p.custom
            ? <Button title="Edit" kind="secondary" onPress={() => router.push({ pathname: '/program-edit', params: { id: p.id } })} label={`Edit ${p.name}`} />
            : <Button title={open ? 'Hide details' : 'Details'} kind="secondary" onPress={() => setOpen(!open)} label={`${open ? 'Hide' : 'Show'} details for ${p.name}`} />}
        </View>
        <View style={{ flex: 1 }}>
          <Button title={active ? 'In use' : 'Use this'} disabled={active} onPress={use} label={active ? `${p.name} is your program` : `Use ${p.name}`} />
        </View>
      </Row>
    </Card>
  );
}
