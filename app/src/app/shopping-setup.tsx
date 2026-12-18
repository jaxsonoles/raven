/** Weekly shopping setup: budget, preferred meals, meal counts and preferences. */
import * as Crypto from 'expo-crypto';
import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { api, sendFirst, useQuery } from '@/api/client';
import type { ShoppingList, ShoppingOut } from '@/api/types';
import { today } from '@/lib/dates';
import {
  DEFAULT_PREFS, MAX_HAVE, MAX_MEAL_NAME, MAX_NOTES, MAX_PEOPLE, MAX_PREFERRED, MAX_STORE, MIN_PEOPLE,
  VARIETY_OPTIONS, draftFromPrefs, prefsKey, tidyPreferred, toShoppingPrefs,
  type ShoppingPrefsDraft,
} from '@/lib/shopping';
import { Button, Card, Choice, Divided, Field, ListRow, Row, Screen, Text, attempt, confirm, tell } from '@/ui/kit';
import { Busy } from '@/ui/meal-editor';
import { StepperRow } from '@/ui/stepper';
import { space } from '@/ui/theme';

export default function ShoppingSetup() {
  const router = useRouter();
  const navigation = useNavigation();
  const { from } = useLocalSearchParams<{ from?: string }>();
  const shop = useQuery<ShoppingOut>('/shopping');

  const [draft, setDraft] = useState<ShoppingPrefsDraft>(() => draftFromPrefs(shop.data?.prefs ?? DEFAULT_PREFS));
  const [mealInput, setMealInput] = useState('');
  const [busy, setBusy] = useState(false);

  const prefilledRef = useRef(Boolean(shop.data?.prefs));
  const dirtyRef = useRef(false);
  const submittingRef = useRef(false);
  const attemptRef = useRef<{ key: string; id: string } | null>(null);

  useEffect(() => {
    if (!prefilledRef.current && !dirtyRef.current && shop.data?.prefs) {
      setDraft(draftFromPrefs(shop.data.prefs));
      prefilledRef.current = true;
    }
  }, [shop.data]);

  const update = (patch: Partial<ShoppingPrefsDraft>) => {
    dirtyRef.current = true;
    setDraft((d) => ({ ...d, ...patch }));
  };

  const addMeal = () => {
    const clean = mealInput.trim().replace(/\s+/g, ' ');
    if (!clean) return;
    if (clean.length > MAX_MEAL_NAME) {
      tell('Too long', `Keep each meal under ${MAX_MEAL_NAME} characters.`);
      return;
    }
    const next = tidyPreferred(draft.preferred, clean);
    if (next.length > MAX_PREFERRED) {
      tell('Limit reached', `You can add up to ${MAX_PREFERRED} preferred meals.`);
      return;
    }
    dirtyRef.current = true;
    setDraft((d) => ({ ...d, preferred: next }));
    setMealInput('');
  };

  const removeMeal = (index: number) => {
    dirtyRef.current = true;
    setDraft((d) => ({ ...d, preferred: d.preferred.filter((_, i) => i !== index) }));
  };

  const submit = async () => {
    if (submittingRef.current) return;
    const res = toShoppingPrefs({ ...draft, pendingMeal: mealInput });
    if ('problem' in res) {
      tell('Check your plan', res.problem);
      return;
    }
    if (mealInput.trim()) {
      dirtyRef.current = true;
      setDraft((d) => ({ ...d, preferred: res.prefs.preferred }));
      setMealInput('');
    }

    submittingRef.current = true;
    try {
      if (shop.data?.list) {
        const ok = await confirm('Replace your current list?', 'Making a new week replaces your current shopping list.', 'Replace');
        if (!ok) return;
      }
      const key = prefsKey(res.prefs);
      const id = attemptRef.current?.key === key ? attemptRef.current.id : Crypto.randomUUID();
      attemptRef.current = { key, id };

      setBusy(true);
      const made = await attempt(async () => {
        await sendFirst('/shopping/'); // a price set with no signal counts for this list too
        return api.patientPost<ShoppingList>('/shopping', { id, prefs: res.prefs }, { date: today() });
      });
      if (made) {
        attemptRef.current = null;
        if (!navigation.isFocused()) return; // they closed this while it worked; don't move them off the screen they're on
        if (from === 'list' && router.canGoBack()) router.back();
        else router.replace('/shopping');
      }
    } finally {
      setBusy(false);
      submittingRef.current = false;
    }
  };

  const footer = (
    <View style={{ gap: space.s }}>
      {busy ? <Busy wording="Planning your week… this can take a few minutes." /> : null}
      <Button title={busy ? 'Making your list…' : 'Make my list'} onPress={submit} busy={busy} disabled={busy} />
    </View>
  );

  return (
    <Screen footer={footer}>
      <Card>
        <Field label="Weekly budget ($)" placeholder="100" value={draft.budget}
          onChangeText={(budget) => update({ budget })} keyboardType="decimal-pad" editable={!busy} />
        <StepperRow title="People" value={draft.people} min={MIN_PEOPLE} max={MAX_PEOPLE}
          onChange={(people) => update({ people })} disabled={busy} />
      </Card>

      <Card title="Preferred meals">
        <Text size="small" tone="dim">Meals you want included this week (up to {MAX_PREFERRED}).</Text>
        <Row style={{ alignItems: 'flex-end' }}>
          <View style={{ flex: 1 }}>
            <Field placeholder="e.g. Chicken burrito bowls" value={mealInput}
              onChangeText={(t) => { dirtyRef.current = true; setMealInput(t); }}
              maxLength={MAX_MEAL_NAME} returnKeyType="done" submitBehavior="submit"
              onSubmitEditing={addMeal} editable={!busy && draft.preferred.length < MAX_PREFERRED}
              accessibilityLabel="Add a preferred meal" />
          </View>
          <Button title="Add" kind="secondary" small onPress={addMeal}
            disabled={busy || !mealInput.trim() || draft.preferred.length >= MAX_PREFERRED} label="Add preferred meal" />
        </Row>
        {draft.preferred.length ? (
          <Divided>
            {draft.preferred.map((meal, i) => (
              <ListRow key={`${meal}-${i}`} title={meal}
                right={<Button title="Remove" kind="plain" small disabled={busy} onPress={() => removeMeal(i)} label={`Remove ${meal}`} />} />
            ))}
          </Divided>
        ) : null}
      </Card>

      <Card title="Meals per week">
        <Divided>
          <StepperRow title="Breakfasts" value={draft.breakfasts} min={0} max={7} onChange={(breakfasts) => update({ breakfasts })} disabled={busy} />
          <StepperRow title="Lunches" value={draft.lunches} min={0} max={7} onChange={(lunches) => update({ lunches })} disabled={busy} />
          <StepperRow title="Dinners" value={draft.dinners} min={0} max={7} onChange={(dinners) => update({ dinners })} disabled={busy} />
          <StepperRow title="Snacks" value={draft.snacks} min={0} max={14} onChange={(snacks) => update({ snacks })} disabled={busy} />
        </Divided>
      </Card>

      <Card>
        <Choice label="Variety" options={VARIETY_OPTIONS} value={draft.variety}
          onChange={(variety) => { if (!busy) update({ variety }); }} />
        <Field label="Store (optional)" placeholder="e.g. Trader Joe's, Aldi" value={draft.store}
          onChangeText={(store) => update({ store })} maxLength={MAX_STORE} editable={!busy} />
        <Field label="Already at home (optional)" placeholder="Olive oil, rice, eggs, garlic…" value={draft.have}
          onChangeText={(have) => update({ have })} multiline maxLength={MAX_HAVE} editable={!busy} />
        <Field label="Notes (optional)" hint="Allergies go in your profile, under Settings, so all of Raven knows them." placeholder="No pork, under 30 minutes" value={draft.notes}
          onChangeText={(notes) => update({ notes })} multiline maxLength={MAX_NOTES} editable={!busy} />
      </Card>
    </Screen>
  );
}
