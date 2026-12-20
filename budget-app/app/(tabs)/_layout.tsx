// app/(tabs)/_layout.tsx
import { Tabs } from 'expo-router';
import { colors, isPaper, themed, themedBorder } from '@/utils/design-system';
import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { isWeb } from '@/utils/webLayout';
import { Platform, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SideStripNav } from '@/components/layout/SideStripNav';
import { usesSideStripNav } from '@/utils/wideLayout';

export default function TabLayout() {
  // In a browser the web shell (WebShell) is the navigation at every width: a sidebar in a wide
  // window, its own tab bar in a narrow one. So this tab bar is hidden there.
  const onWeb = isWeb;
  // On an unfolded iPhone Duo the tabs move into the strip beside the screen, under the clock.
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const sideStrip = usesSideStripNav(Platform.OS, width, insets.right);
  return (
    <Tabs
      tabBar={sideStrip ? (props) => <SideStripNav {...props} /> : undefined}
      screenOptions={{
        headerShown: false,
        tabBarStyle: onWeb ? { display: 'none' } : {
          backgroundColor: isPaper ? colors.surface : '#120a2c',
          borderTopColor: themedBorder('rgba(255,255,255,0.08)'),
          height: 70,
          paddingBottom: 12,
          paddingTop: 8,
        },
        tabBarActiveTintColor: themed('#c084fc'),
        tabBarInactiveTintColor: themed('#94a3b8'),
      }}
    >
      <Tabs.Screen
        name="dashboard"
        options={{
          title: 'Home',
          tabBarIcon: ({ color, size }) => <Ionicons name="home" size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="calendar"
        options={{
          title: 'Calendar',
          tabBarIcon: ({ color, size }) => <Ionicons name="calendar" size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="ai-chat"
        options={{
          title: 'AI',
          tabBarIcon: ({ color, size }) => <Ionicons name="sparkles" size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="budget"
        options={{ href: null }}
      />
      <Tabs.Screen
        name="goals"
        options={{
          title: 'Finance',
          tabBarIcon: ({ color, size }) => <Ionicons name="wallet-outline" size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: 'Settings',
          tabBarIcon: ({ color, size }) => <Ionicons name="settings" size={size} color={color} />,
        }}
      />
    </Tabs>
  );
}
