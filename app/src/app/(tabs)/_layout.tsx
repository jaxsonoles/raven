import Ionicons from '@expo/vector-icons/Ionicons';
import { Tabs } from 'expo-router';
import { BottomTabBar } from 'expo-router/tabs';
import { View } from 'react-native';

import { AskBar } from '@/ui/ask-bar';
import { useColors } from '@/ui/theme';

export default function TabLayout() {
  const c = useColors();
  const icon = (name: keyof typeof Ionicons.glyphMap) => ({ color, size }: { color: unknown; size: number }) => <Ionicons name={name} color={color as string} size={size} />;
  return (
    <Tabs
      tabBar={(props) => (
        <View>
          <AskBar tab={props.state.routes[props.state.index]?.name ?? 'today'} />
          <BottomTabBar {...props} />
        </View>
      )}
      screenOptions={{ headerShown: false, tabBarActiveTintColor: c.text, tabBarInactiveTintColor: c.dim, tabBarStyle: { backgroundColor: c.bg, borderTopColor: c.line },
        tabBarLabelStyle: { fontWeight: '600' }, sceneStyle: { backgroundColor: c.bg } }}>
      <Tabs.Screen name="today" options={{ title: 'Today', tabBarIcon: icon('ellipse-outline') }} />
      <Tabs.Screen name="food" options={{ title: 'Food', tabBarIcon: icon('restaurant-outline') }} />
      <Tabs.Screen name="train" options={{ title: 'Train', tabBarIcon: icon('barbell-outline') }} />
      <Tabs.Screen name="progress" options={{ title: 'Progress', tabBarIcon: icon('trending-up-outline') }} />
    </Tabs>
  );
}
