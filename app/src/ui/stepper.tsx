/** Compact +/- counter with 44pt tap targets. */
import { Pressable, View } from 'react-native';

import { Row, Text } from './kit';
import { space, useColors } from './theme';

export function Stepper({ value, min, max, onChange, label, format, disabled }: {
  value: number; min: number; max: number; onChange: (n: number) => void; label: string; format?: (n: number) => string; disabled?: boolean;
}) {
  const c = useColors();
  const canDec = !disabled && value > min;
  const canInc = !disabled && value < max;
  const btn = (delta: -1 | 1, enabled: boolean, action: string) => (
    <Pressable accessibilityRole="button" accessibilityLabel={`${action} ${label}, now ${format ? format(value) : value}`} accessibilityState={{ disabled: !enabled }}
      disabled={!enabled} onPress={() => onChange(value + delta)}
      style={({ pressed }) => ({
        width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center',
        backgroundColor: c.field, opacity: !enabled ? 0.35 : pressed ? 0.7 : 1,
      })}>
      <Text size="heading">{delta < 0 ? '−' : '+'}</Text>
    </Pressable>
  );
  return (
    <Row gap={space.xs}>
      {btn(-1, canDec, 'Decrease')}
      <Text bold style={{ minWidth: 36, textAlign: 'center', fontVariant: ['tabular-nums'] }}>{format ? format(value) : String(value)}</Text>
      {btn(1, canInc, 'Increase')}
    </Row>
  );
}

export function StepperRow({ title, detail, value, min, max, onChange, format, disabled }: {
  title: string; detail?: string; value: number; min: number; max: number; onChange: (n: number) => void; format?: (n: number) => string; disabled?: boolean;
}) {
  return (
    <Row gap={space.m} style={{ minHeight: 44, paddingVertical: space.xs }}>
      <View style={{ flex: 1 }}>
        <Text>{title}</Text>
        {detail ? <Text size="small" tone="dim">{detail}</Text> : null}
      </View>
      <Stepper value={value} min={min} max={max} onChange={onChange} label={title} format={format} disabled={disabled} />
    </Row>
  );
}
