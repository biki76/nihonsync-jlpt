import React, { useCallback, useEffect, useState } from 'react';
import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import Svg, { Circle } from 'react-native-svg';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import {
  ArrowRight,
  Award,
  BookOpen,
  Compass,
  Crown,
  Play,
  TrendingUp,
} from 'lucide-react-native';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { usePreferences } from '@/context/PreferencesContext';
import { useOnlineCount } from '@/hooks/useOnlineCount';
import { fetchExamsWithAccess } from '@/services/examService';
import { FreeAdBanner } from '@/components/FreeAdBanner';
import { SpringPressable, StaggeredEntrance } from '@/components/MotionPrimitives';
import { SkeletonBlock } from '@/components/Skeleton';
import { NihonSyncMark } from '@/components/NihonSyncMark';
import { RADII } from '@/theme/tokens';
import { TYPE } from '@/theme/typography';
import type { ExamWithAccess, JlptLevel } from '@/types/jlpt';

const LEVEL_META: Record<JlptLevel, { minutes: number; pass: number }> = {
  N5: { minutes: 90, pass: 80 },
  N4: { minutes: 115, pass: 90 },
  N3: { minutes: 140, pass: 95 },
  N2: { minutes: 155, pass: 90 },
  N1: { minutes: 170, pass: 100 },
};

interface RecentBar {
  id: string;
  level: string;
  score: number;
}

export default function HomeScreen() {
  const router = useRouter();
  const { user, hasActivePro } = useAuth();
  const { colors: c, themeMode, reduceMotion } = usePreferences();
  const onlineCount = useOnlineCount(user?.id);

  const [exams, setExams] = useState<ExamWithAccess[]>([]);
  const [completedCount, setCompletedCount] = useState(0);
  const [recentBars, setRecentBars] = useState<RecentBar[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const compassTilt = useSharedValue(0);
  const awardFloat = useSharedValue(0);
  const onlinePulse = useSharedValue(1);

  useEffect(() => {
    if (reduceMotion) return;
    compassTilt.value = withRepeat(
      withSequence(
        withTiming(12, { duration: 1600, easing: Easing.inOut(Easing.sin) }),
        withTiming(-12, { duration: 1600, easing: Easing.inOut(Easing.sin) })
      ),
      -1,
      true
    );
    awardFloat.value = withRepeat(
      withSequence(
        withTiming(-3, { duration: 1300, easing: Easing.inOut(Easing.sin) }),
        withTiming(2, { duration: 1300, easing: Easing.inOut(Easing.sin) })
      ),
      -1,
      true
    );
    onlinePulse.value = withRepeat(
      withSequence(
        withTiming(1.35, { duration: 900, easing: Easing.inOut(Easing.quad) }),
        withTiming(1, { duration: 900, easing: Easing.inOut(Easing.quad) })
      ),
      -1,
      true
    );
  }, [awardFloat, compassTilt, onlinePulse, reduceMotion]);

  const compassAnimStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${compassTilt.value}deg` }],
  }));

  const awardAnimStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: awardFloat.value }],
  }));

  const onlineDotStyle = useAnimatedStyle(() => ({
    transform: [{ scale: onlinePulse.value }],
  }));

  const loadDashboard = useCallback(async () => {
    try {
      const [n5Exams, attemptsRes] = await Promise.all([
        fetchExamsWithAccess('N5', hasActivePro),
        user?.id
          ? supabase
              .from('user_attempts')
              .select('id, exam_id, total_score, exams(level)')
              .eq('user_id', user.id)
              .eq('status', 'completed')
              .order('completed_at', { ascending: false })
              .limit(6)
          : Promise.resolve({ data: [] as any[], error: null }),
      ]);

      setExams(n5Exams);
      const rows = (attemptsRes.data ?? []) as any[];
      const uniqueCompleted = new Set(rows.map((r) => r.exam_id));
      setCompletedCount(uniqueCompleted.size);
      setRecentBars(
        rows.reverse().map((r) => {
          const ex = Array.isArray(r.exams) ? r.exams[0] : r.exams;
          return {
            id: r.id,
            level: ex?.level ?? 'N5',
            score: r.total_score ?? 0,
          };
        })
      );
    } catch {
      // Preserve last loaded state on transient network hiccup
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [hasActivePro, user?.id]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  useFocusEffect(
    useCallback(() => {
      void loadDashboard();
    }, [loadDashboard])
  );

  const totalSets = Math.max(exams.length, 20);
  const pct = Math.min(100, Math.round((completedCount / totalSets) * 100));
  const ringRadius = 30;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringDashOffset = ringCircumference * (1 - pct / 100);

  const nextExam = exams.find((e) => e.test_number === 2) ?? exams[0] ?? null;
  const nextMeta = nextExam ? LEVEL_META[nextExam.level] : LEVEL_META.N5;

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: c.canvas }]} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void loadDashboard();
            }}
            tintColor={c.brand}
          />
        }
      >
        <View style={styles.header}>
          <View>
            <View style={styles.brandRow}>
              <NihonSyncMark size={26} variant={themeMode === 'dark' ? 'dark' : 'light'} />
              <Text style={[styles.brandWord, { color: c.inkPrimary }]}>
                nihon<Text style={{ color: c.brand }}>sync</Text>
              </Text>
            </View>
            <Text style={[TYPE.display, { color: c.inkPrimary, marginTop: 4 }]}>Home</Text>
          </View>

          <View style={styles.headerRight}>
            <View
              style={[
                styles.onlinePill,
                {
                  backgroundColor: c.surface,
                  borderColor: c.border,
                },
              ]}
            >
              <Animated.View style={[styles.onlineDot, onlineDotStyle]} />
              <Text style={[styles.onlineText, { color: c.inkPrimary }]}>
                {onlineCount} online
              </Text>
            </View>

            <SpringPressable
              onPress={() => router.push('/pro')}
              cadence="frequent"
              style={[
                styles.proPill,
                {
                  backgroundColor: hasActivePro ? c.brand : c.surface,
                  borderColor: hasActivePro ? c.brand : c.border,
                },
              ]}
            >
              <Crown size={15} color={hasActivePro ? '#FFFFFF' : c.brand} />
              <Text
                style={[
                  TYPE.bodyStrong,
                  { color: hasActivePro ? '#FFFFFF' : c.inkPrimary },
                ]}
              >
                {hasActivePro ? 'Pro' : 'Go Pro'}
              </Text>
            </SpringPressable>
          </View>
        </View>

        <StaggeredEntrance index={0} style={styles.group}>
          <Text style={[TYPE.overline, styles.groupLabel, { color: c.inkMuted }]}>
            Your Focus
          </Text>

          {loading ? (
            <View style={{ gap: 12 }}>
              <SkeletonBlock width="100%" height={116} radius={RADII.card} />
              <SkeletonBlock width="100%" height={148} radius={RADII.card} />
            </View>
          ) : (
            <>
              <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
                <View style={styles.readinessRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={[TYPE.overline, { color: c.brand }]}>Study Readiness</Text>
                    <Text style={[TYPE.metric, { color: c.inkPrimary, marginTop: 4 }]}>
                      {completedCount}/{totalSets}
                    </Text>
                    <Text style={[TYPE.caption, { color: c.inkMuted, marginTop: 4 }]}>
                      {pct}% of starter N5 mock sets completed
                    </Text>
                  </View>
                  <Svg width={72} height={72} viewBox="0 0 72 72">
                    <Circle
                      cx={36}
                      cy={36}
                      r={ringRadius}
                      stroke={c.surfaceSubtle}
                      strokeWidth={7}
                      fill="none"
                    />
                    <Circle
                      cx={36}
                      cy={36}
                      r={ringRadius}
                      stroke={c.brand}
                      strokeWidth={7}
                      fill="none"
                      strokeDasharray={`${ringCircumference} ${ringCircumference}`}
                      strokeDashoffset={ringDashOffset}
                      strokeLinecap="round"
                      rotation="-90"
                      origin="36, 36"
                    />
                  </Svg>
                </View>
              </View>

              {nextExam ? (
                <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
                  <Text style={[TYPE.overline, { color: c.inkMuted }]}>Recommended Next</Text>
                  <Text style={[TYPE.title, { color: c.inkPrimary, marginTop: 6 }]}>
                    {nextExam.title}
                  </Text>
                  <Text style={[TYPE.caption, { color: c.inkSecondary, marginTop: 4 }]}>
                    {nextExam.level} · {nextMeta.minutes} min · Pass {nextMeta.pass}/180
                  </Text>
                  <SpringPressable
                    cadence="expressive"
                    haptic="medium"
                    onPress={() =>
                      router.push({
                        pathname: '/exam/briefing',
                        params: { examId: nextExam.id },
                      })
                    }
                    style={[styles.primaryCta, { backgroundColor: c.brand }]}
                  >
                    <Play size={16} color="#FFFFFF" />
                    <Text style={[TYPE.bodyStrong, { color: '#FFFFFF' }]}>
                      Start Practice Exam
                    </Text>
                  </SpringPressable>
                </View>
              ) : null}
            </>
          )}
        </StaggeredEntrance>

        <StaggeredEntrance index={1} style={styles.group}>
          <Text style={[TYPE.overline, styles.groupLabel, { color: c.inkMuted }]}>
            Quick Categories
          </Text>
          <View style={styles.quickGrid}>
            <SpringPressable
              cadence="frequent"
              onPress={() => router.navigate('/(tabs)/explore' as never)}
              style={[styles.quickCard, { backgroundColor: c.surface, borderColor: c.border }]}
            >
              <View style={[styles.quickIcon, { backgroundColor: c.brandSoft }]}>
                <Animated.View style={compassAnimStyle}>
                  <Compass size={19} color={c.brand} />
                </Animated.View>
              </View>
              <Text style={[TYPE.bodyStrong, { color: c.inkPrimary, marginTop: 10 }]}>
                All 100 Sets
              </Text>
              <Text style={[TYPE.caption, { color: c.inkMuted, marginTop: 2 }]}>
                N5–N1 catalog
              </Text>
            </SpringPressable>

            <SpringPressable
              cadence="frequent"
              onPress={() => router.navigate('/(tabs)/results' as never)}
              style={[styles.quickCard, { backgroundColor: c.surface, borderColor: c.border }]}
            >
              <View style={[styles.quickIcon, { backgroundColor: c.brandSoft }]}>
                <Animated.View style={awardAnimStyle}>
                  <Award size={19} color={c.brand} />
                </Animated.View>
              </View>
              <Text style={[TYPE.bodyStrong, { color: c.inkPrimary, marginTop: 10 }]}>
                Scorecards
              </Text>
              <Text style={[TYPE.caption, { color: c.inkMuted, marginTop: 2 }]}>
                Exam results
              </Text>
            </SpringPressable>
          </View>
        </StaggeredEntrance>

        <StaggeredEntrance index={2} style={styles.group}>
          <Text style={[TYPE.overline, styles.groupLabel, { color: c.inkMuted }]}>
            Recent Activity
          </Text>
          <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
            <View style={styles.cardHeader}>
              <View style={styles.cardHeaderLeft}>
                <TrendingUp size={17} color={c.brand} />
                <Text style={[TYPE.bodyStrong, { color: c.inkPrimary }]}>Recent Scores</Text>
              </View>
              <SpringPressable
                cadence="frequent"
                onPress={() => router.navigate('/(tabs)/results' as never)}
                style={styles.inlineLink}
              >
                <Text style={[TYPE.caption, { color: c.brand, fontWeight: '600' }]}>
                  View All
                </Text>
                <ArrowRight size={14} color={c.brand} />
              </SpringPressable>
            </View>

            {recentBars.length === 0 ? (
              <View style={styles.emptySpark}>
                <BookOpen size={20} color={c.inkMuted} />
                <Text style={[TYPE.caption, { color: c.inkMuted, textAlign: 'center' }]}>
                  Finish a mock exam to chart your 180-point score trend here.
                </Text>
              </View>
            ) : (
              <View style={styles.barsRow}>
                {recentBars.map((bar, idx) => {
                  const fillPct = Math.max(8, Math.round((bar.score / 180) * 100));
                  const isLatest = idx === recentBars.length - 1;
                  return (
                    <View key={bar.id} style={styles.barCol}>
                      <Text style={[TYPE.caption, { color: c.inkMuted }]}>{bar.score}</Text>
                      <View style={[styles.barTrack, { backgroundColor: c.surfaceSubtle }]}>
                        <View
                          style={[
                            styles.barFill,
                            {
                              height: `${fillPct}%`,
                              backgroundColor: isLatest ? c.brand : c.border,
                            },
                          ]}
                        />
                      </View>
                      <Text style={[TYPE.caption, { color: c.inkMuted }]}>{bar.level}</Text>
                    </View>
                  );
                })}
              </View>
            )}
          </View>
        </StaggeredEntrance>

        {!hasActivePro ? (
          <StaggeredEntrance index={3}>
            <FreeAdBanner onGoPro={() => router.push('/pro')} />
          </StaggeredEntrance>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  content: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 124,
    gap: 24,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  onlinePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    minHeight: 36,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  onlineDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#10B981',
  },
  onlineText: {
    fontSize: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  brandWord: { fontSize: 18, fontWeight: '800', letterSpacing: -0.4 },
  proPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    minHeight: 38,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  group: { gap: 12 },
  groupLabel: { paddingHorizontal: 4 },
  card: {
    borderRadius: RADII.card,
    borderWidth: 1,
    padding: 18,
  },
  readinessRow: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  primaryCta: {
    marginTop: 16,
    minHeight: 50,
    borderRadius: RADII.button,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  quickGrid: { flexDirection: 'row', gap: 12 },
  quickCard: {
    flex: 1,
    borderRadius: RADII.card,
    borderWidth: 1,
    padding: 16,
  },
  quickIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  cardHeaderLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  inlineLink: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 32 },
  emptySpark: { alignItems: 'center', justifyContent: 'center', paddingVertical: 16, gap: 8 },
  barsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    gap: 8,
  },
  barCol: { flex: 1, alignItems: 'center', gap: 6 },
  barTrack: {
    width: 24,
    height: 68,
    borderRadius: 999,
    justifyContent: 'flex-end',
    overflow: 'hidden',
  },
  barFill: { width: '100%', borderRadius: 999 },
});
