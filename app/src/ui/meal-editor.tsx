/** The editable list of foods on a plate, shared by the review plate and the meal screen. */
import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';

import { useQuery, type PickedPhoto } from '@/api/client';
import type { Food, FoodItem } from '@/api/types';
import { addDays, niceDay, today } from '@/lib/dates';
import { itemFromFood, macroLine, numText, scaleItem, totals, type MacroKey } from '@/lib/food';
import { parseNumber } from '@/lib/units';
import { Button, Card, Choice, Divided, Field, ListRow, Loaded, Row, Spacer, Text } from './kit';
import { radius, space, useColors } from './theme';

const MACRO_FIELDS: readonly { key: MacroKey; label: string }[] = [
  { key: 'kcal', label: 'Calories' }, { key: 'protein_g', label: 'Protein (g)' }, { key: 'carbs_g', label: 'Carbs (g)' },
  { key: 'fat_g', label: 'Fat (g)' }, { key: 'fiber_g', label: 'Fiber (g)' },
];

export function MealEditor({ items, onChange }: { items: FoodItem[]; onChange: (items: FoodItem[]) => void }) {
  const [open, setOpen] = useState<number | null>(null);
  // The list as this editor last saw or made it. Replaced from outside (Discard changes, a correction), the open row's
  // typed numbers belong to the old food, so it closes rather than save them over the new one. A refetched copy that
  // reads the same leaves it open.
  const [known, setKnown] = useState(items);
  if (items !== known) {
    setKnown(items);
    if (JSON.stringify(items) !== JSON.stringify(known)) setOpen(null);
  }
  const emit = (next: FoodItem[]) => { setKnown(next); onChange(next); };
  const set = (i: number, item: FoodItem) => emit(items.map((x, n) => (n === i ? item : x)));
  const remove = (i: number) => { setOpen(null); emit(items.filter((_, n) => n !== i)); };
  return (
    <View style={{ gap: space.m }}>
      {items.length ? (
        <Divided>
          {items.map((item, i) => (
            <View key={i} style={{ paddingVertical: space.xs, gap: space.s }}>
              <ListRow title={item.name || 'Unnamed food'} label={`${open === i ? 'Close' : 'Edit'} ${item.name || 'unnamed food'}`}
                detail={`${numText(item.grams, 0)} g · ${Math.round(item.kcal)} kcal${item.confidence === 'low' ? ' · rough guess' : ''}`}
                right={<Text tone="accent" size="small" bold>{open === i ? 'Done' : 'Edit'}</Text>}
                onPress={() => setOpen(open === i ? null : i)} />
              {open === i ? <ItemEditor item={item} onChange={(x) => set(i, x)} onRemove={() => remove(i)} /> : null}
            </View>
          ))}
        </Divided>
      ) : <Text tone="dim">No items yet.</Text>}
      <AddFood onAdd={(item) => emit([...items, item])} />
    </View>
  );
}

/** Text stays as typed; the item only changes when the text reads as a number, so it never holds NaN. */
function ItemEditor({ item, onChange, onRemove }: { item: FoodItem; onChange: (item: FoodItem) => void; onRemove: () => void }) {
  const show = (x: FoodItem) => Object.fromEntries(MACRO_FIELDS.map(({ key }) => [key, numText(x[key] ?? 0)])) as Record<MacroKey, string>;
  const [grams, setGrams] = useState(numText(item.grams));
  const [macros, setMacros] = useState(show(item));

  const changeGrams = (t: string) => {
    setGrams(t);
    const g = parseNumber(t);
    if (g === null || g <= 0) return;
    const next = scaleItem(item, g);
    setMacros(show(next));
    onChange(next);
  };
  const changeMacro = (key: MacroKey, t: string) => {
    setMacros((m) => ({ ...m, [key]: t }));
    const n = parseNumber(t);
    if (n !== null) onChange({ ...item, [key]: n });
  };

  return (
    <View style={{ gap: space.s, paddingBottom: space.s }}>
      <Field label="Name" value={item.name} onChangeText={(name) => onChange({ ...item, name })} />
      <Field label="Grams" value={grams} onChangeText={changeGrams} keyboardType="decimal-pad" />
      <Row wrap gap={space.s} style={{ alignItems: 'flex-start' }}>
        {MACRO_FIELDS.map(({ key, label }) => (
          <View key={key} style={{ width: 104 }}>
            <Field label={label} value={macros[key]} onChangeText={(t) => changeMacro(key, t)} keyboardType="decimal-pad" />
          </View>
        ))}
      </Row>
      <Button title="Remove" label={`Remove ${item.name || 'this food'}`} kind="danger" onPress={onRemove} />
    </View>
  );
}

function AddFood({ onAdd }: { onAdd: (item: FoodItem) => void }) {
  const [mode, setMode] = useState<'search' | 'manual' | null>(null);
  const add = (item: FoodItem) => { onAdd(item); setMode(null); };
  return (
    <View style={{ gap: space.s }}>
      <Row gap={space.s}>
        <View style={{ flex: 1 }}><Button title="Search" kind={mode === 'search' ? 'primary' : 'secondary'} onPress={() => setMode(mode === 'search' ? null : 'search')} /></View>
        <View style={{ flex: 1 }}><Button title="Custom" kind={mode === 'manual' ? 'primary' : 'secondary'} onPress={() => setMode(mode === 'manual' ? null : 'manual')} /></View>
      </Row>
      {mode === 'search' ? <FoodSearch onAdd={add} /> : null}
      {mode === 'manual' ? <ManualFood onAdd={add} /> : null}
    </View>
  );
}

export function FoodSearch({ onAdd }: { onAdd: (item: FoodItem) => void }) {
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [food, setFood] = useState<Food | null>(null);
  useEffect(() => {
    const t = setTimeout(() => setQuery(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);
  const found = useQuery<Food[]>(query.length >= 2 ? '/foods' : null, { q: query, limit: 12 });

  if (food) return <Portion food={food} onAdd={onAdd} onBack={() => setFood(null)} />;
  return (
    <View style={{ gap: space.s }}>
      <Field label="Search" placeholder="greek yogurt" value={q} onChangeText={setQ} autoCorrect={false} returnKeyType="search" />
      {query.length >= 2 ? (
        <Loaded query={found} empty={null}>
          {(foods) => foods.length ? (
            <Divided>{foods.map((f) => <ListRow key={f.id} title={f.name} detail={`${Math.round(f.kcal)} kcal / 100 g`} onPress={() => setFood(f)} label={`Choose ${f.name}`} />)}</Divided>
          ) : <Text tone="dim" size="small">No matches.</Text>}
        </Loaded>
      ) : null}
    </View>
  );
}

function Portion({ food, onAdd, onBack }: { food: Food; onAdd: (item: FoodItem) => void; onBack: () => void }) {
  const c = useColors();
  const first = food.portions[0];
  const [portion, setPortion] = useState<number | null>(first ? 0 : null);
  const [text, setText] = useState(numText(first?.grams ?? 100));
  const g = parseNumber(text);
  const pick = (i: number) => { setPortion(i); setText(numText(food.portions[i]!.grams)); };
  return (
    <View style={{ gap: space.s, backgroundColor: c.field, borderRadius: radius, padding: space.m }}>
      <Row><Text bold style={{ flex: 1 }}>{food.name}</Text><Button title="Back" kind="plain" onPress={onBack} label="Back to search" /></Row>
      {food.portions.length ? <Choice label="Portion" options={food.portions.map((p, i) => ({ value: i, label: `${p.label} (${numText(p.grams, 0)} g)` }))} value={portion} onChange={pick} /> : null}
      <Field label="Grams" value={text} keyboardType="decimal-pad" onChangeText={(t) => { setText(t); setPortion(null); }} />
      {food.visual_cue ? <Text size="small" tone="dim">{food.visual_cue}</Text> : null}
      {g !== null && g > 0 ? <Text size="small" tone="dim">{macroLine(totals([itemFromFood(food, g)]))}</Text> : <Text size="small" tone="dim">Enter grams.</Text>}
      <Button title="Add" label={`Add ${food.name}`} disabled={g === null || g <= 0} onPress={() => { if (g !== null && g > 0) onAdd(itemFromFood(food, g)); }} />
    </View>
  );
}

function ManualFood({ onAdd }: { onAdd: (item: FoodItem) => void }) {
  const c = useColors();
  const [name, setName] = useState('');
  const [grams, setGrams] = useState('');
  const [macros, setMacros] = useState<Record<MacroKey, string>>({ kcal: '', protein_g: '', carbs_g: '', fat_g: '', fiber_g: '' });
  const num = (t: string) => (t.trim() ? parseNumber(t) : 0);
  const values = { grams: num(grams), ...Object.fromEntries(MACRO_FIELDS.map(({ key }) => [key, num(macros[key])])) } as Record<MacroKey | 'grams', number | null>;
  const bad = Object.values(values).some((v) => v === null);
  const ready = name.trim() && macros.kcal.trim() && !bad;
  const add = () => {
    if (!ready) return;
    const v = values as Record<MacroKey | 'grams', number>;
    onAdd({ name: name.trim(), grams: v.grams, kcal: v.kcal, protein_g: v.protein_g, carbs_g: v.carbs_g, fat_g: v.fat_g, fiber_g: v.fiber_g, confidence: 'high' });
  };
  return (
    <View style={{ gap: space.s, backgroundColor: c.field, borderRadius: radius, padding: space.m }}>
      <Field label="Name" placeholder="e.g. Protein bar" value={name} onChangeText={setName} />
      <Field label="Grams (optional)" value={grams} onChangeText={setGrams} keyboardType="decimal-pad" />
      <Row wrap gap={space.s} style={{ alignItems: 'flex-start' }}>
        {MACRO_FIELDS.map(({ key, label }) => (
          <View key={key} style={{ width: 104 }}>
            <Field label={label} value={macros[key]} onChangeText={(t) => setMacros((m) => ({ ...m, [key]: t }))} keyboardType="decimal-pad" />
          </View>
        ))}
      </Row>
      {bad ? <Text size="small" tone="dim">Use plain numbers, like 12 or 12.5.</Text> : null}
      <Button title="Add" label="Add this food" disabled={!ready} onPress={add} />
    </View>
  );
}

/** ‹ Today › with no stepping past today. */
export function DayStepper({ date, onChange }: { date: string; onChange: (date: string) => void }) {
  const c = useColors();
  const atToday = date >= today();
  const arrow = (dir: -1 | 1, label: string) => (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: dir === 1 && atToday }} disabled={dir === 1 && atToday}
      onPress={() => onChange(addDays(date, dir))}
      style={({ pressed }) => ({ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: c.field, opacity: dir === 1 && atToday ? 0.35 : pressed ? 0.7 : 1 })}>
      <Text size="heading">{dir < 0 ? '‹' : '›'}</Text>
    </Pressable>
  );
  return (
    <Row>
      {arrow(-1, 'Previous day')}
      <Spacer />
      <Text size="heading">{niceDay(date)}</Text>
      <Spacer />
      {arrow(1, 'Next day')}
    </Row>
  );
}

/** For AI calls, which take 5 to 60 seconds. */
export function Busy({ wording }: { wording: string }) {
  const c = useColors();
  return (
    <Card>
      <View accessible accessibilityLiveRegion="polite" accessibilityLabel={wording} style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
        <ActivityIndicator color={c.dim} />
        <Text tone="dim" style={{ flex: 1 }}>{wording}</Text>
      </View>
    </Card>
  );
}

/** Picked photos as thumbnails, each removable, with buttons to add more up to `max`. */
export function Photos({ photos, onRemove, onAdd, max, compact, disabled }: {
  photos: PickedPhoto[]; onRemove: (i: number) => void; onAdd: (from: 'camera' | 'library') => unknown; max: number; compact?: boolean; disabled?: boolean;
}) {
  const c = useColors();
  const size = compact ? 72 : 96;
  return (
    <View style={{ gap: space.s }}>
      {photos.length ? (
        <Row wrap>
          {photos.map((p, i) => (
            <View key={`${p.uri}-${i}`}>
              <Image source={{ uri: p.uri }} style={{ width: size, height: size, borderRadius: 8 }} contentFit="cover" accessibilityLabel={`Photo ${i + 1}`} />
              <Pressable accessibilityRole="button" accessibilityLabel={`Remove photo ${i + 1}`} disabled={disabled} onPress={() => onRemove(i)}
                style={{ position: 'absolute', top: 0, right: 0, width: 36, height: 36, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.5 : 1 }}>
                <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: c.card, alignItems: 'center', justifyContent: 'center' }}><Text bold>×</Text></View>
              </Pressable>
            </View>
          ))}
        </Row>
      ) : null}
      {photos.length < max ? (
        <Row>
          <View style={{ flex: 1 }}><Button title="Camera" kind="secondary" small={compact} disabled={disabled} onPress={() => onAdd('camera')} label="Take a photo" /></View>
          <View style={{ flex: 1 }}><Button title="Library" kind="secondary" small={compact} disabled={disabled} onPress={() => onAdd('library')} label="Choose a photo" /></View>
        </Row>
      ) : <Text size="small" tone="dim">Max {max} photos.</Text>}
    </View>
  );
}
