/** "Ask or log": sits above the tab bar on every tab and opens the coach sheet over the current screen. */
import Ionicons from '@expo/vector-icons/Ionicons';
import { usePathname, useRouter } from 'expo-router';
import { Pressable, View } from 'react-native';
import { makeMutable } from 'react-native-reanimated';

import { Text } from './kit';
import { space, useColors } from './theme';

/** Shared open progress (0 closed → 1 open) so the tab screen behind eases back on the UI thread with the coach sheet. */
export const coachSheetProgress = makeMutable(0);

const PROMPTS: Record<string, string> = {
  today: 'Ask or log anything',
  food: 'Log food or ask',
  train: 'Log workout or ask',
  progress: 'Ask about progress',
};

export function AskBar({ tab }: { tab: string }) {
  const c = useColors();
  const router = useRouter();
  const path = usePathname();
  return (
    <View style={{ paddingHorizontal: space.l, paddingTop: space.s, paddingBottom: space.s, backgroundColor: c.bg }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, width: '100%', maxWidth: 640, alignSelf: 'center', minHeight: 54, borderRadius: 27,
        paddingLeft: 8, paddingRight: 6, backgroundColor: c.card, borderWidth: 1, borderColor: c.line, boxShadow: '0 6px 20px rgba(0,0,0,0.08)' }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Ask or log anything. Opens the coach."
          onPress={() => { if (path !== '/coach') router.push('/coach'); }}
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
