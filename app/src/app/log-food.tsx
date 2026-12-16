import * as Crypto from 'expo-crypto';
import { Image } from 'expo-image';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

import { api, photoSource, type PickedPhoto } from '@/api/client';
import type { FoodItem, MealIn, ParsedMeal, Slot } from '@/api/types';
import { today } from '@/lib/dates';
import { SLOTS, checkMeal, type MealPrefill, hhmm, kcalEstimate, macroLine, slotForHour, totals } from '@/lib/food';
import { pickPhotos } from '@/lib/photos';
import { Button, Card, Choice, Field, Notice, Screen, Text, attempt, confirm, tell } from '@/ui/kit';
import { Busy, DayStepper, MealEditor, Photos } from '@/ui/meal-editor';

const MAX_PHOTOS = 4;

type Plate = { title: string; slot: Slot; items: FoodItem[]; source: MealIn['source']; photo: string | null; note: string };
type Estimate = { low: number; high: number; modelKcal: number; assumptions: string[]; question: string | null };

function readPrefill(raw: string | undefined): (Plate & { basis?: string }) | null {
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as MealPrefill;
    if (!Array.isArray(p.items)) return null;
    return { title: p.title ?? '', slot: slotForHour(new Date().getHours()), items: p.items, source: p.source ?? 'manual', photo: null, note: p.note ?? '', basis: p.basis };
  } catch {
    return null;
  }
}

const estimateOf = (d: ParsedMeal): Estimate =>
  ({ low: d.range_low_kcal, high: d.range_high_kcal, modelKcal: totals(d.items).kcal, assumptions: d.assumptions, question: d.question });

export default function LogFood() {
  const router = useRouter();
  const params = useLocalSearchParams<{ mode?: string; date?: string; prefill?: string }>();
  const mode = params.mode === 'photo' || params.mode === 'library' ? params.mode : 'text';
  const [prefill] = useState(() => readPrefill(params.prefill));
  const [id] = useState(() => Crypto.randomUUID());
  const [day, setDay] = useState(params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date) ? params.date : today());
  const [photos, setPhotos] = useState<PickedPhoto[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [notFood, setNotFood] = useState(false);
  const [plate, setPlate] = useState<Plate | null>(prefill);
  const [estimate, setEstimate] = useState<Estimate | null>(null);
  const [answer, setAnswer] = useState('');
  const [fix, setFix] = useState('');

  const addPhotos = (from: 'camera' | 'library') => attempt(async () => {
    const got = await pickPhotos(from, MAX_PHOTOS - photos.length);
    if (got.length) { setNotFood(false); setPhotos((p) => [...p, ...got].slice(0, MAX_PHOTOS)); }
  });

  // Browsers only open a file picker from a tap, so the web build waits for the button.
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || prefill || Platform.OS === 'web' || mode === 'text') return;
    opened.current = true;
    void addPhotos(mode === 'photo' ? 'camera' : 'library');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const parse = async (fields: Record<string, string>, wording: string) => {
    setBusy(wording);
    try {
      return await attempt(() => api.form<ParsedMeal>('/food/parse', { local_time: hhmm(new Date()), ...fields }, fields.draft ? [] : photos));
    } finally {
      setBusy(null);
    }
  };

  const read = async () => {
    if (!photos.length && !text.trim()) return tell('Nothing to read yet', 'Add a photo or describe what you had.');
    const d = await parse({ text: text.trim() }, photos.length
      ? 'Looking at your photo. This usually takes 10 to 60 seconds.'
      : 'Working out the numbers. This usually takes 10 to 60 seconds.');
    if (!d) return;
    if (!d.is_food) { setNotFood(true); return; }
    setPlate({ title: d.title, slot: d.slot, items: d.items, source: photos.length ? 'photo' : 'text', photo: d.photo ?? null, note: '' });
    setEstimate(estimateOf(d));
  };

  const correct = async (message: string) => {
    if (!plate || !message.trim()) return;
    const d = await parse({ text: message.trim(), draft: JSON.stringify(plate.items), ...(plate.photo ? { photo: plate.photo } : {}) },
      'Updating the estimate. This usually takes 10 to 60 seconds.');
    if (!d) return;
    if (!d.is_food || !d.items.length) return tell("That didn't change anything", 'Try saying it another way, or edit the foods below.');
    setPlate((p) => (p ? { ...p, title: d.title || p.title, items: d.items, photo: d.photo ?? p.photo } : p));
    setEstimate(estimateOf(d));
    setAnswer('');
    setFix('');
  };

  const save = async () => {
    if (!plate) return;
    const { errors, warnings } = checkMeal(plate.title, plate.items);
    if (errors.length) return tell('Almost there', errors.join('\n'));
    if (warnings.length && !(await confirm('Check these numbers', warnings.join('\n'), 'Save anyway'))) return;
    const body: MealIn = { date: day, slot: plate.slot, title: plate.title.trim(), source: plate.source, note: plate.note, photo: plate.photo, items: plate.items };
    const reached = await attempt(() => api.offline('PUT', `/meals/${id}`, body));
    if (reached === undefined) return;
    if (!reached) tell('Saved on this phone', 'It will reach your server when you have signal.');
    if (router.canDismiss()) router.dismissAll();
    else router.replace('/food');
  };

  if (!plate) {
    return (
      <Screen footer={<Button title={photos.length ? 'Read my photo' : 'Estimate'} onPress={read} busy={!!busy} disabled={!photos.length && !text.trim()} />}>
        <Stack.Screen options={{ title: mode === 'text' ? 'Describe it' : 'Log food' }} />
        {busy ? <Busy wording={busy} /> : null}
        {mode !== 'text' || photos.length ? <Photos photos={photos} max={MAX_PHOTOS} onRemove={(i) => setPhotos((p) => p.filter((_, n) => n !== i))} onAdd={addPhotos} /> : null}
        <Field label={photos.length ? 'Caption (optional)' : 'What did you have?'} placeholder="2 eggs, toast with butter, flat white" value={text}
          onChangeText={(t) => { setText(t); setNotFood(false); }} multiline editable={!busy}
          hint={Platform.OS === 'ios' ? 'Tap the mic on the keyboard to say it instead.' : undefined} />
        {mode === 'text' && !photos.length ? <Button title="Add a photo" kind="secondary" onPress={() => addPhotos('library')} /> : null}
        {notFood ? <Notice>I couldn't spot any food or drink there. Try another photo, or describe what you had.</Notice> : null}
        <Card>
          <Text tone="dim">Know the numbers already?</Text>
          <Button title="Add foods yourself" kind="secondary" disabled={!!busy}
            onPress={() => setPlate({ title: text.trim().slice(0, 200), slot: slotForHour(new Date().getHours()), items: [], source: 'manual', photo: null, note: '' })} />
        </Card>
      </Screen>
    );
  }

  const t = totals(plate.items);
  const set = (p: Partial<Plate>) => setPlate({ ...plate, ...p });
  return (
    <Screen footer={<Button title="Save" onPress={save} disabled={!!busy} />}>
      <Stack.Screen options={{ title: 'Check and save' }} />
      {plate.photo ? <Image source={photoSource(plate.photo)} style={{ width: '100%', aspectRatio: 4 / 3, borderRadius: 12 }} contentFit="cover" accessibilityLabel="Your meal photo" />
        : photos[0] ? <Image source={{ uri: photos[0].uri }} style={{ width: '100%', aspectRatio: 4 / 3, borderRadius: 12 }} contentFit="cover" accessibilityLabel="Your meal photo" /> : null}
      {busy ? <Busy wording={busy} /> : null}
      <Card>
        <Field label="Name" value={plate.title} onChangeText={(title) => set({ title })} placeholder="e.g. Chicken burrito bowl" />
        <Choice label="Meal" options={SLOTS} value={plate.slot} onChange={(slot) => set({ slot })} />
        <DayStepper date={day} onChange={setDay} />
      </Card>
      <Card>
        <Text size="title">{estimate ? kcalEstimate(t.kcal, estimate.low, estimate.high, estimate.modelKcal) : `${Math.round(t.kcal)} kcal`}</Text>
        <Text tone="dim">{macroLine(t)}</Text>
        {estimate ? <Text size="small" tone="dim">This is an estimate. Photos often miss oil, butter and sauces, so check those.</Text> : null}
        {prefill?.basis ? <Text size="small" tone="dim">{prefill.basis}</Text> : null}
        {plate.note ? <Text size="small" tone="dim">{plate.note}</Text> : null}
      </Card>
      {estimate?.assumptions.length ? (
        <Card title="What I assumed">
          {estimate.assumptions.map((a, i) => <Text key={i} size="small">• {a}</Text>)}
        </Card>
      ) : null}
      {estimate?.question ? (
        <Card>
          <Text bold>{estimate.question}</Text>
          <Field label="Your answer" value={answer} onChangeText={setAnswer} editable={!busy} />
          <Button title="Update the estimate" kind="secondary" disabled={!answer.trim() || !!busy}
            onPress={() => correct(`Question: ${estimate.question}\nAnswer: ${answer.trim()}`)} />
        </Card>
      ) : null}
      <Card title="Foods">
        <MealEditor items={plate.items} onChange={(items) => set({ items })} />
      </Card>
      {plate.source === 'photo' || plate.source === 'text' ? (
        <Card title="Fix it by telling me">
          <Field label="What's different?" placeholder="It was a large bowl, no cheese" value={fix} onChangeText={setFix} multiline editable={!busy} />
          <Button title="Update" kind="secondary" disabled={!fix.trim() || !!busy} onPress={() => correct(fix)} />
        </Card>
      ) : null}
      {!prefill ? <Button title="Start over" kind="plain" disabled={!!busy} onPress={() => { setPlate(null); setEstimate(null); }} /> : null}
    </Screen>
  );
}
