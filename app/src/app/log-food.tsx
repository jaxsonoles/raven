import * as Crypto from 'expo-crypto';
import { Image } from 'expo-image';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Platform, View } from 'react-native';

import { api, photoSource, type PickedPhoto } from '@/api/client';
import type { FoodItem, MealIn, ParsedMeal, Slot } from '@/api/types';
import { niceDay, today } from '@/lib/dates';
import { SLOTS, checkMeal, type MealPrefill, gramsLine, hhmm, kcalEstimate, slotForHour, slotName, totals } from '@/lib/food';
import { pickPhotos } from '@/lib/photos';
import { Button, Card, Choice, Field, ListRow, Notice, Row, Screen, Text, attempt, confirm, tell } from '@/ui/kit';
import { Busy, DayStepper, MealEditor, Photos } from '@/ui/meal-editor';
import { space } from '@/ui/theme';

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
  const [correction, setCorrection] = useState('');
  const [detailsOpen, setDetailsOpen] = useState(() => Boolean(prefill && prefill.items.length === 0));

  const addPhotos = (from: 'camera' | 'library') => attempt(async () => {
    const got = await pickPhotos(from, MAX_PHOTOS - photos.length);
    if (got.length) { setNotFood(false); setPhotos((p) => [...p, ...got].slice(0, MAX_PHOTOS)); }
  });

  const parse = async (fields: Record<string, string>, wording: string, files: PickedPhoto[] = photos) => {
    setBusy(wording);
    try {
      return await attempt(() => api.form<ParsedMeal>('/food/parse', { local_time: hhmm(new Date()), ...fields }, fields.draft ? [] : files));
    } finally {
      setBusy(null);
    }
  };

  const read = async (picked: PickedPhoto[] = photos, caption: string = text) => {
    if (!picked.length && !caption.trim()) return tell('Nothing to read yet', 'Add a photo or describe what you had.');
    const d = await parse({ text: caption.trim() }, picked.length
      ? 'Looking at your photo. This usually takes 10 to 60 seconds.'
      : 'Working out the numbers. This usually takes 10 to 60 seconds.', picked);
    if (!d) return;
    if (!d.is_food) { setNotFood(true); return; }
    setPlate({ title: d.title, slot: d.slot, items: d.items, source: picked.length ? 'photo' : 'text', photo: d.photo ?? null, note: '' });
    setEstimate(estimateOf(d));
    setCorrection('');
    setDetailsOpen(d.items.length === 0);
  };

  // Browsers only open a file picker from a tap, so the web build waits for the button.
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || prefill || Platform.OS === 'web' || mode === 'text') return;
    opened.current = true;
    void (async () => {
      const got = await attempt(() => pickPhotos(mode === 'photo' ? 'camera' : 'library', MAX_PHOTOS));
      if (!got?.length) return;
      setNotFood(false);
      setPhotos(got);
      await read(got, '');
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const correct = async () => {
    const reply = correction.trim();
    if (!plate || !reply) return;
    const message = estimate?.question ? `Question: ${estimate.question}\nAnswer: ${reply}` : reply;
    const d = await parse({ text: message, draft: JSON.stringify(plate.items), ...(plate.photo ? { photo: plate.photo } : {}) },
      'Updating the estimate. This usually takes 10 to 60 seconds.');
    if (!d) return;
    if (!d.is_food || !d.items.length) return tell("That didn't change anything", 'Try saying it another way, or open Edit details.');
    setPlate((p) => (p ? { ...p, title: d.title || p.title, items: d.items, photo: d.photo ?? p.photo } : p));
    setEstimate(estimateOf(d));
    setCorrection('');
  };

  const save = async () => {
    if (!plate) return;
    const { errors, warnings } = checkMeal(plate.title, plate.items);
    if (errors.length) { setDetailsOpen(true); return tell('Almost there', errors.join('\n')); }
    if (warnings.length && !(await confirm('Check these numbers', warnings.join('\n'), 'Save anyway'))) {
      setDetailsOpen(true);
      return;
    }
    const body: MealIn = { date: day, slot: plate.slot, title: plate.title.trim(), source: plate.source, note: plate.note, photo: plate.photo, items: plate.items };
    const reached = await attempt(() => api.offline('PUT', `/meals/${id}`, body));
    if (reached === undefined) return;
    if (!reached) tell('Saved on this phone', 'It will reach your server when you have signal.');
    if (router.canDismiss()) router.dismissAll();
    else router.replace('/food');
  };

  if (!plate) {
    return (
      <Screen footer={<Button title="Next" onPress={() => read()} busy={!!busy} disabled={!photos.length && !text.trim()} />}>
        <Stack.Screen options={{ title: 'Log food' }} />
        {busy ? <Busy wording={busy} /> : null}
        <Field label={photos.length ? 'What did you have? (optional)' : 'What did you have?'} placeholder="2 eggs, toast with butter, flat white"
          value={text} onChangeText={(t) => { setText(t); setNotFood(false); }} multiline editable={!busy} autoFocus={mode === 'text' && !photos.length}
          hint={Platform.OS === 'ios' ? 'Tap the mic on the keyboard to say it instead.' : undefined} />
        <Photos photos={photos} max={MAX_PHOTOS} compact disabled={!!busy}
          onRemove={(i) => setPhotos((p) => p.filter((_, n) => n !== i))} onAdd={addPhotos} />
        {notFood ? <Notice>I couldn't spot any food or drink there. Try another photo, or describe what you had.</Notice> : null}
        <Button title="Enter it yourself" kind="plain" small disabled={!!busy}
          onPress={() => {
            setPlate({ title: text.trim().slice(0, 200), slot: slotForHour(new Date().getHours()), items: [], source: 'manual', photo: null, note: '' });
            setDetailsOpen(true);
          }} />
      </Screen>
    );
  }

  const t = totals(plate.items);
  const set = (p: Partial<Plate>) => setPlate({ ...plate, ...p });
  const photo = plate.photo ? photoSource(plate.photo) : photos[0] ? { uri: photos[0].uri } : null;
  const [about, likely] = estimate ? kcalEstimate(t.kcal, estimate.low, estimate.high, estimate.modelKcal).split(', ') : [`${Math.round(t.kcal)} kcal`];
  const isToday = day === today();
  const canCorrect = plate.source === 'photo' || plate.source === 'text';

  return (
    <Screen footer={<Button title="Save" onPress={save} disabled={!!busy} />}>
      <Stack.Screen options={{ title: 'Check and save' }} />
      {busy ? <Busy wording={busy} /> : null}

      <Card>
        <Row gap={space.m}>
          {photo ? <Image source={photo} style={{ width: 72, height: 72, borderRadius: 12 }} contentFit="cover" accessibilityLabel="Your meal photo" /> : null}
          <View style={{ flex: 1, gap: space.xs }}>
            <Text size="heading">{plate.title.trim() || 'New meal'}</Text>
            <Text size="small" tone={isToday ? 'dim' : 'text'} bold={!isToday}>{slotName(plate.slot)} · {niceDay(day)}</Text>
          </View>
        </Row>
        <Text size="title">{about}</Text>
        {likely ? <Text tone="dim">{likely} kcal</Text> : null}
        <Text tone="dim">{gramsLine(t)}</Text>
        {estimate && plate.source === 'photo' ? <Text size="small" tone="dim">Photos often miss oil, butter and sauces.</Text> : null}
        {prefill?.basis ? <Text size="small" tone="dim">{prefill.basis}</Text> : null}
        {plate.note ? <Text size="small" tone="dim">{plate.note}</Text> : null}
      </Card>

      {canCorrect ? (
        <View style={{ gap: space.s }}>
          <Field
            label={estimate?.question || 'Anything off?'}
            placeholder={estimate?.question ? 'Your answer' : 'It was a large bowl, no cheese'}
            value={correction}
            onChangeText={setCorrection}
            multiline
            style={{ minHeight: 46 }}
            editable={!busy}
          />
          {correction.trim() ? <Button title="Update" kind="secondary" disabled={!!busy} onPress={correct} /> : null}
        </View>
      ) : null}

      <Card>
        <ListRow
          title="Edit details"
          detail={plate.items.length ? `${plate.items.length} ${plate.items.length === 1 ? 'food' : 'foods'}` : 'Add foods'}
          right={<Text tone="accent" size="small" bold>{detailsOpen ? 'Hide' : 'Show'}</Text>}
          label={detailsOpen ? 'Hide meal details' : 'Edit meal details'}
          onPress={() => setDetailsOpen((o) => !o)}
        />
        {detailsOpen ? (
          <View style={{ gap: space.m, paddingTop: space.s }}>
            <Field label="Name" value={plate.title} onChangeText={(title) => set({ title })} placeholder="e.g. Chicken burrito bowl" />
            <Choice label="Meal" options={SLOTS} value={plate.slot} onChange={(slot) => set({ slot })} />
            <DayStepper date={day} onChange={setDay} />
            <Text size="heading">Foods</Text>
            <MealEditor items={plate.items} onChange={(items) => set({ items })} />
            {estimate?.assumptions.length ? (
              <View style={{ gap: space.xs }}>
                <Text size="small" bold tone="dim">Assumptions</Text>
                {estimate.assumptions.map((a, i) => <Text key={i} size="small" tone="dim">• {a}</Text>)}
              </View>
            ) : null}
          </View>
        ) : null}
      </Card>

      {!prefill ? (
        <Button title="Start over" kind="plain" small disabled={!!busy}
          onPress={() => { setPlate(null); setEstimate(null); setCorrection(''); setDetailsOpen(false); setNotFood(false); }} />
      ) : null}
    </Screen>
  );
}
