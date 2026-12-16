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

const RANGES = [{ value: 30, label: '30 days' }, { value: 90, label: '90 days' }, { value: 365, label: '1 year' }] as const;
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
                ) : <Text tone="dim">Log your weight to see a trend here.</Text>}
                {p.weekly_change_kg != null ? (
                  <Text>Trend: {signed(fromKg(p.weekly_change_kg, units))} {unit} per week over the last 3 weeks.</Text>
                ) : null}
                {p.weights.length ? <Text size="small" tone="dim">Dots are daily weigh-ins. The line is the smoothed trend.</Text> : null}
              </Card>

              <Card title="Food">
                {fullDays.length ? (
                  <>
                    <Text>Average {kcal != null ? whole(kcal) : '–'} kcal and {protein != null ? whole(protein) : '–'} g protein over {fullDays.length} logged day{fullDays.length === 1 ? '' : 's'}.</Text>
                    <Text size="small" bold>Calories</Text>
                    <BarChart label="Calories by day" format={(v) => `${whole(v)} kcal`} target={goal?.kcal} bars={fullDays.map((d) => ({ date: d.date, value: d.kcal }))} />
                    <Text size="small" bold>Protein</Text>
                    <BarChart label="Protein by day" format={(v) => `${whole(v)} g`} target={goal?.protein_g} bars={fullDays.map((d) => ({ date: d.date, value: d.protein_g }))} />
                  </>
                ) : <Text tone="dim">No meals logged in this period.</Text>}
              </Card>

              <Card title="Calorie burn">
                {p.tdee != null ? <Text size="big">{whole(p.tdee)} <Text tone="dim">kcal a day</Text></Text> : null}
                <Text tone="dim">{p.tdee != null && !p.tdee_ready ? 'Still learning. This estimate settles after 2 to 4 weeks of logging.' : p.tdee != null ? 'Learned from your weight trend and what you log.' : 'Not enough data yet.'}</Text>
                {p.learning ? <Text size="small" tone="dim">{p.learning}</Text> : null}
              </Card>

              <Card title="Hard sets, last 7 days">
                <Text size="small" tone="dim">10 to 20 hard sets per muscle a week is a common guide for growth. It is a guide, not a rule.</Text>
                {muscles.length ? (
                  <Divided>
                    {muscles.map(([m, n]) => <ListRow key={m} title={humanize(m)} detail={setsGuide(n)} right={`${one(n)} set${n === 1 ? '' : 's'}`} />)}
                  </Divided>
                ) : <Text tone="dim">No hard sets logged in the last 7 days.</Text>}
              </Card>

              <Card title="Best lifts">
                <Text size="small" tone="dim">Estimated 1-rep max from your best set each day.</Text>
                {p.lifts.length ? p.lifts.map((l) => (
                  <Card key={l.exercise_id} title={l.name} style={{ padding: 0 }}>
                    <LineChart label={`${l.name}, estimated 1-rep max`} format={mass} line={l.points.map((x) => ({ date: x.date, value: fromKg(x.e1rm_kg, units) }))} />
                  </Card>
                )) : <Text tone="dim">Log the same lift on two or more days to see it here.</Text>}
              </Card>

              <Card title="Workouts">
                <Text>{p.workouts} workout{p.workouts === 1 ? '' : 's'} finished in the last {days} days.</Text>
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
      <Card title="Weekly review" onPress={() => router.push('/review')}>
        <Text tone="dim">What went well, what to work on and a plan for next week.</Text>
      </Card>
    </Screen>
  );
}
