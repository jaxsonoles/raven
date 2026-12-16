/** What the coach did in a reply, with a way back: a card per meal or weight, and one card for all supplement and settings changes. */
import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { Pressable, View } from 'react-native';

import { api } from '@/api/client';
import { changeLines, type CoachAction } from '@/lib/coach-actions';
import { niceDay, today } from '@/lib/dates';
import { slotName } from '@/lib/food';
import { useSession, useUnits } from '@/lib/session';
import { showWeight } from '@/lib/units';
import { Button, Divided, Row, Text } from './kit';
import { radius, space, useColors } from './theme';

/** Puts back what the coach changed. Meals and weights have their own routes; the rest goes through the server's undo. */
export async function undoAction(a: CoachAction): Promise<void> {
  if (a.type === 'meal') await api.del(`/meals/${a.id}`);
  else if (a.type === 'weight') await (a.previous_kg === null ? api.del(`/weights/${a.date}`) : api.put(`/weights/${a.date}`, { kg: a.previous_kg }));
  else await api.post('/coach/undo', { message_id: a.message_id, index: a.index });
}

// Settings changes already followed by a profile refresh, so reopening the chat doesn't refetch for old ones.
const refreshed = new Set<string>();

export function CoachCards({ messageKey, actions, onUndo }: { messageKey: string; actions: CoachAction[]; onUndo: (a: CoachAction) => Promise<unknown> }) {
  const { refreshProfile } = useSession();
  const units = useUnits();
  // A new settings change can switch units or anything else the app shows from the profile.
  const fresh = actions.filter((a) => a.type === 'setting' && !a.removed && !refreshed.has(`${messageKey}:${a.index}`));
  useEffect(() => {
    if (!fresh.length) return;
    fresh.forEach((a) => a.type === 'setting' && refreshed.add(`${messageKey}:${a.index}`));
    void refreshProfile();
  });
  const lines = changeLines(actions, units);
  const undoAll = async (list: CoachAction[]) => {
    for (const a of list) if ((await onUndo(a)) === undefined) return; // stop at the first failure; attempt() has shown it
    if (list.some((a) => a.type === 'setting')) await refreshProfile();
  };
  return (
    <>
      {actions.map((a) => (a.type === 'meal' || a.type === 'weight' ? <Saved key={a.type} a={a} onUndo={() => onUndo(a)} /> : null))}
      {lines.length ? <Changes lines={lines} onUndo={undoAll} /> : null}
    </>
  );
}

function Changes({ lines, onUndo }: { lines: ReturnType<typeof changeLines>; onUndo: (list: CoachAction[]) => Promise<void> }) {
  const c = useColors();
  return (
    <View style={{ borderWidth: 1, borderColor: c.line, borderRadius: radius, paddingLeft: space.l, paddingRight: space.s }}>
      <Divided>
        {lines.map((l) => (
          <Row key={l.key} style={{ minHeight: 44, paddingVertical: space.xs }}>
            <View style={{ flex: 1 }}>
              <Text size="small" bold={!l.removed} tone={l.removed ? 'dim' : 'text'} lines={2}>{l.title}</Text>
              {l.removed ? <Text size="small" tone="dim">{l.undone ? 'Undone' : 'Changed since'}</Text>
                : l.detail ? <Text size="small" tone="dim" lines={1}>{l.detail}</Text> : null}
            </View>
            {l.removed ? null : <Button title="Undo" kind="plain" small onPress={() => onUndo(l.actions)} label={`Undo: ${l.title}`} />}
          </Row>
        ))}
      </Divided>
    </View>
  );
}

/** What was just logged, with a way back. Tapping a meal opens it for editing. */
function Saved({ a, onUndo }: { a: Extract<CoachAction, { type: 'meal' | 'weight' }>; onUndo: () => Promise<unknown> }) {
  const c = useColors();
  const router = useRouter();
  const units = useUnits();
  if (a.removed) return <Text size="small" tone="dim">Removed.</Text>;
  const day = a.date === today() ? '' : `${niceDay(a.date)} · `;
  const title = a.type === 'meal' ? a.title : showWeight(a.kg, units);
  const detail = a.type === 'meal' ? `${day}${slotName(a.slot)} · about ${Math.round(a.kcal)} kcal · ${Math.round(a.protein_g)} g protein` : `${day}Weight`;
  const body = <><Text bold lines={2}>{title}</Text><Text size="small" tone="dim">{detail}</Text></>;
  return (
    <Row style={{ borderWidth: 1, borderColor: c.line, borderRadius: radius, paddingLeft: space.l, paddingRight: space.s, paddingVertical: space.s }}>
      {a.type === 'meal' ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`${title}, ${detail}. Edit`} onPress={() => router.push({ pathname: '/meal/[id]', params: { id: a.id, date: a.date } })}
          style={({ pressed }) => ({ flex: 1, minHeight: 44, justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>{body}</Pressable>
      ) : <View style={{ flex: 1, minHeight: 44, justifyContent: 'center' }}>{body}</View>}
      <Button title="Undo" kind="plain" small onPress={onUndo} label={`Undo ${title}`} />
    </Row>
  );
}
