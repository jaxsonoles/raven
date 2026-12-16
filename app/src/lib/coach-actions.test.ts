import { describe, expect, it } from 'vitest';

import type { ChatMessage } from '../api/types';
import { changeLines, fresh, readActions, wasAnswered, withoutCitations } from './coach-actions';

const msg = (id: number, role: ChatMessage['role'], content: string, created_at = '2026-12-16T12:00:00+00:00'): ChatMessage => ({ id, role, content, created_at, citations: [], actions: [] });

describe('readActions', () => {
  it('reads saved meals and weights', () => {
    const out = readActions([
      { type: 'meal', id: 'a', date: '2026-12-16', slot: 'lunch', title: 'Eggs', kcal: 143, protein_g: 12.6, carbs_g: 1, fat_g: 9 },
      { type: 'weight', date: '2026-12-16', kg: 82.7, previous_kg: null },
    ]);
    expect(out).toEqual([
      { type: 'meal', id: 'a', removed: false, date: '2026-12-16', slot: 'lunch', title: 'Eggs', kcal: 143, protein_g: 12.6 },
      { type: 'weight', date: '2026-12-16', kg: 82.7, previous_kg: null, removed: false },
    ]);
  });
  it('keeps a removed meal and drops anything malformed or from an older version', () => {
    expect(readActions([{ type: 'meal', id: 'a', removed: true }])).toMatchObject([{ id: 'a', removed: true }]);
    expect(readActions([{ type: 'meal', id: 'a' }, { type: 'meal', kcal: 1 }, { type: 'weight', kg: 'x', date: 'd' }, { type: 'log_food', items: [] }])).toEqual([]);
    expect(readActions(undefined)).toEqual([]);
  });
});

it('takes citation marks out of the text but leaves links alone', () => {
  expect(withoutCitations('Take 3 to 5 g a day [1], any time [2, 3].')).toBe('Take 3 to 5 g a day, any time.');
  expect(withoutCitations('See [2](https://x.com).')).toBe('See [2](https://x.com).');
});

it('hides a chat 30 minutes after its last message', () => {
  const chat = [msg(1, 'user', 'hi', '2026-12-16T10:00:00+00:00'), msg(2, 'assistant', 'Done.')];
  const at = Date.parse('2026-12-16T12:00:00Z');
  expect(fresh(chat, at + 29 * 60_000)).toBe(chat);
  expect(fresh(chat, at + 31 * 60_000)).toEqual([]);
  expect(fresh([])).toEqual([]);
});

it('spots the reply to a message by the id it was sent with', () => {
  const reply = { ...msg(2, 'assistant', 'Done.'), actions: [{ type: 'sent', id: 'a' }] };
  expect(wasAnswered([msg(1, 'user', '2 eggs'), reply], 'a')).toBe(true);
  expect(wasAnswered([msg(1, 'user', '2 eggs'), reply], 'b')).toBe(false);
});

describe('coach changes', () => {
  const stack = (index: number, op: string, name: string, extra: Record<string, unknown> = {}) => ({ type: 'stack', index, id: name.toLowerCase(), op, date: '2026-12-16', name, dose: '', auto: false, remind_at: null, ...extra });
  it('reads supplement and settings changes with what undo needs', () => {
    const [a, b] = readActions([stack(2, 'add', 'Creatine', { dose: '5 g', auto: true, remind_at: '08:00' }), { type: 'setting', index: 3, field: 'kcal', label: 'Calories', value: '2,000 kcal', was: '2,200 kcal', removed: true, undone: true }], 7);
    expect(a).toEqual({ type: 'stack', message_id: 7, index: 2, removed: false, undone: false, id: 'creatine', op: 'add', date: '2026-12-16', name: 'Creatine', dose: '5 g', auto: true, remind_at: '08:00' });
    expect(b).toMatchObject({ type: 'setting', message_id: 7, index: 3, label: 'Calories', removed: true, undone: true });
    expect(readActions([stack(1, 'explode', 'X'), { ...stack(1, 'add', 'X'), index: undefined }, { type: 'setting', index: 1, field: 'kcal' }])).toEqual([]);
  });
  it('makes one short line each, with ticks merged into one', () => {
    const lines = changeLines(readActions([
      stack(0, 'add', 'Creatine', { dose: '5 g', auto: true, remind_at: '20:00' }), stack(1, 'taken', 'Creatine'), stack(2, 'taken', 'Zinc'),
      stack(3, 'taken', 'Fish oil', { removed: true }), stack(4, 'remove', 'Ashwagandha'),
      { type: 'setting', index: 5, field: 'units', label: 'Units', value: 'Metric', was: 'US' },
    ], 1));
    expect(lines.map((l) => [l.title, l.detail, l.actions.map((a) => a.index)])).toEqual([
      ['Added Creatine', '5 g · every day · 8:00 PM', [0]], ['Took Creatine and Zinc', '', [1, 2]], ['Removed Ashwagandha', '', [4]], ['Units: Metric', 'was US', [5]],
    ]);
    expect(changeLines(readActions([stack(1, 'taken', 'Zinc', { removed: true, undone: true })]))).toMatchObject([{ title: 'Took Zinc', removed: true, undone: true, actions: [] }]);
    expect(changeLines(readActions([{ type: 'meal', id: 'a', kcal: 1, slot: 'lunch' }]))).toEqual([]);
  });
});
