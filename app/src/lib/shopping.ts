/** Pure shopping-list maths, validation, grouping and optimistic item overlay. Money is whole US cents everywhere. */
import type { Aisle, ShoppingItem, ShoppingItemIn, ShoppingList, ShoppingMeal, ShoppingPrefs, Slot } from '../api/types';
import { SLOTS } from './food';

export const SHOPPING_TIMEOUT_MS = 320_000;
export const MIN_BUDGET_CENTS = 500;
export const MAX_BUDGET_CENTS = 200_000;
export const MIN_PEOPLE = 1;
export const MAX_PEOPLE = 10;
export const MAX_PREFERRED = 20;
export const MAX_MEAL_NAME = 120;
export const MAX_STORE = 60;
export const MAX_HAVE = 500;
export const MAX_NOTES = 500;
export const MAX_ITEM_NAME = 80;
export const MIN_PACKS = 1;
export const MAX_PACKS = 99;
export const MAX_PRICE_CENTS = 100_000;
export const MAX_MEAL_TIMES = 14;
export const MAX_REVISE_TEXT = 1000;

export const AISLES: readonly { value: Aisle; label: string }[] = [
  { value: 'produce', label: 'Produce' },
  { value: 'meat_fish', label: 'Meat & fish' },
  { value: 'dairy_eggs', label: 'Dairy & eggs' },
  { value: 'bakery', label: 'Bakery' },
  { value: 'grains', label: 'Grains' },
  { value: 'canned', label: 'Canned' },
  { value: 'frozen', label: 'Frozen' },
  { value: 'condiments', label: 'Condiments' },
  { value: 'snacks', label: 'Snacks' },
  { value: 'drinks', label: 'Drinks' },
  { value: 'other', label: 'Other' },
];
const AISLE_LABEL = new Map<Aisle, string>(AISLES.map((a) => [a.value, a.label]));
const AISLE_ORDER = new Map<Aisle, number>(AISLES.map((a, i) => [a.value, i]));
export const aisleName = (a: Aisle): string => AISLE_LABEL.get(a) ?? a;

export const VARIETY_OPTIONS: readonly { value: ShoppingPrefs['variety']; label: string }[] = [
  { value: 'repeat', label: 'Repeat meals' },
  { value: 'some', label: 'Some variety' },
  { value: 'different', label: 'Different every day' },
];

export const DEFAULT_PREFS: ShoppingPrefs = {
  budget_cents: 10000,
  people: 1,
  breakfasts: 7,
  lunches: 7,
  dinners: 7,
  snacks: 7,
  preferred: [],
  variety: 'some',
  store: '',
  have: '',
  notes: '',
};

// --- money (integer maths only) ------------------------------------------------------------------
const MONEY_RE = /^(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?|\.\d{1,2})$/;

/** Parses dollars text ("80", "80.5", "$1,200.50") into non-negative whole cents using integer maths. */
export function parseCents(text: string): number | null {
  const s = text.trim().replace(/^\$\s*/, '').replace(/^(\d*),(\d{1,2})$/, '$1.$2'); // "4,99": some phones' number pads only have a comma
  if (!s || !MONEY_RE.test(s)) return null;
  const [whole = '', frac = ''] = s.replace(/,/g, '').split('.');
  const dollars = whole ? Number.parseInt(whole, 10) : 0;
  const cents = frac ? Number.parseInt(frac.padEnd(2, '0'), 10) : 0;
  if (!Number.isSafeInteger(dollars) || dollars > 90_000_000_000_000) return null;
  const total = dollars * 100 + cents;
  return Number.isSafeInteger(total) ? total : null;
}

function withCommas(n: number): string {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** Whole cents as "$74.20" or "$1,200.50". */
export function formatCents(cents: number): string {
  const neg = cents < 0;
  const n = Math.abs(Math.round(cents));
  const d = Math.floor(n / 100);
  const c = n % 100;
  return `${neg ? '-' : ''}$${withCommas(d)}.${String(c).padStart(2, '0')}`;
}

/** Whole cents rounded to the nearest dollar with integer maths: 7420 → "$74", 7450 → "$75". */
export function wholeDollars(cents: number): string {
  const neg = cents < 0;
  const n = Math.abs(Math.round(cents));
  return `${neg ? '-' : ''}$${withCommas(Math.floor((n + 50) / 100))}`;
}

/** Whole cents as plain input text: 8000 → "80", 8050 → "80.50". */
export function centsToInput(cents: number): string {
  const n = Math.max(0, Math.round(cents));
  const d = Math.floor(n / 100);
  const c = n % 100;
  return c === 0 ? String(d) : `${d}.${String(c).padStart(2, '0')}`;
}

// --- preferences form ----------------------------------------------------------------------------
export type ShoppingPrefsDraft = {
  budget: string;
  people: number;
  breakfasts: number;
  lunches: number;
  dinners: number;
  snacks: number;
  preferred: string[];
  pendingMeal?: string;
  variety: ShoppingPrefs['variety'];
  store: string;
  have: string;
  notes: string;
};

export function draftFromPrefs(p: ShoppingPrefs): ShoppingPrefsDraft {
  return {
    budget: centsToInput(p.budget_cents),
    people: p.people,
    breakfasts: p.breakfasts,
    lunches: p.lunches,
    dinners: p.dinners,
    snacks: p.snacks,
    preferred: [...p.preferred],
    variety: p.variety,
    store: p.store,
    have: p.have,
    notes: p.notes,
  };
}

/** Collapses spaces, drops blanks and case-insensitive repeats while keeping order. */
export function tidyPreferred(list: readonly string[], pending?: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of pending !== undefined ? [...list, pending] : list) {
    const clean = raw.trim().replace(/\s+/g, ' ');
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

/** Validates a setup draft against the server contract and returns the first problem in plain words. */
export function toShoppingPrefs(d: ShoppingPrefsDraft): { prefs: ShoppingPrefs } | { problem: string } {
  const budget_cents = parseCents(d.budget);
  if (budget_cents === null) return { problem: 'Enter a weekly budget, like 80 or 80.50.' };
  if (budget_cents < MIN_BUDGET_CENTS || budget_cents > MAX_BUDGET_CENTS) {
    return { problem: 'Weekly budget must be between $5 and $2,000.' };
  }
  if (!Number.isInteger(d.people) || d.people < MIN_PEOPLE || d.people > MAX_PEOPLE) {
    return { problem: 'People must be between 1 and 10.' };
  }
  if (!Number.isInteger(d.breakfasts) || d.breakfasts < 0 || d.breakfasts > 7) {
    return { problem: 'Breakfasts must be between 0 and 7.' };
  }
  if (!Number.isInteger(d.lunches) || d.lunches < 0 || d.lunches > 7) {
    return { problem: 'Lunches must be between 0 and 7.' };
  }
  if (!Number.isInteger(d.dinners) || d.dinners < 0 || d.dinners > 7) {
    return { problem: 'Dinners must be between 0 and 7.' };
  }
  if (!Number.isInteger(d.snacks) || d.snacks < 0 || d.snacks > 14) {
    return { problem: 'Snacks must be between 0 and 14.' };
  }
  if (d.breakfasts + d.lunches + d.dinners + d.snacks === 0) {
    return { problem: 'Pick at least one meal to shop for.' };
  }
  const preferred = tidyPreferred(d.preferred, d.pendingMeal);
  if (preferred.length > MAX_PREFERRED) {
    return { problem: `Keep preferred meals to ${MAX_PREFERRED} or fewer.` };
  }
  if (preferred.some((m) => m.length > MAX_MEAL_NAME)) {
    return { problem: `Keep each meal under ${MAX_MEAL_NAME} characters.` };
  }
  if (d.variety !== 'repeat' && d.variety !== 'some' && d.variety !== 'different') {
    return { problem: 'Pick a variety option.' };
  }
  const store = d.store.trim();
  if (store.length > MAX_STORE) return { problem: `Keep the store name under ${MAX_STORE} characters.` };
  const have = d.have.trim();
  if (have.length > MAX_HAVE) return { problem: `Keep what you already have under ${MAX_HAVE} characters.` };
  const notes = d.notes.trim();
  if (notes.length > MAX_NOTES) return { problem: `Keep notes under ${MAX_NOTES} characters.` };

  return {
    prefs: {
      budget_cents,
      people: d.people,
      breakfasts: d.breakfasts,
      lunches: d.lunches,
      dinners: d.dinners,
      snacks: d.snacks,
      preferred,
      variety: d.variety,
      store,
      have,
      notes,
    },
  };
}

export const prefsKey = (p: ShoppingPrefs): string => JSON.stringify(p);

// --- optimistic local item changes ---------------------------------------------------------------
export type LocalOp = {
  opId: number;
  listId: string;
  itemId: string;
  settled: boolean;
} & (
  | { kind: 'patch'; patch: ShoppingItemIn }
  | { kind: 'add'; item: ShoppingItem }
  | { kind: 'delete' }
);

/** Own items as the user entered them, before the server has them. */
export function ownItem(id: string, b: ShoppingItemIn): ShoppingItem {
  return applyItemPatch({
    id, name: '', aisle: 'other', pack: '', need: '', packs: 1, suggested_packs: null, price_cents: null, price_is_yours: false,
    checked: false, at_home: false, own: true, meals: [], note: '',
  }, b);
}

/**
 * Item changes still in the offline queue, for a screen opened again with no signal: the cached list doesn't have them yet.
 * They count as settled, so each goes as soon as the server's copy includes it.
 */
export function opsFromQueue(jobs: readonly { method: string; path: string; body?: unknown }[], firstId: number): LocalOp[] {
  const out: LocalOp[] = [];
  for (const j of jobs) {
    const m = /^\/shopping\/([^/]+)\/items\/([^/]+)$/.exec(j.path);
    if (!m) continue;
    const base = { opId: firstId + out.length, listId: m[1]!, itemId: decodeURIComponent(m[2]!), settled: true };
    const body = (j.body ?? {}) as ShoppingItemIn;
    if (j.method === 'DELETE') out.push({ ...base, kind: 'delete' });
    else if (body.name) out.push({ ...base, kind: 'add', item: ownItem(base.itemId, body) });
    else out.push({ ...base, kind: 'patch', patch: body });
  }
  return out;
}

export function applyItemPatch(item: ShoppingItem, patch: ShoppingItemIn): ShoppingItem {
  const next: ShoppingItem = { ...item };
  if (patch.name !== undefined && patch.name !== null) next.name = patch.name;
  if (patch.aisle !== undefined && patch.aisle !== null) next.aisle = patch.aisle;
  if (patch.checked !== undefined && patch.checked !== null) next.checked = patch.checked;
  if (patch.at_home !== undefined && patch.at_home !== null) next.at_home = patch.at_home;
  if ('packs' in patch && patch.packs !== undefined) {
    next.packs = patch.packs === null ? (item.suggested_packs ?? item.packs) : patch.packs;
  }
  if ('price_cents' in patch && patch.price_cents !== undefined) {
    if (patch.price_cents === null) {
      next.price_is_yours = false;
      if (item.own) next.price_cents = null;
    } else {
      next.price_cents = patch.price_cents;
      next.price_is_yours = true;
    }
  }
  return next;
}

/** Applies queued/in-flight local item changes onto a server list and recalculates its summary numbers. */
export function applyLocalOps(list: ShoppingList, ops: readonly LocalOp[]): ShoppingList {
  const relevant = ops.filter((o) => o.listId === list.id);
  if (!relevant.length) return list;
  let items = list.items.slice();
  for (const op of relevant) {
    if (op.kind === 'add') {
      const idx = items.findIndex((x) => x.id === op.itemId);
      if (idx >= 0) items[idx] = op.item;
      else items.push(op.item);
    } else if (op.kind === 'patch') {
      items = items.map((x) => (x.id === op.itemId ? applyItemPatch(x, op.patch) : x));
    } else {
      items = items.filter((x) => x.id !== op.itemId);
    }
  }
  const stats = computeTotals(items);
  return { ...list, items, total_cents: stats.total_cents, unpriced: stats.unpriced, estimated: stats.estimated };
}

function groupMatchesServer(serverList: ShoppingList, itemId: string, group: readonly LocalOp[]): boolean {
  const last = group[group.length - 1]!;
  const serverItem = serverList.items.find((x) => x.id === itemId);
  if (last.kind === 'delete') return !serverItem;

  // Fold the group's expectations from the most recent add (if any) plus all subsequent patches.
  let mustExist = false;
  const expected: ShoppingItemIn = {};
  for (const op of group) {
    if (op.kind === 'add') {
      mustExist = true;
      expected.name = op.item.name;
      expected.aisle = op.item.aisle;
      expected.packs = op.item.packs;
      expected.price_cents = op.item.price_cents;
      expected.checked = op.item.checked;
      expected.at_home = op.item.at_home;
    } else if (op.kind === 'patch') {
      for (const [k, v] of Object.entries(op.patch)) {
        if (v !== undefined) (expected as Record<string, unknown>)[k] = v;
      }
    }
  }
  if (!serverItem) return !mustExist;
  if (expected.name !== undefined && expected.name !== null && serverItem.name !== expected.name) return false;
  if (expected.aisle !== undefined && expected.aisle !== null && serverItem.aisle !== expected.aisle) return false;
  if (expected.checked !== undefined && expected.checked !== null && serverItem.checked !== expected.checked) return false;
  if (expected.at_home !== undefined && expected.at_home !== null && serverItem.at_home !== expected.at_home) return false;
  if ('packs' in expected && expected.packs !== undefined) {
    if (expected.packs === null) {
      if (serverItem.suggested_packs !== null && serverItem.packs !== serverItem.suggested_packs) return false;
    } else if (serverItem.packs !== expected.packs) {
      return false;
    }
  }
  if ('price_cents' in expected && expected.price_cents !== undefined) {
    if (expected.price_cents === null) {
      if (serverItem.price_is_yours) return false;
      if (serverItem.own && serverItem.price_cents !== null) return false;
    } else if (serverItem.price_cents !== expected.price_cents || !serverItem.price_is_yours) {
      return false;
    }
  }
  return true;
}

/** Keeps each item's local changes until every op on that item has settled AND the server copy includes them. */
export function reconcileLocalOps(serverList: ShoppingList | null, ops: readonly LocalOp[]): LocalOp[] {
  if (!serverList || !ops.length) return [];
  const forList = ops.filter((o) => o.listId === serverList.id);
  if (!forList.length) return [];
  const byItem = new Map<string, LocalOp[]>();
  for (const op of forList) {
    const arr = byItem.get(op.itemId);
    if (arr) arr.push(op);
    else byItem.set(op.itemId, [op]);
  }
  const keepIds = new Set<string>();
  for (const [itemId, group] of byItem) {
    if (group.some((o) => !o.settled) || !groupMatchesServer(serverList, itemId, group)) {
      keepIds.add(itemId);
    }
  }
  return forList.filter((o) => keepIds.has(o.itemId));
}

// --- totals & grouping ---------------------------------------------------------------------------
function computeTotals(items: readonly ShoppingItem[]) {
  let total_cents = 0;
  let in_cart_cents = 0;
  let in_cart_count = 0;
  let to_buy_count = 0;
  let at_home_count = 0;
  let unpriced = 0;
  let estimated = 0;
  for (const i of items) {
    if (i.at_home) {
      at_home_count += 1;
      continue;
    }
    to_buy_count += 1;
    if (i.checked) in_cart_count += 1;
    if (i.price_cents === null) {
      unpriced += 1;
    } else {
      const line = i.packs * i.price_cents;
      total_cents += line;
      if (i.checked) in_cart_cents += line;
      if (!i.price_is_yours) estimated += 1;
    }
  }
  return { total_cents, in_cart_cents, in_cart_count, to_buy_count, at_home_count, unpriced, estimated };
}

export type ListSummary = {
  total_cents: number;
  in_cart_cents: number;
  in_cart_count: number;
  to_buy_count: number;
  at_home_count: number;
  unpriced: number;
  estimated: number;
  left_cents: number;
  over_cents: number;
  over: boolean;
};

export function summarizeList(list: ShoppingList): ListSummary {
  const t = computeTotals(list.items);
  const diff = list.budget_cents - t.total_cents;
  return {
    ...t,
    left_cents: diff >= 0 ? diff : 0,
    over_cents: diff < 0 ? -diff : 0,
    over: diff < 0,
  };
}

export type AisleGroup = { aisle: Aisle; label: string; items: ShoppingItem[] };

/** Groups items to buy in shop aisle order and separates at-home items. */
export function groupByAisle(items: readonly ShoppingItem[]): { aisles: AisleGroup[]; atHome: ShoppingItem[] } {
  const buckets = new Map<Aisle, ShoppingItem[]>();
  const atHome: ShoppingItem[] = [];
  for (const item of items) {
    if (item.at_home) {
      atHome.push(item);
      continue;
    }
    const list = buckets.get(item.aisle);
    if (list) list.push(item);
    else buckets.set(item.aisle, [item]);
  }
  const aisles: AisleGroup[] = [];
  for (const { value, label } of AISLES) {
    const group = buckets.get(value);
    if (!group?.length) continue;
    aisles.push({ aisle: value, label, items: group });
  }
  atHome.sort((a, b) => (AISLE_ORDER.get(a.aisle) ?? 99) - (AISLE_ORDER.get(b.aisle) ?? 99));
  return { aisles, atHome };
}

export function groupMealsBySlot(meals: readonly ShoppingMeal[]): { slot: Slot; label: string; meals: ShoppingMeal[] }[] {
  return SLOTS.map(({ value, label }) => ({
    slot: value,
    label,
    meals: meals.filter((m) => m.slot === value),
  })).filter((g) => g.meals.length > 0);
}

/** Compact item subtitle: "2 × 2 lb bag · $7.98 · need 1.4 lb". */
export function itemDetailLine(item: ShoppingItem): string {
  const qty = item.pack && item.pack !== 'each' ? `${item.packs} × ${item.pack}` : item.pack || item.packs > 1 ? `Qty ${item.packs}` : '';
  const price = item.price_cents !== null ? formatCents(item.packs * item.price_cents) : 'No price';
  const need = item.need ? `need ${item.need}` : '';
  return [qty, price, need].filter(Boolean).join(' · ');
}

/** One-line summary for the Food tab card. */
export function shoppingCardDetail(list: ShoppingList | null): string {
  if (!list) return 'Plan a week from your budget';
  const s = summarizeList(list);
  const money = `${wholeDollars(s.total_cents)} of ${wholeDollars(list.budget_cents)}`;
  return s.to_buy_count > 0 ? `${money} · ${s.in_cart_count} of ${s.to_buy_count} in cart` : money;
}
