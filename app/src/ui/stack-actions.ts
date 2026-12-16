/** Adding to and removing from the supplement stack, with the safety check first. Shared by the list and detail screens. */
import { api } from '@/api/client';
import type { Supplement } from '@/api/types';
import { today } from '@/lib/dates';
import { cautions } from '@/lib/supplement-info';
import { attempt, confirm } from './kit';

export async function addToStack(s: Pick<Supplement, 'id' | 'name' | 'avoid_if' | 'interactions'>): Promise<void> {
  const list = cautions(s);
  if (list.length && !(await confirm(`Add ${s.name}?`, `Check these first:\n\n${list.map((x) => `• ${x}`).join('\n')}\n\nIf any of these apply to you, ask your doctor before taking it.`, 'Add'))) return;
  await attempt(() => api.offline('PUT', `/stack/${encodeURIComponent(s.id)}`, {}, { date: today() }));
}

export async function removeFromStack(id: string, name: string): Promise<void> {
  if (!(await confirm(`Remove ${name}?`, 'It comes off your daily checklist. You can add it back any time.', 'Remove'))) return;
  await attempt(() => api.offline('DELETE', `/stack/${encodeURIComponent(id)}`, undefined, { date: today() }));
}
