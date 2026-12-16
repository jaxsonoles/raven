/** What the coach already did for you (saved a meal or a weight, changed supplements or settings), and small helpers for showing a chat. Malformed actions are dropped. */
import type { ChatMessage, Macros, Slot } from '@/api/types';
import { showTime } from './reminders';
import { shortDose } from './supplement-info';

export type MealAction = { type: 'meal'; id: string; removed: boolean; date: string; slot: Slot; title: string } & Pick<Macros, 'kcal' | 'protein_g'>;
export type WeightAction = { type: 'weight'; date: string; kg: number; previous_kg: number | null; removed: boolean };
/** `message_id` and `index` are what POST /coach/undo takes. `undone` is set when it's back as it was, as opposed to changed since. */
type Change = { message_id: number; index: number; removed: boolean; undone: boolean };
export type StackAction = Change & { type: 'stack'; id: string; op: 'add' | 'update' | 'remove' | 'taken'; date: string; name: string; dose: string; auto: boolean; remind_at: string | null };
export type SettingAction = Change & { type: 'setting'; field: string; label: string; value: string; was: string };
export type CoachAction = MealAction | WeightAction | StackAction | SettingAction;
export type ChangeAction = StackAction | SettingAction;

const SLOTS: readonly string[] = ['breakfast', 'lunch', 'dinner', 'snack'];
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const OPS: readonly string[] = ['add', 'update', 'remove', 'taken'];

export function readActions(raw: readonly Record<string, unknown>[] | undefined, messageId = -1): CoachAction[] {
  const out: CoachAction[] = [];
  for (const a of raw ?? []) {
    const removed = a.removed === true;
    const index = num(a.index);
    const change = { message_id: messageId, index: index ?? -1, removed, undone: a.undone === true };
    if (a.type === 'stack' && index !== null && str(a.id) && OPS.includes(str(a.op))) {
      out.push({ type: 'stack', ...change, id: str(a.id), op: a.op as StackAction['op'], date: str(a.date), name: str(a.name) || str(a.id), dose: str(a.dose), auto: a.auto === true, remind_at: str(a.remind_at) || null });
    } else if (a.type === 'setting' && index !== null && str(a.field) && str(a.label)) {
      out.push({ type: 'setting', ...change, field: str(a.field), label: str(a.label), value: str(a.value), was: str(a.was) });
    }
    if (a.type === 'weight') {
      const kg = num(a.kg);
      if (kg !== null && str(a.date)) out.push({ type: 'weight', date: str(a.date), kg, previous_kg: num(a.previous_kg), removed });
    } else if (a.type === 'meal' && str(a.id) && (removed || num(a.kcal) !== null)) {
      out.push({ type: 'meal', id: str(a.id), removed, date: str(a.date), slot: (SLOTS.includes(str(a.slot)) ? a.slot : 'snack') as Slot, title: str(a.title) || 'Meal', kcal: num(a.kcal) ?? 0, protein_g: num(a.protein_g) ?? 0 });
    }
  }
  return out;
}

const joinNames = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

export type ChangeLine = { key: string; title: string; detail: string; removed: boolean; undone: boolean; actions: ChangeAction[] };
/** Supplement and settings changes as short lines for one card. Ticks merge into one "Took …" line with one Undo. */
export function changeLines(actions: readonly CoachAction[], units: 'us' | 'metric' = 'us'): ChangeLine[] {
  const changes = actions.filter((a): a is ChangeAction => a.type === 'stack' || a.type === 'setting');
  const took = changes.filter((a): a is StackAction => a.type === 'stack' && a.op === 'taken');
  const lines: ChangeLine[] = [];
  for (const a of changes) {
    if (a.type === 'setting') {
      lines.push({ key: `s${a.index}`, title: `${a.label}: ${a.value}`, detail: a.was ? `was ${a.was}` : '', removed: a.removed, undone: a.undone, actions: [a] });
    } else if (a.op === 'taken') {
      if (a !== took[0]) continue;
      const live = took.filter((t) => !t.removed);
      lines.push({ key: `t${a.index}`, title: `Took ${joinNames((live.length ? live : took).map((t) => t.name))}`, detail: '',
        removed: !live.length, undone: took.every((t) => t.undone), actions: live });
    } else {
      const detail = a.op === 'remove' ? '' : [shortDose(a.dose), a.auto ? 'every day' : '', a.remind_at ? showTime(a.remind_at, units) : ''].filter(Boolean).join(' · ');
      lines.push({ key: `k${a.index}`, title: a.op === 'add' ? `Added ${a.name}` : a.op === 'remove' ? `Removed ${a.name}` : a.name, detail, removed: a.removed, undone: a.undone, actions: [a] });
    }
  }
  return lines;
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
