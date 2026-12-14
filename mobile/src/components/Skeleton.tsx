import React, { useEffect } from 'react';
import { StyleSheet, View, type DimensionValue } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { usePreferences } from '@/context/PreferencesContext';
import { RADII } from '@/theme/tokens';

interface SkeletonBlockProps {
  width: DimensionValue;
  height: number;
  radius?: number;
}

export function SkeletonBlock({ width, height, radius = RADII.sm }: SkeletonBlockProps) {
  const { colors, reduceMotion } = usePreferences();
  const opacity = useSharedValue(0.45);

  useEffect(() => {
    if (reduceMotion) return;
    opacity.value = withRepeat(
      withTiming(0.95, { duration: 850, easing: Easing.inOut(Easing.ease) }),
      -1,
      true
    );
  }, [reduceMotion, opacity]);

  const animStyle = useAnimatedStyle(() => ({ opacity: opacity.value }));

  return (
    <Animated.View
      style={[
        animStyle,
        { width, height, borderRadius: radius, backgroundColor: colors.surfaceSubtle },
      ]}
    />
  );
}

export function ExamCardSkeleton() {
  const { colors } = usePreferences();
  return (
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <View style={styles.row}>
        <SkeletonBlock width={72} height={24} radius={RADII.pill} />
        <SkeletonBlock width={110} height={16} />
      </View>
      <SkeletonBlock width="78%" height={22} />
      <SkeletonBlock width="100%" height={6} radius={RADII.pill} />
      <SkeletonBlock width="100%" height={48} radius={RADII.md} />
    </View>
  );
}

export function HeroSkeleton() {
  const { colors } = usePreferences();
  return (
    <View style={[styles.hero, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <View style={styles.heroLeft}>
        <SkeletonBlock width={110} height={14} />
        <SkeletonBlock width={90} height={34} />
        <SkeletonBlock width="85%" height={16} />
      </View>
      <SkeletonBlock width={84} height={84} radius={RADII.pill} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: 20, borderRadius: 22, borderWidth: 1, gap: 14 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  hero: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 24,
    borderRadius: 24,
    borderWidth: 1,
    gap: 16,
  },
  heroLeft: { flex: 1, gap: 10 },
});
