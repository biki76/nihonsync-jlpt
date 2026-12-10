import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import {
  CheckCircle2,
  Crown,
  PartyPopper,
  Play,
  PlayCircle,
  Sparkles,
  X,
} from 'lucide-react-native';
import { usePreferences } from '@/context/PreferencesContext';
import { watchRewardedAdForExam } from '@/services/adService';
import { RADII } from '@/theme/tokens';
import type { ExamWithAccess, RewardedAdProgress } from '@/types/jlpt';

interface UnlockExamModalProps {
  exam: ExamWithAccess | null;
  onClose: () => void;
  onProgressUpdated: (examId: string, progress: RewardedAdProgress) => void;
  onStartUnlockedExam: (examId: string) => void;
  onUpgradePress: () => void;
}

export function UnlockExamModal({
  exam,
  onClose,
  onProgressUpdated,
  onStartUnlockedExam,
  onUpgradePress,
}: UnlockExamModalProps) {
  const { colors, reduceMotion } = usePreferences();
  const [isWatchingAd, setIsWatchingAd] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const [justUnlocked, setJustUnlocked] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setJustUnlocked(false);
    setErrorMsg(null);
    setIsWatchingAd(false);
    setCountdown(0);
  }, [exam?.id]);

  if (!exam) return null;

  const adsWatched = justUnlocked ? 3 : exam.ads_watched;
  const remainingAds = Math.max(0, 3 - adsWatched);
  const minsEntries = Object.entries(exam.sectional_minimums ?? {});

  const handleWatchAd = async () => {
    if (isWatchingAd) return;
    setErrorMsg(null);
    setIsWatchingAd(true);
    try {
      const progress = await watchRewardedAdForExam(exam.id, {
        onCountdownTick: setCountdown,
      });
      Haptics.notificationAsync(
        progress.is_unlocked
          ? Haptics.NotificationFeedbackType.Success
          : Haptics.NotificationFeedbackType.Warning
      ).catch(() => {});
      onProgressUpdated(exam.id, progress);
      if (progress.is_unlocked) {
        setJustUnlocked(true);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to verify rewarded ad. Try again.');
    } finally {
      setIsWatchingAd(false);
      setCountdown(0);
    }
  };

  return (
    <Modal
      visible
      animationType={reduceMotion ? 'fade' : 'slide'}
      transparent
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <Pressable style={styles.dismissZone} onPress={onClose} accessibilityLabel="Dismiss sheet" />
        <View style={[styles.sheet, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          {/* HIG Sheet Grabber */}
          <View style={styles.grabberWrap}>
            <View style={[styles.grabber, { backgroundColor: colors.border }]} />
          </View>

          <View style={styles.header}>
            <View
              style={[
                styles.levelBadge,
                { backgroundColor: justUnlocked ? colors.successSoft : colors.proSoft },
              ]}
            >
              {justUnlocked ? (
                <PartyPopper size={14} color={colors.success} />
              ) : (
                <Crown size={14} color={colors.pro} />
              )}
              <Text
                style={[
                  styles.levelBadgeText,
                  { color: justUnlocked ? colors.success : colors.pro },
                ]}
              >
                {justUnlocked
                  ? 'UNLOCKED FOR 24 HOURS'
                  : `${exam.level} · SET ${String(exam.test_number).padStart(2, '0')}`}
              </Text>
            </View>

            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Close unlock sheet"
              style={[styles.closeBtn, { backgroundColor: colors.surfaceSubtle }]}
            >
              <X size={18} color={colors.inkPrimary} />
            </Pressable>
          </View>

          <Text style={[styles.title, { color: colors.inkPrimary }]}>{exam.title}</Text>
          <Text style={[styles.meta, { color: colors.inkSecondary }]}>
            {exam.total_time_minutes} min · Pass {exam.total_score_required}/{exam.max_total_score}
            {minsEntries.length > 0 ? ` · Min ${minsEntries.map(([, v]) => v).join('/')}` : ''}
          </Text>

          {justUnlocked ? (
            <View
              style={[
                styles.celebrateCard,
                { backgroundColor: colors.successSoft, borderColor: colors.successFill },
              ]}
            >
              <CheckCircle2 size={28} color={colors.success} />
              <Text style={[styles.celebrateTitle, { color: colors.success }]}>
                Set Unlocked for 24 Hours!
              </Text>
              <Text style={[styles.celebrateSub, { color: colors.inkPrimary }]}>
                You can start right now with zero ads inside the timed exam room.
              </Text>
              <Pressable
                onPress={() => onStartUnlockedExam(exam.id)}
                accessibilityRole="button"
                style={[styles.primaryBtn, { backgroundColor: colors.brand }]}
              >
                <Play size={18} color="#FFFFFF" />
                <Text style={styles.btnText}>Start Exam Briefing</Text>
              </Pressable>
            </View>
          ) : (
            <>
              <View
                style={[
                  styles.optionCard,
                  { backgroundColor: colors.rewardSoft, borderColor: colors.border },
                ]}
              >
                <View style={styles.optionHeader}>
                  <Sparkles size={18} color={colors.reward} />
                  <Text style={[styles.optionTitle, { color: colors.reward }]}>
                    Unlock for 24 Hours (Free)
                  </Text>
                </View>
                <Text style={[styles.optionSub, { color: colors.inkSecondary }]}>
                  Watch 3 short ads to open this set for 24 hours. Zero ads inside the test room.
                </Text>

                <View style={styles.stepRow}>
                  {[1, 2, 3].map((step) => {
                    const done = adsWatched >= step;
                    return (
                      <View
                        key={step}
                        style={[
                          styles.stepBar,
                          { backgroundColor: done ? colors.rewardFill : colors.surface },
                        ]}
                      />
                    );
                  })}
                </View>
                <Text style={[styles.stepLabel, { color: colors.reward }]}>
                  {adsWatched}/3 watched · {remainingAds} more to unlock
                </Text>

                <Pressable
                  disabled={isWatchingAd}
                  onPress={handleWatchAd}
                  accessibilityRole="button"
                  style={[
                    styles.primaryBtn,
                    { backgroundColor: colors.rewardFill, opacity: isWatchingAd ? 0.8 : 1 },
                  ]}
                >
                  {isWatchingAd ? (
                    <>
                      <ActivityIndicator size="small" color="#FFFFFF" />
                      <Text style={styles.btnText}>Watching Ad ({countdown}s)...</Text>
                    </>
                  ) : (
                    <>
                      <PlayCircle size={18} color="#FFFFFF" />
                      <Text style={styles.btnText}>
                        Watch Ad {Math.min(adsWatched + 1, 3)} of 3
                      </Text>
                    </>
                  )}
                </Pressable>
              </View>

              {errorMsg ? (
                <Text style={[styles.errorText, { color: colors.danger }]}>{errorMsg}</Text>
              ) : null}

              <View
                style={[
                  styles.optionCard,
                  { backgroundColor: colors.proSoft, borderColor: colors.border },
                ]}
              >
                <View style={styles.optionHeader}>
                  <Crown size={18} color={colors.pro} />
                  <Text style={[styles.optionTitle, { color: colors.pro }]}>
                    NihonSync Pro Subscription
                  </Text>
                </View>
                <View style={styles.perkList}>
                  <View style={styles.perkRow}>
                    <CheckCircle2 size={16} color={colors.pro} />
                    <Text style={[styles.perkText, { color: colors.inkPrimary }]}>
                      All 100 JLPT mock exams (N5–N1) unlocked instantly
                    </Text>
                  </View>
                  <View style={styles.perkRow}>
                    <CheckCircle2 size={16} color={colors.pro} />
                    <Text style={[styles.perkText, { color: colors.inkPrimary }]}>
                      100% ad-free across Dashboard, History, and Review
                    </Text>
                  </View>
                </View>
                <Pressable
                  onPress={onUpgradePress}
                  accessibilityRole="button"
                  style={[styles.primaryBtn, { backgroundColor: colors.pro }]}
                >
                  <Text style={styles.btnText}>Explore NihonSync Pro</Text>
                </Pressable>
              </View>
            </>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.52)',
    justifyContent: 'flex-end',
  },
  dismissZone: { flex: 1 },
  sheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    paddingHorizontal: 24,
    paddingTop: 12,
    paddingBottom: 32,
    gap: 16,
  },
  grabberWrap: { alignItems: 'center', paddingBottom: 4 },
  grabber: { width: 36, height: 5, borderRadius: RADII.pill },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  levelBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: RADII.pill,
  },
  levelBadgeText: { fontSize: 12, fontWeight: '800', letterSpacing: 0.4 },
  closeBtn: {
    width: 44,
    height: 44,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 22, fontWeight: '800', letterSpacing: -0.3 },
  meta: { fontSize: 14, fontWeight: '600', fontVariant: ['tabular-nums'], marginTop: -8 },
  optionCard: { padding: 16, borderRadius: RADII.lg, borderWidth: 1, gap: 12 },
  optionHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  optionTitle: { fontSize: 16, fontWeight: '800' },
  optionSub: { fontSize: 14, lineHeight: 20 },
  stepRow: { flexDirection: 'row', gap: 8 },
  stepBar: { flex: 1, height: 8, borderRadius: RADII.pill },
  stepLabel: { fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  celebrateCard: {
    padding: 24,
    borderRadius: RADII.lg,
    borderWidth: 1.5,
    alignItems: 'center',
    gap: 12,
  },
  celebrateTitle: { fontSize: 19, fontWeight: '800', textAlign: 'center' },
  celebrateSub: { fontSize: 14, lineHeight: 20, textAlign: 'center' },
  primaryBtn: {
    width: '100%',
    minHeight: 50,
    borderRadius: RADII.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  btnText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
  perkList: { gap: 8 },
  perkRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  perkText: { fontSize: 14, flex: 1, lineHeight: 20 },
  errorText: { fontSize: 13, fontWeight: '600' },
});
