/** Meal arithmetic. Item macros are totals for the item's grams, never per 100 g. */
import type { Food, FoodItem, Macros, Meal, MealIn, MenuPick, Slot } from '../api/types';

export const SLOTS: readonly { value: Slot; label: string }[] = [
  { value: 'breakfast', label: 'Breakfast' }, { value: 'lunch', label: 'Lunch' }, { value: 'dinner', label: 'Dinner' }, { value: 'snack', label: 'Snack' },
];
export const slotName = (s: Slot) => SLOTS.find((x) => x.value === s)?.label ?? s;

const MACROS = ['kcal', 'protein_g', 'carbs_g', 'fat_g', 'fiber_g'] as const;
export type MacroKey = (typeof MACROS)[number];

/** Same food, new amount. An item logged at 0 g has no ratio to scale by, so only its grams change. */
export function scaleItem(item: FoodItem, grams: number): FoodItem {
  if (!(grams >= 0)) return item;
  if (!(item.grams > 0)) return { ...item, grams };
  const f = grams / item.grams;
  const out = { ...item, grams };
  for (const k of MACROS) out[k] = (item[k] ?? 0) * f;
  return out;
}

export function totals(items: readonly Pick<FoodItem, MacroKey>[]): Macros {
  const t: Macros = { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: 0 };
  for (const i of items) for (const k of MACROS) t[k] += i[k] ?? 0;
  return t;
}

export function slotForHour(hour: number): Slot {
  if (hour >= 4 && hour < 11) return 'breakfast';
  if (hour >= 11 && hour < 15) return 'lunch';
  if (hour >= 17 && hour < 22) return 'dinner';
  return 'snack';
}

/** Food rows are per 100 g as eaten. */
export function itemFromFood(food: Food, grams: number): FoodItem {
  const f = grams / 100;
  return {
    name: food.name, food_id: food.id, grams, kcal: food.kcal * f, protein_g: food.protein_g * f, carbs_g: food.carbs_g * f,
    fat_g: food.fat_g * f, fiber_g: food.fiber_g * f, confidence: 'high',
  };
}

export function itemFromPick(pick: MenuPick): FoodItem {
  return {
    name: pick.name, grams: pick.grams, kcal: pick.kcal, protein_g: pick.protein_g, carbs_g: pick.carbs_g, fat_g: pick.fat_g,
    fiber_g: pick.fiber_g, confidence: pick.from_menu ? 'medium' : 'low',
  };
}

/** What another screen (the menu or Up next) hands the review plate as route params, as JSON. */
export type MealPrefill = { title: string; items: FoodItem[]; source: MealIn['source']; slot?: Slot; note?: string; basis?: string };
export type ResolvedPrefill = { title: string; slot: Slot; items: FoodItem[]; source: MealIn['source']; photo: null; note: string; basis?: string };

export const isSlot = (v: unknown): v is Slot => typeof v === 'string' && SLOTS.some((s) => s.value === v);

/** Uses a valid suggested slot, otherwise guesses from the current hour. */
export function validSlot(slot: unknown, hour: number): Slot {
  return isSlot(slot) ? slot : slotForHour(hour);
}

export function readPrefill(raw: string | undefined, hour = new Date().getHours()): ResolvedPrefill | null {
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as Partial<MealPrefill> | null;
    if (!p || typeof p !== 'object' || !Array.isArray(p.items)) return null;
    return {
      title: typeof p.title === 'string' ? p.title : '',
      slot: validSlot(p.slot, hour),
      items: p.items,
      source: p.source ?? 'manual',
      photo: null,
      note: typeof p.note === 'string' ? p.note : '',
      basis: typeof p.basis === 'string' ? p.basis : undefined,
    };
  } catch {
    return null;
  }
}

export const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

const ten = (n: number) => Math.max(0, Math.round(n / 10) * 10);
/**
 * "about 640 kcal, likely 520-800". The model's range belongs to its own total, so after the user edits
 * the plate the range moves with the new total instead of contradicting it.
 */
export function kcalEstimate(kcal: number, low: number, high: number, modelKcal: number): string {
  const f = modelKcal > 0 ? kcal / modelKcal : 1;
  const [lo, hi] = [ten(Math.min(low, high) * f), ten(Math.max(low, high) * f)];
  const about = `about ${Math.round(kcal)} kcal`;
  return lo < hi && kcal > 0 ? `${about}, likely ${lo}-${hi}` : about;
}

export const macroLine = (m: Macros) => `${Math.round(m.kcal)} kcal · ${gramsLine(m)}`;
export const gramsLine = (m: Macros) =>
  `${Math.round(m.protein_g)} g protein · ${Math.round(m.carbs_g)} g carbs · ${Math.round(m.fat_g)} g fat`;

export function toMealIn(m: Meal): MealIn {
  return { date: m.date, slot: m.slot, title: m.title, source: m.source, note: m.note, photo: m.photo ?? null, items: m.items };
}
export const repeatMeal = (m: Meal, date: string): MealIn => ({ ...toMealIn(m), date, source: 'repeat' });

export function bySlot(meals: readonly Meal[]): { slot: Slot; meals: Meal[]; totals: Macros }[] {
  return SLOTS.map(({ value }) => {
    const ms = meals.filter((m) => m.slot === value);
    return { slot: value, meals: ms, totals: totals(ms) };
  }).filter((g) => g.meals.length > 0);
}

/** The server's limits on an item (models.FoodItem). A queued save the server refuses is dropped, so these must hold before saving. */
const LIMITS: Record<'grams' | MacroKey, number> = { grams: 5000, kcal: 10000, protein_g: 1000, carbs_g: 1500, fat_g: 1000, fiber_g: 300 };

/** `errors` block saving. `warnings` are numbers that are possible but likely a typo, worth a second look. */
export function checkMeal(title: string, items: readonly FoodItem[]): { errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!title.trim()) errors.push('Give the meal a name.');
  if (title.trim().length > 200) errors.push('Shorten the meal name to 200 characters.');
  if (!items.length) errors.push('Add at least one food.');
  if (items.length > 60) errors.push('A meal can hold up to 60 foods. Split it into two.');
  for (const i of items) {
    const name = i.name.trim() || 'An item';
    if (!i.name.trim()) errors.push('Give every food a name.');
    for (const k of ['grams', ...MACROS] as const) {
      const v = i[k] ?? 0;
      if (!Number.isFinite(v) || v < 0) errors.push(`${name}: check the ${label(k)}.`);
      else if (v > LIMITS[k]) errors.push(`${name}: ${label(k)} can be at most ${LIMITS[k]}.`);
    }
    if (i.grams > 0) {
      if (i.kcal / i.grams > 9.5) warnings.push(`${name}: ${Math.round(i.kcal)} kcal in ${Math.round(i.grams)} g is more than pure fat.`);
      if (i.protein_g + i.carbs_g + i.fat_g > i.grams * 1.05) warnings.push(`${name}: the macros weigh more than the food.`);
    }
  }
  return { errors: [...new Set(errors)], warnings };
}

function label(k: 'grams' | MacroKey): string {
  return { grams: 'grams', kcal: 'calories', protein_g: 'protein', carbs_g: 'carbs', fat_g: 'fat', fiber_g: 'fiber' }[k];
}

/** Shows a number in an input without float noise: 152.40000001 → "152.4". */
export const numText = (n: number, places = 1) => String(Number(n.toFixed(places)));
