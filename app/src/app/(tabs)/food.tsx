import * as Crypto from 'expo-crypto';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { api, useQuery } from '@/api/client';
import type { Meal, ShoppingOut, TargetsOut } from '@/api/types';
import { today } from '@/lib/dates';
import { bySlot, macroLine, repeatMeal, slotName, totals } from '@/lib/food';
import { shoppingCardDetail } from '@/lib/shopping';
import { Button, Card, Divided, ListRow, Loaded, Meter, Row, Screen, Text, attempt, tell } from '@/ui/kit';
import { DayStepper } from '@/ui/meal-editor';
import { space } from '@/ui/theme';

export default function FoodTab() {
  const router = useRouter();
  // null follows the calendar, so a tab left open overnight moves on to the new day.
  const [picked, setPicked] = useState<string | null>(null);
  const now = today();
  const date = picked !== null && picked < now ? picked : now;
  const setDate = (d: string) => setPicked(d >= today() ? null : d);
  const meals = useQuery<Meal[]>('/meals', { start: date, end: date });
  const targets = useQuery<TargetsOut>('/targets', { date });
  const recent = useQuery<Meal[]>('/meals/recent');
  const shopping = useQuery<ShoppingOut>('/shopping');

  const again = (m: Meal) => attempt(async () => {
    const reached = await api.offline('PUT', `/meals/${Crypto.randomUUID()}`, repeatMeal(m, today()));
    tell(`Logged ${m.title}`, reached ? '' : 'Saved offline. Will sync when online.');
  });

  const actions = (
    <Row gap={space.s}>
      <View style={{ flex: 1 }}><Button title="Log food" onPress={() => router.push({ pathname: '/log-food', params: { mode: 'text', date } })} /></View>
      <View style={{ flex: 1 }}><Button title="Scan menu" kind="secondary" onPress={() => router.push({ pathname: '/menu', params: { date } })} /></View>
    </Row>
  );

  return (
    <Screen title="Food" onRefresh={() => Promise.all([meals.reload(), targets.reload(), recent.reload(), shopping.reload()])}>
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
              {actions}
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
              )) : <Text tone="dim">No meals logged.</Text>}
            </>
          );
        }}
      </Loaded>

      {meals.data == null ? actions : null}

      <Card>
        <ListRow title="Shopping list" detail={shopping.data ? shoppingCardDetail(shopping.data.list) : undefined}
          label={`Shopping list. ${shopping.data ? shoppingCardDetail(shopping.data.list) : 'Open'}`}
          onPress={() => router.push('/shopping')} />
      </Card>

      <Loaded query={recent}>
        {(list) => list.length ? (
          <Card title="Recent">
            <Divided>
              {list.slice(0, 10).map((m) => (
                <ListRow key={m.id} title={m.title} detail={`${Math.round(m.kcal)} kcal · ${slotName(m.slot)}`}
                  right={<Button title="Again" kind="secondary" small label={`Log ${m.title} again for today`} onPress={() => again(m)} />} />
              ))}
            </Divided>
          </Card>
        ) : null}
      </Loaded>
    </Screen>
  );
}
