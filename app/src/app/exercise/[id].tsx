import { Stack, useLocalSearchParams, useRouter } from 'expo-router';

import { useQuery } from '@/api/client';
import type { Exercise, ExerciseSession } from '@/api/types';
import { catalogInfo, describeSet } from '@/lib/active-workout';
import { niceDay } from '@/lib/dates';
import { useUnits } from '@/lib/session';
import { fromKg, weightUnit } from '@/lib/units';
import { LineChart, type Point } from '@/ui/chart';
import { words } from '@/ui/exercise-picker';
import { Card, Divided, ListRow, Loaded, Notice, Screen, Text } from '@/ui/kit';

/** One point per day, the best of that day, oldest first. */
function e1rmLine(sessions: ExerciseSession[], u: 'us' | 'metric'): Point[] {
  const best = new Map<string, number>();
  for (const s of sessions) if (s.e1rm_kg > 0) best.set(s.date, Math.max(best.get(s.date) ?? 0, fromKg(s.e1rm_kg, u)));
  return [...best].map(([date, value]) => ({ date, value })).sort((a, b) => a.date.localeCompare(b.date));
}

export default function ExerciseDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const units = useUnits();
  const catalog = useQuery<Exercise[]>('/exercises');
  const history = useQuery<ExerciseSession[]>(`/exercises/${id}/history`);
  const ex = catalog.data?.find((e) => e.id === id);
  const info = catalogInfo(id, catalog.data);
  const unit = weightUnit(units);

  return (
    <Screen query={history}>
      <Stack.Screen options={{ title: info.name }} />
      <Card>
        <Text size="title">{info.name}</Text>
        {ex ? <Text tone="dim">{[ex.primary.map(words).join(', '), ex.equipment.map(words).join(', ')].filter(Boolean).join(' · ')}</Text> : null}
        {ex?.custom ? <Text size="small" tone="dim">Custom</Text> : null}
      </Card>
      {ex?.cues.length ? <Card title="Cues">{ex.cues.map((c) => <Text key={c}>• {c}</Text>)}</Card> : null}
      {ex?.mistakes.length ? <Card title="Avoid">{ex.mistakes.map((m) => <Text key={m}>• {m}</Text>)}</Card> : null}
      {ex?.alternatives.length ? (
        <Card title="Alternatives">
          <Divided>
            {ex.alternatives.map((a) => {
              const alt = catalogInfo(a, catalog.data);
              return <ListRow key={a} title={alt.name} label={`Open ${alt.name}`} onPress={() => router.push(`/exercise/${a}`)} />;
            })}
          </Divided>
        </Card>
      ) : null}
      <Loaded query={history} empty={<Notice>Not logged yet.</Notice>}>
        {(sessions) => sessions.length ? (
          <>
            {info.tracking === 'weight_reps' ? (
              <Card title="Estimated 1RM">
                <LineChart line={e1rmLine(sessions, units)} format={(v) => `${Math.round(v)} ${unit}`} label="Estimated one-rep max" />
              </Card>
            ) : null}
            <Card title="History">
              <Divided>
                {sessions.map((s, i) => (
                  <ListRow key={`${s.date}-${i}`} title={niceDay(s.date)} detail={s.sets.map((x) => describeSet(x, info.tracking, units)).join(', ')} />
                ))}
              </Divided>
            </Card>
          </>
        ) : <Notice>Not logged yet.</Notice>}
      </Loaded>
    </Screen>
  );
}
