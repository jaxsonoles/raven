import Ionicons from '@expo/vector-icons/Ionicons';
import * as Crypto from 'expo-crypto';
import { Stack, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Image, KeyboardAvoidingView, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api, useQuery, type PickedPhoto } from '@/api/client';
import type { ChatMessage, Citation, MealIn } from '@/api/types';
import { handledKey, readActions, type CoachAction, type FoodAction, type WeightAction } from '@/lib/coach-actions';
import { today } from '@/lib/dates';
import { checkMeal, totals } from '@/lib/food';
import { pickPhotos } from '@/lib/photos';
import { useUnits } from '@/lib/session';
import { load, save } from '@/lib/storage';
import { showWeight } from '@/lib/units';
import { CiteSheet, pickCitation } from '@/ui/cite-sheet';
import { Button, Field, Loaded, Notice, Row, Spacer, Text, attempt, confirm } from '@/ui/kit';
import { Markdown } from '@/ui/markdown';
import { space, useColors } from '@/ui/theme';

const HANDLED = 'raven.coach.handled';
const MAX_PHOTOS = 4;
const STARTERS = [
  'What should I eat for the rest of today?',
  'Is creatine worth it for me?',
  "What does the evidence say about Huberman's sleep stack?",
  'How is my training volume this week?',
];

type Item = { kind: 'message'; m: ChatMessage } | { kind: 'sending'; text: string; photos: number } | { kind: 'thinking' };

export default function Coach() {
  const router = useRouter();
  const c = useColors();
  const inset = useSafeAreaInsets();
  const history = useQuery<ChatMessage[]>('/coach/history');
  const [text, setText] = useState('');
  const [photos, setPhotos] = useState<PickedPhoto[]>([]);
  const [sending, setSending] = useState<{ text: string; photos: number } | null>(null);
  const [failed, setFailed] = useState(false);
  // The last exchange, kept until the history includes it, so a reply still shows if the refetch fails.
  const [local, setLocal] = useState<ChatMessage[]>([]);
  const [handled, setHandled] = useState<Record<string, string>>({});
  const [cites, setCites] = useState<Citation[] | null>(null);
  const list = useRef<FlatList<Item>>(null);

  useEffect(() => { void load<Record<string, string>>(HANDLED).then((h) => { if (h) setHandled((now) => ({ ...h, ...now })); }); }, []);

  const saved = history.data ?? [];
  const known = new Set(saved.map((m) => m.id));
  const extra = local.some((m) => known.has(m.id)) ? [] : local;
  const messages = [...saved, ...extra];
  const rows: Item[] = [
    ...messages.map((m) => ({ kind: 'message' as const, m })),
    ...(sending ? [{ kind: 'sending' as const, ...sending }, { kind: 'thinking' as const }] : []),
  ];

  const send = async (body: string, pics: PickedPhoto[]) => {
    const message = body.trim();
    if ((!message && !pics.length) || sending) return;
    setFailed(false);
    setSending({ text: message, photos: pics.length });
    setText('');
    setPhotos([]);
    const reply = await attempt(() => api.form<ChatMessage>('/coach', { date: today(), message }, pics));
    if (reply) {
      setSending(null);
      setLocal([{ id: -1, role: 'user', content: message || '(photo)', citations: [], actions: [], created_at: reply.created_at }, reply]);
      await history.reload();
    } else {
      setText(message);
      setPhotos(pics);
      setFailed(true);
    }
    setSending(null);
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

  const markHandled = async (key: string, note: string) => {
    const next = { ...((await load<Record<string, string>>(HANDLED)) ?? {}), ...handled, [key]: note };
    setHandled(next);
    await save(HANDLED, next);
  };

  const clear = async () => {
    if (!(await confirm('Clear the chat?', 'This deletes the whole conversation from your server. Things Raven has saved about you are not affected.', 'Clear'))) return;
    await attempt(async () => {
      await api.del('/coach/history');
      setLocal([]);
      setHandled({});
      await save(HANDLED, null);
    });
  };

  const canSend = !sending && (!!text.trim() || photos.length > 0);

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: c.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}>
      <Stack.Screen options={{
        headerLeft: () => <Button title="Close" kind="plain" onPress={() => (router.canGoBack() ? router.back() : router.replace('/today'))} label="Close the coach" />,
        headerRight: () => (
          <Row gap={0}>
            {messages.length && !sending ? <Button title="Clear" kind="plain" onPress={clear} label="Clear chat" /> : null}
            <Button title="Library" kind="plain" onPress={() => router.push('/library')} label="Open the research library" />
          </Row>
        ),
      }} />
      <FlatList
        ref={list}
        data={rows}
        keyExtractor={(r, i) => (r.kind === 'message' ? `m${r.m.id}-${r.m.created_at}` : `${r.kind}${i}`)}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        onContentSizeChange={() => list.current?.scrollToEnd({ animated: true })}
        contentContainerStyle={{ padding: space.l, gap: space.m, width: '100%', maxWidth: 640, alignSelf: 'center', flexGrow: 1 }}
        ListHeaderComponent={
          <Loaded query={history}>
            {(all) => (all.length === 0 && !sending && !extra.length ? (
              <View style={{ gap: space.m, paddingTop: space.l }}>
                <View style={{ alignSelf: 'flex-start', maxWidth: '88%', backgroundColor: c.field, borderRadius: 20, borderBottomLeftRadius: 6, paddingHorizontal: 14, paddingVertical: 10 }}>
                  <Text>Ask about food, training, sleep or supplements, or tell me what you ate. Answers use your logs and cite the research in your library.</Text>
                </View>
                <View style={{ gap: space.s, alignItems: 'flex-start' }}>
                  {STARTERS.map((q) => (
                    <Pressable key={q} accessibilityRole="button" onPress={() => send(q, [])}
                      style={({ pressed }) => ({ borderWidth: 1, borderColor: c.line, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 9, opacity: pressed ? 0.6 : 1 })}>
                      <Text size="small">{q}</Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            ) : null)}
          </Loaded>
        }
        renderItem={({ item }) => {
          if (item.kind === 'thinking') return (
            <Row style={{ paddingVertical: space.s }} >
              <ActivityIndicator color={c.dim} accessibilityLabel="Thinking" />
              <Text tone="dim" size="small">Thinking. This can take up to a minute.</Text>
            </Row>
          );
          if (item.kind === 'sending') return <UserBubble text={item.text} photos={item.photos} />;
          const m = item.m;
          if (m.role === 'user') return <UserBubble text={m.content} />;
          return (
            <Reply m={m} handled={handled} onHandled={markHandled}
              onCite={(ns) => { const hit = pickCitation(m.citations, ns); if (hit.length) setCites(hit); }}
              onSources={() => setCites(m.citations)} />
          );
        }}
      />
      <View style={{ padding: space.m, paddingBottom: space.m + inset.bottom, gap: space.s, borderTopWidth: StyleSheet.hairlineWidth, borderColor: c.line, backgroundColor: c.bg }}>
        <View style={{ width: '100%', maxWidth: 640, alignSelf: 'center', gap: space.s }}>
          {failed ? <Notice>Not sent. Your message is still here. Check your connection, then tap Send.</Notice> : null}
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
              <Field value={text} onChangeText={setText} placeholder="Ask or log anything" accessibilityLabel="Message to your coach" multiline maxLength={6000} autoFocus
                style={{ minHeight: 44, maxHeight: 140, borderRadius: 22, paddingVertical: 11, backgroundColor: c.bg, borderWidth: 1, borderColor: c.line, outlineWidth: 0 }} />
            </View>
            <RoundButton icon="arrow-up" label="Send message" onPress={() => send(text, photos)} disabled={!canSend} busy={!!sending} filled />
          </Row>
          {!text && !photos.length ? <Text size="small" tone="dim" style={{ textAlign: 'center' }}>Tap the microphone on your keyboard to talk instead.</Text> : null}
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

function Reply({ m, handled, onHandled, onCite, onSources }: {
  m: ChatMessage; handled: Record<string, string>; onHandled: (key: string, note: string) => Promise<void>; onCite: (ns: string[]) => void; onSources: () => void;
}) {
  const c = useColors();
  const actions = readActions(m.actions);
  return (
    <View style={{ alignSelf: 'flex-start', maxWidth: '92%', backgroundColor: c.field, borderRadius: 20, borderBottomLeftRadius: 6, paddingHorizontal: 14, paddingVertical: 10, gap: space.s }}>
      <Markdown text={m.content} onCite={onCite} />
      {m.citations.length ? (
        <Row><Button title={`Sources (${m.citations.length})`} kind="plain" onPress={onSources} label="Show the sources for this answer" /><Spacer /></Row>
      ) : null}
      {actions.map((a) => <Action key={a.type} a={a} m={m} done={handled[handledKey(m, a.type)]} onHandled={onHandled} />)}
    </View>
  );
}

function Action({ a, m, done, onHandled }: { a: CoachAction; m: ChatMessage; done?: string; onHandled: (key: string, note: string) => Promise<void> }) {
  const c = useColors();
  const units = useUnits();
  const busy = useRef(false);
  const key = handledKey(m, a.type);

  const run = async (work: () => Promise<boolean>, note: string) => {
    if (busy.current) return;
    busy.current = true;
    try {
      const reached = await attempt(work);
      if (reached !== undefined) await onHandled(key, reached ? note : `${note} It will sync when you're back online.`);
    } finally {
      busy.current = false;
    }
  };

  const box = { backgroundColor: c.bg, borderRadius: 14, padding: space.m, gap: space.s };
  if (a.type === 'log_weight') return <WeightCard a={a} done={done} box={box} label={showWeight(a.kg, units)}
    onSave={() => run(() => api.offline('PUT', `/weights/${today()}`, { kg: a.kg }), `Saved ${showWeight(a.kg, units)} for today.`)} />;
  return <FoodCard a={a} done={done} box={box} onLog={() => run(async () => {
    // A queued meal the server refuses is dropped, so check it here first.
    const { errors } = checkMeal(a.title, a.items);
    if (errors.length) throw new Error(`${errors.join('\n')}\nLog it from the Food tab instead.`);
    const meal: MealIn = { date: today(), slot: a.slot, title: a.title.trim(), source: 'coach', note: '', items: a.items };
    return api.offline('PUT', `/meals/${Crypto.randomUUID()}`, meal);
  }, 'Logged to today.')} />;
}

function FoodCard({ a, done, box, onLog }: { a: FoodAction; done?: string; box: object; onLog: () => Promise<void> }) {
  const t = totals(a.items);
  return (
    <View style={box}>
      <Text bold>{a.title}</Text>
      <Text size="small" tone="dim">Estimate for {a.slot}. You can edit it after logging.</Text>
      {a.items.map((i, n) => (
        <Row key={n}><View style={{ flex: 1 }}><Text size="small">{i.name}</Text></View><Text size="small" tone="dim">{Math.round(i.grams)} g · {Math.round(i.kcal)} kcal</Text></Row>
      ))}
      <Text size="small" bold>About {Math.round(t.kcal)} kcal · {Math.round(t.protein_g)} g protein · {Math.round(t.carbs_g)} g carbs · {Math.round(t.fat_g)} g fat</Text>
      {done ? <Text size="small" tone="good">{done}</Text> : <Button title="Log it" onPress={onLog} label={`Log ${a.title} to today`} />}
    </View>
  );
}

function WeightCard({ done, box, label, onSave }: { a: WeightAction; done?: string; box: object; label: string; onSave: () => Promise<void> }) {
  return (
    <View style={box}>
      {done ? <Text size="small" tone="good">{done}</Text> : <Button title={`Save ${label}`} onPress={onSave} label={`Save ${label} as today's weight`} />}
    </View>
  );
}
