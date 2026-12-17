// app/(tabs)/_layout.tsx
import { Tabs } from 'expo-router';
import { colors, isPaper, themed, themedBorder } from '@/utils/design-system';
import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useIsWideWeb } from '@/utils/webLayout';

export default function TabLayout() {
  // In a wide browser window the sidebar (WebShell) is the navigation, so the tab bar is hidden.
  const wideWeb = useIsWideWeb();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarStyle: wideWeb ? { display: 'none' } : {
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
