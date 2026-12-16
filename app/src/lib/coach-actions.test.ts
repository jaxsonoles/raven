import { describe, expect, it } from 'vitest';

import type { ChatMessage } from '../api/types';
import { fresh, readActions, wasAnswered, withoutCitations } from './coach-actions';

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
