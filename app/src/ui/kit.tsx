/** The shared building blocks. Screens use these and nothing else for layout, text and controls. */
import { Children, useState, type ComponentRef, type ReactNode, type Ref } from 'react';
import {
  ActivityIndicator, Alert, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text as RNText, TextInput, View,
  type StyleProp, type TextInputProps, type TextStyle, type ViewStyle,
} from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Query } from '@/api/client';
import { radius, space, useColors } from './theme';

type Tone = 'text' | 'dim' | 'accent' | 'good' | 'warn' | 'onAccent';
type Size = 'small' | 'body' | 'heading' | 'title' | 'big' | 'large';
const sizes: Record<Size, TextStyle> = {
  small: { fontSize: 13, lineHeight: 18 }, body: { fontSize: 16, lineHeight: 22 }, heading: { fontSize: 17, lineHeight: 23, fontWeight: '600' },
  title: { fontSize: 24, lineHeight: 30, fontWeight: '700' }, big: { fontSize: 30, lineHeight: 36, fontWeight: '700', letterSpacing: -0.5, fontVariant: ['tabular-nums'] },
  large: { fontSize: 32, lineHeight: 38, fontWeight: '700', letterSpacing: -0.6 },
};

export function Text({ children, tone = 'text', size = 'body', bold, style, lines, onPress }: {
  children: ReactNode; tone?: Tone; size?: Size; bold?: boolean; style?: StyleProp<TextStyle>; lines?: number; onPress?: () => void;
}) {
  const c = useColors();
  const heading = size === 'title' || size === 'heading' || size === 'large';
  return (
    <RNText onPress={onPress} numberOfLines={lines} accessibilityRole={heading ? 'header' : onPress ? 'link' : undefined}
      style={[sizes[size], { color: c[tone] }, bold && { fontWeight: '600' }, style]}>{children}</RNText>
  );
}

/**
 * A scrolling page. `footer` stays pinned above the keyboard.
 * `title` draws a large page title, for tab screens that have no navigation bar; `right` sits beside it.
 */
export function Screen({ children, query, footer, onRefresh, title, subtitle, right }: {
  children: ReactNode; query?: Pick<Query<unknown>, 'reload'>; footer?: ReactNode; onRefresh?: () => Promise<unknown>; title?: string; subtitle?: ReactNode; right?: ReactNode;
}) {
  const c = useColors();
  const inset = useSafeAreaInsets();
  const [busy, setBusy] = useState(false);
  const refresh = onRefresh ?? query?.reload;
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: c.bg }} behavior={Platform.OS === 'web' ? undefined : 'padding'}
      automaticOffset={Platform.OS !== 'web'} keyboardVerticalOffset={footer && Platform.OS !== 'web' ? -inset.bottom : 0}>
      <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive"
        contentContainerStyle={{ padding: space.l, paddingTop: title ? inset.top + space.l : space.l, gap: space.m, paddingBottom: space.xl * 2 + (footer || title ? 0 : inset.bottom), width: '100%', maxWidth: 640, alignSelf: 'center' }}
        refreshControl={refresh ? <RefreshControl refreshing={busy} tintColor={c.dim} onRefresh={() => { setBusy(true); void Promise.resolve(refresh()).finally(() => setBusy(false)); }} /> : undefined}>
        {title ? (
          <Row style={{ alignItems: 'flex-end', marginBottom: space.xs }}>
            <View style={{ flex: 1 }}>
              {subtitle ? <Text size="small" tone="dim">{subtitle}</Text> : null}
              <Text size="large">{title}</Text>
            </View>
            {right}
          </Row>
        ) : null}
        {children}
      </ScrollView>
      {footer ? <View style={{ padding: space.m, paddingBottom: space.m + inset.bottom, borderTopWidth: StyleSheet.hairlineWidth, borderColor: c.line, backgroundColor: c.card, width: '100%' }}>{footer}</View> : null}
    </KeyboardAvoidingView>
  );
}

export function Card({ children, title, onPress, style }: { children?: ReactNode; title?: string; onPress?: () => void; style?: StyleProp<ViewStyle> }) {
  const c = useColors();
  const box: ViewStyle = { backgroundColor: c.card, borderRadius: radius, borderWidth: 1, borderColor: c.edge, padding: space.l, gap: space.s };
  const inner = <>{title ? <Text size="heading">{title}</Text> : null}{children}</>;
  if (!onPress) return <View style={[box, style]}>{inner}</View>;
  return <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [box, pressed && { opacity: 0.7 }, style]}>{inner}</Pressable>;
}

export function Row({ children, gap = space.s, wrap, style }: { children: ReactNode; gap?: number; wrap?: boolean; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center', gap, flexWrap: wrap ? 'wrap' : 'nowrap' }, style]}>{children}</View>;
}
export const Spacer = () => <View style={{ flex: 1 }} />;

/** Left text that wraps, right value that doesn't. Tappable when onPress is given. */
export function ListRow({ title, detail, detailLines, right, onPress, label }: { title: string; detail?: string; detailLines?: number; right?: ReactNode; onPress?: () => void; label?: string }) {
  const c = useColors();
  const body = (
    <Row gap={space.m} style={{ minHeight: 44, paddingVertical: space.xs }}>
      <View style={{ flex: 1 }}><Text>{title}</Text>{detail ? <Text size="small" tone="dim" lines={detailLines}>{detail}</Text> : null}</View>
      {typeof right === 'string' ? <Text tone="dim" style={{ fontVariant: ['tabular-nums'] }}>{right}</Text> : right}
      {onPress && right === undefined ? <Text tone="dim">›</Text> : null}
    </Row>
  );
  return onPress ? <Pressable accessibilityRole="button" accessibilityLabel={label ?? title} onPress={onPress} style={({ pressed }) => pressed && { backgroundColor: c.field }}>{body}</Pressable> : body;
}

export function Divided({ children }: { children: ReactNode }) {
  const c = useColors();
  return <View>{Children.toArray(children).map((x, i) => <View key={i} style={i ? { borderTopWidth: StyleSheet.hairlineWidth, borderColor: c.line } : undefined}>{x}</View>)}</View>;
}

export function Button({ title, onPress, kind = 'primary', busy, disabled, small, label }: {
  title: string; onPress: () => unknown; kind?: 'primary' | 'secondary' | 'plain' | 'danger'; busy?: boolean; disabled?: boolean; small?: boolean; label?: string;
}) {
  const c = useColors();
  const [working, setWorking] = useState(false);
  const loading = busy ?? working;
  const off = disabled || loading;
  const fg = kind === 'primary' ? 'onAccent' : kind === 'danger' ? 'warn' : 'accent';
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label ?? title} accessibilityState={{ disabled: off, busy: loading }} disabled={off}
      onPress={() => { const r = onPress(); if (r instanceof Promise) { setWorking(true); void r.finally(() => setWorking(false)); } }}
      style={({ pressed }) => ({
        minHeight: small ? 40 : 48, paddingHorizontal: kind === 'plain' ? space.s : space.l + 2, borderRadius: small ? 20 : 24, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: space.s,
        backgroundColor: kind === 'primary' ? c.accent : kind === 'plain' ? 'transparent' : c.field, opacity: disabled ? 0.45 : pressed ? 0.7 : 1,
      })}>
      {loading ? <ActivityIndicator size="small" color={c[fg]} /> : null}
      <Text tone={fg} bold size={small ? 'small' : 'body'}>{title}</Text>
    </Pressable>
  );
}

export function Field({ label, hint, style, ref, ...input }: TextInputProps & { label?: string; hint?: string; ref?: Ref<ComponentRef<typeof TextInput>> }) {
  const c = useColors();
  return (
    <View style={{ gap: space.xs, flexShrink: 1 }}>
      {label ? <Text size="small" tone="dim">{label}</Text> : null}
      <TextInput ref={ref} accessibilityLabel={label ?? input.placeholder} placeholderTextColor={c.dim} selectTextOnFocus={input.keyboardType === 'decimal-pad' || input.keyboardType === 'number-pad'} {...input}
        style={[{ backgroundColor: c.field, color: c.text, borderRadius: 14, paddingHorizontal: space.m, paddingVertical: space.m, fontSize: 16, minHeight: input.multiline ? 88 : 46, textAlignVertical: input.multiline ? 'top' : 'center' }, style]} />
      {hint ? <Text size="small" tone="dim">{hint}</Text> : null}
    </View>
  );
}

/** Pick one of a few. */
export function Choice<T extends string | number>({ label, options, value, onChange }: { label?: string; options: readonly { value: T; label: string }[]; value: T | null; onChange: (v: T) => void }) {
  const c = useColors();
  return (
    <View style={{ gap: space.xs }}>
      {label ? <Text size="small" tone="dim">{label}</Text> : null}
      <Row wrap>
        {options.map((o) => {
          const on = o.value === value;
          return (
            <Pressable key={String(o.value)} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={o.label} onPress={() => onChange(o.value)}
              style={{ paddingHorizontal: space.m, minHeight: 40, justifyContent: 'center', borderRadius: 20, backgroundColor: on ? c.accent : c.field }}>
              <Text size="small" bold tone={on ? 'onAccent' : 'text'}>{o.label}</Text>
            </Pressable>
          );
        })}
      </Row>
    </View>
  );
}

export function Check({ on, onPress, label, size = 40 }: { on: boolean; onPress: () => void; label: string; size?: number }) {
  const c = useColors();
  return (
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={label} hitSlop={8} onPress={onPress}
      style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? c.good : c.field, borderWidth: on ? 0 : 1, borderColor: c.line }}>
      <Text bold style={{ color: on ? c.card : c.dim }}>✓</Text>
    </Pressable>
  );
}

/** A segmented control: one of a few, side by side, like the iOS one. */
export function Segmented<T extends string | number>({ options, value, onChange, label }: { options: readonly { value: T; label: string }[]; value: T; onChange: (v: T) => void; label: string }) {
  const c = useColors();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{ flexDirection: 'row', backgroundColor: c.field, borderRadius: 12, padding: 2 }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable key={String(o.value)} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={o.label} onPress={() => onChange(o.value)}
            style={{ flex: 1, minHeight: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? c.card : 'transparent',
              boxShadow: on ? '0 1px 3px rgba(0,0,0,0.12)' : undefined }}>
            <Text size="small" bold={on}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Progress toward a target. Going over is shown the same calm way: it's information, not a failure. */
export function Meter({ label, value, target, unit, bare }: { label: string; value: number; target: number; unit: string; bare?: boolean }) {
  const c = useColors();
  const share = target > 0 ? Math.min(1, value / target) : 0;
  return (
    <View style={{ gap: 4 }} accessible accessibilityLabel={`${label}: ${Math.round(value)} of ${target} ${unit}`}>
      {bare ? null : <Row><Text size="small" bold>{label}</Text><Spacer /><Text size="small" tone="dim" style={{ fontVariant: ['tabular-nums'] }}>{Math.round(value)} / {target} {unit}</Text></Row>}
      <View style={{ height: 6, borderRadius: 3, backgroundColor: c.field, overflow: 'hidden' }}><View style={{ width: `${share * 100}%`, height: 6, borderRadius: 3, backgroundColor: c.accent }} /></View>
    </View>
  );
}

export function Notice({ children, tone = 'dim' }: { children: ReactNode; tone?: Tone }) {
  const c = useColors();
  return <View accessibilityRole={tone === 'warn' ? 'alert' : undefined} style={{ backgroundColor: c.field, borderRadius: 14, padding: space.m }}><Text size="small" tone={tone}>{children}</Text></View>;
}

/** Loading, error and empty in one place. Renders children once there is data, including cached data while offline. */
export function Loaded<T>({ query, children, empty }: { query: Query<T>; children: (data: NonNullable<T>) => ReactNode; empty?: ReactNode }) {
  const c = useColors();
  if (query.data != null) return <>{query.error ? <Notice>Showing saved data. {query.error}</Notice> : null}{children(query.data as NonNullable<T>)}</>;
  if (query.loading) return <ActivityIndicator accessibilityLabel="Loading" style={{ padding: space.xl }} color={c.dim} />;
  if (query.error) return <Card><Text>{query.error}</Text><Button title="Try again" kind="secondary" onPress={query.reload} /></Card>;
  return <>{empty}</>;
}

/** Alert.alert does nothing in a browser, so both helpers cover web too. */
export function tell(title: string, message = ''): void {
  if (Platform.OS === 'web') window.alert([title, message].filter(Boolean).join('\n\n'));
  else Alert.alert(title, message);
}
export function confirm(title: string, message: string, action: string): Promise<boolean> {
  if (Platform.OS === 'web') return Promise.resolve(window.confirm(`${title}\n\n${message}`));
  return new Promise((resolve) => Alert.alert(title, message, [{ text: 'Cancel', style: 'cancel', onPress: () => resolve(false) }, { text: action, style: 'destructive', onPress: () => resolve(true) }], { onDismiss: () => resolve(false) }));
}
/** Runs an action and shows its error, if any. Returns undefined on failure. */
export async function attempt<T>(work: () => Promise<T>): Promise<T | undefined> {
  try {
    return await work();
  } catch (e) {
    tell("That didn't work", e instanceof Error ? e.message : 'Something went wrong.');
    return undefined;
  }
}
