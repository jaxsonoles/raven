import * as Crypto from 'expo-crypto';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { api, useQuery } from '@/api/client';
import type { Meal, TargetsOut } from '@/api/types';
import { today } from '@/lib/dates';
import { bySlot, macroLine, repeatMeal, slotName, totals } from '@/lib/food';
import { Button, Card, Divided, ListRow, Loaded, Meter, Row, Screen, Text, attempt, tell } from '@/ui/kit';
import { DayStepper } from '@/ui/meal-editor';
import { space } from '@/ui/theme';

export default function FoodTab() {
  const router = useRouter();
  const [date, setDate] = useState(today());
  const meals = useQuery<Meal[]>('/meals', { start: date, end: date });
  const targets = useQuery<TargetsOut>('/targets', { date });
  const recent = useQuery<Meal[]>('/meals/recent');

  const log = (mode: 'photo' | 'library' | 'text') => router.push({ pathname: '/log-food', params: { mode, date } });

  const again = (m: Meal) => attempt(async () => {
    const reached = await api.offline('PUT', `/meals/${Crypto.randomUUID()}`, repeatMeal(m, today()));
    tell(`Logged ${m.title} for today`, reached ? '' : 'Saved on this phone. It will reach your server when you have signal.');
  });

  return (
    <Screen title="Food" onRefresh={() => Promise.all([meals.reload(), targets.reload(), recent.reload()])}>
      <DayStepper date={date} onChange={setDate} />

      <Loaded query={meals}>
        {(list) => {
          const t = totals(list);
          const goal = targets.data?.targets;
          return (
            <>
              <Card>
                {goal ? (
                  <>
                    <Meter label="Calories" value={t.kcal} target={goal.kcal} unit="kcal" />
                    <Meter label="Protein" value={t.protein_g} target={goal.protein_g} unit="g" />
                  </>
                ) : null}
                <Text tone="dim">{macroLine(t)}</Text>
              </Card>
              {list.length ? bySlot(list).map((g) => (
                <Card key={g.slot}>
                  <Row><Text size="heading" style={{ flex: 1 }}>{slotName(g.slot)}</Text><Text tone="dim">{Math.round(g.totals.kcal)} kcal</Text></Row>
                  <Divided>
                    {g.meals.map((m) => (
                      <ListRow key={m.id} title={m.title} detail={`${Math.round(m.protein_g)} g protein`} right={`${Math.round(m.kcal)} kcal`}
                        label={`${m.title}, ${Math.round(m.kcal)} kcal. Open`}
                        onPress={() => router.push({ pathname: '/meal/[id]', params: { id: m.id, date: m.date } })} />
                    ))}
                  </Divided>
                </Card>
              )) : <Text tone="dim">Nothing logged for this day yet.</Text>}
            </>
          );
        }}
      </Loaded>

      <View style={{ gap: space.s }}>
        <Row>
          <View style={{ flex: 1 }}><Button title="Take a photo" onPress={() => log('photo')} /></View>
          <View style={{ flex: 1 }}><Button title="Choose a photo" onPress={() => log('library')} /></View>
        </Row>
        <Row>
          <View style={{ flex: 1 }}><Button title="Describe it" kind="secondary" onPress={() => log('text')} /></View>
          <View style={{ flex: 1 }}><Button title="Read a menu" kind="secondary" onPress={() => router.push({ pathname: '/menu', params: { date } })} /></View>
        </Row>
      </View>

      <Loaded query={recent}>
        {(list) => list.length ? (
          <Card title="Recent meals">
            <Divided>
              {list.slice(0, 10).map((m) => (
                <ListRow key={m.id} title={m.title} detail={`${Math.round(m.kcal)} kcal · ${slotName(m.slot)}`}
                  right={<Button title="Log again" kind="secondary" label={`Log ${m.title} again for today`} onPress={() => again(m)} />} />
              ))}
            </Divided>
          </Card>
        ) : null}
      </Loaded>
    </Screen>
  );
}
