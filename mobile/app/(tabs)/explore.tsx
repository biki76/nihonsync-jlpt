import React, { useCallback, useEffect, useState } from 'react';
import {
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import Animated, { FadeInDown } from 'react-native-reanimated';
import {
  Clock,
  Crown,
  Lock,
  Play,
  Sparkles,
  Target,
  Unlock,
} from 'lucide-react-native';
import { useAuth } from '@/context/AuthContext';
import { usePreferences } from '@/context/PreferencesContext';
import { fetchExamsWithAccess } from '@/services/examService';
import { UnlockExamModal } from '@/components/UnlockExamModal';
import { FreeAdBanner } from '@/components/FreeAdBanner';
import { SpringPressable } from '@/components/MotionPrimitives';
import { SkeletonBlock } from '@/components/Skeleton';
import { NihonSyncMark } from '@/components/NihonSyncMark';
import { RADII } from '@/theme/tokens';
import { TYPE } from '@/theme/typography';
import type { ExamWithAccess, JlptLevel, RewardedAdProgress } from '@/types/jlpt';

const LEVELS: JlptLevel[] = ['N5', 'N4', 'N3', 'N2', 'N1'];

function QuestionSetCard({
  exam,
  index,
  onPress,
}: {
  exam: ExamWithAccess;
  index: number;
  onPress: (exam: ExamWithAccess) => void;
}) {
  const { colors } = usePreferences();

  const isFree = exam.test_number === 1;
  const isUnlocked = exam.can_start || exam.has_active_ad_unlock || isFree;
  const adsWatched = exam.ads_watched ?? 0;

  let statusLabel = 'LOCKED';
  let statusBg = colors.surfaceSubtle;
  let statusInk = colors.inkSecondary;

  if (isFree) {
    statusLabel = 'FREE SET';
    statusBg = colors.successSoft;
    statusInk = colors.success;
  } else if (isUnlocked) {
    statusLabel = 'UNLOCKED';
    statusBg = colors.brandSoft;
    statusInk = colors.brand;
  } else if (adsWatched > 0) {
    statusLabel = `${adsWatched}/3 ADS`;
    statusBg = colors.rewardSoft;
    statusInk = colors.reward;
  }

  return (
    <Animated.View entering={FadeInDown.delay(Math.min(index, 8) * 45).duration(340)}>
      <SpringPressable
        onPress={() => onPress(exam)}
        cadence="frequent"
        style={[
          styles.card,
          {
            backgroundColor: colors.surface,
            borderColor: colors.border,
          },
        ]}
      >
        <View style={styles.cardTop}>
          <View style={styles.setBadgeRow}>
            <View
              style={[
                styles.setNumberBox,
                { backgroundColor: isUnlocked ? colors.brand : colors.surfaceSubtle },
              ]}
            >
              <Text
                style={[
                  styles.setNumberText,
                  { color: isUnlocked ? '#FFFFFF' : colors.inkPrimary },
                ]}
              >
                {String(exam.test_number).padStart(2, '0')}
              </Text>
            </View>
            <View style={[styles.levelTag, { backgroundColor: colors.surfaceSubtle }]}>
              <Text style={[TYPE.caption, { color: colors.inkPrimary, fontWeight: '800' }]}>
                {exam.level}
              </Text>
            </View>
          </View>

          <View style={[styles.statusPill, { backgroundColor: statusBg }]}>
            {isFree ? (
              <Sparkles size={12} color={statusInk} />
            ) : isUnlocked ? (
              <Unlock size={12} color={statusInk} />
            ) : (
              <Lock size={12} color={statusInk} />
            )}
            <Text style={[styles.statusText, { color: statusInk }]}>{statusLabel}</Text>
          </View>
        </View>

        <Text style={[TYPE.title, styles.cardTitle, { color: colors.inkPrimary }]} numberOfLines={2}>
          {exam.title}
        </Text>

        <View style={styles.metaRow}>
          <View style={styles.metaItem}>
            <Clock size={14} color={colors.inkMuted} />
            <Text style={[TYPE.caption, styles.metaText, { color: colors.inkSecondary }]}>
              {exam.total_time_minutes} min
            </Text>
          </View>
          <View style={[styles.metaDot, { backgroundColor: colors.border }]} />
          <View style={styles.metaItem}>
            <Target size={14} color={colors.inkMuted} />
            <Text style={[TYPE.caption, styles.metaText, { color: colors.inkSecondary }]}>
              Pass {exam.total_score_required}/{exam.max_total_score}
            </Text>
          </View>
        </View>

        <View style={[styles.cardFooter, { borderTopColor: colors.border }]}>
          {!isUnlocked && adsWatched > 0 ? (
            <View style={styles.progressWrap}>
              {[1, 2, 3].map((step) => (
                <View
                  key={step}
                  style={[
                    styles.progressSegment,
                    {
                      backgroundColor:
                        adsWatched >= step ? colors.rewardFill : colors.surfaceSubtle,
                    },
                  ]}
                />
              ))}
            </View>
          ) : (
            <Text style={[TYPE.caption, styles.footerHint, { color: colors.inkMuted }]}>
              {isUnlocked ? 'Ready for full simulation' : 'Watch 3 ads or unlock with Pro'}
            </Text>
          )}

          <View
            style={[
              styles.ctaChip,
              { backgroundColor: isUnlocked ? colors.brand : colors.surfaceSubtle },
            ]}
          >
            {isUnlocked ? (
              <Play size={13} color="#FFFFFF" />
            ) : (
              <Crown size={13} color={colors.pro} />
            )}
            <Text
              style={[
                TYPE.caption,
                styles.ctaChipText,
                { color: isUnlocked ? '#FFFFFF' : colors.inkPrimary },
              ]}
            >
              {isUnlocked ? 'Start' : 'Unlock'}
            </Text>
          </View>
        </View>
      </SpringPressable>
    </Animated.View>
  );
}

export default function ExploreScreen() {
  const router = useRouter();
  const { hasActivePro, unlockedLevels } = useAuth();
  const { colors, themeMode } = usePreferences();

  const [level, setLevel] = useState<JlptLevel>('N5');
  const [exams, setExams] = useState<ExamWithAccess[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedLockedExam, setSelectedLockedExam] = useState<ExamWithAccess | null>(null);

  const loadExams = useCallback(async (lvl: JlptLevel) => {
    try {
      const data = await fetchExamsWithAccess(lvl, hasActivePro, unlockedLevels);
      setExams(data);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [hasActivePro, unlockedLevels]);

  useEffect(() => {
    setLoading(true);
    void loadExams(level);
  }, [level, loadExams]);

  const startExam = (examId: string) => {
    router.push({ pathname: '/exam/briefing', params: { examId } });
  };

  const handleCardPress = (exam: ExamWithAccess) => {
    if (exam.can_start || exam.has_active_ad_unlock || exam.test_number === 1 || hasActivePro) {
      startExam(exam.id);
    } else {
      setSelectedLockedExam(exam);
    }
  };

  const handleProgressUpdated = (examId: string, progress: RewardedAdProgress) => {
    setExams((prev) =>
      prev.map((item) =>
        item.id === examId
          ? {
              ...item,
              ads_watched: progress.ads_watched,
              unlocked_until: progress.unlocked_until,
              has_active_ad_unlock: progress.is_unlocked,
              can_start: progress.is_unlocked,
            }
          : item
      )
    );
    setSelectedLockedExam((prev) =>
      prev && prev.id === examId
        ? {
            ...prev,
            ads_watched: progress.ads_watched,
            unlocked_until: progress.unlocked_until,
            has_active_ad_unlock: progress.is_unlocked,
            can_start: progress.is_unlocked,
          }
        : prev
    );
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.canvas }]} edges={['top']}>
      <View style={styles.header}>
        <View>
          <Text style={[TYPE.overline, { color: colors.brand }]}>JLPT QUESTION SETS</Text>
          <Text style={[TYPE.display, { color: colors.inkPrimary, marginTop: 2 }]}>
            Explore
          </Text>
        </View>
        <NihonSyncMark size={28} variant={themeMode === 'dark' ? 'dark' : 'light'} />
      </View>

      <View style={styles.levelRow}>
        {LEVELS.map((lvl) => {
          const active = level === lvl;
          return (
            <Pressable
              key={lvl}
              onPress={() => setLevel(lvl)}
              style={[
                styles.levelPill,
                {
                  backgroundColor: active ? colors.brand : colors.surface,
                  borderColor: active ? colors.brand : colors.border,
                },
              ]}
            >
              <Text
                style={[
                  TYPE.bodyStrong,
                  { color: active ? '#FFFFFF' : colors.inkSecondary },
                ]}
              >
                {lvl}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {!hasActivePro && (
        <View style={styles.bannerWrap}>
          <FreeAdBanner onGoPro={() => router.push('/pro' as never)} />
        </View>
      )}

      {loading ? (
        <View style={styles.skeletonList}>
          {[1, 2, 3].map((k) => (
            <SkeletonBlock key={k} width="100%" height={176} radius={RADII.card} />
          ))}
        </View>
      ) : (
        <FlatList
          data={exams}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                void loadExams(level);
              }}
              tintColor={colors.brand}
            />
          }
          renderItem={({ item, index }) => (
            <QuestionSetCard exam={item} index={index} onPress={handleCardPress} />
          )}
        />
      )}

      <UnlockExamModal
        exam={selectedLockedExam}
        onClose={() => setSelectedLockedExam(null)}
        onProgressUpdated={handleProgressUpdated}
        onStartUnlockedExam={(examId) => {
          setSelectedLockedExam(null);
          startExam(examId);
        }}
        onUpgradePress={() => {
          setSelectedLockedExam(null);
          router.push('/pro' as never);
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 14,
  },
  levelRow: {
    flexDirection: 'row',
    paddingHorizontal: 20,
    gap: 8,
    marginBottom: 14,
  },
  levelPill: {
    flex: 1,
    height: 40,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bannerWrap: { paddingHorizontal: 20, marginBottom: 12 },
  skeletonList: { paddingHorizontal: 20, gap: 14, paddingTop: 4 },
  listContent: { paddingHorizontal: 20, gap: 14, paddingBottom: 124 },
  card: {
    borderRadius: RADII.card,
    borderWidth: 1,
    padding: 18,
    gap: 14,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  setBadgeRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  setNumberBox: {
    width: 34,
    height: 34,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  setNumberText: { fontSize: 14, fontWeight: '800', fontVariant: ['tabular-nums'] },
  levelTag: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 9,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  statusText: { fontSize: 11, fontWeight: '800', letterSpacing: 0.6 },
  cardTitle: {
    fontSize: 18,
    lineHeight: 25,
    letterSpacing: -0.25,
  },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  metaItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  metaText: { fontSize: 13, lineHeight: 18, fontWeight: '600', fontVariant: ['tabular-nums'] },
  metaDot: { width: 4, height: 4, borderRadius: 2 },
  cardFooter: {
    borderTopWidth: 1,
    paddingTop: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  footerHint: { fontSize: 13, lineHeight: 18, fontWeight: '500', flex: 1 },
  progressWrap: { flex: 1, flexDirection: 'row', gap: 6 },
  progressSegment: { flex: 1, height: 6, borderRadius: 999 },
  ctaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 15,
    paddingVertical: 9,
    borderRadius: 12,
  },
  ctaChipText: { fontWeight: '800', fontSize: 13, lineHeight: 16 },
});
