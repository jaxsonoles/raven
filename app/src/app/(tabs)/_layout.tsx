import Ionicons from '@expo/vector-icons/Ionicons';
import { Tabs } from 'expo-router';

import { useColors } from '@/ui/theme';

export default function TabLayout() {
  const c = useColors();
  const icon = (name: keyof typeof Ionicons.glyphMap) => ({ color, size }: { color: unknown; size: number }) => <Ionicons name={name} color={color as string} size={size} />;
  return (
    <Tabs screenOptions={{ tabBarActiveTintColor: c.accent, tabBarInactiveTintColor: c.dim, tabBarStyle: { backgroundColor: c.card, borderTopColor: c.line }, headerStyle: { backgroundColor: c.bg }, headerTintColor: c.text, headerShadowVisible: false, sceneStyle: { backgroundColor: c.bg } }}>
      <Tabs.Screen name="today" options={{ title: 'Today', tabBarIcon: icon('today-outline') }} />
      <Tabs.Screen name="food" options={{ title: 'Food', tabBarIcon: icon('restaurant-outline') }} />
      <Tabs.Screen name="train" options={{ title: 'Train', tabBarIcon: icon('barbell-outline') }} />
      <Tabs.Screen name="coach" options={{ title: 'Coach', tabBarIcon: icon('chatbubbles-outline') }} />
      <Tabs.Screen name="progress" options={{ title: 'Progress', tabBarIcon: icon('trending-up-outline') }} />
    </Tabs>
  );
}
