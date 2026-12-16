import { useRouter } from 'expo-router';
import { useState } from 'react';

import { useQuery } from '@/api/client';
import type { Progress as ProgressData, TargetsOut } from '@/api/types';
import { niceDay, today } from '@/lib/dates';
import { useUnits } from '@/lib/session';
import { average, groupMetrics, humanize, setsGuide, signed } from '@/lib/trends';
import { fromKg, weightUnit } from '@/lib/units';
import { BarChart, LineChart } from '@/ui/chart';
import { Card, Divided, ListRow, Loaded, Screen, Segmented, Text } from '@/ui/kit';

const RANGES = [{ value: 30, label: '30d' }, { value: 90, label: '90d' }, { value: 365, label: '1y' }] as const;
const one = (n: number) => String(Number(n.toFixed(1)));
const whole = (n: number) => Math.round(n).toLocaleString();

export default function Progress() {
  const router = useRouter();
  const units = useUnits();
  const [days, setDays] = useState<30 | 90 | 365>(90);
  const q = useQuery<ProgressData>('/progress', { date: today(), days });
  const goal = useQuery<TargetsOut>('/targets', { date: today() }).data?.targets;
  const unit = weightUnit(units);
  const mass = (v: number) => `${one(v)} ${unit}`;

  return (
    <Screen query={q} title="Progress">
      <Segmented label="Period" options={RANGES} value={days} onChange={setDays} />
      <Loaded query={q}>
        {(p) => {
          const fullDays = p.intake.filter((d) => d.date !== today()); // today isn't over, so it would drag the line down
          const kcal = average(fullDays.map((d) => d.kcal));
          const protein = average(fullDays.map((d) => d.protein_g));
          const muscles = Object.entries(p.muscle_sets);
          const metrics = groupMetrics(p.metrics);
          return (
            <>
              <Card title="Weight">
                {p.weights.length ? (
                  <LineChart label="Weight trend" format={mass}
                    line={p.weights.map((w) => ({ date: w.date, value: fromKg(w.trend, units) }))}
                    dots={p.weights.map((w) => ({ date: w.date, value: fromKg(w.kg, units) }))} />
                ) : <Text tone="dim">No weigh-ins yet.</Text>}
                {p.weekly_change_kg != null ? (
                  <Text tone="dim">{signed(fromKg(p.weekly_change_kg, units))} {unit}/wk · 3-week trend</Text>
                ) : null}
              </Card>

              <Card title="Food">
                {fullDays.length ? (
                  <>
                    <Text tone="dim">Avg {kcal != null ? whole(kcal) : '–'} kcal · {protein != null ? whole(protein) : '–'} g protein ({fullDays.length}d)</Text>
                    <Text size="small" bold>Calories</Text>
                    <BarChart label="Calories by day" format={(v) => `${whole(v)} kcal`} target={goal?.kcal} bars={fullDays.map((d) => ({ date: d.date, value: d.kcal }))} />
                    <Text size="small" bold>Protein</Text>
                    <BarChart label="Protein by day" format={(v) => `${whole(v)} g`} target={goal?.protein_g} bars={fullDays.map((d) => ({ date: d.date, value: d.protein_g }))} />
                  </>
                ) : <Text tone="dim">No meals in this period.</Text>}
              </Card>

              <Card title="Calorie burn">
                {p.tdee != null ? <Text size="big">{whole(p.tdee)} <Text tone="dim">kcal/day</Text></Text> : null}
                {p.tdee == null ? <Text tone="dim">Not enough data yet.</Text>
                  : p.learning ? <Text size="small" tone="dim">{p.learning}</Text>
                  : !p.tdee_ready ? <Text size="small" tone="dim">Still learning (2–4 weeks).</Text> : null}
              </Card>

              <Card title="Sets · 7 days">
                {muscles.length ? (
                  <Divided>
                    {muscles.map(([m, n]) => <ListRow key={m} title={humanize(m)} detail={setsGuide(n)} right={`${one(n)}`} />)}
                  </Divided>
                ) : <Text tone="dim">No sets in the last 7 days.</Text>}
              </Card>

              <Card title="Estimated 1RM">
                {p.lifts.length ? p.lifts.map((l) => (
                  <Card key={l.exercise_id} title={l.name} style={{ padding: 0 }}>
                    <LineChart label={`${l.name}, estimated 1-rep max`} format={mass} line={l.points.map((x) => ({ date: x.date, value: fromKg(x.e1rm_kg, units) }))} />
                  </Card>
                )) : <Text tone="dim">Log a lift twice to see a trend.</Text>}
              </Card>

              <Card>
                <ListRow title="Workouts" right={`${p.workouts} in ${days}d`} />
              </Card>

              {metrics.length ? (
                <Card title="Other data">
                  {metrics.map((s) => {
                    const name = `${humanize(s.metric)}${s.source && s.source !== 'manual' ? ` (${humanize(s.source)})` : ''}`;
                    const fmt = (v: number) => `${one(v)}${s.unit ? ` ${s.unit}` : ''}`;
                    const last = s.points[s.points.length - 1]!;
                    return s.points.length > 1 ? (
                      <Card key={`${s.metric}|${s.source}`} title={name} style={{ padding: 0 }}><LineChart label={name} format={fmt} line={s.points} /></Card>
                    ) : <ListRow key={`${s.metric}|${s.source}`} title={name} detail={niceDay(last.date)} right={fmt(last.value)} />;
                  })}
                </Card>
              ) : null}
            </>
          );
        }}
      </Loaded>
      <Card onPress={() => router.push('/review')}>
        <ListRow title="Weekly review" right="›" />
      </Card>
    </Screen>
  );
}
