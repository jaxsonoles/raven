/** Tell Raven what you ate or ask a question. Meals are saved right away, and the chat deletes itself once you stop using it. */
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Crypto from 'expo-crypto';
import { Stack, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ComponentRef } from 'react';
import { ActivityIndicator, Alert, AppState, Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api, useQuery, type PickedPhoto } from '@/api/client';
import type { ChatMessage, Citation } from '@/api/types';
import { CHAT_MINUTES, fresh, messageKey, readActions, wasAnswered, withoutCitations, type CoachAction } from '@/lib/coach-actions';
import { niceDay, today } from '@/lib/dates';
import { slotName } from '@/lib/food';
import { pickPhotos } from '@/lib/photos';
import { useUnits } from '@/lib/session';
import { showWeight } from '@/lib/units';
import { CiteSheet } from '@/ui/cite-sheet';
import { Button, Field, Loaded, Notice, Row, Text, attempt } from '@/ui/kit';
import { Markdown } from '@/ui/markdown';
import { radius, space, useColors } from '@/ui/theme';

const MAX_PHOTOS = 4;
const STARTERS = ['What should I eat next?', 'How is my training going?', 'Is creatine worth it?'];

/**
 * The message on its way, or the one that failed if `error` is set. It lives outside the screen so closing the chat mid-reply doesn't
 * lose it. `mealId` stays the same on a retry: the server then returns its first answer instead of logging the meal twice.
 */
type Turn = { message: string; photos: PickedPhoto[]; mealId: string; error?: string };
let turn: Turn | null = null;
// The last exchange, kept until the history includes it, so a reply still shows if the refetch fails.
let local: ChatMessage[] = [];
const watchers = new Set<() => void>();
const update = (next: Turn | null, reply?: ChatMessage[]) => { turn = next; if (reply) local = reply; watchers.forEach((w) => w()); };
const watch = (w: () => void) => { watchers.add(w); return () => { watchers.delete(w); }; };

async function post(t: Turn) {
  update(t);
  const { message, photos, mealId } = t;
  try {
    const reply = await api.form<ChatMessage>('/coach', { date: today(), message, meal_id: mealId }, photos);
    if (turn?.mealId === mealId) update(null, [{ id: -1, role: 'user', content: message || '(photo)', citations: [], actions: [], created_at: reply.created_at }, reply]);
  } catch (e) {
    if (turn?.mealId === mealId) update({ ...t, error: e instanceof Error ? e.message : 'Something went wrong.' });
  }
}

export default function Coach() {
  const router = useRouter();
  const c = useColors();
  const inset = useSafeAreaInsets();
  const history = useQuery<ChatMessage[]>('/coach/history');
  const [text, setText] = useState('');
  const [photos, setPhotos] = useState<PickedPhoto[]>([]);
  const now = useSyncExternalStore(watch, () => turn, () => turn);
  const sending = now && !now.error ? now : null;
  const [cites, setCites] = useState<Citation[] | null>(null);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const toEnd = () => scroll.current?.scrollToEnd({ animated: false });

  const saved = history.data ?? [];
  const known = new Set(saved.map(messageKey));
  const messages = fresh(local.some((m) => known.has(messageKey(m))) ? saved : [...saved, ...local]);
  // Locking the phone drops the connection, but the server still finishes, so look again on return.
  const { reload } = history;
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') void reload(); });
    return () => sub.remove();
  }, [reload]);
  useEffect(() => {
    if (!now || !history.data || !wasAnswered(history.data, now.mealId)) return;
    if (now.error) {
      setText((t) => (t.trim() === now.message ? '' : t));
      setPhotos((p) => (p === now.photos ? [] : p));
    }
    update(null);
  }, [now, history.data]);
  // Not sent: put the message back in the box, ahead of anything typed since. Then check whether the server got it after all.
  useEffect(() => {
    if (!now?.error) return;
    setText((t) => (t ? `${now.message}\n${t}` : now.message));
    setPhotos((p) => (p.length ? [...now.photos, ...p].slice(0, MAX_PHOTOS) : now.photos));
    void reload();
  }, [now, reload]);
  // Clear the screen when the chat expires, even if it was left open.
  const last = messages[messages.length - 1]?.created_at;
  useEffect(() => {
    if (!last) return;
    const t = setTimeout(() => void reload(), Math.max(0, Date.parse(last) + CHAT_MINUTES * 60_000 - Date.now()) + 1000);
    return () => clearTimeout(t);
  }, [last, reload]);

  const send = async (body: string, pics: PickedPhoto[]) => {
    const message = body.trim();
    if ((!message && !pics.length) || sending) return;
    const retry = now?.error && now.message === message && now.photos === pics;
    setText('');
    setPhotos([]);
    await post({ message, photos: pics, mealId: retry ? now.mealId : Crypto.randomUUID() });
  };

  const addPhoto = () => {
    const go = async (from: 'camera' | 'library') => {
      const got = await attempt(() => pickPhotos(from, MAX_PHOTOS - photos.length));
      if (got?.length) setPhotos((p) => [...p, ...got].slice(0, MAX_PHOTOS));
    };
    if (Platform.OS === 'web') return go('library');
    Alert.alert('Add a photo', undefined, [
      { text: 'Take a photo', onPress: () => void go('camera') },
      { text: 'Choose from library', onPress: () => void go('library') },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  const undo = useCallback((a: CoachAction) => attempt(async () => {
    if (a.type === 'meal') await api.del(`/meals/${a.id}`);
    else if (a.previous_kg === null) await api.del(`/weights/${a.date}`);
    else await api.put(`/weights/${a.date}`, { kg: a.previous_kg });
    local = []; // the history has the up-to-date card
    await reload();
  }), [reload]);

  const empty = !messages.length && !sending;
  const canSend = !sending && (!!text.trim() || photos.length > 0);

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: c.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}>
      <Stack.Screen options={{
        headerLeft: () => <Button title="Close" kind="plain" onPress={() => (router.canGoBack() ? router.back() : router.replace('/today'))} label="Close the coach" />,
        headerRight: () => (
          <Pressable accessibilityRole="button" accessibilityLabel="Open the research library" onPress={() => router.push('/library')}
            style={({ pressed }) => ({ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
            <Ionicons name="book-outline" size={20} color={c.text} />
          </Pressable>
        ),
      }} />
      {/* Chats are short, so a plain ScrollView: every row is measured and the newest message is always in view. */}
      <ScrollView
        ref={scroll}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        onContentSizeChange={toEnd}
        onLayout={toEnd}
        contentContainerStyle={{ padding: space.l, gap: space.l, width: '100%', maxWidth: 640, alignSelf: 'center', flexGrow: 1 }}>
        {empty ? (
          <Loaded query={history}>
            {() => (
              <View style={{ gap: space.xs, paddingTop: space.xl }}>
                <Text size="title">What did you eat?</Text>
                <Text tone="dim">Say it and it's logged. Or ask me anything.</Text>
                <Text size="small" tone="dim">Chats delete themselves after {CHAT_MINUTES} minutes.</Text>
              </View>
            )}
          </Loaded>
        ) : null}
        {messages.map((m) => (m.role === 'user'
          ? <UserBubble key={messageKey(m)} text={m.content} />
          : <Reply key={messageKey(m)} m={m} onSources={() => setCites(m.citations)} onUndo={undo} />))}
        {sending ? (
          <>
            <UserBubble text={sending.message} photos={sending.photos.length} />
            <View style={{ alignItems: 'flex-start' }}><ActivityIndicator color={c.dim} accessibilityLabel="Thinking" /></View>
          </>
        ) : null}
      </ScrollView>
      <View style={{ padding: space.m, paddingBottom: space.m + inset.bottom, borderTopWidth: empty ? 0 : StyleSheet.hairlineWidth, borderColor: c.line, backgroundColor: c.bg }}>
        <View style={{ width: '100%', maxWidth: 640, alignSelf: 'center', gap: space.s }}>
          {now?.error ? <Notice>{`Not sent. ${now.error}`}</Notice> : null}
          {empty && !text && !photos.length ? (
            <Row wrap>
              {STARTERS.map((q) => (
                <Pressable key={q} accessibilityRole="button" onPress={() => send(q, [])}
                  style={({ pressed }) => ({ borderWidth: 1, borderColor: c.line, borderRadius: 18, paddingHorizontal: space.m, minHeight: 40, justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
                  <Text size="small">{q}</Text>
                </Pressable>
              ))}
            </Row>
          ) : null}
          {photos.length ? (
            <Row wrap>
              {photos.map((p, i) => (
                <Pressable key={`${p.uri}${i}`} accessibilityRole="button" accessibilityLabel={`Remove photo ${i + 1}`} onPress={() => setPhotos((all) => all.filter((_, k) => k !== i))}
                  style={{ width: 56, height: 56, borderRadius: 8, overflow: 'hidden', backgroundColor: c.field }}>
                  <Image source={{ uri: p.uri }} style={{ width: 56, height: 56 }} accessibilityIgnoresInvertColors />
                  <View style={{ position: 'absolute', top: 2, right: 2, width: 20, height: 20, borderRadius: 10, backgroundColor: '#000a', alignItems: 'center', justifyContent: 'center' }}>
                    <Text size="small" style={{ color: '#fff', lineHeight: 18 }}>×</Text>
                  </View>
                </Pressable>
              ))}
            </Row>
          ) : null}
          <Row style={{ alignItems: 'flex-end' }}>
            <RoundButton icon="camera-outline" label="Add a photo" onPress={addPhoto} disabled={!!sending || photos.length >= MAX_PHOTOS} />
            <View style={{ flex: 1 }}>
              <Field value={text} onChangeText={setText} placeholder="2 eggs and toast" accessibilityLabel="Message to Raven" multiline maxLength={6000} autoFocus
                style={{ minHeight: 44, maxHeight: 140, borderRadius: 22, paddingVertical: 11, backgroundColor: c.bg, borderWidth: 1, borderColor: c.line, outlineWidth: 0 }} />
            </View>
            <RoundButton icon="arrow-up" label="Send message" onPress={() => send(text, photos)} disabled={!canSend} busy={!!sending} filled />
          </Row>
        </View>
      </View>
      <CiteSheet citations={cites} onClose={() => setCites(null)} />
    </KeyboardAvoidingView>
  );
}

function RoundButton({ icon, label, onPress, disabled, busy, filled }: {
  icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => unknown; disabled?: boolean; busy?: boolean; filled?: boolean;
}) {
  const c = useColors();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!disabled, busy: !!busy }} disabled={disabled || busy} onPress={onPress}
      style={({ pressed }) => ({ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center',
        backgroundColor: filled ? c.accent : c.field, opacity: disabled ? 0.4 : pressed ? 0.6 : 1 })}>
      {busy ? <ActivityIndicator size="small" color={filled ? c.onAccent : c.text} /> : <Ionicons name={icon} size={20} color={filled ? c.onAccent : c.text} />}
    </Pressable>
  );
}

function UserBubble({ text, photos = 0 }: { text: string; photos?: number }) {
  const c = useColors();
  const label = photos ? `${photos} photo${photos > 1 ? 's' : ''}` : '';
  return (
    <View style={{ alignSelf: 'flex-end', maxWidth: '82%', backgroundColor: c.accent, borderRadius: 20, borderBottomRightRadius: 6, paddingHorizontal: 14, paddingVertical: 10 }}>
      {text ? <Text style={{ color: c.onAccent }}>{text}</Text> : null}
      {label ? <Text size="small" style={{ color: c.onAccent, opacity: 0.75 }}>{label}</Text> : null}
    </View>
  );
}

function Reply({ m, onSources, onUndo }: { m: ChatMessage; onSources: () => void; onUndo: (a: CoachAction) => Promise<unknown> }) {
  const text = withoutCitations(m.content).trim();
  return (
    <View style={{ gap: space.s }}>
      {text ? <Markdown text={text} /> : null}
      {readActions(m.actions).map((a) => <Saved key={a.type} a={a} onUndo={() => onUndo(a)} />)}
      {m.citations.length ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Show the sources for this answer" hitSlop={13} onPress={onSources}
          style={({ pressed }) => ({ alignSelf: 'flex-start', opacity: pressed ? 0.6 : 1 })}>
          <Text size="small" tone="dim">{m.citations.length === 1 ? '1 source ›' : `${m.citations.length} sources ›`}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** What was just logged, with a way back. Tapping a meal opens it for editing. */
function Saved({ a, onUndo }: { a: CoachAction; onUndo: () => Promise<unknown> }) {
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
