import { getSafeErrorMessage } from '@/utils/safeError';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import {
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  CloudOff,
  EyeOff,
  Flag,
  LayoutGrid,
  X,
} from 'lucide-react-native';
import { usePreferences } from '@/context/PreferencesContext';
import { supabase } from '@/lib/supabase';
import { resolveMediaUrl } from '@/utils/media';
import { submitCurrentSection } from '@/services/examService';
import {
  enqueueAndSyncAnswer,
  flushOfflineQueue,
  getPendingCount,
} from '@/services/offlineAnswerQueue';
import { FuriganaText } from '@/components/FuriganaText';
import { ListeningAudioPlayer } from '@/components/ListeningAudioPlayer';
import { QuestionPaletteSheet } from '@/components/QuestionPaletteSheet';
import { RADII } from '@/theme/tokens';
import type {
  ExamSection,
  LocalAnswerState,
  MondaiGroup,
  PublicQuestion,
  UserAttempt,
} from '@/types/jlpt';

function formatCountdown(sec: number): string {
  const clamped = Math.max(0, sec);
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export default function ExamRoomScreen() {
  const { attemptId, examId } = useLocalSearchParams<{ attemptId: string; examId: string }>();
  const router = useRouter();
  const { colors, showFurigana, setShowFurigana } = usePreferences();

  const [attempt, setAttempt] = useState<UserAttempt | null>(null);
  const [sections, setSections] = useState<ExamSection[]>([]);
  const [groups, setGroups] = useState<MondaiGroup[]>([]);
  const [questions, setQuestions] = useState<PublicQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<string, LocalAnswerState>>({});
  const [currentIdx, setCurrentIdx] = useState(0);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [syncState, setSyncState] = useState<'saved' | 'saving' | 'offline'>('saved');
  const [pendingCount, setPendingCount] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [hideTimer, setHideTimer] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [passageOpen, setPassageOpen] = useState(false);

  const autoSubmittedRef = useRef(false);

  const activeSection = useMemo(
    () => sections.find((s) => s.section_number === attempt?.current_section) ?? null,
    [sections, attempt?.current_section]
  );

  const isFinalSection = useMemo(() => {
    if (!attempt || sections.length === 0) return false;
    const maxSec = Math.max(...sections.map((s) => s.section_number));
    return attempt.current_section >= maxSec;
  }, [attempt, sections]);

  const loadSectionData = useCallback(async () => {
    if (!attemptId || !examId) return;
    setLoading(true);
    try {
      const [{ data: attData, error: attErr }, { data: secData, error: secErr }] =
        await Promise.all([
          supabase.from('user_attempts').select('*').eq('id', attemptId).single(),
          supabase
            .from('exam_sections')
            .select('*')
            .eq('exam_id', examId)
            .order('section_number', { ascending: true }),
        ]);

      if (attErr || !attData) throw new Error(attErr?.message ?? 'Attempt not found');
      if (secErr || !secData) throw new Error(secErr?.message ?? 'Sections not found');

      const typedAttempt = attData as UserAttempt;
      const typedSections = secData as ExamSection[];

      if (typedAttempt.status === 'completed') {
        router.replace({ pathname: '/exam/review', params: { attemptId: typedAttempt.id } });
        return;
      }

      const currentSec = typedSections.find(
        (s) => s.section_number === typedAttempt.current_section
      );
      if (!currentSec) throw new Error('Active section missing');

      const { data: grpData, error: grpErr } = await supabase
        .from('mondai_groups')
        .select('*')
        .eq('section_id', currentSec.id)
        .order('mondai_number', { ascending: true });

      if (grpErr) throw new Error(grpErr.message);
      const typedGroups = (grpData ?? []) as MondaiGroup[];
      const groupIds = typedGroups.map((g) => g.id);

      const [{ data: qData, error: qErr }, { data: ansData }] = await Promise.all([
        groupIds.length > 0
          ? supabase
              .from('public_questions')
              .select('*')
              .in('mondai_group_id', groupIds)
              .order('question_number', { ascending: true })
          : Promise.resolve({ data: [], error: null }),
        supabase
          .from('user_answers')
          .select('question_id, selected_option, is_flagged')
          .eq('attempt_id', attemptId),
      ]);

      if (qErr) throw new Error(qErr.message);

      const ansMap: Record<string, LocalAnswerState> = {};
      for (const row of (ansData ?? []) as {
        question_id: string;
        selected_option: number | null;
        is_flagged: boolean;
      }[]) {
        ansMap[row.question_id] = {
          selected_option: row.selected_option,
          is_flagged: Boolean(row.is_flagged),
        };
      }

      setAttempt(typedAttempt);
      setSections(typedSections);
      setGroups(typedGroups);
      setQuestions((qData ?? []) as PublicQuestion[]);
      setAnswers(ansMap);
      setCurrentIdx(0);
      autoSubmittedRef.current = false;

      const pending = await getPendingCount(attemptId);
      setPendingCount(pending);
      if (pending > 0) setSyncState('offline');
    } catch (err) {
      Alert.alert('Exam Load Error', getSafeErrorMessage(err, 'Unable to load exam.'), [
        { text: 'Back', onPress: () => router.back() },
      ]);
    } finally {
      setLoading(false);
    }
  }, [attemptId, examId, router]);

  useEffect(() => {
    loadSectionData();
  }, [loadSectionData]);

  // Guard Android hardware back button during active exam
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      Alert.alert(
        'Leave Exam Room?',
        'Your server timer keeps running while you are away. Your saved answers remain safe.',
        [
          { text: 'Stay in Exam', style: 'cancel' },
          { text: 'Leave', style: 'destructive', onPress: () => router.replace('/(tabs)') },
        ]
      );
      return true;
    });
    return () => sub.remove();
  }, [router]);

  const executeSectionSubmit = useCallback(async () => {
    if (!attemptId || submitting) return;
    setSubmitting(true);
    try {
      await flushOfflineQueue(attemptId);
      const updated = await submitCurrentSection(attemptId);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      if (updated.status === 'completed') {
        router.replace({ pathname: '/exam/review', params: { attemptId: updated.id } });
      } else {
        await loadSectionData();
      }
    } catch (err) {
      Alert.alert(
        'Submission Error',
        getSafeErrorMessage(err, 'Check your connection and try submitting again.')
      );
      autoSubmittedRef.current = false;
    } finally {
      setSubmitting(false);
    }
  }, [attemptId, submitting, router, loadSectionData]);

  // Server-anchored countdown timer
  useEffect(() => {
    if (!attempt || !activeSection) return;
    const deadlineMs =
      Date.parse(attempt.section_started_at) + activeSection.time_limit_minutes * 60 * 1000;

    const tick = () => {
      const rem = Math.ceil((deadlineMs - Date.now()) / 1000);
      setSecondsLeft(Math.max(0, rem));
      if (rem <= 0 && !autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        executeSectionSubmit();
      }
    };

    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [attempt, activeSection, executeSectionSubmit]);

  const currentQuestion = questions[currentIdx] ?? null;
  const currentGroup = useMemo(
    () => groups.find((g) => g.id === currentQuestion?.mondai_group_id) ?? null,
    [groups, currentQuestion?.mondai_group_id]
  );

  const handleSelectOption = async (optionIdx: number) => {
    if (!currentQuestion || !attemptId) return;
    Haptics.selectionAsync().catch(() => {});
    const prev = answers[currentQuestion.id] ?? { selected_option: null, is_flagged: false };
    const nextState: LocalAnswerState = { ...prev, selected_option: optionIdx };
    setAnswers((map) => ({ ...map, [currentQuestion.id]: nextState }));
    setSyncState('saving');

    const res = await enqueueAndSyncAnswer({
      attempt_id: attemptId,
      question_id: currentQuestion.id,
      selected_option: nextState.selected_option,
      is_flagged: nextState.is_flagged,
    });
    setPendingCount(res.pendingCount);
    setSyncState(res.synced && res.pendingCount === 0 ? 'saved' : 'offline');
  };

  const handleToggleFlag = async () => {
    if (!currentQuestion || !attemptId) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    const prev = answers[currentQuestion.id] ?? { selected_option: null, is_flagged: false };
    const nextState: LocalAnswerState = { ...prev, is_flagged: !prev.is_flagged };
    setAnswers((map) => ({ ...map, [currentQuestion.id]: nextState }));
    setSyncState('saving');

    const res = await enqueueAndSyncAnswer({
      attempt_id: attemptId,
      question_id: currentQuestion.id,
      selected_option: nextState.selected_option,
      is_flagged: nextState.is_flagged,
    });
    setPendingCount(res.pendingCount);
    setSyncState(res.synced && res.pendingCount === 0 ? 'saved' : 'offline');
  };

  const handleRetryFlush = async () => {
    if (!attemptId) return;
    setSyncState('saving');
    const res = await flushOfflineQueue(attemptId);
    setPendingCount(res.remainingCount);
    setSyncState(res.remainingCount === 0 ? 'saved' : 'offline');
  };

  const confirmSubmitSection = () => {
    const unanswered = questions.filter((q) => !answers[q.id]?.selected_option).length;
    Alert.alert(
      isFinalSection ? 'Finish & Grade Exam?' : 'Submit This Section?',
      unanswered > 0
        ? `You still have ${unanswered} unanswered question(s). Sections are one-way and cannot be reopened.`
        : 'All questions answered. Sections are one-way and cannot be reopened.',
      [
        { text: 'Review Answers', style: 'cancel' },
        {
          text: isFinalSection ? 'Finish & Grade' : 'Submit Section',
          style: 'default',
          onPress: executeSectionSubmit,
        },
      ]
    );
  };

  if (loading || !currentQuestion || !activeSection) {
    return (
      <SafeAreaView style={[styles.center, { backgroundColor: colors.canvas }]}>
        <ActivityIndicator size="large" color={colors.brand} />
      </SafeAreaView>
    );
  }

  const currentAns = answers[currentQuestion.id];
  const timerColor =
    secondsLeft !== null && secondsLeft < 60
      ? colors.danger
      : secondsLeft !== null && secondsLeft < 300
        ? colors.reward
        : colors.inkPrimary;
  const isStarOrder = currentGroup?.question_type.toLowerCase().includes('star') ?? false;

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.canvas }]}>
      {/* Top Focus Header */}
      <View style={[styles.topBar, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Pressable
          onPress={() => setHideTimer((prev) => !prev)}
          accessibilityRole="button"
          accessibilityLabel="Toggle timer visibility"
          style={[styles.timerPill, { backgroundColor: colors.surfaceSubtle }]}
        >
          {hideTimer ? (
            <>
              <EyeOff size={15} color={colors.inkMuted} />
              <Text style={[styles.timerText, { color: colors.inkMuted }]}>Focus</Text>
            </>
          ) : (
            <>
              <Clock size={15} color={timerColor} />
              <Text style={[styles.timerText, { color: timerColor }]}>
                {secondsLeft !== null ? formatCountdown(secondsLeft) : '--:--'}
              </Text>
            </>
          )}
        </Pressable>

        <Pressable
          onPress={syncState === 'offline' ? handleRetryFlush : undefined}
          style={[
            styles.syncPill,
            {
              backgroundColor:
                syncState === 'offline' ? colors.rewardSoft : colors.successSoft,
            },
          ]}
        >
          {syncState === 'offline' ? (
            <CloudOff size={13} color={colors.reward} />
          ) : (
            <CheckCircle2 size={13} color={colors.success} />
          )}
          <Text
            style={[
              styles.syncText,
              { color: syncState === 'offline' ? colors.reward : colors.success },
            ]}
          >
            {syncState === 'saving'
              ? 'Saving'
              : syncState === 'offline'
                ? `Offline (${pendingCount})`
                : 'Saved'}
          </Text>
        </Pressable>

        <Pressable
          onPress={() => {
            Haptics.selectionAsync().catch(() => {});
            setShowFurigana(!showFurigana).catch(() => {});
          }}
          accessibilityRole="switch"
          accessibilityState={{ checked: showFurigana }}
          style={[
            styles.furiBtn,
            {
              backgroundColor: showFurigana ? colors.brandSoft : colors.surfaceSubtle,
              borderColor: showFurigana ? colors.brand : colors.border,
            },
          ]}
        >
          <Text
            style={[
              styles.furiText,
              { color: showFurigana ? colors.brand : colors.inkMuted },
            ]}
          >
            ふりがな
          </Text>
        </Pressable>
      </View>

      {/* Main Question Body */}
      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <View style={styles.metaRow}>
          <Text style={[styles.sectionTag, { color: colors.brand }]}>
            SEC {activeSection.section_number} · 問題 {currentGroup?.mondai_number ?? 1}
          </Text>
          <Text style={[styles.qCounter, { color: colors.inkMuted }]}>
            Q{currentQuestion.question_number} ({currentIdx + 1}/{questions.length})
          </Text>
        </View>

        {currentGroup?.instruction_ja ? (
          <View style={[styles.instructionBox, { backgroundColor: colors.surfaceSubtle }]}>
            <FuriganaText
              html={currentGroup.instruction_ja}
              showFurigana={showFurigana}
              fontSize={14}
              textColor={colors.inkSecondary}
              furiganaColor={colors.brand}
            />
          </View>
        ) : null}

        {currentGroup?.passage_html ? (
          <Pressable
            onPress={() => setPassageOpen(true)}
            accessibilityRole="button"
            style={[styles.passageBtn, { backgroundColor: colors.brandSoft, borderColor: colors.brand }]}
          >
            <BookOpen size={17} color={colors.brand} />
            <Text style={[styles.passageBtnText, { color: colors.brand }]}>
              Open Reading Passage
            </Text>
          </Pressable>
        ) : null}

        {currentQuestion.audio_url ? (
          <ListeningAudioPlayer audioUrl={currentQuestion.audio_url} mode="exam" />
        ) : null}

        {/* Listening Visual Sheet (Mondai 1-3 only; zero zoom clutter) */}
        {resolveMediaUrl(currentQuestion.image_url) ? (
          <View style={[styles.sheetImgWrap, { borderColor: colors.border }]}>
            <Image
              source={{ uri: resolveMediaUrl(currentQuestion.image_url)! }}
              style={styles.sheetImg}
              resizeMode="contain"
              accessibilityLabel={`Visual sheet for question ${currentQuestion.question_number}`}
            />
          </View>
        ) : null}

        {/* Prompt Card */}
        <View style={[styles.promptCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <FuriganaText
            html={currentQuestion.prompt_html}
            showFurigana={showFurigana}
            fontSize={18}
            textColor={colors.inkPrimary}
            furiganaColor={colors.brand}
            underlineColor={colors.brand}
          />
          {isStarOrder ? (
            <View style={styles.starRow}>
              {[1, 2, 3, 4].map((slot) => (
                <View
                  key={slot}
                  style={[
                    styles.starSlot,
                    {
                      borderColor: slot === 3 ? colors.rewardFill : colors.border,
                      backgroundColor: slot === 3 ? colors.rewardSoft : colors.surfaceSubtle,
                    },
                  ]}
                >
                  <Text style={{ color: slot === 3 ? colors.reward : colors.inkMuted, fontWeight: '800' }}>
                    {slot === 3 ? '★' : '＿'}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>

        {/* Tactile Option Cards */}
        <View style={styles.optionsWrap}>
          {(currentQuestion.options ?? []).map((opt) => {
            const selected = currentAns?.selected_option === opt.index;
            return (
              <Pressable
                key={opt.index}
                onPress={() => handleSelectOption(opt.index)}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                style={[
                  styles.optionCard,
                  {
                    backgroundColor: selected ? colors.brandSoft : colors.surface,
                    borderColor: selected ? colors.brand : colors.border,
                  },
                ]}
              >
                <View
                  style={[
                    styles.keycap,
                    {
                      backgroundColor: selected ? colors.brand : colors.surfaceSubtle,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.keycapText,
                      { color: selected ? '#FFFFFF' : colors.inkPrimary },
                    ]}
                  >
                    {opt.index}
                  </Text>
                </View>
                <View style={styles.optionTextWrap}>
                  <FuriganaText
                    html={opt.text}
                    showFurigana={showFurigana}
                    fontSize={16}
                    textColor={colors.inkPrimary}
                    furiganaColor={colors.brand}
                  />
                </View>
              </Pressable>
            );
          })}
        </View>
      </ScrollView>

      {/* Thumb-Zone Bottom Bar */}
      <View style={[styles.footer, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Pressable
          disabled={currentIdx === 0}
          onPress={() => setCurrentIdx((i) => Math.max(0, i - 1))}
          accessibilityRole="button"
          accessibilityLabel="Previous question"
          style={[
            styles.iconFooterBtn,
            { backgroundColor: colors.surfaceSubtle, opacity: currentIdx === 0 ? 0.4 : 1 },
          ]}
        >
          <ChevronLeft size={20} color={colors.inkPrimary} />
        </Pressable>

        <Pressable
          onPress={handleToggleFlag}
          accessibilityRole="button"
          accessibilityLabel="Flag question for review"
          style={[
            styles.iconFooterBtn,
            {
              backgroundColor: currentAns?.is_flagged
                ? colors.rewardSoft
                : colors.surfaceSubtle,
            },
          ]}
        >
          <Flag
            size={18}
            color={currentAns?.is_flagged ? colors.reward : colors.inkSecondary}
          />
        </Pressable>

        <Pressable
          onPress={() => setPaletteOpen(true)}
          accessibilityRole="button"
          style={[styles.paletteBtn, { backgroundColor: colors.surfaceSubtle }]}
        >
          <LayoutGrid size={16} color={colors.inkPrimary} />
          <Text style={[styles.paletteText, { color: colors.inkPrimary }]}>
            {currentIdx + 1}/{questions.length}
          </Text>
        </Pressable>

        {currentIdx < questions.length - 1 ? (
          <Pressable
            onPress={() => setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))}
            accessibilityRole="button"
            style={[styles.nextBtn, { backgroundColor: colors.brand }]}
          >
            <Text style={styles.nextBtnText}>Next</Text>
            <ChevronRight size={18} color="#FFFFFF" />
          </Pressable>
        ) : (
          <Pressable
            disabled={submitting}
            onPress={confirmSubmitSection}
            accessibilityRole="button"
            style={[styles.nextBtn, { backgroundColor: colors.successFill }]}
          >
            {submitting ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Text style={styles.nextBtnText}>
                {isFinalSection ? 'Finish' : 'Submit'}
              </Text>
            )}
          </Pressable>
        )}
      </View>

      {/* Reading Passage Sheet */}
      <Modal
        visible={passageOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setPassageOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.passageSheet, { backgroundColor: colors.surface }]}>
            <View style={styles.passageHeader}>
              <Text style={[styles.passageTitle, { color: colors.inkPrimary }]}>
                Reading Passage
              </Text>
              <Pressable
                onPress={() => setPassageOpen(false)}
                style={[styles.closeBtn, { backgroundColor: colors.surfaceSubtle }]}
              >
                <X size={18} color={colors.inkPrimary} />
              </Pressable>
            </View>
            <ScrollView contentContainerStyle={styles.passageScroll}>
              {currentGroup?.passage_html ? (
                <FuriganaText
                  html={currentGroup.passage_html}
                  showFurigana={showFurigana}
                  fontSize={17}
                  textColor={colors.inkPrimary}
                  furiganaColor={colors.brand}
                />
              ) : null}
            </ScrollView>
          </View>
        </View>
      </Modal>

      <QuestionPaletteSheet
        visible={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        groups={groups}
        questions={questions}
        answers={answers}
        currentIndex={currentIdx}
        onSelectIndex={setCurrentIdx}
        onRequestSubmit={confirmSubmitSection}
        isFinalSection={isFinalSection}
      />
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
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    gap: 8,
  },
  timerPill: {
    minHeight: 40,
    paddingHorizontal: 12,
    borderRadius: RADII.pill,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  timerText: { fontSize: 15, fontWeight: '800', fontVariant: ['tabular-nums'] },
  syncPill: {
    minHeight: 34,
    paddingHorizontal: 10,
    borderRadius: RADII.pill,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  syncText: { fontSize: 12, fontWeight: '700' },
  furiBtn: {
    minHeight: 40,
    paddingHorizontal: 12,
    borderRadius: RADII.pill,
    borderWidth: 1,
    justifyContent: 'center',
  },
  furiText: { fontSize: 12, fontWeight: '800' },
  body: { padding: 20, gap: 16, paddingBottom: 32 },
  metaRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  sectionTag: { fontSize: 12, fontWeight: '800', letterSpacing: 0.5 },
  qCounter: { fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  instructionBox: { padding: 14, borderRadius: RADII.md },
  passageBtn: {
    minHeight: 48,
    borderRadius: RADII.md,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  passageBtnText: { fontSize: 15, fontWeight: '700' },
  sheetImgWrap: {
    borderRadius: RADII.md,
    borderWidth: 1,
    overflow: 'hidden',
    backgroundColor: '#FFFFFF',
  },
  sheetImg: { width: '100%', height: 220 },
  promptCard: { padding: 20, borderRadius: 20, borderWidth: 1, gap: 14 },
  starRow: { flexDirection: 'row', gap: 8, marginTop: 4 },
  starSlot: {
    flex: 1,
    height: 36,
    borderRadius: RADII.sm,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionsWrap: { gap: 10 },
  optionCard: {
    minHeight: 58,
    padding: 14,
    borderRadius: RADII.lg,
    borderWidth: 1.5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  keycap: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keycapText: { fontSize: 15, fontWeight: '800', fontVariant: ['tabular-nums'] },
  optionTextWrap: { flex: 1 },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderTopWidth: 1,
  },
  iconFooterBtn: {
    width: 48,
    height: 48,
    borderRadius: RADII.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  paletteBtn: {
    flex: 1,
    height: 48,
    borderRadius: RADII.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  paletteText: { fontSize: 14, fontWeight: '800', fontVariant: ['tabular-nums'] },
  nextBtn: {
    minWidth: 104,
    height: 48,
    paddingHorizontal: 16,
    borderRadius: RADII.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  nextBtnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.52)', justifyContent: 'flex-end' },
  passageSheet: { maxHeight: '85%', borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 24 },
  passageHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  passageTitle: { fontSize: 18, fontWeight: '800' },
  closeBtn: {
    width: 44,
    height: 44,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  passageScroll: { paddingBottom: 32 },
});
