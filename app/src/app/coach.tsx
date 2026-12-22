/** Tell Raven what you ate or ask a question. Meals are saved right away, and the chat deletes itself once you stop using it. */
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Crypto from 'expo-crypto';
import { useFocusEffect, usePreventRemove, useRouter } from 'expo-router';
import { memo, useCallback, useEffect, useRef, useState, useSyncExternalStore, type ComponentRef, type ReactNode, type RefObject } from 'react';
import {
  ActivityIndicator, Alert, AppState, BackHandler, Image, Keyboard, Platform, Pressable, ScrollView, StyleSheet, View,
  useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent, type TextInput,
} from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { KeyboardChatScrollView, KeyboardController, KeyboardGestureArea, KeyboardStickyView } from 'react-native-keyboard-controller';
import Animated, {
  Easing, cancelAnimation, interpolate, useAnimatedReaction, useAnimatedStyle, useReducedMotion, useSharedValue,
  withDelay, withRepeat, withSequence, withSpring, withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { api, useQuery, type PickedPhoto } from '@/api/client';
import type { ChatMessage, Citation } from '@/api/types';
import { CHAT_MINUTES, fresh, messageKey, readActions, wasAnswered, withoutCitations, type CoachAction } from '@/lib/coach-actions';
import {
  SHEET_CLOSE_DURATION, SHEET_FOCUS_DELAY_MS, SHEET_OPEN_SPRING, SHEET_REDUCED_DURATION, SHEET_SNAP_SPRING,
  isNearBottom, sheetDragOffset, sheetProgress, shouldDismissSheet,
} from '@/lib/coach-sheet';
import { today } from '@/lib/dates';
import { pickPhotos } from '@/lib/photos';
import { coachSheetProgress } from '@/ui/ask-bar';
import { CiteSheet } from '@/ui/cite-sheet';
import { CoachCards, undoAction } from '@/ui/coach-cards';
import { Button, Field, Loaded, Notice, Row, Text, attempt } from '@/ui/kit';
import { Markdown } from '@/ui/markdown';
import { space, useColors } from '@/ui/theme';

const MAX_PHOTOS = 4;
const INPUT_ID = 'coach-input';
const STARTERS = ['What to eat next?', 'How is training going?', 'Is creatine worth it?'];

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
  const { height: winHeight } = useWindowDimensions();
  const reduced = useReducedMotion();
  const history = useQuery<ChatMessage[]>('/coach/history');
  const now = useSyncExternalStore(watch, () => turn, () => turn);
  const sending = now && !now.error ? now : null;
  const [cites, setCites] = useState<Citation[] | null>(null);
  const [closing, setClosing] = useState(false);

  const topGap = Math.max(inset.top + 8, Platform.OS === 'web' ? 24 : 44);
  const sheetHeight = Math.max(320, winHeight - topGap);
  const initialComposer = 68 + inset.bottom;
  const [composerHeight, setComposerHeight] = useState(initialComposer);
  const composerHeightSV = useSharedValue(initialComposer);

  const sheetH = useSharedValue(sheetHeight);
  const translateY = useSharedValue(reduced ? 0 : sheetHeight);
  const fade = useSharedValue(reduced ? 0 : 1);
  const closingSV = useSharedValue(false);
  const dragStartY = useSharedValue(0);

  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const disablePreventionRef = useRef<() => void>(() => {});
  const closingRef = useRef(false);
  const exitedRef = useRef(false);
  const focusedRef = useRef(true);
  const focusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const exitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const atBottomRef = useRef(true);
  const didInitialScroll = useRef(false);
  const scrollMetrics = useRef({ layoutH: 0, contentH: 0, offsetY: 0 });
  const initialKeysRef = useRef<Set<string> | null>(null);

  useEffect(() => { sheetH.value = sheetHeight; }, [sheetHeight, sheetH]);

  const cancelFocus = useCallback(() => {
    if (focusTimerRef.current) {
      clearTimeout(focusTimerRef.current);
      focusTimerRef.current = null;
    }
  }, []);

  // Rise smoothly from the Ask bar, then focus once nearly settled so the keyboard never races the sheet.
  useEffect(() => {
    if (reduced) {
      translateY.value = 0;
      fade.value = withTiming(1, { duration: SHEET_REDUCED_DURATION, easing: Easing.out(Easing.quad) });
    } else {
      translateY.value = withSpring(0, SHEET_OPEN_SPRING);
    }
    // A browser scrolls a focused field into view, which would shove a sheet that's still moving.
    const delay = reduced ? 80 : Platform.OS === 'web' ? 750 : SHEET_FOCUS_DELAY_MS;
    focusTimerRef.current = setTimeout(() => {
      focusTimerRef.current = null;
      if (focusedRef.current && !closingRef.current) inputRef.current?.focus();
    }, delay);
    return () => {
      cancelFocus();
      if (exitTimerRef.current) clearTimeout(exitTimerRef.current);
      coachSheetProgress.value = 0;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useAnimatedReaction(
    () => (reduced ? fade.value : sheetProgress(translateY.value, sheetH.value)),
    (p) => { coachSheetProgress.value = p; },
    [reduced],
  );

  const finishExit = useCallback((action?: () => void) => {
    if (exitedRef.current) return;
    exitedRef.current = true;
    if (exitTimerRef.current) {
      clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }
    coachSheetProgress.value = 0;
    disablePreventionRef.current();
    if (action) action();
    else if (router.canGoBack()) router.back();
    else router.replace('/today');
  }, [router]);

  const close = useCallback((velocityY = 0, action?: () => void) => {
    if (closingRef.current) return;
    closingRef.current = true;
    closingSV.value = true;
    setClosing(true);
    cancelFocus();
    if (Platform.OS !== 'web') void KeyboardController.dismiss();
    Keyboard.dismiss();
    // Safety net: never leave a transparent overlay blocking touches if an animation is interrupted.
    exitTimerRef.current = setTimeout(() => finishExit(action), 450);
    const done = () => finishExit(action);
    if (reduced) {
      cancelAnimation(fade);
      fade.value = withTiming(0, { duration: SHEET_REDUCED_DURATION, easing: Easing.in(Easing.quad) }, () => {
        scheduleOnRN(done);
      });
    } else {
      cancelAnimation(translateY);
      const target = sheetH.value;
      if (velocityY > 300) {
        translateY.value = withSpring(target, { duration: 220, dampingRatio: 1, velocity: velocityY, overshootClamping: true }, () => {
          scheduleOnRN(done);
        });
      } else {
        translateY.value = withTiming(target, { duration: SHEET_CLOSE_DURATION, easing: Easing.out(Easing.cubic) }, () => {
          scheduleOnRN(done);
        });
      }
    }
  }, [cancelFocus, closingSV, fade, finishExit, reduced, sheetH, translateY]);

  // Intercept native back removal so Close and back gestures share the same exit (skip web to avoid browser unload prompts).
  disablePreventionRef.current = usePreventRemove(!closing && Platform.OS !== 'web', ({ data, repeat }) => {
    const kind = data.action.type;
    if (kind !== 'GO_BACK' && kind !== 'POP') {
      setClosing(true);
      repeat();
      return;
    }
    close(0, repeat);
  });

  useFocusEffect(useCallback(() => {
    focusedRef.current = true;
    const back = BackHandler.addEventListener('hardwareBackPress', () => { close(); return true; });
    const onKey = Platform.OS === 'web'
      ? (e: KeyboardEvent) => { if (e.key === 'Escape' && !cites) close(); }
      : null;
    if (onKey) window.addEventListener('keydown', onKey);
    return () => {
      focusedRef.current = false;
      cancelFocus();
      back.remove();
      if (onKey) window.removeEventListener('keydown', onKey);
    };
  }, [cancelFocus, cites, close]));

  const onHeaderDragStart = useCallback(() => {
    cancelFocus();
    if (Platform.OS !== 'web') void KeyboardController.dismiss();
    Keyboard.dismiss();
  }, [cancelFocus]);

  const headerPan = usePanGesture({
    enabled: !closing,
    activeOffsetY: [-8, 8],
    failOffsetX: [-24, 24],
    onActivate: () => {
      'worklet';
      cancelAnimation(translateY);
      dragStartY.value = translateY.value;
      scheduleOnRN(onHeaderDragStart);
    },
    onUpdate: (e) => {
      'worklet';
      if (reduced) return;
      translateY.value = sheetDragOffset(dragStartY.value + e.translationY);
    },
    onDeactivate: (e) => {
      'worklet';
      if (closingSV.value) return;
      if (!e.canceled && shouldDismissSheet(dragStartY.value + e.translationY, e.velocityY, sheetH.value)) {
        scheduleOnRN(close, e.velocityY);
      } else if (!reduced) {
        translateY.value = withSpring(0, SHEET_SNAP_SPRING);
      }
    },
  });

  const saved = history.data ?? [];
  const known = new Set(saved.map(messageKey));
  const messages = fresh(local.some((m) => known.has(messageKey(m))) ? saved : [...saved, ...local]);

  // Snapshot initial history keys once loaded so only genuinely new bubbles animate in.
  if (initialKeysRef.current === null && (history.data != null || messages.length > 0)) {
    initialKeysRef.current = new Set(messages.map(messageKey));
    if (!messages.length) didInitialScroll.current = true;
  }

  const lastKey = messages.length ? messageKey(messages[messages.length - 1]!) : '';
  const prevLastKey = useRef(lastKey);
  const wasSending = useRef(!!sending);

  const jumpIfInitial = useCallback(() => {
    if (didInitialScroll.current || !messages.length) return;
    const { layoutH, contentH } = scrollMetrics.current;
    if (layoutH <= 0 || contentH <= 0) return;
    didInitialScroll.current = true;
    scroll.current?.scrollToEnd({ animated: false });
  }, [messages.length]);

  useEffect(() => {
    const newReply = lastKey !== prevLastKey.current;
    const startedSend = !!sending && !wasSending.current;
    prevLastKey.current = lastKey;
    wasSending.current = !!sending;
    if (startedSend) {
      atBottomRef.current = true;
      didInitialScroll.current = true;
      requestAnimationFrame(() => scroll.current?.scrollToEnd({ animated: !reduced }));
    } else if (newReply && didInitialScroll.current && atBottomRef.current) {
      requestAnimationFrame(() => scroll.current?.scrollToEnd({ animated: !reduced }));
    }
  }, [lastKey, reduced, sending]);

  // Locking the phone drops the connection, but the server still finishes, so look again on return.
  const { reload } = history;
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') void reload(); });
    return () => sub.remove();
  }, [reload]);
  // The server got it after all: drop the turn (the composer takes a failed message out of its box).
  const answered = !!now && !!history.data && wasAnswered(history.data, now.mealId);
  useEffect(() => { if (answered) update(null); }, [answered, now]);
  // Not sent: the composer puts the message back. Check whether the server got it after all.
  useEffect(() => { if (now?.error) void reload(); }, [now, reload]);
  // Clear the screen when the chat expires, even if it was left open.
  const last = messages[messages.length - 1]?.created_at;
  useEffect(() => {
    if (!last) return;
    const t = setTimeout(() => void reload(), Math.max(0, Date.parse(last) + CHAT_MINUTES * 60_000 - Date.now()) + 1000);
    return () => clearTimeout(t);
  }, [last, reload]);

  /** False if there's nothing to send or a message is on its way, so the composer keeps what's typed. */
  const send = (body: string, pics: PickedPhoto[]): boolean => {
    const message = body.trim();
    if ((!message && !pics.length) || sending) return false;
    cancelFocus();
    const retry = now?.error && now.message === message && now.photos === pics;
    void post({ message, photos: pics, mealId: retry ? now.mealId : Crypto.randomUUID() });
    return true;
  };
  const onComposerHeight = useCallback((h: number) => {
    composerHeightSV.value = h;
    setComposerHeight((prev) => (Math.abs(prev - h) > 1 ? h : prev));
  }, [composerHeightSV]);

  const undo = useCallback((a: CoachAction) => attempt(async () => {
    await undoAction(a);
    local = []; // the history has the up-to-date card
    await reload();
    return true;
  }), [reload]);

  const onScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, layoutMeasurement, contentSize, contentInset } = e.nativeEvent;
    scrollMetrics.current = { layoutH: layoutMeasurement.height, contentH: contentSize.height, offsetY: contentOffset.y };
    atBottomRef.current = isNearBottom(contentOffset.y, layoutMeasurement.height, contentSize.height, contentInset?.bottom ?? 0);
  }, []);

  const backdropStyle = useAnimatedStyle(() => {
    const p = reduced ? fade.value : sheetProgress(translateY.value, sheetH.value);
    return { opacity: interpolate(p, [0, 1], [0, 0.45]) };
  }, [reduced]);

  const sheetStyle = useAnimatedStyle(() => (
    reduced ? { opacity: fade.value } : { transform: [{ translateY: translateY.value }] }
  ), [reduced]);

  const empty = !messages.length && !sending;
  const initialKeys = initialKeysRef.current;

  const listContent = (
    <>
      {empty ? (
        <Loaded query={history}>
          {() => (
            <View style={{ gap: space.xs, paddingTop: space.xl }}>
              <Text size="title">Ask Raven</Text>
              <Text size="small" tone="dim">Log meals or ask anything · clears after {CHAT_MINUTES} min</Text>
            </View>
          )}
        </Loaded>
      ) : null}
      {messages.map((m) => {
        const k = messageKey(m);
        // Your own message already came in as the sending bubble, and its key changes once it's saved.
        const animate = m.role !== 'user' && initialKeys !== null && !initialKeys.has(k);
        return <Message key={k} m={m} animate={animate} onSources={setCites} onUndo={undo} />;
      })}
      {sending ? (
        <>
          <MessageEnter animate><UserBubble text={sending.message} photos={sending.photos.length} /></MessageEnter>
          <MessageEnter animate><ThinkingDots /></MessageEnter>
        </>
      ) : null}
    </>
  );

  const composerInner = <Composer now={now} answered={answered} empty={empty} send={send} onHeight={onComposerHeight} inputRef={inputRef} bottom={inset.bottom} />;

  const scrollCommon = {
    ref: scroll,
    keyboardShouldPersistTaps: 'handled' as const,
    keyboardDismissMode: 'interactive' as const,
    onScroll,
    scrollEventThrottle: 16,
    onScrollBeginDrag: cancelFocus,
    onLayout: (e: { nativeEvent: { layout: { height: number } } }) => {
      scrollMetrics.current.layoutH = e.nativeEvent.layout.height;
      jumpIfInitial();
    },
    onContentSizeChange: (_w: number, h: number) => {
      scrollMetrics.current.contentH = h;
      const landed = didInitialScroll.current;
      jumpIfInitial();
      if (landed && atBottomRef.current) scroll.current?.scrollToEnd({ animated: !reduced }); // a card or long reply grew after the scroll
    },
    // No flexGrow on the phone: stretched content counts as scrollable, so the keyboard would push a short chat under the header.
    contentContainerStyle: { padding: space.l, gap: space.l, width: '100%' as const, maxWidth: 640, alignSelf: 'center' as const, ...(Platform.OS === 'web' ? { flexGrow: 1 } : null) },
  };

  return (
    <View style={styles.root} pointerEvents={closing ? 'none' : 'auto'} accessibilityViewIsModal onAccessibilityEscape={() => close()}>
      <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, backdropStyle]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close the coach" style={StyleSheet.absoluteFill} onPress={() => close()} />
      </Animated.View>

      <Animated.View style={[styles.sheet, { marginTop: topGap, backgroundColor: c.bg, borderColor: c.edge }, sheetStyle]}>
        <GestureDetector gesture={headerPan}>
          <View style={[styles.header, { borderBottomColor: c.line }]}>
            <View style={styles.grabberRow}>
              <View style={[styles.grabber, { backgroundColor: c.line }]} />
            </View>
            <Row style={styles.headerBar}>
              <View style={styles.headerSide}><Button title="Close" kind="plain" small onPress={() => close()} label="Close the coach" /></View>
              <Text bold style={styles.headerTitle}>Raven</Text>
              <View style={[styles.headerSide, styles.headerRight]}>
                <Pressable accessibilityRole="button" accessibilityLabel="Open the research library"
                  onPress={() => { cancelFocus(); Keyboard.dismiss(); router.push('/library'); }}
                  style={({ pressed }) => ({ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
                  <Ionicons name="book-outline" size={20} color={c.text} />
                </Pressable>
              </View>
            </Row>
          </View>
        </GestureDetector>

        <View style={styles.body}>
          {Platform.OS === 'web' ? (
            <>
              <ScrollView {...scrollCommon}>{listContent}</ScrollView>
              {composerInner}
            </>
          ) : (
            <>
              <KeyboardGestureArea style={styles.body} interpolator="ios" offset={Math.max(0, composerHeight - inset.bottom)} textInputNativeID={INPUT_ID}>
                <KeyboardChatScrollView
                  {...scrollCommon}
                  keyboardLiftBehavior="whenAtEnd"
                  offset={inset.bottom}
                  extraContentPadding={composerHeightSV}
                  freeze={closingSV}>
                  {listContent}
                </KeyboardChatScrollView>
              </KeyboardGestureArea>
              <KeyboardStickyView style={styles.stickyComposer} offset={{ closed: 0, opened: inset.bottom }}>
                {composerInner}
              </KeyboardStickyView>
            </>
          )}
        </View>
      </Animated.View>

      <CiteSheet citations={cites} onClose={() => setCites(null)} />
    </View>
  );
}

/** The message box. Its text lives here, so typing doesn't redraw the chat above it. */
function Composer({ now, answered, empty, send, onHeight, inputRef, bottom }: {
  now: Turn | null; answered: boolean; empty: boolean; send: (body: string, pics: PickedPhoto[]) => boolean; onHeight: (h: number) => void;
  inputRef: RefObject<ComponentRef<typeof TextInput> | null>; bottom: number;
}) {
  const c = useColors();
  const [text, setText] = useState('');
  const [photos, setPhotos] = useState<PickedPhoto[]>([]);
  const sending = now && !now.error ? now : null;
  const canSend = !sending && (!!text.trim() || photos.length > 0);
  const submit = (body: string, pics: PickedPhoto[]) => {
    if (!send(body, pics)) return;
    setText('');
    setPhotos([]);
  };

  // Answered after all: the failed message comes out of the box (the screen then drops the turn).
  useEffect(() => {
    if (!now?.error || !answered) return;
    setText((t) => (t.trim() === now.message ? '' : t));
    setPhotos((p) => (p === now.photos ? [] : p));
  }, [now, answered]);
  // Not sent: put the message back in the box, ahead of anything typed since.
  useEffect(() => {
    if (!now?.error) return;
    setText((t) => (t ? `${now.message}\n${t}` : now.message));
    setPhotos((p) => (p.length ? [...now.photos, ...p].slice(0, MAX_PHOTOS) : now.photos));
  }, [now]);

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

  return (
    <View
      onLayout={(e) => {
        const h = Math.ceil(e.nativeEvent.layout.height);
        if (h > 0) onHeight(h);
      }}
      style={{ padding: space.m, paddingBottom: space.m + bottom, borderTopWidth: empty ? 0 : StyleSheet.hairlineWidth, borderColor: c.line, backgroundColor: c.bg }}>
      <View style={{ width: '100%', maxWidth: 640, alignSelf: 'center', gap: space.s }}>
        {now?.error ? <Notice>{`Not sent. ${now.error}`}</Notice> : null}
        {empty && !text && !photos.length ? (
          <Row wrap>
            {STARTERS.map((q) => (
              <Pressable key={q} accessibilityRole="button" onPress={() => submit(q, [])}
                style={({ pressed }) => ({ borderWidth: 1, borderColor: c.line, borderRadius: 18, paddingHorizontal: space.m, minHeight: 38, justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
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
            <Field ref={inputRef} nativeID={INPUT_ID} value={text} onChangeText={setText} placeholder="2 eggs and toast" accessibilityLabel="Message to Raven" multiline maxLength={6000}
              style={{ minHeight: 44, maxHeight: 140, borderRadius: 22, paddingVertical: 11, backgroundColor: c.bg, borderWidth: 1, borderColor: c.line, outlineWidth: 0 }} />
          </View>
          <RoundButton icon="arrow-up" label="Send message" onPress={() => submit(text, photos)} disabled={!canSend} busy={!!sending} filled />
        </Row>
      </View>
    </View>
  );
}

/** One message, skipped on a redraw when it hasn't changed, so its Markdown isn't read again. */
const Message = memo(function Message({ m, animate, onSources, onUndo }: {
  m: ChatMessage; animate: boolean; onSources: (c: Citation[]) => void; onUndo: (a: CoachAction) => Promise<unknown>;
}) {
  return (
    <MessageEnter animate={animate}>
      {m.role === 'user' ? <UserBubble text={m.content} /> : <Reply m={m} onSources={() => onSources(m.citations)} onUndo={onUndo} />}
    </MessageEnter>
  );
});

function MessageEnter({ animate, children }: { animate: boolean; children: ReactNode }) {
  const reduced = useReducedMotion();
  const progress = useSharedValue(animate ? 0 : 1);
  useEffect(() => {
    if (!animate) return;
    progress.value = withTiming(1, { duration: reduced ? 160 : 240, easing: Easing.out(Easing.cubic) });
  }, [animate, progress, reduced]);
  const style = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: reduced ? [] : [{ translateY: interpolate(progress.value, [0, 1], [10, 0]) }],
  }), [reduced]);
  return <Animated.View style={style}>{children}</Animated.View>;
}

function ThinkingDots() {
  const c = useColors();
  const reduced = useReducedMotion();
  return (
    <View accessible accessibilityLabel="Thinking" style={[styles.dotsBubble, { backgroundColor: c.field }]}>
      {[0, 1, 2].map((i) => <Dot key={i} index={i} color={c.dim} reduced={reduced} />)}
    </View>
  );
}

function Dot({ index, color, reduced }: { index: number; color: string; reduced: boolean }) {
  const pulse = useSharedValue(0);
  useEffect(() => {
    const step = withSequence(
      withTiming(1, { duration: 320, easing: Easing.inOut(Easing.quad) }),
      withTiming(0, { duration: 320, easing: Easing.inOut(Easing.quad) }),
      withDelay(360, withTiming(0, { duration: 0 })),
    );
    pulse.value = withDelay(index * 160, withRepeat(step, -1, false));
    return () => cancelAnimation(pulse);
  }, [index, pulse]);
  const style = useAnimatedStyle(() => ({
    opacity: interpolate(pulse.value, [0, 1], [0.35, 1]),
    transform: reduced ? [] : [{ translateY: interpolate(pulse.value, [0, 1], [0, -3]) }],
  }), [reduced]);
  return <Animated.View style={[styles.dot, { backgroundColor: color }, style]} />;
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
      <CoachCards messageKey={messageKey(m)} actions={readActions(m.actions, m.id)} onUndo={onUndo} />
      {m.citations.length ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Show the sources for this answer" hitSlop={13} onPress={onSources}
          style={({ pressed }) => ({ alignSelf: 'flex-start', opacity: pressed ? 0.6 : 1 })}>
          <Text size="small" tone="dim">{m.citations.length === 1 ? '1 source ›' : `${m.citations.length} sources ›`}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
const styles = StyleSheet.create({
  root: { flex: 1 },
  backdrop: { backgroundColor: '#000' },
  sheet: {
    flex: 1,
    // Reaches past the screen, so pulling it up never shows a gap below. A browser would scroll to it instead.
    ...(Platform.OS === 'web' ? null : { marginBottom: -40, paddingBottom: 40 }),
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    boxShadow: '0 -8px 32px rgba(0,0,0,0.22)',
  },
  header: { borderBottomWidth: StyleSheet.hairlineWidth },
  grabberRow: { alignItems: 'center', paddingTop: 10, paddingBottom: 2 },
  grabber: { width: 38, height: 4, borderRadius: 2 },
  headerBar: { paddingHorizontal: space.s, minHeight: 46, justifyContent: 'space-between' },
  headerSide: { width: 64, alignItems: 'flex-start' },
  headerRight: { alignItems: 'flex-end' },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: 17 },
  body: { flex: 1 },
  stickyComposer: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  dotsBubble: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  dot: { width: 6, height: 6, borderRadius: 3 },
});
