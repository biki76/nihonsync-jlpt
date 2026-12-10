import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { CheckCircle2, ChevronRight, ClipboardList, XCircle } from 'lucide-react-native';
import { useAuth } from '@/context/AuthContext';
import { usePreferences } from '@/context/PreferencesContext';
import { supabase } from '@/lib/supabase';
import { RADII } from '@/theme/tokens';

interface AttemptHistoryRow {
  id: string;
  total_score: number | null;
  passed: boolean | null;
  completed_at: string | null;
  exams: {
    title: string;
    level: string;
    max_total_score: number;
  } | null;
}

export default function HistoryScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const { colors } = usePreferences();
  const [rows, setRows] = useState<AttemptHistoryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadHistory = useCallback(async () => {
    if (!user?.id) {
      setLoading(false);
      return;
    }
    const { data } = await supabase
      .from('user_attempts')
      .select('id, total_score, passed, completed_at, exams(title, level, max_total_score)')
      .eq('user_id', user.id)
      .eq('status', 'completed')
      .order('completed_at', { ascending: false });

    setRows((data ?? []) as unknown as AttemptHistoryRow[]);
    setLoading(false);
    setRefreshing(false);
  }, [user?.id]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.canvas }]}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              loadHistory();
            }}
            tintColor={colors.brand}
          />
        }
      >
        <Text style={[styles.title, { color: colors.inkPrimary }]}>Practice History</Text>

        {loading ? (
          <View style={styles.center}>
            <ActivityIndicator size="large" color={colors.brand} />
          </View>
        ) : rows.length === 0 ? (
          <View
            style={[
              styles.emptyCard,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <ClipboardList size={30} color={colors.brand} />
            <Text style={[styles.emptyTitle, { color: colors.inkPrimary }]}>
              No completed exams yet
            </Text>
            <Text style={[styles.emptySub, { color: colors.inkSecondary }]}>
              Complete your first JLPT mock exam to unlock your Practice Scorecard and 8-language review.
            </Text>
            <Pressable
              onPress={() => router.replace('/(tabs)')}
              accessibilityRole="button"
              style={[styles.ctaBtn, { backgroundColor: colors.brand }]}
            >
              <Text style={styles.ctaText}>Browse Mock Exams</Text>
            </Pressable>
          </View>
        ) : (
          rows.map((item) => {
            const passed = Boolean(item.passed);
            const dateLabel = item.completed_at
              ? new Date(item.completed_at).toLocaleDateString()
              : '';
            return (
              <Pressable
                key={item.id}
                onPress={() =>
                  router.push({ pathname: '/exam/review', params: { attemptId: item.id } })
                }
                accessibilityRole="button"
                style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
              >
                <View style={styles.cardLeft}>
                  <View style={styles.badgeRow}>
                    <View
                      style={[
                        styles.pill,
                        { backgroundColor: passed ? colors.successSoft : colors.dangerSoft },
                      ]}
                    >
                      {passed ? (
                        <CheckCircle2 size={12} color={colors.success} />
                      ) : (
                        <XCircle size={12} color={colors.danger} />
                      )}
                      <Text
                        style={[
                          styles.pillText,
                          { color: passed ? colors.success : colors.danger },
                        ]}
                      >
                        {passed ? 'PASSED' : 'NOT PASSED'}
                      </Text>
                    </View>
                    <Text style={[styles.dateText, { color: colors.inkMuted }]}>{dateLabel}</Text>
                  </View>
                  <Text style={[styles.examTitle, { color: colors.inkPrimary }]}>
                    {item.exams?.title ?? 'JLPT Mock Exam'}
                  </Text>
                  <Text style={[styles.scoreText, { color: colors.inkSecondary }]}>
                    Score: {item.total_score ?? 0} / {item.exams?.max_total_score ?? 180} · Practice Estimate
                  </Text>
                </View>
                <ChevronRight size={20} color={colors.inkMuted} />
              </Pressable>
            );
          })
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  content: { padding: 24, paddingBottom: 128, gap: 16 },
  title: { fontSize: 28, fontWeight: '800', letterSpacing: -0.5 },
  center: { padding: 32, alignItems: 'center' },
  emptyCard: {
    padding: 24,
    borderRadius: 24,
    borderWidth: 1,
    alignItems: 'center',
    gap: 12,
  },
  emptyTitle: { fontSize: 18, fontWeight: '800' },
  emptySub: { fontSize: 14, lineHeight: 20, textAlign: 'center' },
  ctaBtn: {
    minHeight: 48,
    paddingHorizontal: 20,
    borderRadius: RADII.pill,
    justifyContent: 'center',
  },
  ctaText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  card: {
    padding: 18,
    borderRadius: 20,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  cardLeft: { flex: 1, gap: 6 },
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADII.pill,
  },
  pillText: { fontSize: 11, fontWeight: '800' },
  dateText: { fontSize: 12, fontWeight: '600' },
  examTitle: { fontSize: 16, fontWeight: '800' },
  scoreText: { fontSize: 13, fontWeight: '600', fontVariant: ['tabular-nums'] },
});
