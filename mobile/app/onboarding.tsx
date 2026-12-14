import React, { useRef, useState } from 'react';
import {
  Dimensions,
  FlatList,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import Animated, {
  FadeInDown,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { usePreferences } from '@/context/PreferencesContext';
import { NihonSyncMark } from '@/components/NihonSyncMark';
import { ArrowRightIcon, ChartIcon, HeadsetIcon } from '@/components/AppIcons';
import { RADII } from '@/theme/tokens';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

interface SlideItem {
  id: string;
  badge: string;
  title: string;
  body: string;
  kind: 'brand' | 'audio' | 'chart';
}

const SLIDES: SlideItem[] = [
  {
    id: 'welcome',
    badge: 'WELCOME TO NIHONSYNC',
    title: 'Get into rhythm with Japanese',
    body: 'Authentic N5–N1 JLPT mock exams designed to feel calm, structured, and effortless from beginner to advanced.',
    kind: 'brand',
  },
  {
    id: 'timing',
    badge: 'REAL EXAM SIMULATION',
    title: 'Official sections & listening audio',
    body: 'Practice Vocabulary, Grammar, Reading, and Listening with real section timers, furigana toggles, and briefing chimes.',
    kind: 'audio',
  },
  {
    id: 'progress',
    badge: 'CLEAR SCORECARDS',
    title: 'Track every attempt in one place',
    body: 'Review detailed pass/fail breakdowns and section accuracy inside your dedicated Results window whenever you want.',
    kind: 'chart',
  },
];

export default function OnboardingScreen() {
  const router = useRouter();
  const { colors, themeMode, completeOnboarding } = usePreferences();
  const listRef = useRef<FlatList<SlideItem>>(null);
  const [index, setIndex] = useState(0);
  const btnScale = useSharedValue(1);

  const btnStyle = useAnimatedStyle(() => ({
    transform: [{ scale: btnScale.value }],
  }));

  const finish = async () => {
    await completeOnboarding();
    router.replace('/(tabs)' as never);
  };

  const handleNext = () => {
    btnScale.value = withSpring(0.94, { damping: 12, stiffness: 320 }, () => {
      btnScale.value = withSpring(1, { damping: 12, stiffness: 220 });
    });
    if (index < SLIDES.length - 1) {
      const next = index + 1;
      setIndex(next);
      listRef.current?.scrollToIndex({ index: next, animated: true });
    } else {
      void finish();
    }
  };

  const onMomentumEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const page = Math.round(e.nativeEvent.contentOffset.x / SCREEN_WIDTH);
    if (page !== index) setIndex(page);
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.canvas }]}>
      <View style={styles.topBar}>
        <View style={styles.brandMini}>
          <NihonSyncMark size={28} variant={themeMode === 'dark' ? 'dark' : 'light'} />
          <Text style={[styles.brandMiniText, { color: colors.inkPrimary }]}>
            nihon<Text style={{ color: colors.brand }}>sync</Text>
          </Text>
        </View>
        <Pressable onPress={() => void finish()} hitSlop={12}>
          <Text style={[styles.skipText, { color: colors.inkMuted }]}>Skip</Text>
        </Pressable>
      </View>

      <FlatList
        ref={listRef}
        data={SLIDES}
        keyExtractor={(item) => item.id}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={onMomentumEnd}
        renderItem={({ item }) => (
          <View style={[styles.slide, { width: SCREEN_WIDTH }]}>
            <Animated.View
              entering={FadeInDown.duration(420)}
              style={[
                styles.heroTile,
                {
                  backgroundColor: item.kind === 'brand' ? '#0F172A' : colors.surface,
                  borderColor: colors.border,
                },
              ]}
            >
              {item.kind === 'brand' ? (
                <NihonSyncMark size={112} variant="dark" />
              ) : (
                <View style={[styles.iconCircle, { backgroundColor: colors.brandSoft }]}>
                  {item.kind === 'audio' ? (
                    <HeadsetIcon size={54} color={colors.brand} />
                  ) : (
                    <ChartIcon size={54} color={colors.brand} />
                  )}
                </View>
              )}
            </Animated.View>

            <Text style={[styles.badge, { color: colors.brand }]}>{item.badge}</Text>
            <Text style={[styles.title, { color: colors.inkPrimary }]}>{item.title}</Text>
            <Text style={[styles.body, { color: colors.inkSecondary }]}>{item.body}</Text>
          </View>
        )}
      />

      <View style={styles.footer}>
        <View style={styles.dots}>
          {SLIDES.map((s, i) => (
            <View
              key={s.id}
              style={[
                styles.dot,
                {
                  width: i === index ? 26 : 8,
                  backgroundColor: i === index ? colors.brand : colors.border,
                },
              ]}
            />
          ))}
        </View>

        <AnimatedPressable
          onPress={handleNext}
          style={[styles.cta, { backgroundColor: colors.brand }, btnStyle]}
        >
          <Text style={styles.ctaText}>
            {index === SLIDES.length - 1 ? 'Start Practicing' : 'Continue'}
          </Text>
          <ArrowRightIcon size={18} color="#FFFFFF" />
        </AnimatedPressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 22,
    paddingTop: 8,
  },
  brandMini: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  brandMiniText: { fontSize: 19, fontWeight: '800', letterSpacing: -0.4 },
  skipText: { fontSize: 15, fontWeight: '600' },
  slide: {
    flex: 1,
    paddingHorizontal: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroTile: {
    width: 196,
    height: 196,
    borderRadius: 44,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 34,
    shadowColor: '#0F172A',
    shadowOpacity: 0.14,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 10 },
    elevation: 8,
  },
  iconCircle: {
    width: 112,
    height: 112,
    borderRadius: 56,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1.8,
    marginBottom: 10,
  },
  title: {
    fontSize: 28,
    fontWeight: '800',
    textAlign: 'center',
    letterSpacing: -0.5,
    marginBottom: 12,
  },
  body: {
    fontSize: 15,
    lineHeight: 23,
    textAlign: 'center',
    maxWidth: 320,
  },
  footer: {
    paddingHorizontal: 24,
    paddingBottom: 24,
    gap: 20,
  },
  dots: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
  },
  dot: { height: 8, borderRadius: 4 },
  cta: {
    height: 56,
    borderRadius: RADII.button,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  ctaText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
});
