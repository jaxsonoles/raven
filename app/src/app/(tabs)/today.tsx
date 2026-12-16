import Ionicons from '@expo/vector-icons/Ionicons';
import { Tabs, useFocusEffect, useRouter, type Href } from 'expo-router';
import { useCallback, useState } from 'react';
import { AppState, Pressable, View } from 'react-native';

import { api, flushQueue, usePending, useQuery } from '@/api/client';
import type { Macros, Progress, Review, StackItem, Today } from '@/api/types';
import { daysBetween, leftText, recommendationRoute, reviewDue } from '@/lib/day-summary';
import { addDays, niceDay, today } from '@/lib/dates';
import { useUnits } from '@/lib/session';
import { parseNumber, showWater, showWeight, toKg, waterStep, waterStepLabel, weightUnit, type Units } from '@/lib/units';
import { attempt, Button, Card, Check, Divided, Field, ListRow, Loaded, Meter, Notice, Row, Screen, Spacer, Text } from '@/ui/kit';
import { space, useColors } from '@/ui/theme';

const SLOTS = ['breakfast', 'lunch', 'dinner', 'snack'] as const;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** What the user just changed, shown until the server's copy catches up. Cleared when the day changes. */
type Local = { day: string; taken: Record<string, boolean>; complete?: boolean; water?: number; sleep?: number; weightKg?: number };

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

  const review = useQuery<Review | null>(isToday ? '/reviews/latest' : null);
  const reviewFresh = review.data != null && daysBetween(review.data.date, day) < 7;
  const progress = useQuery<Progress>(isToday && !review.loading && !reviewFresh ? '/progress' : null, { date: day, days: 14 });
  const showReview = isToday && progress.data != null
    && reviewDue(review.data?.date ?? null, [...progress.data.weights.map((w) => w.date), ...progress.data.intake.map((i) => i.date)], day);

  const go = (href: string) => router.push(href as Href);
  const logFood = isToday ? '/log-food' : `/log-food?date=${day}`;

  return (
    <Screen query={query}>
      <Tabs.Screen options={{ headerRight: () => <SettingsButton onPress={() => go('/settings')} /> }} />

      <Row>
        <Button kind="plain" title="‹ Earlier" label="Previous day" onPress={() => setDay(addDays(day, -1))} />
        <Spacer />
        <Text size="heading">{niceDay(day)}</Text>
        <Spacer />
        <Button kind="plain" title="Later ›" label="Next day" disabled={isToday} onPress={() => setDay(addDays(day, 1))} />
      </Row>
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
          return (
            <>
              <Intake t={t} onLog={() => go(logFood)} />

              {t.recommendations.length ? (
                <Card title="What to do next">
                  <Divided>
                    {t.recommendations.map((r, i) => {
                      const to = recommendationRoute(r);
                      return <ListRow key={i} title={r.title} detail={r.detail} onPress={to ? () => go(to === '/log-food' ? logFood : to) : undefined} />;
                    })}
                  </Divided>
                </Card>
              ) : null}

              {isToday ? (
                <Row wrap>
                  <Button kind="secondary" title="Log food" onPress={() => go('/log-food')} />
                  <Button kind="secondary" title="Read a menu" onPress={() => go('/menu')} />
                  <Button kind="secondary" title="Start workout" onPress={() => go('/train')} />
                  <Button kind="secondary" title="Ask coach" onPress={() => go('/coach')} />
                </Row>
              ) : (
                <Button kind="secondary" title={`Log food for ${niceDay(day)}`} onPress={() => go(logFood)} />
              )}

              {showReview ? (
                <Card title="Your weekly review is ready to make" onPress={() => go('/review')}>
                  <Text tone="dim">A look back at the last 7 days, with a few things to try next week.</Text>
                </Card>
              ) : null}

              <WeightCard key={`w${day}`} day={day} units={units} logged={local.weightKg ?? t.weight_kg} trend={t.trend_kg} onSaved={(kg) => patch(() => ({ weightKg: kg }))} />

              <SleepWaterCard key={`s${day}`} day={day} units={units} sleep={local.sleep ?? metric('sleep_hours')} water={local.water ?? metric('water_ml') ?? 0}
                onSleep={(h) => patch(() => ({ sleep: h }))} onWater={(ml) => patch(() => ({ water: ml }))} />

              <Supplements day={day} items={t.supplements} taken={local.taken} onTaken={(id, on) => patch((l) => ({ taken: { ...l.taken, [id]: on } }))} onOpen={() => go('/supplements')} />

              <Card title={isToday ? 'Meals today' : 'Meals'}>
                {t.meals.length ? (
                  <Divided>
                    {[...t.meals].sort((a, b) => SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot)).map((m) => (
                      <ListRow key={m.id} title={m.title} detail={`${cap(m.slot)} · ${Math.round(m.kcal)} kcal · ${Math.round(m.protein_g)} g protein`}
                        onPress={() => go(`/meal/${m.id}?date=${m.date}`)} />
                    ))}
                  </Divided>
                ) : <Text tone="dim">Nothing logged yet.</Text>}
              </Card>

              <Card>
                <Row gap={space.m}>
                  <Check on={!complete} size={40} label="Not everything was logged this day"
                    onPress={() => {
                      patch(() => ({ complete: !complete }));
                      void attempt(() => api.offline('PUT', `/days/${day}/complete`, undefined, { complete: !complete }));
                    }} />
                  <Text style={{ flex: 1 }}>Not everything was logged this day</Text>
                </Row>
                <Text size="small" tone="dim">Raven leaves this day out when it estimates how much you burn, so a missed meal doesn't throw your calorie target off.</Text>
              </Card>
            </>
          );
        }}
      </Loaded>
    </Screen>
  );
}

function SettingsButton({ onPress }: { onPress: () => void }) {
  const c = useColors();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Settings" onPress={onPress} hitSlop={4}
      style={({ pressed }) => ({ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginRight: space.s, opacity: pressed ? 0.6 : 1 })}>
      <Ionicons name="settings-outline" size={22} color={c.text} />
    </Pressable>
  );
}

function Intake({ t, onLog }: { t: Today; onLog: () => void }) {
  const eaten = (k: keyof Macros) => t.eaten[k] ?? 0;
  const g = t.targets;
  if (!g) {
    return (
      <Card title="Food">
        <Text>{Math.round(eaten('kcal'))} kcal · {Math.round(eaten('protein_g'))} g protein</Text>
        <Text size="small" tone="dim">Log your weight to get calorie and protein targets.</Text>
        {t.meals.length ? null : <Button kind="secondary" title="Log food" onPress={onLog} />}
      </Card>
    );
  }
  const macros = [['Protein', 'protein_g', g.protein_g], ['Carbs', 'carbs_g', g.carbs_g], ['Fat', 'fat_g', g.fat_g], ['Fiber', 'fiber_g', g.fiber_g]] as const;
  return (
    <Card>
      <Text size="big">{leftText(eaten('kcal'), g.kcal, 'kcal')}</Text>
      <Meter label="Calories" value={eaten('kcal')} target={g.kcal} unit="kcal" />
      {macros.map(([label, key, target]) => (
        <Row key={key} style={{ alignItems: 'flex-end' }}>
          <View style={{ flex: 1 }}><Meter label={label} value={eaten(key)} target={target} unit="g" /></View>
          <Text size="small" tone="dim" style={{ width: 84, textAlign: 'right' }}>{leftText(eaten(key), target, 'g')}</Text>
        </Row>
      ))}
    </Card>
  );
}

function WeightCard({ day, units, logged, trend, onSaved }: { day: string; units: Units; logged: number | null; trend: number | null; onSaved: (kg: number) => void }) {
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
    <Card title="Weight">
      <Text tone="dim">
        {logged != null ? `Logged ${showWeight(logged, units)}` : 'Not logged yet'}
        {trend != null ? ` · Trend ${showWeight(trend, units)}` : ''}
      </Text>
      <Row style={{ alignItems: 'flex-end' }}>
        <Row style={{ flex: 1 }}>
          <Field label={`Weight (${weightUnit(units)})`} value={text} onChangeText={setText} keyboardType="decimal-pad" style={{ minWidth: 120 }}
            placeholder={logged != null ? showWeight(logged, units).split(' ')[0] : undefined} onSubmitEditing={() => void save()} />
        </Row>
        <Button title={logged != null ? 'Update' : 'Save'} onPress={save} disabled={!ok} />
      </Row>
      {text.trim() && !ok ? <Text size="small" tone="dim">Enter a weight in {weightUnit(units)}.</Text> : null}
      <Text size="small" tone="dim">The trend smooths out daily swings from water and food.</Text>
    </Card>
  );
}

function SleepWaterCard({ day, units, sleep, water, onSleep, onWater }: {
  day: string; units: Units; sleep: number | undefined; water: number; onSleep: (h: number) => void; onWater: (ml: number) => void;
}) {
  const [text, setText] = useState('');
  const hours = parseNumber(text);
  const ok = hours !== null && hours <= 24;
  const metric = (name: string, value: number, unit: string) => api.offline('PUT', '/metrics', [{ date: day, source: 'manual', metric: name, value, unit }]);
  const saveSleep = async () => {
    if (!ok) return;
    if ((await attempt(() => metric('sleep_hours', hours, 'h'))) === undefined) return;
    onSleep(hours);
    setText('');
  };
  const step = waterStep(units);
  const addWater = (delta: number) => {
    const next = Math.max(0, water + delta);
    onWater(next);
    void attempt(() => metric('water_ml', next, 'ml'));
  };
  const stepLabel = waterStepLabel(units);
  return (
    <Card title="Sleep and water">
      <Text tone="dim">{sleep != null ? `Slept ${sleep} h` : 'Sleep not logged'}</Text>
      <Row style={{ alignItems: 'flex-end' }}>
        <Row style={{ flex: 1 }}>
          <Field label="Hours slept last night" value={text} onChangeText={setText} keyboardType="decimal-pad" placeholder="e.g. 7.5" style={{ minWidth: 120 }} onSubmitEditing={() => void saveSleep()} />
        </Row>
        <Button title="Save" label="Save sleep" onPress={saveSleep} disabled={!ok} />
      </Row>
      {text.trim() && !ok ? <Text size="small" tone="dim">Enter hours, like 7 or 7.5.</Text> : null}
      <Row>
        <Text style={{ flex: 1 }}>Water: {showWater(water, units)}</Text>
        <Button kind="secondary" title={`− ${stepLabel}`} label={`Remove ${stepLabel} of water`} disabled={water <= 0} onPress={() => addWater(-step)} />
        <Button kind="secondary" title={`+ ${stepLabel}`} label={`Add ${stepLabel} of water`} onPress={() => addWater(step)} />
      </Row>
    </Card>
  );
}

function Supplements({ day, items, taken, onTaken, onOpen }: {
  day: string; items: StackItem[]; taken: Record<string, boolean>; onTaken: (id: string, on: boolean) => void; onOpen: () => void;
}) {
  if (!items.length) {
    return (
      <Card title="Supplements" onPress={onOpen}>
        <Text tone="dim">Nothing in your stack. Tap to see what's worth taking.</Text>
      </Card>
    );
  }
  return (
    <Card title="Supplements">
      <Divided>
        {items.map((s) => {
          const on = taken[s.supplement_id] ?? s.taken;
          const toggle = () => {
            onTaken(s.supplement_id, !on);
            void attempt(() => api.offline('PUT', `/stack/${s.supplement_id}/taken`, undefined, { date: day, taken: !on }));
          };
          return (
            <ListRow key={s.supplement_id} title={s.name} detail={[s.dose, s.timing].filter(Boolean).join(' · ')}
              right={<Check on={on} size={40} label={`Took ${s.name}`} onPress={toggle} />} />
          );
        })}
      </Divided>
      <Button kind="plain" title="Manage supplements" onPress={onOpen} />
    </Card>
  );
}
