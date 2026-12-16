import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { useCallback, useState, type ReactNode } from 'react';
import { AppState, Pressable, View } from 'react-native';

import { api, flushQueue, usePending, useQuery } from '@/api/client';
import type { Macros, PlannedWorkout, Progress, Review, StackItem, Today } from '@/api/types';
import { counts, loadActive, type ActiveWorkout } from '@/lib/active-workout';
import { daysBetween, leftText, recommendationRoute, reviewDue } from '@/lib/day-summary';
import { addDays, niceDay, today } from '@/lib/dates';
import { useUnits } from '@/lib/session';
import { shortDose } from '@/lib/supplement-info';
import { parseNumber, showLoad, showWater, showWeight, toKg, waterStep, waterStepLabel, weightUnit, type Units } from '@/lib/units';
import { attempt, Button, Card, Check, Divided, Field, ListRow, Loaded, Meter, Notice, Row, Screen, Text } from '@/ui/kit';
import { useStartWorkout } from '@/ui/start-workout';
import { space, useColors } from '@/ui/theme';

const SLOTS = ['breakfast', 'lunch', 'dinner', 'snack'] as const;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const longDate = (day: string) => {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
};

/** What the user just changed, shown until the server's copy catches up. Cleared when the day changes. */
type Local = { day: string; taken: Record<string, boolean>; complete?: boolean; water?: number; sleep?: number; weightKg?: number };
type Editing = 'weight' | 'sleep' | 'water' | null;

export default function TodayScreen() {
  const router = useRouter();
  const units = useUnits();
  const pending = usePending();
  // null follows the calendar, so a screen left open overnight moves on to the new day.
  const [picked, setPicked] = useState<string | null>(null);
  // The hour shapes the advice ("40 g protein to go" after 11). Read it again whenever the screen comes back.
  const [hour, setHour] = useState(() => new Date().getHours());
  useFocusEffect(useCallback(() => {
    const check = () => setHour(new Date().getHours());
    check();
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') check(); });
    return () => sub.remove();
  }, []));
  const now = today();
  const day = picked !== null && picked < now ? picked : now;
  const isToday = day === now;
  const setDay = (d: string) => setPicked(d >= today() ? null : d);
  // The hour is left out of the cache key, so a saved copy of the day still opens with no signal later on.
  const query = useQuery<Today>('/today', { date: day, hour: isToday ? hour : 23 }, ['date']);
  const [localState, setLocal] = useState<Local>({ day, taken: {} });
  const local: Local = localState.day === day ? localState : { day, taken: {} };
  const patch = (f: (l: Local) => Partial<Local>) => setLocal((s) => { const base = s.day === day ? s : { day, taken: {} }; return { ...base, ...f(base) }; });
  const [editing, setEditing] = useState<Editing>(null);
  const toggle = (e: Editing) => setEditing((now) => (now === e ? null : e));

  const review = useQuery<Review | null>(isToday ? '/reviews/latest' : null);
  const reviewFresh = review.data != null && daysBetween(review.data.date, day) < 7;
  const progress = useQuery<Progress>(isToday && !review.loading && !reviewFresh ? '/progress' : null, { date: day, days: 14 });
  const showReview = isToday && progress.data != null
    && reviewDue(review.data?.date ?? null, [...progress.data.weights.map((w) => w.date), ...progress.data.intake.map((i) => i.date)], day);

  const go = (href: string) => router.push(href as Href);
  const logFood = isToday ? '/log-food' : `/log-food?date=${day}`;

  return (
    <Screen query={query} title={isToday ? 'Today' : niceDay(day)} subtitle={longDate(day)} right={(
      <Row gap={space.s}>
        <Round icon="chevron-back" label="Previous day" onPress={() => setDay(addDays(day, -1))} />
        <Round icon="chevron-forward" label="Next day" disabled={isToday} onPress={() => setDay(addDays(day, 1))} />
        <Round icon="settings-outline" label="Settings" onPress={() => go('/settings')} />
      </Row>
    )}>
      {!isToday ? <Button kind="secondary" title="Back to today" onPress={() => setPicked(null)} /> : null}

      {pending > 0 ? (
        <Notice>
          {pending === 1 ? '1 change is' : `${pending} changes are`} waiting to reach your server. They'll send on their own when it's reachable.
        </Notice>
      ) : null}
      {pending > 0 ? <Button kind="secondary" title="Try sending now" onPress={() => flushQueue()} /> : null}

      <Loaded query={query}>
        {(t) => {
          const complete = local.complete ?? t.complete;
          const rows = t.metrics;
          const metric = (name: string) => rows.find((m) => m.metric === name && m.source === 'manual')?.value ?? rows.find((m) => m.metric === name)?.value;
          const weight = local.weightKg ?? t.weight_kg;
          const sleep = local.sleep ?? metric('sleep_hours');
          const water = local.water ?? metric('water_ml') ?? 0;
          const saveMetric = (name: string, value: number, unit: string) => api.offline('PUT', '/metrics', [{ date: day, source: 'manual', metric: name, value, unit }]);
          const addWater = (delta: number) => {
            const next = Math.max(0, water + delta);
            patch(() => ({ water: next }));
            void attempt(() => saveMetric('water_ml', next, 'ml'));
          };
          // The next-workout card covers these.
          const recs = t.recommendations.filter((r) => !(isToday && r.kind === 'workout'));
          return (
            <>
              <Intake t={t} onPress={() => go('/food')} />

              {isToday ? <NextWorkout /> : null}

              {recs.length ? (
                <Card title="What to do next">
                  <Divided>
                    {recs.map((r, i) => {
                      const to = recommendationRoute(r);
                      return <ListRow key={i} title={r.title} detail={r.detail} onPress={to ? () => go(to === '/log-food' ? logFood : to) : undefined} />;
                    })}
                  </Divided>
                </Card>
              ) : null}

              {showReview ? (
                <Card title="Your weekly review is ready to make" onPress={() => go('/review')}>
                  <Text tone="dim">A look back at the last 7 days, with a few things to try next week.</Text>
                </Card>
              ) : null}

              <Row gap={space.s} style={{ alignItems: 'stretch' }}>
                <Tile label="Weight" value={weight != null ? showLoad(weight, units) : '–'} detail={t.trend_kg != null ? `trend ${showLoad(t.trend_kg, units)}` : weight != null ? weightUnit(units) : 'Tap to log'}
                  on={editing === 'weight'} onPress={() => toggle('weight')} />
                <Tile label="Sleep" value={sleep != null ? `${sleep} h` : '–'} detail={sleep != null ? 'last night' : 'Tap to log'} on={editing === 'sleep'} onPress={() => toggle('sleep')} />
                <Tile label="Water" value={showWater(water, units)} on={editing === 'water'} onPress={() => toggle('water')}
                  footer={<Text size="small" bold onPress={() => addWater(waterStep(units))}>+ {waterStepLabel(units)}</Text>} />
              </Row>
              {editing === 'weight' ? <WeightEditor key={`w${day}`} day={day} units={units} logged={weight} onSaved={(kg) => { patch(() => ({ weightKg: kg })); setEditing(null); }} /> : null}
              {editing === 'sleep' ? <SleepEditor key={`s${day}`} save={(h) => saveMetric('sleep_hours', h, 'h')} onSaved={(h) => { patch(() => ({ sleep: h })); setEditing(null); }} /> : null}
              {editing === 'water' ? (
                <Card>
                  <Row>
                    <Text style={{ flex: 1 }}>Water: {showWater(water, units)}</Text>
                    <Button kind="secondary" small title={`− ${waterStepLabel(units)}`} label={`Remove ${waterStepLabel(units)} of water`} disabled={water <= 0} onPress={() => addWater(-waterStep(units))} />
                    <Button kind="secondary" small title={`+ ${waterStepLabel(units)}`} label={`Add ${waterStepLabel(units)} of water`} onPress={() => addWater(waterStep(units))} />
                  </Row>
                </Card>
              ) : null}

              <Supplements day={day} items={t.supplements} taken={local.taken} onTaken={(id, on) => patch((l) => ({ taken: { ...l.taken, [id]: on } }))} onOpen={() => go('/supplements')} />

              <Card title="Meals">
                {t.meals.length ? (
                  <Divided>
                    {[...t.meals].sort((a, b) => SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot)).map((m) => (
                      <ListRow key={m.id} title={m.title} detail={`${cap(m.slot)} · ${Math.round(m.protein_g)} g protein`} right={`${Math.round(m.kcal)}`}
                        label={`${m.title}, ${Math.round(m.kcal)} kcal. Open`} onPress={() => go(`/meal/${m.id}?date=${m.date}`)} />
                    ))}
                  </Divided>
                ) : <Text tone="dim">Nothing logged yet.</Text>}
                <Button kind="secondary" small title={isToday ? 'Log food' : `Log food for ${niceDay(day)}`} onPress={() => go(logFood)} />
              </Card>

              <Row gap={space.m} style={{ paddingHorizontal: space.xs }}>
                <Check on={!complete} size={28} label="Not everything was logged this day"
                  onPress={() => {
                    patch(() => ({ complete: !complete }));
                    void attempt(() => api.offline('PUT', `/days/${day}/complete`, undefined, { complete: !complete }));
                  }} />
                <View style={{ flex: 1 }}>
                  <Text size="small">Not everything was logged this day</Text>
                  <Text size="small" tone="dim">Raven then leaves it out when estimating your calorie burn.</Text>
                </View>
              </Row>
            </>
          );
        }}
      </Loaded>
    </Screen>
  );
}

function Round({ icon, label, onPress, disabled }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; disabled?: boolean }) {
  const c = useColors();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress} hitSlop={4}
      style={({ pressed }) => ({ width: 40, height: 40, borderRadius: 20, borderWidth: 1, borderColor: c.edge, backgroundColor: c.card, alignItems: 'center', justifyContent: 'center',
        opacity: disabled ? 0.35 : pressed ? 0.6 : 1 })}>
      <Ionicons name={icon} size={19} color={c.text} />
    </Pressable>
  );
}

function Tile({ label, value, detail, footer, on, onPress }: { label: string; value: string; detail?: string; footer?: ReactNode; on: boolean; onPress: () => void }) {
  const c = useColors();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${value}. ${on ? 'Close' : 'Edit'}`} accessibilityState={{ expanded: on }} onPress={onPress}
      style={({ pressed }) => ({ flex: 1, padding: space.m, gap: 2, borderRadius: 16, borderWidth: 1, borderColor: on ? c.text : c.edge, backgroundColor: c.card, opacity: pressed ? 0.7 : 1 })}>
      <Text size="small" tone="dim">{label}</Text>
      <Text bold style={{ fontSize: 19, lineHeight: 24, fontVariant: ['tabular-nums'] }} lines={1}>{value}</Text>
      {detail ? <Text size="small" tone="dim" lines={1}>{detail}</Text> : null}
      {footer}
    </Pressable>
  );
}

function Intake({ t, onPress }: { t: Today; onPress: () => void }) {
  const eaten = (k: keyof Macros) => t.eaten[k] ?? 0;
  const g = t.targets;
  if (!g) {
    return (
      <Card onPress={onPress}>
        <Text size="big">{Math.round(eaten('kcal'))} <Text tone="dim">kcal eaten</Text></Text>
        <Text tone="dim">{Math.round(eaten('protein_g'))} g protein. Log your weight to get calorie and protein targets.</Text>
      </Card>
    );
  }
  const left = Math.round(g.kcal - eaten('kcal'));
  const macros = [['Protein', 'protein_g', g.protein_g], ['Carbs', 'carbs_g', g.carbs_g], ['Fat', 'fat_g', g.fat_g], ['Fiber', 'fiber_g', g.fiber_g]] as const;
  return (
    <Card onPress={onPress}>
      <Row style={{ alignItems: 'baseline' }}>
        <Text size="big" style={{ flex: 1 }}>{Math.abs(left).toLocaleString()} <Text tone="dim">kcal {left >= 0 ? 'left' : 'over'}</Text></Text>
        <Text size="small" tone="dim">of {g.kcal.toLocaleString()}</Text>
      </Row>
      <Meter label="Calories" value={eaten('kcal')} target={g.kcal} unit="kcal" bare />
      <Row gap={space.s} style={{ marginTop: space.xs }}>
        {macros.map(([label, key, target]) => (
          <View key={key} style={{ flex: 1 }} accessible accessibilityLabel={`${label}: ${leftText(eaten(key), target, 'g')}`}>
            <Text bold style={{ fontVariant: ['tabular-nums'] }}>{Math.round(eaten(key))}<Text size="small" tone="dim">/{target}</Text></Text>
            <Text size="small" tone="dim">{label} g</Text>
          </View>
        ))}
      </Row>
    </Card>
  );
}

function NextWorkout() {
  const router = useRouter();
  const units = useUnits();
  const start = useStartWorkout();
  const next = useQuery<PlannedWorkout | null>('/workouts/next', { date: today() });
  const [active, setActive] = useState<ActiveWorkout | null>(null);
  useFocusEffect(useCallback(() => { void loadActive().then(setActive); }, []));

  if (active) {
    const { done, total } = counts(active);
    return (
      <Card>
        <Row>
          <View style={{ flex: 1 }}>
            <Text size="small" tone="dim">In progress</Text>
            <Text size="heading">{active.name}</Text>
            <Text size="small" tone="dim">{done} of {total} sets done</Text>
          </View>
          <Button title="Resume" onPress={() => router.push('/workout')} />
        </Row>
      </Card>
    );
  }
  return (
    <Loaded query={next} empty={(
      <Card title="No program yet">
        <Text tone="dim">Add the program you already follow, or pick one of Raven's.</Text>
        <Row>
          <View style={{ flex: 1 }}><Button title="Add my own" onPress={() => router.push('/program-edit')} /></View>
          <View style={{ flex: 1 }}><Button title="Browse" kind="secondary" onPress={() => router.push('/programs')} /></View>
        </Row>
      </Card>
    )}>
      {(p) => {
        const lead = p.exercises.find((x) => x.suggested_weight_kg);
        const leadName = lead ? start.catalog.data?.find((e) => e.id === lead.exercise_id)?.name : undefined;
        const detail = [`${p.exercises.length} exercise${p.exercises.length === 1 ? '' : 's'}`, leadName && lead ? `${leadName.toLowerCase()} ${showLoad(lead.suggested_weight_kg, units)} ${weightUnit(units)}` : '']
          .filter(Boolean).join(' · ');
        return (
          <Card>
            <Row>
              <View style={{ flex: 1 }}>
                <Text size="small" tone="dim">Next workout · {p.program_name}</Text>
                <Text size="heading">{p.name}</Text>
                <Text size="small" tone="dim">{detail}</Text>
              </View>
              <Button title="Start" onPress={() => start.plan(p)} label={`Start ${p.name}`} />
            </Row>
          </Card>
        );
      }}
    </Loaded>
  );
}

function WeightEditor({ day, units, logged, onSaved }: { day: string; units: Units; logged: number | null; onSaved: (kg: number) => void }) {
  const [text, setText] = useState('');
  const n = parseNumber(text);
  const kg = n === null ? null : toKg(n, units);
  const ok = kg !== null && kg >= 30 && kg <= 350;
  const save = async () => {
    if (!ok) return;
    const sent = await attempt(() => api.offline('PUT', `/weights/${day}`, { kg: Math.round(kg * 100) / 100 }));
    if (sent === undefined) return;
    onSaved(kg);
    setText('');
  };
  return (
    <Card>
      <Row style={{ alignItems: 'flex-end' }}>
        <View style={{ flex: 1 }}>
          <Field label={`Weight (${weightUnit(units)})`} value={text} onChangeText={setText} keyboardType="decimal-pad" autoFocus
            placeholder={logged != null ? showWeight(logged, units).split(' ')[0] : undefined} onSubmitEditing={() => void save()} />
        </View>
        <Button title={logged != null ? 'Update' : 'Save'} onPress={save} disabled={!ok} />
      </Row>
      {text.trim() && !ok ? <Text size="small" tone="dim">Enter a weight in {weightUnit(units)}.</Text> : null}
      <Text size="small" tone="dim">The trend smooths out daily swings from water and food.</Text>
    </Card>
  );
}

function SleepEditor({ save, onSaved }: { save: (h: number) => Promise<boolean>; onSaved: (h: number) => void }) {
  const [text, setText] = useState('');
  const hours = parseNumber(text);
  const ok = hours !== null && hours <= 24;
  const submit = async () => {
    if (!ok) return;
    if ((await attempt(() => save(hours))) === undefined) return;
    onSaved(hours);
    setText('');
  };
  return (
    <Card>
      <Row style={{ alignItems: 'flex-end' }}>
        <View style={{ flex: 1 }}>
          <Field label="Hours slept last night" value={text} onChangeText={setText} keyboardType="decimal-pad" placeholder="e.g. 7.5" autoFocus onSubmitEditing={() => void submit()} />
        </View>
        <Button title="Save" label="Save sleep" onPress={submit} disabled={!ok} />
      </Row>
      {text.trim() && !ok ? <Text size="small" tone="dim">Enter hours, like 7 or 7.5.</Text> : null}
    </Card>
  );
}

function Supplements({ day, items, taken, onTaken, onOpen }: {
  day: string; items: StackItem[]; taken: Record<string, boolean>; onTaken: (id: string, on: boolean) => void; onOpen: () => void;
}) {
  if (!items.length) {
    return (
      <Card title="Supplements" onPress={onOpen}>
        <Text tone="dim">None yet. Tap to add.</Text>
      </Card>
    );
  }
  const done = items.filter((s) => taken[s.supplement_id] ?? s.taken).length;
  return (
    <Card title={`Supplements · ${done} of ${items.length}`}>
      <Divided>
        {items.map((s) => {
          const on = taken[s.supplement_id] ?? s.taken;
          const toggle = () => {
            onTaken(s.supplement_id, !on);
            void attempt(() => api.offline('PUT', `/stack/${s.supplement_id}/taken`, undefined, { date: day, taken: !on }));
          };
          return (
            <ListRow key={s.supplement_id} title={s.name} detail={[shortDose(s.dose), s.auto ? 'every day' : ''].filter(Boolean).join(' · ')}
              right={<Check on={on} size={32} label={`Took ${s.name}`} onPress={toggle} />} />
          );
        })}
      </Divided>
      <Button kind="plain" small title="Manage" label="Manage supplements" onPress={onOpen} />
    </Card>
  );
}
