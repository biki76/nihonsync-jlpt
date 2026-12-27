import { getSafeErrorMessage } from '@/utils/safeError';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { setAudioModeAsync, useAudioPlayer } from 'expo-audio';
const CHIME_ASSET = require('../../assets/chime.wav');
import * as Haptics from 'expo-haptics';
import { ArrowLeft, Clock, Headphones, Play, ShieldAlert, Volume2 } from 'lucide-react-native';
import { usePreferences } from '@/context/PreferencesContext';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import { startExamAttempt } from '@/services/examService';
import { RADII } from '@/theme/tokens';
import type { ExamRecord } from '@/types/jlpt';

interface ExamSectionRow {
  id: string;
  section_number: number;
  section_title_ja: string;
  section_title_en: string;
  time_limit_minutes: number;
}

export default function ExamBriefingScreen() {
  const { examId } = useLocalSearchParams<{ examId: string }>();
  const router = useRouter();
  const { colors } = usePreferences();
  const { user } = useAuth();

  const [exam, setExam] = useState<ExamRecord | null>(null);
  const [sections, setSections] = useState<ExamSectionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [audioChecked, setAudioChecked] = useState(false);
  const chimePlayer = useAudioPlayer(CHIME_ASSET);

  useEffect(() => {
    if (!examId) return;
    let active = true;
    Promise.all([
      supabase.from('exams').select('*').eq('id', examId).single(),
      supabase
        .from('exam_sections')
        .select('id, section_number, section_title_ja, section_title_en, time_limit_minutes')
        .eq('exam_id', examId)
        .order('section_number', { ascending: true }),
    ])
      .then(([examRes, secRes]) => {
        if (!active) return;
        if (examRes.data) setExam(examRes.data as ExamRecord);
        if (secRes.data) setSections(secRes.data as ExamSectionRow[]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [examId]);

  const handleAudioCheck = async () => {
    try {
      await setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: false });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      chimePlayer.seekTo(0);
      chimePlayer.play();
      setAudioChecked(true);
    } catch {
      Alert.alert('Audio Check', 'Turn up your media volume before starting Listening.');
    }
  };

  const handleStartExam = async () => {
    if (!examId || starting) return;
    if (!user) {
      Alert.alert(
        'Sign In Required',
        'Please sign in or create a free account to start this exam and save your score.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Sign In / Create Account', onPress: () => router.push('/auth' as never) },
        ]
      );
      return;
    }
    setStarting(true);
    try {
      const attempt = await startExamAttempt(examId);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      router.replace({
        pathname: '/exam/room',
        params: { attemptId: attempt.id, examId },
      });
    } catch (err) {
      Alert.alert('Unable to Start Exam', err instanceof Error && err.message ? err.message : getSafeErrorMessage(err, 'Please try again.'));
    } finally {
      setStarting(false);
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.canvas }]}>
      <View style={styles.topBar}>
        <Pressable
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel="Back to exams"
          style={[styles.backBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
        >
          <ArrowLeft size={20} color={colors.inkPrimary} />
        </Pressable>
        <Text style={[styles.topTitle, { color: colors.inkPrimary }]}>Exam Briefing</Text>
        <View style={styles.spacer} />
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.brand} />
        </View>
      ) : !exam ? (
        <View style={styles.center}>
          <Text style={[styles.bodyText, { color: colors.inkSecondary }]}>Exam not found.</Text>
        </View>
      ) : (
        <>
          <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
            <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <Text style={[styles.levelTag, { color: colors.brand }]}>
                {exam.level} · {exam.exam_code}
              </Text>
              <Text style={[styles.examTitle, { color: colors.inkPrimary }]}>{exam.title}</Text>
              <View style={styles.metaRow}>
                <Clock size={16} color={colors.inkMuted} />
                <Text style={[styles.metaText, { color: colors.inkSecondary }]}>
                  {exam.total_time_minutes} min · Pass {exam.total_score_required}/{exam.max_total_score}
                </Text>
              </View>
            </View>

            <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <Text style={[styles.sectionHeading, { color: colors.inkPrimary }]}>Sections</Text>
              {sections.map((sec) => (
                <View key={sec.id} style={[styles.secRow, { borderColor: colors.border }]}>
                  <View style={styles.secInfo}>
                    <Text style={[styles.secTitle, { color: colors.inkPrimary }]}>
                      {sec.section_number}. {sec.section_title_en}
                    </Text>
                    <Text style={[styles.secJa, { color: colors.inkMuted }]}>
                      {sec.section_title_ja}
                    </Text>
                  </View>
                  <Text style={[styles.secMin, { color: colors.brand }]}>
                    {sec.time_limit_minutes}m
                  </Text>
                </View>
              ))}
            </View>

            <View
              style={[
                styles.card,
                { backgroundColor: colors.rewardSoft, borderColor: colors.border },
              ]}
            >
              <View style={styles.contractHeader}>
                <ShieldAlert size={18} color={colors.reward} />
                <Text style={[styles.sectionHeading, { color: colors.reward }]}>
                  Exam Room Contract
                </Text>
              </View>
              <Text style={[styles.rule, { color: colors.inkPrimary }]}>
                1. One-way sections: once submitted, you cannot return to an earlier section.
              </Text>
              <Text style={[styles.rule, { color: colors.inkPrimary }]}>
                2. Server timer: auto-submits at 00:00 even if you leave the app.
              </Text>
              <Text style={[styles.rule, { color: colors.inkPrimary }]}>
                3. Listening audio: max 2 plays per track, no scrubbing (pause/resume allowed).
              </Text>
            </View>

            <Pressable
              onPress={handleAudioCheck}
              accessibilityRole="button"
              style={[
                styles.audioBtn,
                {
                  backgroundColor: audioChecked ? colors.successSoft : colors.surface,
                  borderColor: audioChecked ? colors.successFill : colors.border,
                },
              ]}
            >
              {audioChecked ? (
                <Volume2 size={18} color={colors.success} />
              ) : (
                <Headphones size={18} color={colors.brand} />
              )}
              <Text
                style={[
                  styles.audioBtnText,
                  { color: audioChecked ? colors.success : colors.inkPrimary },
                ]}
              >
                {audioChecked ? 'Audio Ready for Listening' : 'Test Device Audio & Volume'}
              </Text>
            </Pressable>
          </ScrollView>

          <View
            style={[
              styles.stickyFooter,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <Pressable
              disabled={starting}
              onPress={handleStartExam}
              accessibilityRole="button"
              style={[styles.startBtn, { backgroundColor: colors.brand, opacity: starting ? 0.75 : 1 }]}
            >
              {starting ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <>
                  <Play size={18} color="#FFFFFF" />
                  <Text style={styles.startBtnText}>Start Timed Exam</Text>
                </>
              )}
            </Pressable>
          </View>
        </>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 24,
    paddingVertical: 12,
  },
  backBtn: {
    width: 44,
    height: 44,
    borderRadius: RADII.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topTitle: { fontSize: 17, fontWeight: '800' },
  spacer: { width: 44 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  bodyText: { fontSize: 16 },
  content: { padding: 24, gap: 16, paddingBottom: 32 },
  card: { padding: 20, borderRadius: 22, borderWidth: 1, gap: 12 },
  levelTag: { fontSize: 12, fontWeight: '800', letterSpacing: 0.6 },
  examTitle: { fontSize: 22, fontWeight: '800', letterSpacing: -0.3 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  metaText: { fontSize: 14, fontWeight: '600', fontVariant: ['tabular-nums'] },
  sectionHeading: { fontSize: 16, fontWeight: '800' },
  secRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 12,
    borderTopWidth: 1,
  },
  secInfo: { flex: 1, gap: 2 },
  secTitle: { fontSize: 15, fontWeight: '700' },
  secJa: { fontSize: 13 },
  secMin: { fontSize: 15, fontWeight: '800', fontVariant: ['tabular-nums'] },
  contractHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rule: { fontSize: 14, lineHeight: 20 },
  audioBtn: {
    minHeight: 52,
    borderRadius: RADII.md,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  audioBtnText: { fontSize: 15, fontWeight: '700' },
  stickyFooter: {
    paddingHorizontal: 24,
    paddingTop: 12,
    paddingBottom: 16,
    borderTopWidth: 1,
  },
  startBtn: {
    minHeight: 54,
    borderRadius: RADII.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  startBtnText: { color: '#FFFFFF', fontSize: 17, fontWeight: '800' },
});
