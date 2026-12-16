/** "Ask or log anything": sits above the tab bar on every tab and opens the coach over the current screen. */
import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import { Pressable, View } from 'react-native';

import { Text } from './kit';
import { space, useColors } from './theme';

const PROMPTS: Record<string, string> = {
  today: 'Ask or log anything',
  food: 'Log a meal or ask',
  train: 'Log a workout or ask',
  progress: 'Ask about these numbers',
};

export function AskBar({ tab }: { tab: string }) {
  const c = useColors();
  const router = useRouter();
  return (
    <View style={{ paddingHorizontal: space.l, paddingTop: space.s, paddingBottom: space.s, backgroundColor: c.bg }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, width: '100%', maxWidth: 640, alignSelf: 'center', minHeight: 54, borderRadius: 27,
        paddingLeft: 8, paddingRight: 6, backgroundColor: c.card, borderWidth: 1, borderColor: c.line, boxShadow: '0 6px 20px rgba(0,0,0,0.08)' }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Ask or log anything. Opens the coach." onPress={() => router.push('/coach')}
          style={({ pressed }) => ({ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 50, opacity: pressed ? 0.6 : 1 })}>
          <View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' }}>
            <Text bold style={{ color: c.onAccent }}>R</Text>
          </View>
          <Text tone="dim" style={{ flex: 1 }} lines={1}>{PROMPTS[tab] ?? PROMPTS.today}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Log food from a photo" hitSlop={4} onPress={() => router.push({ pathname: '/log-food', params: { mode: 'photo' } })}
          style={({ pressed }) => ({ width: 42, height: 42, borderRadius: 21, backgroundColor: c.field, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
          <Ionicons name="camera-outline" size={20} color={c.text} />
        </Pressable>
      </View>
    </View>
  );
}
