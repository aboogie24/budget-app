// components/layout/SideStripNav.tsx
//
// The tabs as a column in the strip an unfolded iPhone Duo keeps beside the screen for the clock
// and status icons. The app leaves that strip empty otherwise, so putting the navigation there
// gives the screens back the height of the bottom tab bar. See utils/wideLayout.ts.
import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { themed } from '@/utils/design-system';
import { lightHaptic } from '@/utils/haptics';
import { SIDE_STRIP_STATUS_HEIGHT } from '@/utils/wideLayout';

// What expo-router's Tabs hands to a custom tab bar.
type TabBarProps = Parameters<NonNullable<React.ComponentProps<typeof Tabs>['tabBar']>>[0];

const ACTIVE = themed('#c084fc');
const INACTIVE = themed('#94a3b8');

export function SideStripNav({ state, descriptors, navigation }: TabBarProps) {
  const insets = useSafeAreaInsets();

  return (
    <View
      style={[styles.strip, { width: insets.right, top: Math.max(insets.top, SIDE_STRIP_STATUS_HEIGHT) }]}
      accessibilityRole="tablist"
    >
      {state.routes.map((route, index) => {
        const { options } = descriptors[route.key];
        // A tab hidden from the bar (href: null) stays hidden here.
        const itemStyle = StyleSheet.flatten(options.tabBarItemStyle);
        if (itemStyle?.display === 'none') return null;

        const focused = state.index === index;
        const color = focused ? ACTIVE : INACTIVE;
        const label = typeof options.title === 'string' ? options.title : route.name;

        const onPress = () => {
          const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
          if (!focused && !event.defaultPrevented) {
            lightHaptic();
            navigation.navigate(route.name, route.params);
          }
        };

        return (
          <TouchableOpacity
            key={route.key}
            style={styles.item}
            onPress={onPress}
            onLongPress={() => navigation.emit({ type: 'tabLongPress', target: route.key })}
            accessibilityRole="tab"
            accessibilityState={{ selected: focused }}
            accessibilityLabel={options.tabBarAccessibilityLabel ?? label}
            testID={`side-strip-tab-${route.name}`}
          >
            <View style={[styles.iconWrap, focused && styles.iconWrapActive]}>
              {options.tabBarIcon?.({ focused, color, size: 24 })}
            </View>
            <Text style={[styles.label, { color }]} numberOfLines={1}>{label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  strip: {
    position: 'absolute',
    right: 0,
    alignItems: 'center',
    gap: 6,
  },
  item: {
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 64,
    minHeight: 60,
    gap: 2,
  },
  iconWrap: {
    width: 52,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconWrapActive: {
    backgroundColor: themed('rgba(192,132,252,0.16)'),
  },
  label: {
    fontSize: 11,
    fontWeight: '600',
  },
});
