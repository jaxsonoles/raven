import { describe, expect, it } from 'vitest';

import type { ShoppingItem, ShoppingItemIn, ShoppingList, ShoppingMeal } from '@/api/types';
import {
  AISLES,
  DEFAULT_PREFS,
  aisleName,
  applyLocalOps,
  centsToInput,
  draftFromPrefs,
  formatCents,
  groupByAisle,
  groupMealsBySlot,
  itemDetailLine,
  markSent,
  opsFromQueue,
  parseCents,
  reconcileLocalOps,
  shoppingCardDetail,
  summarizeList,
  toShoppingPrefs,
  wholeDollars,
  type LocalOp,
} from './shopping';

const makeItem = (over: Partial<ShoppingItem> = {}): ShoppingItem => ({
  id: 'chicken-breast',
  name: 'Chicken breast',
  aisle: 'meat_fish',
  pack: '2 lb bag',
  need: '1.4 lb',
  packs: 2,
  suggested_packs: 2,
  price_cents: 399,
  price_is_yours: false,
  checked: false,
  at_home: false,
  own: false,
  meals: ['Chicken bowl'],
  note: '',
  ...over,
});

const makeList = (items: ShoppingItem[], over: Partial<ShoppingList> = {}): ShoppingList => ({
  id: 'list-1',
  date: '2026-12-17',
  created_at: '2026-12-17T00:00:00Z',
  budget_cents: 8000,
  people: 1,
  total_cents: 0,
  unpriced: 0,
  estimated: 0,
  kcal_per_day: 2100,
  protein_per_day: 165,
  summary: 'Simple high-protein week.',
  notes: [],
  warnings: [],
  meals: [],
  items,
  ...over,
});

describe('money parsing and formatting', () => {
  it('parses valid dollars text with exact integer maths', () => {
    expect(parseCents('80')).toBe(8000);
    expect(parseCents('80.5')).toBe(8050);
    expect(parseCents('80.50')).toBe(8050);
    expect(parseCents('$1,200.50')).toBe(120050);
    expect(parseCents('$ 80')).toBe(8000);
    expect(parseCents('0')).toBe(0);
    expect(parseCents('0.00')).toBe(0);
    expect(parseCents('.50')).toBe(50);
    expect(parseCents('0.05')).toBe(5);
    // Classic IEEE 754 float traps (1.15 * 100 = 114.99999999999999, 19.99 * 100 = 1998.9999999999998)
    expect(parseCents('1.15')).toBe(115);
    expect(parseCents('19.99')).toBe(1999);
    expect(parseCents('18.9')).toBe(1890);
    expect(parseCents('2.3')).toBe(230);
    expect(parseCents('35.85')).toBe(3585);
  });

  it('rejects blanks, junk, extra decimals, negatives and bad commas', () => {
    expect(parseCents('4,99')).toBe(499); // a comma-decimal number pad
    expect(parseCents('4,5')).toBe(450);
    expect(parseCents('1,000')).toBe(100000);
    for (const bad of ['', '   ', '$', '.', 'abc', '1.234', '-5', '-$5', '$-5', '+5', '1,2345', '1,,000', '1.2.3', '80.', '1e2']) {
      expect(parseCents(bad), bad).toBeNull();
    }
  });

  it('formats cents back cleanly', () => {
    expect(formatCents(0)).toBe('$0.00');
    expect(formatCents(7420)).toBe('$74.20');
    expect(formatCents(120050)).toBe('$1,200.50');
    expect(formatCents(115)).toBe('$1.15');
    expect(formatCents(-610)).toBe('-$6.10');
    expect(wholeDollars(7420)).toBe('$74');
    expect(wholeDollars(7450)).toBe('$75');
    expect(wholeDollars(8000)).toBe('$80');
    expect(wholeDollars(120050)).toBe('$1,201');
    expect(centsToInput(8000)).toBe('80');
    expect(centsToInput(8050)).toBe('80.50');
    expect(centsToInput(115)).toBe('1.15');
    expect(centsToInput(0)).toBe('0');
  });
});

describe('toShoppingPrefs', () => {
  it('converts a valid draft and folds in pending meal without duplicates', () => {
    const draft = {
      ...draftFromPrefs(DEFAULT_PREFS),
      budget: '$125.50',
      people: 2,
      breakfasts: 5,
      lunches: 5,
      dinners: 6,
      snacks: 10,
      preferred: ['  Chicken   burrito bowl ', 'overnight oats', 'chicken burrito bowl'],
      pendingMeal: '  Salmon tacos ',
      variety: 'repeat' as const,
      store: " Trader Joe's ",
      have: ' Olive oil, rice ',
      notes: ' No pork ',
    };
    const res = toShoppingPrefs(draft);
    expect(res).toEqual({
      prefs: {
        budget_cents: 12550,
        people: 2,
        breakfasts: 5,
        lunches: 5,
        dinners: 6,
        snacks: 10,
        preferred: ['Chicken burrito bowl', 'overnight oats', 'Salmon tacos'],
        variety: 'repeat',
        store: "Trader Joe's",
        have: 'Olive oil, rice',
        notes: 'No pork',
      },
    });
  });

  it('enforces all server contract limits with clear messages', () => {
    const base = draftFromPrefs(DEFAULT_PREFS);
    expect(toShoppingPrefs({ ...base, budget: '' })).toEqual({ problem: 'Enter a weekly budget, like 80 or 80.50.' });
    expect(toShoppingPrefs({ ...base, budget: '4.99' })).toEqual({ problem: 'Weekly budget must be between $5 and $2,000.' });
    expect(toShoppingPrefs({ ...base, budget: '2000.01' })).toEqual({ problem: 'Weekly budget must be between $5 and $2,000.' });
    expect(toShoppingPrefs({ ...base, people: 0 })).toEqual({ problem: 'People must be between 1 and 10.' });
    expect(toShoppingPrefs({ ...base, people: 11 })).toEqual({ problem: 'People must be between 1 and 10.' });
    expect(toShoppingPrefs({ ...base, breakfasts: 8 })).toEqual({ problem: 'Breakfasts must be between 0 and 7.' });
    expect(toShoppingPrefs({ ...base, snacks: 15 })).toEqual({ problem: 'Snacks must be between 0 and 14.' });
    expect(toShoppingPrefs({ ...base, breakfasts: 0, lunches: 0, dinners: 0, snacks: 0 })).toEqual({
      problem: 'Pick at least one meal to shop for.',
    });
    const twenty = Array.from({ length: 20 }, (_, i) => `Meal ${i + 1}`);
    expect('prefs' in toShoppingPrefs({ ...base, preferred: twenty })).toBe(true);
    expect(toShoppingPrefs({ ...base, preferred: twenty, pendingMeal: 'Meal 21' })).toEqual({
      problem: 'Keep preferred meals to 20 or fewer.',
    });
    expect(toShoppingPrefs({ ...base, preferred: ['a'.repeat(121)] })).toEqual({
      problem: 'Keep each meal under 120 characters.',
    });
    expect(toShoppingPrefs({ ...base, store: 'x'.repeat(61) })).toEqual({
      problem: 'Keep the store name under 60 characters.',
    });
    expect(toShoppingPrefs({ ...base, have: 'x'.repeat(501) })).toEqual({
      problem: 'Keep what you already have under 500 characters.',
    });
    expect(toShoppingPrefs({ ...base, notes: 'x'.repeat(501) })).toEqual({
      problem: 'Keep notes under 500 characters.',
    });
  });
});

describe('applyLocalOps, reconcileLocalOps and summarizeList', () => {
  it('overlays patches, adds and deletes and computes totals, in-cart, left/over, unpriced and estimated', () => {
    const a = makeItem({ id: 'chicken', packs: 2, suggested_packs: 2, price_cents: 1500, price_is_yours: false, checked: false });
    const b = makeItem({ id: 'rice', name: 'Rice', aisle: 'grains', packs: 1, suggested_packs: 1, price_cents: 600, price_is_yours: true, checked: true });
    const c = makeItem({ id: 'oil', name: 'Olive oil', aisle: 'condiments', packs: 1, price_cents: 900, at_home: true });
    const list = makeList([a, b, c], { budget_cents: 5000 });

    const ops: LocalOp[] = [
      { opId: 1, listId: 'list-1', itemId: 'chicken', kind: 'patch', patch: { packs: 3, checked: true } },
      {
        opId: 2,
        listId: 'list-1',
        itemId: 'own-1',
        kind: 'add',
        item: makeItem({ id: 'own-1', name: 'Sparkling water', aisle: 'drinks', pack: '', need: '', packs: 1, suggested_packs: null, price_cents: null, price_is_yours: false, own: true, meals: [] }),
      },
      { opId: 3, listId: 'list-1', itemId: 'own-2', kind: 'add', item: makeItem({ id: 'own-2', name: 'Soap', own: true, price_cents: 400, price_is_yours: true, packs: 1 }) },
      { opId: 4, listId: 'list-1', itemId: 'own-2', kind: 'delete' },
    ];

    const merged = applyLocalOps(list, ops);
    expect(merged.items.map((x) => x.id)).toEqual(['chicken', 'rice', 'oil', 'own-1']);
    expect(merged.total_cents).toBe(5100); // 3*1500 + 1*600 (oil at_home, own-1 unpriced, own-2 deleted)
    expect(merged.unpriced).toBe(1);
    expect(merged.estimated).toBe(1); // chicken is priced & !price_is_yours

    const s = summarizeList(merged);
    expect(s).toEqual({
      total_cents: 5100,
      in_cart_cents: 5100,
      in_cart_count: 2,
      to_buy_count: 3,
      at_home_count: 1,
      unpriced: 1,
      estimated: 1,
      left_cents: 0,
      over_cents: 100,
      over: true,
    });
  });

  it('resets packs to suggested_packs and resets price_is_yours on null patch', () => {
    const item = makeItem({ id: 'eggs', packs: 3, suggested_packs: 2, price_cents: 550, price_is_yours: true });
    const list = makeList([item], { budget_cents: 2000 });
    const merged = applyLocalOps(list, [
      { opId: 1, listId: 'list-1', itemId: 'eggs', kind: 'patch', patch: { packs: null, price_cents: null } },
    ]);
    expect(merged.items[0]!.packs).toBe(2);
    expect(merged.items[0]!.price_is_yours).toBe(false);
    expect(merged.estimated).toBe(1);
    const s = summarizeList(merged);
    expect(s.over).toBe(false);
    expect(s.left_cents).toBe(900);
  });

  const patch = (opId: number, itemId: string, p: ShoppingItemIn, sentAt?: number): LocalOp => ({ opId, listId: 'list-1', itemId, sentAt, kind: 'patch', patch: p });
  const ids = (ops: readonly LocalOp[]) => ops.map((o) => o.opId);

  it('keeps a change until a read that started after it was sent', () => {
    const ops = [patch(1, 'a', { checked: true }), patch(2, 'b', { checked: true }), patch(3, 'a', { checked: false })];
    expect(ids(reconcileLocalOps(ops, 'list-1', 99))).toEqual([1, 2, 3]); // nothing sent yet: no read can include them
    const sent = markSent(ops, 'list-1', 'a', 10); // the oldest on that item, as they're sent in order
    expect(sent.map((o) => o.sentAt)).toEqual([10, undefined, undefined]);
    expect(ids(reconcileLocalOps(sent, 'list-1', 10))).toEqual([1, 2, 3]); // a read already under way may have missed it
    expect(ids(reconcileLocalOps(sent, 'list-1', 11))).toEqual([2, 3]);
    expect(markSent(ops, 'list-1', 'zzz', 5)).toEqual(ops);
  });

  it('lets the server take a tick back when more is needed now', () => {
    // Ticked at 1 pack, then people went to 3: the server shows it unticked. The old tick must not stay on screen.
    const server = makeList([makeItem({ id: 'a', packs: 3, checked: false, note: 'You ticked 1. Now 3 are needed.' })]);
    const left = reconcileLocalOps([patch(1, 'a', { checked: true }, 10)], 'list-1', 12);
    expect(applyLocalOps(server, left).items[0]!.checked).toBe(false);
  });

  it('drops ops for a different list', () => {
    expect(reconcileLocalOps([patch(1, 'a', { checked: true })], 'new-list', 1)).toEqual([]);
    expect(reconcileLocalOps([patch(1, 'a', { checked: true })], undefined, 1)).toEqual([]);
  });
});

describe('grouping and display helpers', () => {
  it('groups items in shop aisle order, ticked ones staying put, at-home apart', () => {
    const items = [
      makeItem({ id: '1', name: 'Soda', aisle: 'drinks', checked: false }),
      makeItem({ id: '2', name: 'Apples', aisle: 'produce', checked: true }),
      makeItem({ id: '3', name: 'Spinach', aisle: 'produce', checked: false }),
      makeItem({ id: '4', name: 'Salt', aisle: 'condiments', at_home: true }),
      makeItem({ id: '5', name: 'Garlic', aisle: 'produce', at_home: true }),
      makeItem({ id: '6', name: 'Bananas', aisle: 'produce', checked: false }),
    ];
    const { aisles, atHome } = groupByAisle(items);
    expect(aisles.map((g) => g.aisle)).toEqual(['produce', 'drinks']);
    expect(aisles[0]!.label).toBe('Produce');
    expect(aisles[0]!.items.map((x) => x.id)).toEqual(['2', '3', '6']);
    expect(atHome.map((x) => x.id)).toEqual(['5', '4']);
    expect(AISLES.map((a) => a.value)).toEqual([
      'produce', 'meat_fish', 'dairy_eggs', 'bakery', 'grains', 'canned', 'frozen', 'condiments', 'snacks', 'drinks', 'other',
    ]);
    expect(aisleName('meat_fish')).toBe('Meat & fish');
  });

  it('groups meals by slot order and formats detail lines', () => {
    const meals: ShoppingMeal[] = [
      { id: 'd1', name: 'Salmon bowl', slot: 'dinner', times: 3, preferred: true, how: 'Bake it.', kcal: 650, protein_g: 48, ingredients: [] },
      { id: 'b1', name: 'Oats', slot: 'breakfast', times: 5, preferred: false, how: 'Boil.', kcal: 420, protein_g: 30, ingredients: [] },
    ];
    expect(groupMealsBySlot(meals).map((g) => g.slot)).toEqual(['breakfast', 'dinner']);

    expect(itemDetailLine(makeItem())).toBe('2 × 2 lb bag · $7.98 · need 1.4 lb');
    expect(itemDetailLine(makeItem({ pack: '', need: '', packs: 1, price_cents: null, own: true }))).toBe('No price');
    expect(itemDetailLine(makeItem({ pack: '', need: '', packs: 3, price_cents: 250, own: true }))).toBe('Qty 3 · $7.50');
    expect(itemDetailLine(makeItem({ pack: 'each', need: '11', packs: 11, price_cents: 27 }))).toBe('Qty 11 · $2.97 · need 11');
    expect(itemDetailLine(makeItem({ pack: '1 can', need: '2', packs: 2, price_cents: 88 }))).toBe('2 × can · $1.76 · need 2');
    expect(itemDetailLine(makeItem({ pack: '1 lb bag', packs: 2 }))).toContain('2 × 1 lb bag');

    expect(shoppingCardDetail(null)).toBe('Plan a week from your budget');
    const list = makeList([
      makeItem({ id: '1', packs: 1, price_cents: 7420, checked: true }),
      makeItem({ id: '2', packs: 1, price_cents: 0, checked: false }),
    ], { budget_cents: 8000 });
    expect(shoppingCardDetail(list)).toBe('$74 of $80 · 1 of 2 in cart');
  });
});

describe('changes still queued from an earlier visit', () => {
  const own = 'own-7b0e8a54-1a53-4f6c-9d55-3b4f3c1d2e10';
  const jobs = [
    { method: 'PUT', path: '/meals/abc', body: {} },
    { method: 'PUT', path: '/shopping/list-1/items/chicken-breast', body: { checked: true } },
    { method: 'PUT', path: `/shopping/list-1/items/${own}`, body: { name: 'Paper towels', aisle: 'other', packs: 2, price_cents: 899 } },
    { method: 'PUT', path: `/shopping/list-1/items/${own}`, body: { checked: true } },
    { method: 'PUT', path: '/shopping/list-9/items/chicken-breast', body: { packs: 9 } },
  ];

  it('shows over the cached list, then goes once the server has them', () => {
    const cached = makeList([makeItem()]);
    const ops = opsFromQueue(jobs, 5);
    expect(ops.map((o) => o.opId)).toEqual([5, 6, 7, 8]);
    const kept = reconcileLocalOps(ops, 'list-1', 0);
    const shown = applyLocalOps(cached, kept);
    expect(shown.items.map((i) => [i.name, i.packs, i.checked])).toEqual([['Chicken breast', 2, true], ['Paper towels', 2, true]]);
    expect(shown.total_cents).toBe(2 * 399 + 2 * 899);
    const sent = ['chicken-breast', own, own].reduce((o, id) => markSent(o, 'list-1', id, 20), kept);
    expect(reconcileLocalOps(sent, 'list-1', 21)).toEqual([]);
  });

  it('keeps a removed item gone', () => {
    const cached = makeList([makeItem({ id: own, own: true })]);
    const ops = opsFromQueue([{ method: 'DELETE', path: `/shopping/list-1/items/${own}` }], 1);
    expect(applyLocalOps(cached, reconcileLocalOps(ops, 'list-1', 0)).items).toEqual([]);
  });
});
