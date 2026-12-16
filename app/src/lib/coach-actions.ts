/** What the coach already did for you (saved a meal or a weight), and small helpers for showing a chat. Malformed actions are dropped. */
import type { ChatMessage, Macros, Slot } from '@/api/types';

export type MealAction = { type: 'meal'; id: string; removed: boolean; date: string; slot: Slot; title: string } & Pick<Macros, 'kcal' | 'protein_g'>;
export type WeightAction = { type: 'weight'; date: string; kg: number; previous_kg: number | null; removed: boolean };
export type CoachAction = MealAction | WeightAction;

const SLOTS: readonly string[] = ['breakfast', 'lunch', 'dinner', 'snack'];
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown) => (typeof v === 'string' ? v : '');

export function readActions(raw: readonly Record<string, unknown>[] | undefined): CoachAction[] {
  const out: CoachAction[] = [];
  for (const a of raw ?? []) {
    const removed = a.removed === true;
    if (a.type === 'weight') {
      const kg = num(a.kg);
      if (kg !== null && str(a.date)) out.push({ type: 'weight', date: str(a.date), kg, previous_kg: num(a.previous_kg), removed });
    } else if (a.type === 'meal' && str(a.id) && (removed || num(a.kcal) !== null)) {
      out.push({ type: 'meal', id: str(a.id), removed, date: str(a.date), slot: (SLOTS.includes(str(a.slot)) ? a.slot : 'snack') as Slot, title: str(a.title) || 'Meal', kcal: num(a.kcal) ?? 0, protein_g: num(a.protein_g) ?? 0 });
    }
  }
  return out;
}

/** The [1] marks stay out of the text; a Sources link under the reply opens them all. */
export const withoutCitations = (text: string) => text.replace(/[ \t]*\[\d+(?:\s*,\s*\d+)*\](?!\()/g, '');

/** The server deletes a chat this long after its last message. Hiding it here too keeps a copy cached on the phone from reappearing. */
export const CHAT_MINUTES = 30;
export function fresh(messages: ChatMessage[], now = Date.now()): ChatMessage[] {
  const last = messages[messages.length - 1];
  return last && now - Date.parse(last.created_at) <= CHAT_MINUTES * 60_000 ? messages : [];
}

/** Message ids can be reused once a chat is deleted on the server, so the timestamp is part of the key. */
export const messageKey = (m: Pick<ChatMessage, 'id' | 'created_at'>) => `${m.id}@${m.created_at}`;

/** True once the server has answered the message sent with this `meal_id`. */
export const wasAnswered = (messages: readonly ChatMessage[], mealId: string) =>
  messages.some((m) => m.actions?.some((a) => a.type === 'sent' && a.id === mealId));
