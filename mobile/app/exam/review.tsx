import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import Svg, { Circle } from 'react-native-svg';
import { ArrowLeft, CheckCircle2, Globe, XCircle } from 'lucide-react-native';
import { useAuth } from '@/context/AuthContext';
import { usePreferences } from '@/context/PreferencesContext';
import { supabase } from '@/lib/supabase';
import { FuriganaText } from '@/components/FuriganaText';
import { ListeningAudioPlayer } from '@/components/ListeningAudioPlayer';
import { RADII, TALL_GLYPH_LANGS } from '@/theme/tokens';
import type { ExamRecord, ReviewQuestionRow, SupportedLang, UserAttempt } from '@/types/jlpt';

const LANG_CODES: SupportedLang[] = ['en', 'bn', 'hi', 'id', 'th', 'vi', 'zh', 'ko'];
type ReviewFilter = 'all' | 'incorrect' | 'flagged';

export default function ExamReviewScreen() {
  const { attemptId } = useLocalSearchParams<{ attemptId: string }>();
  const router = useRouter();
  const { profile } = useAuth();
  const { colors, showFurigana } = usePreferences();

  const [attempt, setAttempt] = useState<UserAttempt | null>(null);
  const [exam, setExam] = useState<ExamRecord | null>(null);
  const [questions, setQuestions] = useState<ReviewQuestionRow[]>([]);
  const [filter, setFilter] = useState<ReviewFilter>('all');
  const [lang, setLang] = useState<SupportedLang>(profile?.preferred_lang ?? 'en');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!attemptId) return;
    let active = true;
    (async () => {
      try {
        const { data: att } = await supabase
          .from('user_attempts')
          .select('*')
          .eq('id', attemptId)
          .single();
        if (!active || !att) return;
        const typedAtt = att as UserAttempt;
        setAttempt(typedAtt);

        const [{ data: ex }, { data: rev }] = await Promise.all([
          supabase.from('exams').select('*').eq('id', typedAtt.exam_id).single(),
          supabase.rpc('get_attempt_review_questions', { p_attempt_id: attemptId }),
        ]);

        if (!active) return;
        if (ex) setExam(ex as ExamRecord);
        if (Array.isArray(rev)) setQuestions(rev as ReviewQuestionRow[]);
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [attemptId]);

  const filtered = useMemo(() => {
    return questions.filter((q) => {
      if (filter === 'incorrect') return q.is_correct === false;
      if (filter === 'flagged') return q.is_flagged;
      return true;
    });
  }, [questions, filter]);

  if (loading || !attempt || !exam) {
    return (
      <SafeAreaView style={[styles.center, { backgroundColor: colors.canvas }]}>
        <ActivityIndicator size="large" color={colors.brand} />
      </SafeAreaView>
    );
  }

  const totalScore = attempt.total_score ?? 0;
  const maxScore = exam.max_total_score || 180;
  const pct = Math.min(100, Math.round((totalScore / maxScore) * 100));
  const passed = Boolean(attempt.passed);
  const radius = 38;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference * (1 - pct / 100);
  const isTallScript = TALL_GLYPH_LANGS.has(lang);

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.canvas }]}>
      <View style={styles.topBar}>
        <Pressable
          onPress={() => router.replace('/(tabs)/history')}
          accessibilityRole="button"
          accessibilityLabel="Back to history"
          style={[styles.backBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
        >
          <ArrowLeft size={20} color={colors.inkPrimary} />
        </Pressable>
        <Text style={[styles.topTitle, { color: colors.inkPrimary }]}>Practice Scorecard</Text>
        <View style={styles.spacer} />
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {/* Peak-End Celebratory Scorecard Hero */}
        <View
          style={[
            styles.scoreCard,
            {
              backgroundColor: colors.surface,
              borderColor: passed ? colors.successFill : colors.danger,
            },
          ]}
        >
          <View style={styles.scoreRow}>
            <View style={styles.scoreLeft}>
              <View
                style={[
                  styles.statusBadge,
                  { backgroundColor: passed ? colors.successSoft : colors.dangerSoft },
                ]}
              >
                {passed ? (
                  <CheckCircle2 size={15} color={colors.success} />
                ) : (
                  <XCircle size={15} color={colors.danger} />
                )}
                <Text
                  style={[
                    styles.statusText,
                    { color: passed ? colors.success : colors.danger },
                  ]}
                >
                  {passed ? 'PASSED (合格)' : 'NOT PASSED (不合格)'}
                </Text>
              </View>
              <Text style={[styles.examTitle, { color: colors.inkPrimary }]}>{exam.title}</Text>
              <Text style={[styles.disclaimer, { color: colors.inkMuted }]}>
                Simulated Practice Estimate · Pass ≥ {exam.total_score_required}/{maxScore}
              </Text>
            </View>

            <View style={styles.ringBox}>
              <Svg width={92} height={92} viewBox="0 0 92 92">
                <Circle
                  cx={46}
                  cy={46}
                  r={radius}
                  stroke={colors.surfaceSubtle}
                  strokeWidth={8}
                  fill="none"
                />
                <Circle
                  cx={46}
                  cy={46}
                  r={radius}
                  stroke={passed ? colors.successFill : colors.danger}
                  strokeWidth={8}
                  strokeLinecap="round"
                  strokeDasharray={`${circumference}`}
                  strokeDashoffset={strokeDashoffset}
                  rotation={-90}
                  origin="46, 46"
                  fill="none"
                />
              </Svg>
              <Text style={[styles.ringVal, { color: colors.inkPrimary }]}>{totalScore}</Text>
            </View>
          </View>

          {/* Dual-Condition Sectional Breakdown */}
          <View style={[styles.secList, { borderColor: colors.border }]}>
            {Object.entries(exam.sectional_minimums ?? {}).map(([key, minVal]) => {
              const earned = attempt.section_scores?.[key] ?? 0;
              const secPass = earned >= minVal;
              return (
                <View key={key} style={styles.secItem}>
                  <Text style={[styles.secName, { color: colors.inkSecondary }]}>
                    {key.replace(/_/g, ' ')}
                  </Text>
                  <Text
                    style={[
                      styles.secScore,
                      { color: secPass ? colors.success : colors.danger },
                    ]}
                  >
                    {earned} (min {minVal})
                  </Text>
                </View>
              );
            })}
          </View>
        </View>

        {/* Live 8-Language Explanation Switcher */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.langRow}>
          <View style={styles.langIcon}>
            <Globe size={15} color={colors.brand} />
          </View>
          {LANG_CODES.map((code) => {
            const active = code === lang;
            return (
              <Pressable
                key={code}
                onPress={() => setLang(code)}
                style={[
                  styles.langPill,
                  {
                    backgroundColor: active ? colors.brand : colors.surface,
                    borderColor: active ? colors.brand : colors.border,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.langText,
                    { color: active ? '#FFFFFF' : colors.inkSecondary },
                  ]}
                >
                  {code.toUpperCase()}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Filter Bar */}
        <View style={[styles.filterBar, { backgroundColor: colors.surfaceSubtle }]}>
          {(['all', 'incorrect', 'flagged'] as ReviewFilter[]).map((f) => {
            const active = f === filter;
            return (
              <Pressable
                key={f}
                onPress={() => setFilter(f)}
                style={[styles.filterBtn, active && { backgroundColor: colors.brand }]}
              >
                <Text
                  style={[
                    styles.filterLabel,
                    { color: active ? '#FFFFFF' : colors.inkSecondary },
                  ]}
                >
                  {f.charAt(0).toUpperCase() + f.slice(1)}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Question Review Cards */}
        {filtered.map((q) => {
          const explanationText =
            q.explanation?.[lang] ?? q.explanation?.en ?? 'Explanation not available yet.';
          return (
            <View
              key={q.question_id}
              style={[styles.qCard, { backgroundColor: colors.surface, borderColor: colors.border }]}
            >
              <View style={styles.qHeader}>
                <Text style={[styles.qNum, { color: colors.inkPrimary }]}>
                  Question {q.question_number}
                </Text>
                <View
                  style={[
                    styles.diffChip,
                    {
                      backgroundColor: q.is_correct ? colors.successSoft : colors.dangerSoft,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.diffText,
                      { color: q.is_correct ? colors.success : colors.danger },
                    ]}
                  >
                    Yours: {q.selected_option ?? '—'} · Key: {q.correct_option}
                  </Text>
                </View>
              </View>

              <FuriganaText
                html={q.prompt_html}
                showFurigana={showFurigana}
                fontSize={16}
                textColor={colors.inkPrimary}
                furiganaColor={colors.brand}
              />

              {q.audio_url ? (
                <ListeningAudioPlayer
                  audioUrl={q.audio_url}
                  mode="review"
                  transcriptJa={q.transcript_ja}
                />
              ) : null}

              <View style={[styles.explainBox, { backgroundColor: colors.surfaceSubtle }]}>
                <Text
                  style={[
                    styles.explainText,
                    {
                      color: colors.inkPrimary,
                      lineHeight: isTallScript ? 26 : 22,
                    },
                  ]}
                >
                  {explanationText}
                </Text>
              </View>
            </View>
          );
        })}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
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
  content: { padding: 24, gap: 16, paddingBottom: 48 },
  scoreCard: { padding: 20, borderRadius: 24, borderWidth: 1.5, gap: 16 },
  scoreRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  scoreLeft: { flex: 1, gap: 6 },
  statusBadge: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADII.pill,
  },
  statusText: { fontSize: 12, fontWeight: '800' },
  examTitle: { fontSize: 18, fontWeight: '800' },
  disclaimer: { fontSize: 12, fontWeight: '600' },
  ringBox: { width: 92, height: 92, alignItems: 'center', justifyContent: 'center' },
  ringVal: {
    position: 'absolute',
    fontSize: 22,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  secList: { borderTopWidth: 1, paddingTop: 12, gap: 8 },
  secItem: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  secName: { fontSize: 13, fontWeight: '600', textTransform: 'capitalize' },
  secScore: { fontSize: 13, fontWeight: '800', fontVariant: ['tabular-nums'] },
  langRow: { gap: 8, alignItems: 'center' },
  langIcon: { paddingRight: 4 },
  langPill: {
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: RADII.pill,
    borderWidth: 1,
    justifyContent: 'center',
  },
  langText: { fontSize: 12, fontWeight: '800' },
  filterBar: { flexDirection: 'row', padding: 4, borderRadius: RADII.pill, gap: 4 },
  filterBtn: {
    flex: 1,
    minHeight: 42,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterLabel: { fontSize: 13, fontWeight: '700' },
  qCard: { padding: 18, borderRadius: 20, borderWidth: 1, gap: 12 },
  qHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  qNum: { fontSize: 15, fontWeight: '800' },
  diffChip: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: RADII.pill },
  diffText: { fontSize: 12, fontWeight: '800', fontVariant: ['tabular-nums'] },
  explainBox: { padding: 14, borderRadius: RADII.md },
  explainText: { fontSize: 14 },
});
