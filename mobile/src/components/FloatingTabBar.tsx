import React, { useEffect } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  BarChart3,
  Compass,
  Home,
  type LucideIcon,
  Settings,
  User,
} from 'lucide-react-native';
import Animated, {
  FadeIn,
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { usePreferences } from '@/context/PreferencesContext';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

interface TabRoute {
  key: string;
  name: string;
}

interface FloatingTabBarProps {
  state: {
    index: number;
    routes: TabRoute[];
  };
  navigateToTab: (routeKey: string) => void;
}

const TAB_CONFIG: Record<string, { label: string; Icon: LucideIcon }> = {
  index: { label: 'Home', Icon: Home },
  explore: { label: 'Explore', Icon: Compass },
  results: { label: 'Results', Icon: BarChart3 },
  settings: { label: 'Settings', Icon: Settings },
  profile: { label: 'Profile', Icon: User },
};

const SPRING_CFG = { damping: 18, stiffness: 175, mass: 0.85 };

function PillTabItem({
  name,
  focused,
  onPress,
  brand,
  inactiveInk,
  activeWidth,
  idleWidth,
}: {
  name: string;
  focused: boolean;
  onPress: () => void;
  brand: string;
  inactiveInk: string;
  activeWidth: number;
  idleWidth: number;
}) {
  const cfg = TAB_CONFIG[name] ?? { label: 'Home', Icon: Home };
  const Icon = cfg.Icon;
  const progress = useSharedValue(focused ? 1 : 0);
  const pressScale = useSharedValue(1);

  useEffect(() => {
    progress.value = withSpring(focused ? 1 : 0, SPRING_CFG);
  }, [focused, progress]);

  const animStyle = useAnimatedStyle(() => {
    const width = idleWidth + (activeWidth - idleWidth) * progress.value;
    const backgroundColor = interpolateColor(
      progress.value,
      [0, 1],
      ['rgba(224, 79, 51, 0)', brand]
    );
    return {
      width,
      backgroundColor,
      transform: [{ scale: pressScale.value }],
    };
  });

  return (
    <AnimatedPressable
      onPress={onPress}
      onPressIn={() => {
        pressScale.value = withSpring(0.93, { damping: 16, stiffness: 260 });
      }}
      onPressOut={() => {
        pressScale.value = withSpring(1, { damping: 14, stiffness: 200 });
      }}
      style={[styles.tabItem, animStyle]}
      accessibilityRole="button"
      accessibilityState={focused ? { selected: true } : {}}
      accessibilityLabel={cfg.label}
    >
      <Icon size={19} color={focused ? '#FFFFFF' : inactiveInk} />
      {focused ? (
        <Animated.View entering={FadeIn.duration(200)}>
          <Text style={styles.activeLabel} numberOfLines={1}>
            {cfg.label}
          </Text>
        </Animated.View>
      ) : null}
    </AnimatedPressable>
  );
}

export function FloatingTabBar({ state, navigateToTab }: FloatingTabBarProps) {
  const insets = useSafeAreaInsets();
  const { width: screenWidth } = useWindowDimensions();
  const { colors, themeMode } = usePreferences();

  const orderedNames = ['index', 'explore', 'results', 'settings', 'profile'];
  const currentName = state.routes[state.index]?.name ?? 'index';

  const dockWidth = Math.min(screenWidth - 28, 440);
  const horizontalPad = 14; // 7 * 2
  const totalGaps = 16;     // 4 * 4
  const innerWidth = dockWidth - horizontalPad - totalGaps;
  const activeWidth = Math.round(innerWidth * 0.36);
  const idleWidth = (innerWidth - activeWidth) / 4;

  return (
    <View
      style={[styles.wrapper, { paddingBottom: Math.max(insets.bottom, 12) }]}
      pointerEvents="box-none"
    >
      <View
        style={[
          styles.dock,
          {
            width: dockWidth,
            backgroundColor: colors.tabBarBg,
            borderColor: themeMode === 'dark' ? colors.border : 'rgba(15, 23, 42, 0.08)',
          },
        ]}
      >
        {orderedNames.map((name) => {
          const route = state.routes.find((r) => r.name === name);
          if (!route) return null;
          return (
            <PillTabItem
              key={route.key}
              name={name}
              focused={currentName === name}
              onPress={() => navigateToTab(route.key)}
              brand={colors.brand}
              inactiveInk={colors.tabBarInactiveInk}
              activeWidth={activeWidth}
              idleWidth={idleWidth}
            />
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    left: 14,
    right: 14,
    bottom: 0,
    alignItems: 'center',
  },
  dock: {
    height: 62,
    borderRadius: 31,
    borderWidth: 1,
    paddingHorizontal: 7,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    gap: 4,
    shadowColor: '#0F172A',
    shadowOpacity: 0.14,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
  },
  tabItem: {
    height: 46,
    borderRadius: 23,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    overflow: 'hidden',
  },
  activeLabel: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '700',
  },
});
