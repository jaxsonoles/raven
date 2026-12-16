import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { useReminderSync } from '@/lib/reminders-sync';
import { SessionProvider, useSession } from '@/lib/session';
import { useColors } from '@/ui/theme';

export default function Root() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SessionProvider><Routes /></SessionProvider>
    </GestureHandlerRootView>
  );
}

function Routes() {
  const c = useColors();
  const { ready, connected, profile } = useSession();
  useReminderSync(connected && !!profile?.onboarded);
  if (!ready) return null;
  const usable = connected && !!profile?.onboarded;
  const modal = { presentation: 'modal' } as const;
  return (
    <>
      <StatusBar style="auto" />
      <Stack screenOptions={{ headerStyle: { backgroundColor: c.bg }, headerTintColor: c.text, headerShadowVisible: false, headerBackButtonDisplayMode: 'minimal', contentStyle: { backgroundColor: c.bg } }}>
        {/* Outside every guard so a pairing link always opens it. */}
        <Stack.Screen name="connect" options={{ title: 'Connect' }} />
        <Stack.Protected guard={connected && !usable}><Stack.Screen name="onboarding" options={{ title: 'Set up Raven' }} /></Stack.Protected>
        <Stack.Protected guard={usable}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false, title: 'Raven' }} />
          <Stack.Screen name="coach" options={{ title: 'Raven', ...modal }} />
          <Stack.Screen name="log-food" options={{ title: 'Log food', ...modal }} />
          <Stack.Screen name="menu" options={{ title: 'Read a menu', ...modal }} />
          <Stack.Screen name="meal/[id]" options={{ title: 'Meal' }} />
          {/* One instance only: two copies (a double tap on Resume) would each save their own state over the other's. */}
          <Stack.Screen name="workout" options={{ title: 'Workout', gestureEnabled: false }} dangerouslySingular={() => 'active-workout'} />
          <Stack.Screen name="workout-log/[id]" options={{ title: 'Workout' }} />
          <Stack.Screen name="exercises" options={{ title: 'Exercises' }} />
          <Stack.Screen name="exercise/[id]" options={{ title: 'Exercise' }} />
          <Stack.Screen name="programs" options={{ title: 'Programs' }} />
          <Stack.Screen name="program-edit" options={{ title: 'Your program' }} />
          <Stack.Screen name="supplements" options={{ title: 'Supplements' }} />
          <Stack.Screen name="supplement/[id]" options={{ title: 'Supplement' }} />
          <Stack.Screen name="library/index" options={{ title: 'Library' }} />
          <Stack.Screen name="library/[...slug]" options={{ title: 'Article' }} />
          <Stack.Screen name="review" options={{ title: 'Weekly review' }} />
          <Stack.Screen name="settings" options={{ title: 'Settings' }} />
          <Stack.Screen name="reminders" options={{ title: 'Reminders' }} />
        </Stack.Protected>
      </Stack>
    </>
  );
}
