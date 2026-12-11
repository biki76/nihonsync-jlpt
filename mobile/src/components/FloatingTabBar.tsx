import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { BookOpenCheck, History, SlidersHorizontal } from 'lucide-react-native';
import { PALETTES, RADII, type ThemeMode } from '@/theme/tokens';

interface FloatingTabBarProps extends BottomTabBarProps {
  mode: ThemeMode;
}

const ICONS = {
  index: BookOpenCheck,
  history: History,
  settings: SlidersHorizontal,
} as const;

const ROUTE_PATHS: Record<string, '/(tabs)' | '/(tabs)/history' | '/(tabs)/settings'> = {
  index: '/(tabs)',
  history: '/(tabs)/history',
  settings: '/(tabs)/settings',
};

export function FloatingTabBar({ state, descriptors, navigation, mode }: FloatingTabBarProps) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const colors = PALETTES[mode];

  return (
    <View
      pointerEvents="box-none"
      style={[styles.wrapper, { paddingBottom: Math.max(insets.bottom, 12) }]}
    >
      <View style={[styles.pill, { backgroundColor: colors.tabBarBg }]}>
        {state.routes.map((route, idx) => {
          const isFocused = state.index === idx;
          const label = descriptors[route.key]?.options.title ?? route.name;
          const IconComponent =
            ICONS[route.name as keyof typeof ICONS] ?? BookOpenCheck;

          const onPress = () => {
            Haptics.selectionAsync().catch(() => {});
            if (isFocused) return;
            if (typeof navigation?.emit === 'function') {
              const event = navigation.emit({
                type: 'tabPress',
                target: route.key,
                canPreventDefault: true,
              });
              if (event.defaultPrevented) return;
            }
            if (typeof navigation?.navigate === 'function') {
              navigation.navigate(route.name);
            } else {
              const target = ROUTE_PATHS[route.name] ?? '/(tabs)';
              router.navigate(target);
            }
          };

          return (
            <Pressable
              key={route.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: isFocused }}
              accessibilityLabel={label}
              onPress={onPress}
              style={[
                styles.item,
                isFocused && { backgroundColor: colors.tabBarActiveBg },
              ]}
            >
              <IconComponent
                size={20}
                color={isFocused ? colors.tabBarActiveInk : colors.tabBarInactiveInk}
              />
              {isFocused ? (
                <Text style={[styles.label, { color: colors.tabBarActiveInk }]}>
                  {label}
                </Text>
              ) : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    padding: 6,
    borderRadius: RADII.pill,
    shadowColor: '#0F172A',
    shadowOpacity: 0.18,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
  },
  item: {
    minHeight: 48,
    minWidth: 56,
    paddingHorizontal: 16,
    borderRadius: RADII.pill,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  label: {
    fontSize: 14,
    fontWeight: '700',
  },
});
