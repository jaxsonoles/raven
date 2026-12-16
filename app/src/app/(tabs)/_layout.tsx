import Ionicons from '@expo/vector-icons/Ionicons';
import { Tabs } from 'expo-router';
import { BottomTabBar } from 'expo-router/tabs';
import { View } from 'react-native';
import Animated, { interpolate, useAnimatedStyle, useReducedMotion } from 'react-native-reanimated';

import { AskBar, coachSheetProgress } from '@/ui/ask-bar';
import { useColors } from '@/ui/theme';

export default function TabLayout() {
  const c = useColors();
  const reduced = useReducedMotion();
  const behindStyle = useAnimatedStyle(() => {
    const p = coachSheetProgress.value;
    if (reduced || p <= 0.001) return { transform: [{ scale: 1 }], borderRadius: 0 };
    return {
      transform: [{ scale: interpolate(p, [0, 1], [1, 0.955]) }],
      borderRadius: interpolate(p, [0, 1], [0, 18]),
    };
  }, [reduced]);

  const icon = (name: keyof typeof Ionicons.glyphMap) => ({ color, size }: { color: unknown; size: number }) => <Ionicons name={name} color={color as string} size={size} />;
  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <Animated.View style={[{ flex: 1, overflow: 'hidden', backgroundColor: c.bg }, behindStyle]}>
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
      </Animated.View>
    </View>
  );
}
