/** Weekly shopping list: budget tracker, aisle checklist, meals and plain-text edits. */
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Crypto from 'expo-crypto';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, Switch, View } from 'react-native';

import { api, onJobDone, queuedJobs, sendFirst, startRead, useQuery } from '@/api/client';
import type { Aisle, ShoppingItem, ShoppingItemIn, ShoppingList, ShoppingMeal, ShoppingOut } from '@/api/types';
import {
  AISLES, MAX_BUDGET_CENTS, MAX_ITEM_NAME, MAX_MEAL_TIMES, MAX_PACKS, MAX_PEOPLE, MAX_PRICE_CENTS,
  MAX_REVISE_TEXT, MIN_BUDGET_CENTS, MIN_PACKS, MIN_PEOPLE,
  applyLocalOps, centsToInput, formatCents, groupByAisle, groupMealsBySlot, itemDetailLine, parseCents,
  fullWeek, markSent, opsFromQueue, ownItem, reconcileLocalOps, summarizeList, type LocalOp,
} from '@/lib/shopping';
import { Button, Card, Check, Choice, Divided, Field, Loaded, Notice, Row, Screen, Spacer, Text, attempt, confirm, tell } from '@/ui/kit';
import { Busy } from '@/ui/meal-editor';
import { Stepper, StepperRow } from '@/ui/stepper';
import { space, useColors } from '@/ui/theme';

export default function Shopping() {
  const router = useRouter();
  const shop = useQuery<ShoppingOut>('/shopping');

  const [ops, setOps] = useState<LocalOp[]>([]);
  const nextOpId = useRef(1);

  const [openItemId, setOpenItemId] = useState<string | null>(null);
  const [openMealId, setOpenMealId] = useState<string | null>(null);
  const [busyMeals, setBusyMeals] = useState<Record<string, boolean>>({});
  const [revising, setRevising] = useState(false);
  const revisingRef = useRef(false);
  const reviseAttemptRef = useRef<{ listId: string; text: string; editId: string } | null>(null);

  const serverList = shop.data?.list ?? null;
  const shopRef = useRef(shop); // the latest, for answers that arrive long after the tap
  shopRef.current = shop;

  // Opened again with no signal: show what's still waiting to be sent, not the older cached copy.
  useEffect(() => {
    void queuedJobs().then((jobs) => {
      const waiting = opsFromQueue(jobs, nextOpId.current);
      nextOpId.current += waiting.length;
      if (waiting.length) setOps((prev) => [...waiting, ...prev]);
    });
  }, []);

  // Every change of ours that reaches the server, or is turned down after waiting for signal.
  useEffect(() => onJobDone((job, refused) => {
    const [op] = opsFromQueue([job], 0);
    if (!op) return;
    const read = startRead();
    setOps((prev) => {
      const next = markSent(prev, op.listId, op.itemId, read);
      return refused === undefined ? next : next.filter((o, i) => o === prev[i]); // turned down: the one just marked goes
    });
    if (refused !== undefined) tell("That change wasn't saved", refused);
  }), []);

  useEffect(() => {
    if (shop.data !== null) setOps((prev) => (prev.length ? reconcileLocalOps(prev, shop.data?.list?.id, shop.read) : prev));
  }, [shop.data, shop.read]);

  /** A change only the server can work out. What's waiting in the queue goes first, or it would land on a list it wasn't meant for. */
  const change = async (send: () => Promise<ShoppingList>): Promise<boolean> => {
    const done = await attempt(async () => {
      await sendFirst('/shopping/');
      const read = startRead();
      const next = await send();
      const now = shopRef.current;
      if (now.data?.list?.id === next.id) now.setData({ ...now.data, list: next }, read); // a newer list may have been made meanwhile
      return true;
    });
    return done === true;
  };
  const list = useMemo(() => (serverList ? applyLocalOps(serverList, ops) : null), [serverList, ops]);

  const openSetup = () => router.push({ pathname: '/shopping-setup', params: { from: 'list' } });

  const revertOp = (opId: number, e: unknown) => {
    setOps((prev) => prev.filter((o) => o.opId !== opId));
    tell("That didn't work", e instanceof Error ? e.message : 'Something went wrong.');
  };

  const patchItem = (listId: string, itemId: string, patch: ShoppingItemIn) => {
    if (patch.at_home && openItemId === itemId) setOpenItemId(null);
    const opId = nextOpId.current++;
    setOps((prev) => [...prev, { opId, listId, itemId, kind: 'patch', patch }]);
    void api.offline('PUT', `/shopping/${listId}/items/${encodeURIComponent(itemId)}`, patch)
      .catch((e) => revertOp(opId, e));
  };

  const addOwnItem = (listId: string, input: { name: string; aisle: Aisle; packs: number; price_cents: number | null }) => {
    const id = `own-${Crypto.randomUUID().toLowerCase()}`;
    const body: ShoppingItemIn = {
      name: input.name,
      aisle: input.aisle,
      packs: input.packs,
      ...(input.price_cents !== null ? { price_cents: input.price_cents } : {}),
    };
    const opId = nextOpId.current++;
    setOps((prev) => [...prev, { opId, listId, itemId: id, kind: 'add', item: ownItem(id, body) }]);
    void api.offline('PUT', `/shopping/${listId}/items/${encodeURIComponent(id)}`, body)
      .catch((e) => revertOp(opId, e));
  };

  const deleteOwnItem = async (listId: string, item: ShoppingItem) => {
    if (!(await confirm(`Remove ${item.name}?`, 'It will be removed from your shopping list.', 'Remove'))) return;
    if (openItemId === item.id) setOpenItemId(null);
    const opId = nextOpId.current++;
    setOps((prev) => [...prev, { opId, listId, itemId: item.id, kind: 'delete' }]);
    void api.offline('DELETE', `/shopping/${listId}/items/${encodeURIComponent(item.id)}`)
      .catch((e) => revertOp(opId, e));
  };

  const updateBudgetPeople = (listId: string, patch: { budget_cents?: number; people?: number }) =>
    change(() => api.put<ShoppingList>(`/shopping/${listId}`, patch));

  const updateMealTimes = async (listId: string, mealId: string, times: number) => {
    if (busyMeals[mealId]) return;
    setBusyMeals((m) => ({ ...m, [mealId]: true }));
    await change(() => api.put<ShoppingList>(`/shopping/${listId}/meals/${encodeURIComponent(mealId)}`, { times }));
    setBusyMeals((m) => ({ ...m, [mealId]: false }));
  };

  /** True once the list has the change, so the box can be cleared. */
  const revise = async (listId: string, typed: string): Promise<boolean> => {
    if (revisingRef.current) return false;
    const text = typed.trim();
    if (!text) return false;
    if (text.length > MAX_REVISE_TEXT) {
      tell('Too long', `Keep changes under ${MAX_REVISE_TEXT} characters.`);
      return false;
    }
    const prev = reviseAttemptRef.current;
    const edit_id = prev && prev.listId === listId && prev.text === text ? prev.editId : Crypto.randomUUID();
    reviseAttemptRef.current = { listId, text, editId: edit_id };

    revisingRef.current = true;
    setRevising(true);
    try {
      if (await change(() => api.patientPost<ShoppingList>(`/shopping/${listId}/revise`, { edit_id, text }))) {
        reviseAttemptRef.current = null;
        return true;
      }
      return false;
    } finally {
      revisingRef.current = false;
      setRevising(false);
    }
  };

  return (
    <Screen key={list?.id} query={shop}>{/* a new list starts at the top */}
      <Loaded query={shop}>
        {() => {
          if (!list) {
            return (
              <Card>
                <Text tone="dim">Enter your weekly budget and favorite meals to build a shopping list for the week.</Text>
                <Button title="Plan my week" onPress={openSetup} />
              </Card>
            );
          }

          const stats = summarizeList(list);
          const { aisles, atHome } = groupByAisle(list.items);
          const mealGroups = groupMealsBySlot(list.meals);

          return (
            <>
              <BudgetCard list={list} stats={stats} onSave={(p) => updateBudgetPeople(list.id, p)} />

              {list.warnings.map((w, i) => <Notice key={`w-${i}`} tone="warn">{w}</Notice>)}

              {list.summary || list.notes.length ? (
                <View style={{ gap: space.xs }}>
                  {list.summary ? <Text>{list.summary}</Text> : null}
                  {list.notes.map((n, i) => <Text key={`n-${i}`} size="small" tone="dim">• {n}</Text>)}
                </View>
              ) : null}

              {aisles.map((g) => (
                <Card key={g.aisle} title={g.label}>
                  <Divided>
                    {g.items.map((item) => (
                      <ItemRow
                        key={item.id}
                        item={item}
                        open={openItemId === item.id}
                        onToggle={() => setOpenItemId((o) => (o === item.id ? null : item.id))}
                        onPatch={(p) => patchItem(list.id, item.id, p)}
                        onDelete={item.own ? () => void deleteOwnItem(list.id, item) : undefined}
                      />
                    ))}
                  </Divided>
                </Card>
              ))}

              <AddItemCard onAdd={(input) => addOwnItem(list.id, input)} />

              {mealGroups.length ? (
                <Card title="Meals">
                  <Text size="small" tone="dim">
                    About {list.kcal_per_day.toLocaleString('en-US')} kcal · {list.protein_per_day} g protein a day{fullWeek(list) ? '' : ', counting only the meals here'}
                  </Text>
                  <View style={{ gap: space.m }}>
                    {mealGroups.map((g) => (
                      <View key={g.slot} style={{ gap: space.xs }}>
                        <Text size="small" bold tone="dim">{g.label}</Text>
                        <Divided>
                          {g.meals.map((meal) => (
                            <MealRow
                              key={meal.id}
                              meal={meal}
                              open={openMealId === meal.id}
                              busy={revising || Boolean(busyMeals[meal.id])}
                              onToggle={() => setOpenMealId((o) => (o === meal.id ? null : meal.id))}
                              onTimes={(t) => void updateMealTimes(list.id, meal.id, t)}
                            />
                          ))}
                        </Divided>
                      </View>
                    ))}
                  </View>
                </Card>
              ) : null}

              <ReviseCard revising={revising} onRevise={(text) => revise(list.id, text)} />

              {atHome.length ? (
                <Card title={`Already at home (${atHome.length})`}>
                  <Divided>
                    {atHome.map((item) => (
                      <Row key={item.id} gap={space.m} style={{ minHeight: 44, paddingVertical: space.xs }}>
                        <View style={{ flex: 1 }}>
                          <Text tone="dim">{item.name}</Text>
                          {item.need || item.pack ? (
                            <Text size="small" tone="dim">{item.need ? `Need ${item.need}` : item.pack}</Text>
                          ) : null}
                        </View>
                        {item.own ? (
                          <Button title="Remove" kind="plain" small onPress={() => void deleteOwnItem(list.id, item)} label={`Remove ${item.name}`} />
                        ) : null}
                        <Button title="Need to buy" kind="secondary" small onPress={() => patchItem(list.id, item.id, { at_home: false })}
                          label={`Move ${item.name} back to shopping list`} />
                      </Row>
                    ))}
                  </Divided>
                </Card>
              ) : null}

              <Button title="Plan a new week" kind="secondary" onPress={openSetup} />
            </>
          );
        }}
      </Loaded>
    </Screen>
  );
}

/** The "Change it" box. Its text lives here, so typing doesn't redraw the whole list. */
function ReviseCard({ revising, onRevise }: { revising: boolean; onRevise: (text: string) => Promise<boolean> }) {
  const [text, setText] = useState('');
  return (
    <Card title="Change it">
      <Field
        placeholder="e.g. Swap the salmon for chicken"
        value={text}
        onChangeText={setText}
        multiline
        maxLength={MAX_REVISE_TEXT}
        editable={!revising}
        accessibilityLabel="Describe what to change in your shopping list"
      />
      {revising ? <Busy wording="Updating your list… this can take a few minutes." /> : null}
      <Button
        title={revising ? 'Updating…' : 'Update list'}
        onPress={() => void onRevise(text).then((done) => { if (done) setText(''); })}
        busy={revising}
        disabled={!text.trim() || revising}
      />
    </Card>
  );
}

function BudgetCard({ list, stats, onSave }: {
  list: ShoppingList;
  stats: ReturnType<typeof summarizeList>;
  onSave: (patch: { budget_cents?: number; people?: number }) => Promise<boolean>;
}) {
  const c = useColors();
  const [editing, setEditing] = useState(false);
  const [budgetText, setBudgetText] = useState('');
  const [people, setPeople] = useState(list.people);
  const [saving, setSaving] = useState(false);

  const openEdit = () => {
    setBudgetText(centsToInput(list.budget_cents));
    setPeople(list.people);
    setEditing(true);
  };

  const save = async () => {
    const cents = parseCents(budgetText);
    if (cents === null || cents < MIN_BUDGET_CENTS || cents > MAX_BUDGET_CENTS) {
      tell('Check your budget', 'Weekly budget must be between $5 and $2,000.');
      return;
    }
    const patch: { budget_cents?: number; people?: number } = {};
    if (cents !== list.budget_cents) patch.budget_cents = cents;
    if (people !== list.people) patch.people = people;
    if (!Object.keys(patch).length) {
      setEditing(false);
      return;
    }
    setSaving(true);
    try {
      if (await onSave(patch)) setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  const share = list.budget_cents > 0 ? Math.min(1, stats.total_cents / list.budget_cents) : 0;
  const estNote = [
    'Before tax.',
    stats.estimated === 1
      ? '1 price is an estimate; tap an item to set the real one.'
      : stats.estimated > 1
        ? `${stats.estimated} prices are estimates; tap an item to set the real one.`
        : '',
    stats.unpriced === 1
      ? '1 item has no price.'
      : stats.unpriced > 1
        ? `${stats.unpriced} items have no price.`
        : '',
  ].filter(Boolean).join(' ');

  return (
    <Card>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: editing }}
        accessibilityLabel={`Budget ${formatCents(stats.total_cents)} of ${formatCents(list.budget_cents)}, ${list.people} ${list.people === 1 ? 'person' : 'people'}. Tap to edit`}
        onPress={() => { if (!editing) openEdit(); }}
        style={({ pressed }) => [{ gap: space.s }, pressed && { opacity: 0.7 }]}
      >
        <Row>
          <Text size="title" style={{ flex: 1, fontVariant: ['tabular-nums'] }}>
            {formatCents(stats.total_cents)}<Text tone="dim"> of {formatCents(list.budget_cents)}</Text>
          </Text>
          <Text size="small" tone="dim">{list.people} {list.people === 1 ? 'person' : 'people'}</Text>
        </Row>

        <View
          accessible
          accessibilityLabel={`${formatCents(stats.total_cents)} of ${formatCents(list.budget_cents)} budget`}
          style={{ height: 6, borderRadius: 3, backgroundColor: c.field, overflow: 'hidden' }}
        >
          <View style={{ width: `${share * 100}%`, height: 6, borderRadius: 3, backgroundColor: stats.over ? c.warn : c.accent }} />
        </View>

        <Row wrap>
          <Text size="small" tone={stats.over ? 'warn' : 'dim'} bold={stats.over} style={{ fontVariant: ['tabular-nums'] }}>
            {stats.over ? `${formatCents(stats.over_cents)} over budget` : `${formatCents(stats.left_cents)} left`}
          </Text>
          <Spacer />
          <Text size="small" tone="dim" style={{ fontVariant: ['tabular-nums'] }}>
            In cart: {formatCents(stats.in_cart_cents)} ({stats.in_cart_count}/{stats.to_buy_count})
          </Text>
        </Row>

        <Text size="small" tone="dim">{estNote}</Text>
      </Pressable>

      {editing ? (
        <View style={{ gap: space.s, paddingTop: space.s, borderTopWidth: 1, borderColor: c.line }}>
          <Field label="Weekly budget ($)" value={budgetText} onChangeText={setBudgetText} keyboardType="decimal-pad" editable={!saving} />
          <StepperRow title="People" detail="Changes meal quantities" value={people} min={MIN_PEOPLE} max={MAX_PEOPLE} onChange={setPeople} disabled={saving} />
          <Row>
            <Button title="Cancel" kind="secondary" small onPress={() => setEditing(false)} disabled={saving} />
            <Spacer />
            <Button title="Save" small onPress={() => void save()} busy={saving} />
          </Row>
        </View>
      ) : null}
    </Card>
  );
}

function ItemRow({ item, open, onToggle, onPatch, onDelete }: {
  item: ShoppingItem;
  open: boolean;
  onToggle: () => void;
  onPatch: (p: ShoppingItemIn) => void;
  onDelete?: () => void;
}) {
  const c = useColors();
  const [priceText, setPriceText] = useState<string | null>(null);

  const detail = itemDetailLine(item);
  const priceLabel = item.price_cents === null
    ? 'Price per pack (none)'
    : item.price_is_yours
      ? 'Price per pack (your price)'
      : 'Price per pack (est.)';

  const currentPriceText = priceText ?? (item.price_cents === null ? '' : centsToInput(item.price_cents));

  const savePrice = () => {
    if (priceText === null) return;
    const raw = priceText.trim();
    if (!raw) {
      if (item.own || item.price_is_yours) onPatch({ price_cents: null });
      setPriceText(null);
      return;
    }
    const cents = parseCents(raw);
    if (cents === null || cents > MAX_PRICE_CENTS) {
      tell('Check the price', 'Enter a price up to $1,000, like 4.99.');
      setPriceText(null);
      return;
    }
    if (cents !== item.price_cents || !item.price_is_yours) {
      onPatch({ price_cents: cents });
    }
    setPriceText(null);
  };
  // The number pad has no return key, so a typed price is saved however the row goes away: closed, another one opened, moved to At home.
  const leave = useRef(savePrice);
  leave.current = savePrice;
  useEffect(() => { if (!open) leave.current(); }, [open]);
  useEffect(() => () => leave.current(), []);

  return (
    <View>
      <Row gap={space.m} style={{ minHeight: 44, paddingVertical: space.xs }}>
        <Check on={item.checked} onPress={() => onPatch({ checked: !item.checked })}
          label={`${item.checked ? 'Remove' : 'Mark'} ${item.name} in cart`} />
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          accessibilityLabel={`${item.name}, ${detail}. ${item.note ? `${item.note} ` : ''}${open ? 'Close' : 'Edit'}`}
          onPress={onToggle}
          style={({ pressed }) => [{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 44 }, pressed && { opacity: 0.7 }]}
        >
          <View style={{ flex: 1 }}>
            <Text style={item.checked ? { opacity: 0.45, textDecorationLine: 'line-through' } : undefined}>{item.name}</Text>
            <Text size="small" tone="dim" style={item.checked ? { opacity: 0.45 } : undefined}>{detail}</Text>
            {item.note ? <Text size="small" tone="warn">{item.note}</Text> : null}
          </View>
          <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={c.dim} />
        </Pressable>
      </Row>

      {open ? (
        <View style={{ gap: space.s, paddingBottom: space.m, paddingLeft: 52 }}>
          <Row>
            <View style={{ flex: 1 }}>
              <Text>{item.pack ? 'Packs' : 'How many'}</Text>
              {item.suggested_packs !== null && item.packs !== item.suggested_packs ? (
                <Row>
                  <Button title={`Reset to ${item.suggested_packs}`} kind="plain" small
                    onPress={() => onPatch({ packs: null })}
                    label={`Reset ${item.name} packs to ${item.suggested_packs}`} />
                </Row>
              ) : null}
            </View>
            <Stepper value={item.packs} min={MIN_PACKS} max={MAX_PACKS} label={`packs for ${item.name}`}
              onChange={(packs) => onPatch({ packs })} />
          </Row>

          <View style={{ gap: space.xs }}>
            <Row style={{ alignItems: 'flex-end' }}>
              <View style={{ flex: 1 }}>
                <Field label={priceLabel} value={currentPriceText} onChangeText={setPriceText}
                  placeholder="0.00" keyboardType="decimal-pad" returnKeyType="done" onBlur={savePrice} />
              </View>
              {priceText !== null ? (
                <Button title="Save" kind="secondary" small onPress={savePrice} label={`Save price for ${item.name}`} />
              ) : null}
            </Row>
            {!item.own && item.price_is_yours ? (
              <Row>
                <Button title="Use estimate" kind="plain" small
                  onPress={() => { setPriceText(null); onPatch({ price_cents: null }); }}
                  label={`Use estimated price for ${item.name}`} />
              </Row>
            ) : null}
          </View>

          <Row>
            <Text style={{ flex: 1 }}>Have it at home</Text>
            <Switch value={item.at_home} onValueChange={(at_home) => onPatch({ at_home })}
              accessibilityLabel={`Have ${item.name} at home`} />
          </Row>

          {item.meals.length ? <Text size="small" tone="dim">Used in: {item.meals.join(', ')}</Text> : null}

          {onDelete ? (
            <Row>
              <Spacer />
              <Button title="Remove" kind="danger" small onPress={() => { setPriceText(null); onDelete(); }} label={`Remove ${item.name}`} />
            </Row>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function AddItemCard({ onAdd }: { onAdd: (input: { name: string; aisle: Aisle; packs: number; price_cents: number | null }) => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [priceText, setPriceText] = useState('');
  const [aisle, setAisle] = useState<Aisle>('other');
  const [packs, setPacks] = useState(1);

  if (!open) {
    return <Button title="+ Add an item" kind="secondary" onPress={() => setOpen(true)} label="Add an item to the shopping list" />;
  }

  const reset = () => {
    setName('');
    setPriceText('');
    setAisle('other');
    setPacks(1);
    setOpen(false);
  };

  const submit = () => {
    const clean = name.trim().replace(/\s+/g, ' '); // as the server stores it
    if (!clean) return;
    let price_cents: number | null = null;
    if (priceText.trim()) {
      const parsed = parseCents(priceText);
      if (parsed === null || parsed > MAX_PRICE_CENTS) {
        tell('Check the price', 'Enter a price up to $1,000, like 4.99, or leave it blank.');
        return;
      }
      price_cents = parsed;
    }
    onAdd({ name: clean.slice(0, MAX_ITEM_NAME), aisle, packs, price_cents });
    reset();
  };

  return (
    <Card title="Add an item">
      <Field label="Name" placeholder="e.g. Paper towels" value={name} onChangeText={setName} maxLength={MAX_ITEM_NAME} autoFocus />
      <Field label="Price per pack (optional)" placeholder="4.99" value={priceText} onChangeText={setPriceText} keyboardType="decimal-pad" />
      <StepperRow title="How many" value={packs} min={MIN_PACKS} max={MAX_PACKS} onChange={setPacks} />
      <Choice label="Aisle" options={AISLES} value={aisle} onChange={setAisle} />
      <Row>
        <Button title="Cancel" kind="secondary" small onPress={reset} />
        <Spacer />
        <Button title="Add" small onPress={submit} disabled={!name.trim()} label="Add item" />
      </Row>
    </Card>
  );
}

function MealRow({ meal, open, busy, onToggle, onTimes }: {
  meal: ShoppingMeal;
  open: boolean;
  busy: boolean;
  onToggle: () => void;
  onTimes: (times: number) => void;
}) {
  const c = useColors();
  const off = meal.times === 0;
  const macro = `${Math.round(meal.kcal)} kcal · ${Math.round(meal.protein_g)} g protein`;
  return (
    <View>
      <Row gap={space.s} style={{ minHeight: 44, paddingVertical: space.xs }}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          accessibilityLabel={`${meal.name}, ${off ? 'off' : `${meal.times} times`}, ${macro}. ${open ? 'Close' : 'Details'}`}
          onPress={onToggle}
          style={({ pressed }) => [{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.xs, minHeight: 44 }, pressed && { opacity: 0.7 }]}
        >
          <View style={{ flex: 1 }}>
            <Text style={off ? { opacity: 0.45 } : undefined}>{meal.name}</Text>
            <Text size="small" tone="dim" style={off ? { opacity: 0.45 } : undefined}>{macro}</Text>
          </View>
          <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={c.dim} />
        </Pressable>
        <Stepper
          value={meal.times}
          min={0}
          max={MAX_MEAL_TIMES}
          label={`times per week for ${meal.name}`}
          format={(n) => (n === 0 ? 'Off' : `${n}×`)}
          onChange={onTimes}
          disabled={busy}
        />
      </Row>
      {open ? (
        <View style={{ gap: space.xs, paddingBottom: space.m }}>
          {meal.how ? <Text size="small">{meal.how}</Text> : null}
          {meal.ingredients.length ? (
            <View style={{ gap: 2 }}>
              <Text size="small" bold tone="dim">Per portion</Text>
              {meal.ingredients.map((ing, i) => <Text key={i} size="small" tone="dim">• {ing}</Text>)}
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
