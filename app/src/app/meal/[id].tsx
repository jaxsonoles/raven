import * as Crypto from 'expo-crypto';
import { Image } from 'expo-image';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { api, photoSource, useQuery } from '@/api/client';
import type { Meal, MealIn } from '@/api/types';
import { niceDay, today } from '@/lib/dates';
import { goBack } from '@/lib/nav';
import { SLOTS, checkMeal, macroLine, repeatMeal, toMealIn, totals } from '@/lib/food';
import { Button, Card, Choice, Field, Loaded, Screen, Text, attempt, confirm, tell } from '@/ui/kit';
import { DayStepper, MealEditor } from '@/ui/meal-editor';

const SOURCE: Record<MealIn['source'], string> = {
  photo: 'From a photo', text: 'From a description', menu: 'From a menu', manual: 'Entered by hand', repeat: 'Logged again', coach: 'Logged by the coach',
};

/** There is no GET for one meal, so the caller passes its date and the meal is found in that day's list. */
export default function MealScreen() {
  const { id, date: param } = useLocalSearchParams<{ id: string; date?: string }>();
  const date = param && /^\d{4}-\d{2}-\d{2}$/.test(param) ? param : today();
  const meals = useQuery<Meal[]>('/meals', { start: date, end: date });

  return (
    <Screen query={meals}>
      <Loaded query={meals}>
        {(list) => {
          const meal = list.find((m) => m.id === id);
          if (!meal) {
            return (
              <Card>
                <Text>This meal isn't on {niceDay(date)} anymore. It may have been moved or deleted.</Text>
                <Button title="Go back" kind="secondary" onPress={() => goBack('/food')} />
              </Card>
            );
          }
          return <Editor key={meal.id} meal={meal} />;
        }}
      </Loaded>
    </Screen>
  );
}

function Editor({ meal }: { meal: Meal }) {
  const [edit, setEdit] = useState<MealIn | null>(null);
  const m = edit ?? toMealIn(meal);
  const change = (p: Partial<MealIn>) => setEdit({ ...m, ...p });
  const t = totals(m.items);
  const done = (reached: boolean) => {
    if (!reached) tell('Saved on this phone', 'It will reach your server when you have signal.');
    goBack('/food');
  };

  const save = async () => {
    const { errors, warnings } = checkMeal(m.title, m.items);
    if (errors.length) return tell('Almost there', errors.join('\n'));
    if (warnings.length && !(await confirm('Check these numbers', warnings.join('\n'), 'Save anyway'))) return;
    const reached = await attempt(() => api.offline('PUT', `/meals/${meal.id}`, { ...m, title: m.title.trim() }));
    if (reached !== undefined) done(reached);
  };

  const remove = async () => {
    if (!(await confirm('Delete this meal?', `${meal.title} will be removed from ${niceDay(meal.date)}.`, 'Delete'))) return;
    const reached = await attempt(() => api.offline('DELETE', `/meals/${meal.id}`));
    if (reached !== undefined) done(reached);
  };

  const again = () => attempt(async () => {
    const reached = await api.offline('PUT', `/meals/${Crypto.randomUUID()}`, repeatMeal(meal, today()));
    tell(`Logged ${meal.title} for today`, reached ? '' : 'Saved on this phone. It will reach your server when you have signal.');
  });

  return (
    <>
      <Stack.Screen options={{ title: meal.title }} />
      {meal.photo ? <Image source={photoSource(meal.photo)} style={{ width: '100%', aspectRatio: 4 / 3, borderRadius: 12 }} contentFit="cover" accessibilityLabel={`Photo of ${meal.title}`} /> : null}
      <Card>
        <Text size="title">{Math.round(t.kcal)} kcal</Text>
        <Text tone="dim">{macroLine(t)}</Text>
        <Text size="small" tone="dim">{SOURCE[meal.source]}{meal.source === 'photo' || meal.source === 'text' ? ', so the numbers are an estimate.' : '.'}</Text>
        {meal.note ? <Text size="small" tone="dim">{meal.note}</Text> : null}
      </Card>
      <Card>
        <Field label="Name" value={m.title} onChangeText={(title) => change({ title })} />
        <Choice label="Meal" options={SLOTS} value={m.slot} onChange={(slot) => change({ slot })} />
        <DayStepper date={m.date} onChange={(d) => change({ date: d })} />
      </Card>
      <Card title="Foods">
        <MealEditor items={m.items} onChange={(items) => change({ items })} />
      </Card>
      {edit ? <Button title="Save changes" onPress={save} /> : null}
      {edit ? <Button title="Undo changes" kind="plain" onPress={() => setEdit(null)} /> : null}
      <Button title="Log again today" kind="secondary" onPress={again} />
      <Button title="Delete meal" kind="danger" onPress={remove} />
    </>
  );
}
