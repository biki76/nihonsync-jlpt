import React, { useEffect } from 'react';
import {
  Pressable,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);
const SMOOTH_EASE = Easing.bezier(0.22, 1, 0.36, 1);

export type MotionCadence = 'frequent' | 'standard' | 'expressive';

export interface SpringPressableProps extends Omit<PressableProps, 'style'> {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  scaleTo?: number;
  cadence?: MotionCadence;
  haptic?: 'light' | 'medium' | 'selection' | 'none';
}

const CADENCE_CONFIG: Record<
  MotionCadence,
  {
    scale: number;
    opacity: number;
    pressIn: { damping: number; stiffness: number; mass: number };
    pressOut: { damping: number; stiffness: number; mass: number };
  }
> = {
  frequent: {
    scale: 0.975,
    opacity: 0.92,
    pressIn: { damping: 24, stiffness: 420, mass: 0.65 },
    pressOut: { damping: 22, stiffness: 320, mass: 0.7 },
  },
  standard: {
    scale: 0.965,
    opacity: 0.94,
    pressIn: { damping: 22, stiffness: 340, mass: 0.72 },
    pressOut: { damping: 20, stiffness: 260, mass: 0.78 },
  },
  expressive: {
    scale: 0.95,
    opacity: 0.95,
    pressIn: { damping: 18, stiffness: 290, mass: 0.78 },
    pressOut: { damping: 16, stiffness: 230, mass: 0.82 },
  },
};

export function SpringPressable({
  children,
  style,
  scaleTo,
  cadence = 'standard',
  haptic = 'light',
  onPressIn,
  onPressOut,
  onPress,
  disabled,
  ...rest
}: SpringPressableProps) {
  const reducedMotion = useReducedMotion();
  const scale = useSharedValue(1);
  const opacity = useSharedValue(1);
  const cfg = CADENCE_CONFIG[cadence];
  const targetScale = scaleTo ?? cfg.scale;

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ scale: scale.value }],
  }));

  const handlePressIn: PressableProps['onPressIn'] = (e) => {
    if (!disabled) {
      opacity.value = withTiming(cfg.opacity, { duration: 110, easing: SMOOTH_EASE });
      if (!reducedMotion) {
        scale.value = withSpring(targetScale, cfg.pressIn);
      }
    }
    onPressIn?.(e);
  };

  const handlePressOut: PressableProps['onPressOut'] = (e) => {
    opacity.value = withTiming(1, { duration: 180, easing: SMOOTH_EASE });
    if (!reducedMotion) {
      scale.value = withSpring(1, cfg.pressOut);
    }
    onPressOut?.(e);
  };

  const handlePress: PressableProps['onPress'] = (e) => {
    if (!disabled && haptic !== 'none') {
      if (haptic === 'selection') {
        void Haptics.selectionAsync();
      } else if (haptic === 'medium') {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      } else {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      }
    }
    onPress?.(e);
  };

  return (
    <AnimatedPressable
      {...rest}
      disabled={disabled}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      onPress={handlePress}
      style={[style, animatedStyle]}
    >
      {children}
    </AnimatedPressable>
  );
}

export interface StaggeredEntranceProps {
  index?: number;
  delayMs?: number;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}

export function StaggeredEntrance({
  index = 0,
  delayMs = 55,
  children,
  style,
}: StaggeredEntranceProps) {
  const reducedMotion = useReducedMotion();
  const opacity = useSharedValue(reducedMotion ? 1 : 0);
  const translateY = useSharedValue(reducedMotion ? 0 : 14);

  useEffect(() => {
    if (reducedMotion) {
      opacity.value = 1;
      translateY.value = 0;
      return;
    }
    const wait = Math.min(index, 6) * delayMs;
    opacity.value = withDelay(
      wait,
      withTiming(1, { duration: 320, easing: SMOOTH_EASE })
    );
    translateY.value = withDelay(
      wait,
      withTiming(0, { duration: 360, easing: SMOOTH_EASE })
    );
  }, [delayMs, index, opacity, reducedMotion, translateY]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: translateY.value }],
  }));

  return <Animated.View style={[style, animatedStyle]}>{children}</Animated.View>;
}

export interface CelebrationPopProps {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  active?: boolean;
}

export function CelebrationPop({
  children,
  style,
  active = true,
}: CelebrationPopProps) {
  const reducedMotion = useReducedMotion();
  const scale = useSharedValue(1);

  useEffect(() => {
    if (!active || reducedMotion) return;
    scale.value = withSequence(
      withSpring(1.05, { damping: 14, stiffness: 280 }),
      withSpring(1, { damping: 18, stiffness: 240 })
    );
  }, [active, reducedMotion, scale]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  return <Animated.View style={[style, animatedStyle]}>{children}</Animated.View>;
}
