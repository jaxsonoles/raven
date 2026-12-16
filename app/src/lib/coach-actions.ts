/** Reads the loosely typed `actions` the coach attaches to a reply. Anything malformed is dropped. */
import type { FoodItem, Slot } from '@/api/types';

export type FoodAction = { type: 'log_food'; title: string; slot: Slot; items: FoodItem[] };
export type WeightAction = { type: 'log_weight'; kg: number };
export type CoachAction = FoodAction | WeightAction;

const SLOTS: readonly string[] = ['breakfast', 'lunch', 'dinner', 'snack'];
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export function readActions(raw: readonly Record<string, unknown>[] | undefined): CoachAction[] {
  const out: CoachAction[] = [];
  for (const a of raw ?? []) {
    if (a.type === 'log_weight') {
      const kg = num(a.kg);
      if (kg !== null && kg >= 30 && kg <= 350) out.push({ type: 'log_weight', kg });
    } else if (a.type === 'log_food' && Array.isArray(a.items)) {
      // Missing macros become 0 so the meal is one the server accepts; a refused queued save would be lost.
      const items = (a.items as Record<string, unknown>[])
        .filter((i) => i && typeof i.name === 'string' && num(i.kcal) !== null && num(i.grams) !== null)
        .map((i) => ({ ...i, protein_g: num(i.protein_g) ?? 0, carbs_g: num(i.carbs_g) ?? 0, fat_g: num(i.fat_g) ?? 0, fiber_g: num(i.fiber_g) ?? 0 })) as unknown as FoodItem[];
      if (items.length) out.push({ type: 'log_food', title: typeof a.title === 'string' && a.title.trim() ? a.title.slice(0, 200) : items[0]!.name, slot: (SLOTS.includes(a.slot as string) ? a.slot : 'snack') as Slot, items });
    }
  }
  return out;
}

/** Message ids can be reused after the chat is cleared on the server, so the timestamp is part of the key. */
export const handledKey = (m: { id: number; created_at: string }, type: CoachAction['type']) => `${m.id}@${m.created_at}:${type}`;
