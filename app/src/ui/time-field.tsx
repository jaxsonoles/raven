/** A time of day, typed: "8:30 am", "20:30", "830". Plain text so it needs no native picker. */
import { useState } from 'react';
import { TextInput } from 'react-native';

import { parseTime, showTime } from '@/lib/reminders';
import { useUnits } from '@/lib/session';
import { space, useColors } from './theme';

export function TimeField({ value, onChange, label }: { value: string; onChange: (hhmm: string) => void; label: string }) {
  const c = useColors();
  const units = useUnits();
  const [text, setText] = useState<string | null>(null); // null while not being edited
  const typed = text === null ? null : parseTime(text);
  const done = () => {
    if (typed && typed !== value) onChange(typed);
    setText(null); // something that isn't a time goes back to what it was
  };
  return (
    <TextInput value={text ?? showTime(value, units)} onFocus={() => setText(showTime(value, units))} onChangeText={setText} onBlur={done} onSubmitEditing={done}
      accessibilityLabel={label} accessibilityHint="Type a time, like 8:30 am" selectTextOnFocus autoCorrect={false} autoCapitalize="none" returnKeyType="done"
      style={{ width: 104, flexGrow: 0, flexShrink: 0, minHeight: 40, borderRadius: 12, paddingHorizontal: space.m, fontSize: 16, textAlign: 'center', fontVariant: ['tabular-nums'],
        backgroundColor: c.field, color: text !== null && !typed && text.trim() ? c.warn : c.text }} />
  );
}
