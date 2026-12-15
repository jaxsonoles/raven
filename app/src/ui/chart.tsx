/** Line chart with an optional dotted raw series behind a solid trend. Tap or drag to read a value. */
import { useState } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';

import { niceDay } from '@/lib/dates';
import { Row, Spacer, Text } from './kit';
import { useColors } from './theme';

export type Point = { date: string; value: number };
const H = 150;
const PAD = 8;

export function LineChart({ line, dots, format, label }: { line: Point[]; dots?: Point[]; format: (v: number) => string; label: string }) {
  const c = useColors();
  const [w, setW] = useState(0);
  const [pick, setPick] = useState<number | null>(null);
  const all = [...line, ...(dots ?? [])];
  if (line.length < 2) return <Text size="small" tone="dim">Two or more entries will draw a chart here.</Text>;
  const time = (d: string) => Date.parse(`${d}T12:00:00`);
  const ts = all.map((p) => time(p.date));
  const vs = all.map((p) => p.value);
  const [t0, t1] = [Math.min(...ts), Math.max(...ts)];
  const spread = Math.max(...vs) - Math.min(...vs) || Math.max(1, Math.abs(vs[0]!) * 0.02);
  const [lo, hi] = [Math.min(...vs) - spread * 0.1, Math.max(...vs) + spread * 0.1];
  const x = (d: string) => PAD + ((time(d) - t0) / (t1 - t0 || 1)) * (w - PAD * 2);
  const y = (v: number) => PAD + (1 - (v - lo) / (hi - lo)) * (H - PAD * 2);
  const at = pick === null ? line[line.length - 1]! : line[Math.min(pick, line.length - 1)]!;
  const choose = (px: number) => setPick(line.reduce((best, p, i) => (Math.abs(x(p.date) - px) < Math.abs(x(line[best]!.date) - px) ? i : best), 0));
  return (
    <View accessible accessibilityLabel={`${label}. From ${format(line[0]!.value)} on ${niceDay(line[0]!.date)} to ${format(line[line.length - 1]!.value)} on ${niceDay(line[line.length - 1]!.date)}.`}>
      <Row><Text bold>{format(at.value)}</Text><Text size="small" tone="dim">{niceDay(at.date)}</Text><Spacer /><Text size="small" tone="dim">{format(Math.min(...vs))} to {format(Math.max(...vs))}</Text></Row>
      <View onLayout={(e) => setW(e.nativeEvent.layout.width)} style={{ height: H }} onStartShouldSetResponder={() => true} onMoveShouldSetResponder={() => true}
        onResponderGrant={(e) => choose(e.nativeEvent.locationX)} onResponderMove={(e) => choose(e.nativeEvent.locationX)}>
        {w > 0 ? (
          <Svg width={w} height={H} pointerEvents="none">
            <Line x1={PAD} x2={w - PAD} y1={H - PAD} y2={H - PAD} stroke={c.line} />
            {dots?.map((p) => <Circle key={p.date} cx={x(p.date)} cy={y(p.value)} r={2.5} fill={c.dim} opacity={0.5} />)}
            <Path d={line.map((p, i) => `${i ? 'L' : 'M'}${x(p.date)},${y(p.value)}`).join('')} stroke={c.accent} strokeWidth={2.5} fill="none" strokeLinejoin="round" />
            <Circle cx={x(at.date)} cy={y(at.value)} r={5} fill={c.accent} stroke={c.card} strokeWidth={2} />
          </Svg>
        ) : null}
      </View>
    </View>
  );
}
