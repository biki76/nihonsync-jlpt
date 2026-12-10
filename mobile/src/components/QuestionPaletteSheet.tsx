import React, { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Flag, Send, X } from 'lucide-react-native';
import { usePreferences } from '@/context/PreferencesContext';
import { RADII } from '@/theme/tokens';
import type { LocalAnswerState, MondaiGroup, PublicQuestion } from '@/types/jlpt';

interface QuestionPaletteSheetProps {
  visible: boolean;
  onClose: () => void;
  groups: MondaiGroup[];
  questions: PublicQuestion[];
  answers: Record<string, LocalAnswerState>;
  currentIndex: number;
  onSelectIndex: (index: number) => void;
  onRequestSubmit: () => void;
  isFinalSection: boolean;
}

type PaletteFilter = 'all' | 'unanswered' | 'flagged';

export function QuestionPaletteSheet({
  visible,
  onClose,
  groups,
  questions,
  answers,
  currentIndex,
  onSelectIndex,
  onRequestSubmit,
  isFinalSection,
}: QuestionPaletteSheetProps) {
  const { colors, reduceMotion } = usePreferences();
  const [filter, setFilter] = useState<PaletteFilter>('all');

  const indexed = useMemo(
    () => questions.map((q, idx) => ({ q, idx })),
    [questions]
  );

  const unansweredCount = useMemo(
    () => questions.filter((q) => !answers[q.id]?.selected_option).length,
    [questions, answers]
  );

  return (
    <Modal
      visible={visible}
      transparent
      animationType={reduceMotion ? 'fade' : 'slide'}
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <Pressable style={styles.dismiss} onPress={onClose} accessibilityLabel="Dismiss palette" />
        <View style={[styles.sheet, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.grabberWrap}>
            <View style={[styles.grabber, { backgroundColor: colors.border }]} />
          </View>

          <View style={styles.header}>
            <View>
              <Text style={[styles.title, { color: colors.inkPrimary }]}>Question Palette</Text>
              <Text style={[styles.sub, { color: colors.inkSecondary }]}>
                {questions.length - unansweredCount}/{questions.length} answered
              </Text>
            </View>
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Close palette"
              style={[styles.closeBtn, { backgroundColor: colors.surfaceSubtle }]}
            >
              <X size={18} color={colors.inkPrimary} />
            </Pressable>
          </View>

          <View style={[styles.filterBar, { backgroundColor: colors.surfaceSubtle }]}>
            {(
              [
                ['all', 'All'],
                ['unanswered', `Unanswered (${unansweredCount})`],
                ['flagged', 'Flagged'],
              ] as const
            ).map(([key, label]) => {
              const active = filter === key;
              return (
                <Pressable
                  key={key}
                  onPress={() => setFilter(key)}
                  style={[styles.filterBtn, active && { backgroundColor: colors.brand }]}
                >
                  <Text
                    style={[
                      styles.filterText,
                      { color: active ? '#FFFFFF' : colors.inkSecondary },
                    ]}
                  >
                    {label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
            {groups.map((grp) => {
              const grpItems = indexed.filter(({ q }) => {
                if (q.mondai_group_id !== grp.id) return false;
                const ans = answers[q.id];
                if (filter === 'unanswered') return !ans?.selected_option;
                if (filter === 'flagged') return Boolean(ans?.is_flagged);
                return true;
              });
              if (grpItems.length === 0) return null;

              return (
                <View key={grp.id} style={styles.groupBlock}>
                  <Text style={[styles.groupTitle, { color: colors.inkSecondary }]}>
                    問題 {grp.mondai_number}
                  </Text>
                  <View style={styles.grid}>
                    {grpItems.map(({ q, idx }) => {
                      const ans = answers[q.id];
                      const isCurrent = idx === currentIndex;
                      const isAnswered = Boolean(ans?.selected_option);
                      const isFlagged = Boolean(ans?.is_flagged);

                      return (
                        <Pressable
                          key={q.id}
                          onPress={() => {
                            onSelectIndex(idx);
                            onClose();
                          }}
                          accessibilityRole="button"
                          accessibilityLabel={`Question ${q.question_number}`}
                          style={[
                            styles.tile,
                            {
                              backgroundColor: isCurrent
                                ? colors.brand
                                : isAnswered
                                  ? colors.successSoft
                                  : colors.surfaceSubtle,
                              borderColor: isFlagged
                                ? colors.rewardFill
                                : isCurrent
                                  ? colors.brand
                                  : colors.border,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.tileNum,
                              {
                                color: isCurrent
                                  ? '#FFFFFF'
                                  : isAnswered
                                    ? colors.success
                                    : colors.inkPrimary,
                              },
                            ]}
                          >
                            {q.question_number}
                          </Text>
                          {isFlagged ? (
                            <Flag
                              size={10}
                              color={isCurrent ? '#FFFFFF' : colors.reward}
                              style={styles.flagDot}
                            />
                          ) : null}
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              );
            })}
          </ScrollView>

          <Pressable
            onPress={() => {
              onClose();
              onRequestSubmit();
            }}
            accessibilityRole="button"
            style={[styles.submitBtn, { backgroundColor: colors.brand }]}
          >
            <Send size={16} color="#FFFFFF" />
            <Text style={styles.submitText}>
              {isFinalSection ? 'Finish & Grade Exam' : 'Submit Section & Continue'}
            </Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.52)', justifyContent: 'flex-end' },
  dismiss: { flex: 1 },
  sheet: {
    maxHeight: '82%',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    paddingHorizontal: 24,
    paddingTop: 12,
    paddingBottom: 28,
    gap: 16,
  },
  grabberWrap: { alignItems: 'center' },
  grabber: { width: 36, height: 5, borderRadius: RADII.pill },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 20, fontWeight: '800' },
  sub: { fontSize: 13, fontWeight: '600', fontVariant: ['tabular-nums'] },
  closeBtn: {
    width: 44,
    height: 44,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterBar: { flexDirection: 'row', padding: 4, borderRadius: RADII.pill, gap: 4 },
  filterBtn: {
    flex: 1,
    minHeight: 40,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  filterText: { fontSize: 12, fontWeight: '700' },
  scroll: { maxHeight: 340 },
  scrollContent: { gap: 16, paddingBottom: 8 },
  groupBlock: { gap: 8 },
  groupTitle: { fontSize: 13, fontWeight: '800' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tile: {
    width: 48,
    height: 48,
    borderRadius: RADII.md,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileNum: { fontSize: 15, fontWeight: '800', fontVariant: ['tabular-nums'] },
  flagDot: { position: 'absolute', top: 4, right: 4 },
  submitBtn: {
    minHeight: 52,
    borderRadius: RADII.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  submitText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
});
