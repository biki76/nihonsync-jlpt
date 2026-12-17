import React, { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import Svg, { ClipPath, Defs, G, Path, Polygon } from 'react-native-svg';
import { setAudioModeAsync, useAudioPlayer } from 'expo-audio';

const BRAND_CHIME = require('../../assets/brand-chime.wav');

const AnimatedPath = Animated.createAnimatedComponent(Path);

const COLORS = {
  bg: '#0F172A',
  barBg: '#1E293B',
  barBorder: 'rgba(250, 248, 244, 0.14)',
  vermilion: '#E04F33',
  ivory: '#FAF8F4',
  muted: '#94A3B8',
};

const LOOP_PATH =
  'M 140.35 174.00 L 72.48 174.00 A 54.00 54.00 0 1 1 72.48 66.00 L 80.33 66.00 A 28.08 28.08 0 0 1 100.19 74.22 L 144.44 118.47';

const CUT_POLYGON =
  '-15.00,-15.00 255.00,-15.00 255.00,144.30 84.73,144.30 168.43,228.00 -15.00,228.00';

const ARC_LEN = 380;
const BAR_WIDTH = 286;
const BAR_HEIGHT = 44;

interface AnimatedSplashProps {
  ready?: boolean;
  onFinish?: () => void;
  /** How long the final horizontal lockup holds before fading out (ms). */
  holdDurationMs?: number;
}

interface StaggeredCharProps {
  char: string;
  delay: number;
  style: object;
  riseFrom?: number;
  duration?: number;
}

const StaggeredChar: React.FC<StaggeredCharProps> = ({
  char,
  delay,
  style,
  riseFrom = 18,
  duration = 260,
}) => {
  const translateY = useSharedValue(riseFrom);
  const opacity = useSharedValue(0);

  useEffect(() => {
    translateY.value = withDelay(
      delay,
      withTiming(0, { duration, easing: Easing.out(Easing.cubic) })
    );
    opacity.value = withDelay(
      delay,
      withTiming(1, { duration: Math.round(duration * 0.8) })
    );
  }, [delay, duration, opacity, translateY]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }],
    opacity: opacity.value,
  }));

  return (
    <View style={styles.charMask}>
      <Animated.Text style={[style, animatedStyle]}>{char}</Animated.Text>
    </View>
  );
};

export const AnimatedSplash: React.FC<AnimatedSplashProps> = ({
  ready = true,
  onFinish,
  holdDurationMs = 950,
}) => {
  const onFinishRef = useRef(onFinish);
  onFinishRef.current = onFinish;
  const exitStartedRef = useRef(false);
  const chimePlayedRef = useRef(false);
  const chimePlayer = useAudioPlayer(BRAND_CHIME);

  // Phase 1: 9B Emblem stroke draw-in (0 - 900ms)
  const rightArcOffset = useSharedValue(ARC_LEN);
  const leftArcOffset = useSharedValue(ARC_LEN);
  const microLabelOpacity = useSharedValue(0);

  // Phase 2: Stacked lockup container fade-out at morph (2000ms)
  const stackedTextOpacity = useSharedValue(1);
  const stackedTextScale = useSharedValue(1);

  // Phase 3: Emblem morph + hairline-to-ribbon expansion (2000 - 2750ms)
  const emblemTranslateY = useSharedValue(-34);
  const emblemScale = useSharedValue(1);
  const barOpacity = useSharedValue(0);
  const barWidth = useSharedValue(2);

  // Phase 4: Right-edge tag slide-in (3180ms)
  const tagOpacity = useSharedValue(0);
  const tagTranslateY = useSharedValue(10);

  // Phase 5: Splash exit fade
  const containerOpacity = useSharedValue(1);

  // Play brand theme chime once synced with emblem draw-in (respects silent switch)
  useEffect(() => {
    if (chimePlayedRef.current) return;
    chimePlayedRef.current = true;
    const t = setTimeout(() => {
      setAudioModeAsync({ playsInSilentMode: false, shouldPlayInBackground: false })
        .then(() => {
          chimePlayer.seekTo(0);
          chimePlayer.play();
        })
        .catch(() => {});
    }, 120);
    return () => clearTimeout(t);
  }, [chimePlayer]);

  // Run intro + morph once on mount (never restarts on parent re-renders)
  useEffect(() => {
    const easeOut = Easing.out(Easing.cubic);
    const easeInOut = Easing.inOut(Easing.cubic);

    rightArcOffset.value = withDelay(
      120,
      withTiming(0, { duration: 580, easing: easeOut })
    );
    leftArcOffset.value = withDelay(
      340,
      withTiming(0, { duration: 580, easing: easeOut })
    );
    microLabelOpacity.value = withDelay(720, withTiming(1, { duration: 240 }));

    stackedTextOpacity.value = withDelay(
      2000,
      withTiming(0, { duration: 220, easing: easeOut })
    );
    stackedTextScale.value = withDelay(
      2000,
      withTiming(0.86, { duration: 220, easing: easeOut })
    );

    emblemTranslateY.value = withDelay(
      2050,
      withTiming(0, { duration: 480, easing: easeInOut })
    );
    emblemScale.value = withDelay(
      2050,
      withTiming(0.32, { duration: 480, easing: easeInOut })
    );

    barOpacity.value = withDelay(2000, withTiming(1, { duration: 120 }));
    barWidth.value = withDelay(
      2120,
      withTiming(BAR_WIDTH, { duration: 520, easing: easeInOut })
    );

    tagOpacity.value = withDelay(3180, withTiming(1, { duration: 240 }));
    tagTranslateY.value = withDelay(
      3180,
      withTiming(0, { duration: 260, easing: easeOut })
    );
  }, [
    barOpacity,
    barWidth,
    emblemScale,
    emblemTranslateY,
    leftArcOffset,
    microLabelOpacity,
    rightArcOffset,
    stackedTextOpacity,
    stackedTextScale,
    tagOpacity,
    tagTranslateY,
  ]);

  // Phase 5: Fade out once app is ready
  useEffect(() => {
    if (!ready || exitStartedRef.current) return;
    exitStartedRef.current = true;

    const exitStart = 3450 + holdDurationMs;
    const exitDuration = 360;
    const finish = () => onFinishRef.current?.();

    containerOpacity.value = withDelay(
      exitStart,
      withTiming(0, { duration: exitDuration, easing: Easing.out(Easing.cubic) }, (done) => {
        if (done) runOnJS(finish)();
      })
    );
  }, [ready, holdDurationMs, containerOpacity]);

  const rightArcProps = useAnimatedProps(() => ({
    strokeDashoffset: rightArcOffset.value,
  }));

  const leftArcProps = useAnimatedProps(() => ({
    strokeDashoffset: leftArcOffset.value,
  }));

  const containerStyle = useAnimatedStyle(() => ({
    opacity: containerOpacity.value,
  }));

  const emblemStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: emblemTranslateY.value },
      { scale: emblemScale.value },
    ],
  }));

  // Keep translateY inside animated transform so it isn't overwritten by scale
  const stackedGroupStyle = useAnimatedStyle(() => ({
    opacity: stackedTextOpacity.value,
    transform: [{ translateY: 44 }, { scale: stackedTextScale.value }],
  }));

  const microLabelStyle = useAnimatedStyle(() => ({
    opacity: microLabelOpacity.value,
  }));

  const barStyle = useAnimatedStyle(() => ({
    opacity: barOpacity.value,
    width: barWidth.value,
  }));

  const tagStyle = useAnimatedStyle(() => ({
    opacity: tagOpacity.value,
    transform: [{ translateY: tagTranslateY.value }],
  }));

  const stackedWord = 'NihonSync'.split('');
  const leftRibbonWord = 'NIHONSYNC'.split('');
  const rightRibbonWord = 'JLPT'.split('');

  return (
    <Animated.View style={[styles.container, containerStyle]} pointerEvents="none">
      {/* Phase 3 & 4: Expanding Horizontal Ribbon */}
      <Animated.View style={[styles.ribbon, barStyle]}>
        <View style={styles.ribbonLeft}>
          {leftRibbonWord.map((ch, idx) => (
            <StaggeredChar
              key={`left-${idx}`}
              char={ch}
              delay={2320 + idx * 36}
              riseFrom={14}
              duration={220}
              style={styles.ribbonLeftText}
            />
          ))}
        </View>

        <View style={styles.emblemSpacer} />

        <View style={styles.ribbonRight}>
          {rightRibbonWord.map((ch, idx) => (
            <StaggeredChar
              key={`right-${idx}`}
              char={ch}
              delay={2780 + idx * 65}
              riseFrom={14}
              duration={230}
              style={styles.ribbonRightText}
            />
          ))}
          <Animated.Text style={[styles.ribbonTag, tagStyle]}>
            N5–N1
          </Animated.Text>
        </View>
      </Animated.View>

      {/* Phase 1 & 3: Morphing 9B Interlocking Emblem */}
      <Animated.View style={[styles.emblemWrapper, emblemStyle]} pointerEvents="none">
        <Svg width={92} height={92} viewBox="0 0 240 240" fill="none">
          <Defs>
            <ClipPath id="splash-cut-l">
              <Polygon points={CUT_POLYGON} />
            </ClipPath>
            <ClipPath id="splash-cut-r">
              <Polygon points={CUT_POLYGON} />
            </ClipPath>
          </Defs>
          <G clipPath="url(#splash-cut-l)">
            <AnimatedPath
              d={LOOP_PATH}
              stroke={COLORS.ivory}
              strokeWidth={25.92}
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray={ARC_LEN}
              animatedProps={leftArcProps}
            />
          </G>
          <G rotation={180} origin="120, 120" clipPath="url(#splash-cut-r)">
            <AnimatedPath
              d={LOOP_PATH}
              stroke={COLORS.vermilion}
              strokeWidth={25.92}
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray={ARC_LEN}
              animatedProps={rightArcProps}
            />
          </G>
        </Svg>
      </Animated.View>

      {/* Phase 1 & 2: Stacked Vertical Lockup (fades out at 2000ms) */}
      <Animated.View
        style={[styles.stackedGroup, stackedGroupStyle]}
        pointerEvents="none"
      >
        <Animated.Text style={[styles.microLabel, microLabelStyle]}>
          JLPT EXAM SIMULATOR
        </Animated.Text>
        <View style={styles.stackedWordRow}>
          {stackedWord.map((ch, idx) => (
            <StaggeredChar
              key={`stack-${idx}`}
              char={ch}
              delay={920 + idx * 65}
              riseFrom={22}
              duration={280}
              style={
                idx >= 5 ? styles.stackedAccentChar : styles.stackedPrimaryChar
              }
            />
          ))}
        </View>
      </Animated.View>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: COLORS.bg,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 999,
  },
  emblemWrapper: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stackedGroup: {
    position: 'absolute',
    alignItems: 'center',
  },
  microLabel: {
    color: COLORS.muted,
    fontSize: 9,
    fontWeight: '600',
    letterSpacing: 2.4,
    marginBottom: 4,
  },
  stackedWordRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  stackedPrimaryChar: {
    color: COLORS.ivory,
    fontSize: 28,
    fontWeight: '700',
    letterSpacing: -0.4,
  },
  stackedAccentChar: {
    color: COLORS.vermilion,
    fontSize: 28,
    fontWeight: '700',
    letterSpacing: -0.4,
  },
  ribbon: {
    height: BAR_HEIGHT,
    backgroundColor: COLORS.barBg,
    borderColor: COLORS.barBorder,
    borderWidth: 1,
    borderRadius: 6,
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  ribbonLeft: {
    width: 120,
    flexShrink: 0,
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  emblemSpacer: {
    width: 32,
    height: 32,
    flexShrink: 0,
  },
  ribbonRight: {
    width: 120,
    flexShrink: 0,
    flexDirection: 'row',
    justifyContent: 'flex-start',
    alignItems: 'baseline',
  },
  ribbonLeftText: {
    color: COLORS.ivory,
    fontSize: 12,
    fontWeight: '500',
    letterSpacing: 1.1,
  },
  ribbonRightText: {
    color: COLORS.ivory,
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 1.2,
  },
  ribbonTag: {
    color: COLORS.vermilion,
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.6,
    marginLeft: 5,
  },
  charMask: {
    overflow: 'hidden',
  },
});

export default AnimatedSplash;
