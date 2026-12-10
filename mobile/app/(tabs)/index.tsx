import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import Svg, { Circle } from 'react-native-svg';
import * as Haptics from 'expo-haptics';
import {
  CheckCircle2,
  Compass,
  Crown,
  Lock,
  Play,
  RefreshCw,
  Sparkles,
} from 'lucide-react-native';
import { useAuth } from '@/context/AuthContext';
import { usePreferences } from '@/context/PreferencesContext';
import { fetchExamsWithAccess } from '@/services/examService';
import { supabase } from '@/lib/supabase';
import { UnlockExamModal } from '@/components/UnlockExamModal';
import { FreeAdBanner } from '@/components/FreeAdBanner';
import { RADII } from '@/theme/tokens';
import type { ExamWithAccess, JlptLevel, RewardedAdProgress } from '@/types/jlpt';

const LEVELS: JlptLevel[] = ['N5', 'N4', 'N3', 'N2', 'N1'];
type FilterKey = 'all' | 'free' | 'pro' | 'completed';

function formatHoursLeft(iso: string | null): string {
  if (!iso) return '';
  const ms = Date.parse(iso) - Date.now();
  if (ms <= 0) return 'Expired';
  const hrs = Math.ceil(ms / (1000 * 60 * 60));
  return `${hrs}h left`;
}

export default function ExamsDashboardScreen() {
  const router = useRouter();
  const { user, hasActivePro } = useAuth();
  const { colors } = usePreferences();

  const [selectedLevel, setSelectedLevel] = useState<JlptLevel>('N5');
  const [filter, setFilter] = useState<FilterKey>('all');
  const [exams, setExams] = useState<ExamWithAccess[]>([]);
  const [completedIds, setCompletedIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lockedModalExam, setLockedModalExam] = useState<ExamWithAccess | null>(null);

  const loadCatalog = useCallback(async () => {
    setErrorMsg(null);
    try {
      const [examRows, attemptsRes] = await Promise.all([
        fetchExamsWithAccess(selectedLevel, hasActivePro),
        user?.id
          ? supabase
              .from('user_attempts')
              .select('exam_id')
              .eq('user_id', user.id)
              .eq('status', 'completed')
          : Promise.resolve({ data: [], error: null }),
      ]);
      setExams(examRows);
      const done = new Set<string>();
      for (const row of (attemptsRes.data ?? []) as { exam_id: string }[]) {
        done.add(row.exam_id);
      }
      setCompletedIds(done);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load exams.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [selectedLevel, hasActivePro, user?.id]);

  useEffect(() => {
    setLoading(true);
    loadCatalog();
  }, [loadCatalog]);

  const filteredExams = useMemo(() => {
    return exams.filter((e) => {
      if (filter === 'free') return !e.is_premium;
      if (filter === 'pro') return e.is_premium;
      if (filter === 'completed') return completedIds.has(e.id);
      return true;
    });
  }, [exams, filter, completedIds]);

  const completedInLevel = useMemo(
    () => exams.filter((e) => completedIds.has(e.id)).length,
    [exams, completedIds]
  );

  const readinessPct =
    exams.length > 0 ? Math.round((completedInLevel / exams.length) * 100) : 0;
  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference * (1 - readinessPct / 100);

  const handleProgressUpdated = (examId: string, progress: RewardedAdProgress) => {
    setExams((prev) =>
      prev.map((item) => {
        if (item.id !== examId) return item;
        const updated: ExamWithAccess = {
          ...item,
          ads_watched: progress.ads_watched,
          unlocked_until: progress.unlocked_until,
          has_active_ad_unlock: progress.is_unlocked,
          can_start: !item.is_premium || hasActivePro || progress.is_unlocked,
        };
        if (lockedModalExam?.id === examId) {
          setLockedModalExam(updated);
        }
        return updated;
      })
    );
  };

  const handleGoPro = () => {
    setLockedModalExam(null);
    Alert.alert(
      'NihonSync Pro',
      'Google Play & Apple IAP billing will be wired in Phase 4. Pro accounts active on the web sync automatically.'
    );
  };

  const openBriefing = (examId: string) => {
    router.push({ pathname: '/exam/briefing', params: { examId } });
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.canvas }]}>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              loadCatalog();
            }}
            tintColor={colors.brand}
          />
        }
      >
        <View style={styles.headerRow}>
          <View>
            <Text style={[styles.greeting, { color: colors.inkMuted }]}>NihonSync JLPT</Text>
            <Text style={[styles.title, { color: colors.inkPrimary }]}>Exam Studio</Text>
          </View>
          <Pressable
            onPress={handleGoPro}
            accessibilityRole="button"
            style={[
              styles.proPill,
              { backgroundColor: hasActivePro ? colors.successSoft : colors.proSoft },
            ]}
          >
            <Crown size={15} color={hasActivePro ? colors.success : colors.pro} />
            <Text
              style={[
                styles.proPillText,
                { color: hasActivePro ? colors.success : colors.pro },
              ]}
            >
              {hasActivePro ? 'Pro Active' : 'Go Pro'}
            </Text>
          </Pressable>
        </View>

        {/* Readiness Ring Hero Card */}
        <View style={[styles.heroCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.heroLeft}>
            <Text style={[styles.heroEyebrow, { color: colors.brand }]}>
              {selectedLevel} COMPLETION
            </Text>
            <Text style={[styles.heroStat, { color: colors.inkPrimary }]}>
              {completedInLevel}/{exams.length || 20}
            </Text>
            <Text style={[styles.heroSub, { color: colors.inkSecondary }]}>
              {readinessPct}% of published {selectedLevel} mock sets finished
            </Text>
          </View>
          <Svg width={84} height={84} viewBox="0 0 84 84">
            <Circle
              cx={42}
              cy={42}
              r={radius}
              stroke={colors.surfaceSubtle}
              strokeWidth={8}
              fill="none"
            />
            <Circle
              cx={42}
              cy={42}
              r={radius}
              stroke={colors.successFill}
              strokeWidth={8}
              strokeLinecap="round"
              strokeDasharray={`${circumference}`}
              strokeDashoffset={strokeDashoffset}
              rotation={-90}
              origin="42, 42"
              fill="none"
            />
          </Svg>
        </View>

        {/* 5-Column N5-N1 Segmented Pill */}
        <View style={[styles.levelBar, { backgroundColor: colors.surfaceSubtle }]}>
          {LEVELS.map((lvl) => {
            const active = lvl === selectedLevel;
            return (
              <Pressable
                key={lvl}
                onPress={() => {
                  Haptics.selectionAsync().catch(() => {});
                  setSelectedLevel(lvl);
                }}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                style={[styles.levelChip, active && { backgroundColor: colors.brand }]}
              >
                <Text
                  style={[
                    styles.levelText,
                    { color: active ? '#FFFFFF' : colors.inkSecondary },
                  ]}
                >
                  {lvl}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Filter Chips */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
          {(
            [
              ['all', 'All'],
              ['free', 'Free 1–2'],
              ['pro', 'Pro 3–20'],
              ['completed', 'Completed'],
            ] as const
          ).map(([key, label]) => {
            const active = filter === key;
            return (
              <Pressable
                key={key}
                onPress={() => setFilter(key)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={[
                  styles.filterChip,
                  {
                    backgroundColor: active ? colors.inkPrimary : colors.surface,
                    borderColor: active ? colors.inkPrimary : colors.border,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.filterText,
                    { color: active ? colors.surface : colors.inkSecondary },
                  ]}
                >
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {!hasActivePro ? <FreeAdBanner onGoPro={handleGoPro} /> : null}

        {loading ? (
          <View style={styles.stateBox}>
            <ActivityIndicator size="large" color={colors.brand} />
          </View>
        ) : errorMsg ? (
          <View style={[styles.stateBox, { backgroundColor: colors.dangerSoft, borderRadius: RADII.lg }]}>
            <Text style={[styles.stateTitle, { color: colors.danger }]}>{errorMsg}</Text>
            <Pressable
              onPress={loadCatalog}
              accessibilityRole="button"
              style={[styles.secondaryBtn, { backgroundColor: colors.brand }]}
            >
              <RefreshCw size={16} color="#FFFFFF" />
              <Text style={styles.primaryBtnText}>Retry</Text>
            </Pressable>
          </View>
        ) : filteredExams.length === 0 ? (
          <View style={[styles.stateBox, { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: RADII.lg }]}>
            <Compass size={28} color={colors.brand} />
            <Text style={[styles.stateTitle, { color: colors.inkPrimary }]}>
              No sets in this view yet
            </Text>
            <Text style={[styles.stateSub, { color: colors.inkSecondary }]}>
              Try starting a free mock test to build your {selectedLevel} scorecard.
            </Text>
            <Pressable
              onPress={() => setFilter('free')}
              accessibilityRole="button"
              style={[styles.secondaryBtn, { backgroundColor: colors.brand }]}
            >
              <Text style={styles.primaryBtnText}>Browse Free Sets</Text>
            </Pressable>
          </View>
        ) : (
          filteredExams.map((exam) => {
            const isDone = completedIds.has(exam.id);
            const badgeBg = !exam.is_premium
              ? colors.successSoft
              : exam.has_active_ad_unlock
                ? colors.rewardSoft
                : colors.proSoft;
            const badgeInk = !exam.is_premium
              ? colors.success
              : exam.has_active_ad_unlock
                ? colors.reward
                : colors.pro;
            const badgeText = !exam.is_premium
              ? 'FREE'
              : exam.has_active_ad_unlock
                ? `UNLOCKED · ${formatHoursLeft(exam.unlocked_until)}`
                : exam.ads_watched > 0
                  ? `PRO · ${exam.ads_watched}/3 ADS`
                  : 'PRO';

            return (
              <View
                key={exam.id}
                style={[styles.examCard, { backgroundColor: colors.surface, borderColor: colors.border }]}
              >
                <View style={styles.examTop}>
                  <View style={[styles.badge, { backgroundColor: badgeBg }]}>
                    {isDone ? (
                      <CheckCircle2 size={12} color={badgeInk} />
                    ) : !exam.can_start ? (
                      <Lock size={12} color={badgeInk} />
                    ) : null}
                    <Text style={[styles.badgeText, { color: badgeInk }]}>{badgeText}</Text>
                  </View>
                  <Text style={[styles.metaText, { color: colors.inkMuted }]}>
                    {exam.total_time_minutes}m · Pass {exam.total_score_required}/{exam.max_total_score}
                  </Text>
                </View>

                <Text style={[styles.examTitle, { color: colors.inkPrimary }]}>{exam.title}</Text>

                <View style={styles.segTrack}>
                  {[0, 1, 2].map((seg) => (
                    <View
                      key={seg}
                      style={[
                        styles.segFill,
                        { backgroundColor: isDone ? colors.successFill : colors.surfaceSubtle },
                      ]}
                    />
                  ))}
                </View>

                <Pressable
                  onPress={() => {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                    if (exam.can_start) {
                      openBriefing(exam.id);
                    } else {
                      setLockedModalExam(exam);
                    }
                  }}
                  accessibilityRole="button"
                  style={[
                    styles.primaryBtn,
                    { backgroundColor: exam.can_start ? colors.brand : colors.rewardFill },
                  ]}
                >
                  {exam.can_start ? (
                    <>
                      <Play size={16} color="#FFFFFF" />
                      <Text style={styles.primaryBtnText}>
                        {isDone ? 'Retake Exam' : 'Open Exam Briefing'}
                      </Text>
                    </>
                  ) : (
                    <>
                      <Sparkles size={16} color="#FFFFFF" />
                      <Text style={styles.primaryBtnText}>
                        Unlock (3 Ads · 24h) or Pro
                      </Text>
                    </>
                  )}
                </Pressable>
              </View>
            );
          })
        )}
      </ScrollView>

      <UnlockExamModal
        exam={lockedModalExam}
        onClose={() => setLockedModalExam(null)}
        onProgressUpdated={handleProgressUpdated}
        onStartUnlockedExam={(id) => {
          setLockedModalExam(null);
          openBriefing(id);
        }}
        onUpgradePress={handleGoPro}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  content: { padding: 24, paddingBottom: 128, gap: 16 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  greeting: { fontSize: 13, fontWeight: '600' },
  title: { fontSize: 28, fontWeight: '800', letterSpacing: -0.5 },
  proPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    minHeight: 44,
    borderRadius: RADII.pill,
  },
  proPillText: { fontSize: 13, fontWeight: '800' },
  heroCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 24,
    borderRadius: 24,
    borderWidth: 1,
    shadowColor: '#0F172A',
    shadowOpacity: 0.06,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 4,
  },
  heroLeft: { flex: 1, gap: 4 },
  heroEyebrow: { fontSize: 12, fontWeight: '800', letterSpacing: 0.6 },
  heroStat: { fontSize: 34, fontWeight: '800', fontVariant: ['tabular-nums'] },
  heroSub: { fontSize: 14, lineHeight: 20 },
  levelBar: { flexDirection: 'row', padding: 4, borderRadius: RADII.pill, gap: 4 },
  levelChip: {
    flex: 1,
    minHeight: 44,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  levelText: { fontSize: 14, fontWeight: '700' },
  filterRow: { gap: 8 },
  filterChip: {
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: RADII.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterText: { fontSize: 14, fontWeight: '700' },
  stateBox: { padding: 24, alignItems: 'center', gap: 12 },
  stateTitle: { fontSize: 17, fontWeight: '800', textAlign: 'center' },
  stateSub: { fontSize: 14, lineHeight: 20, textAlign: 'center' },
  secondaryBtn: {
    minHeight: 48,
    paddingHorizontal: 20,
    borderRadius: RADII.pill,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  examCard: {
    padding: 20,
    borderRadius: 22,
    borderWidth: 1,
    gap: 12,
    shadowColor: '#0F172A',
    shadowOpacity: 0.05,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 3,
  },
  examTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADII.pill,
  },
  badgeText: { fontSize: 11, fontWeight: '800' },
  metaText: { fontSize: 13, fontWeight: '600', fontVariant: ['tabular-nums'] },
  examTitle: { fontSize: 18, fontWeight: '800' },
  segTrack: { flexDirection: 'row', gap: 6 },
  segFill: { flex: 1, height: 6, borderRadius: RADII.pill },
  primaryBtn: {
    minHeight: 50,
    borderRadius: RADII.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryBtnText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
});
