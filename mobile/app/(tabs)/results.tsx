import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { FileText } from 'lucide-react-native';
import { useAuth } from '@/context/AuthContext';
import { usePreferences } from '@/context/PreferencesContext';
import { supabase } from '@/lib/supabase';
import { SpringPressable } from '@/components/MotionPrimitives';
import { NihonSyncMark } from '@/components/NihonSyncMark';
import { RADII } from '@/theme/tokens';
import { TYPE } from '@/theme/typography';

interface AttemptRow {
  id: string;
  exam_id: string;
  status: string;
  total_score: number | null;
  passed: boolean | null;
  completed_at: string | null;
  started_at: string | null;
  exams?: { title?: string; level?: string; max_total_score?: number } | any;
}

export default function ResultsTabScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const { colors, themeMode } = usePreferences();
  const [rows, setRows] = useState<AttemptRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadAttempts = useCallback(async () => {
    if (!user?.id) {
      setRows([]);
      setLoading(false);
      setRefreshing(false);
      return;
    }
    try {
      const { data, error } = await supabase
        .from('user_attempts')
        .select('id, exam_id, status, total_score, passed, completed_at, started_at, exams(title, level, max_total_score)')
        .eq('user_id', user.id)
        .order('started_at', { ascending: false })
        .limit(50);

      if (!error && Array.isArray(data)) {
        setRows(data as AttemptRow[]);
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user?.id]);

  useEffect(() => {
    void loadAttempts();
  }, [loadAttempts]);

  useFocusEffect(
    useCallback(() => {
      void loadAttempts();
    }, [loadAttempts])
  );

  const formatDate = (iso?: string | null) => {
    if (!iso) return 'Recent';
    const d = new Date(iso);
    return Number.isNaN(d.getTime())
      ? 'Recent'
      : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.canvas }]} edges={['top']}>
      <View style={styles.header}>
        <View>
          <Text style={[TYPE.overline, { color: colors.brand }]}>SCORECARD LOGS</Text>
          <Text style={[TYPE.display, { color: colors.inkPrimary, marginTop: 2 }]}>
            Results
          </Text>
        </View>
        <NihonSyncMark size={28} variant={themeMode === 'dark' ? 'dark' : 'light'} />
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.brand} />
        </View>
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                void loadAttempts();
              }}
              tintColor={colors.brand}
            />
          }
          ListEmptyComponent={
            <View style={[styles.emptyCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <View style={[styles.emptyIcon, { backgroundColor: colors.brandSoft }]}>
                <FileText size={30} color={colors.brand} />
              </View>
              <Text style={[TYPE.title, { color: colors.inkPrimary, marginBottom: 6 }]}>
                {user ? 'No mock test logs yet' : 'Sign in to view results'}
              </Text>
              <Text style={[TYPE.caption, { color: colors.inkSecondary, textAlign: 'center', lineHeight: 20, marginBottom: 18 }]}>
                {user
                  ? 'Complete any JLPT mock test and your scorecard will appear here.'
                  : 'Sign in from your Profile tab to sync and track your mock test history.'}
              </Text>
              <SpringPressable
                cadence="frequent"
                onPress={() => router.navigate((user ? '/(tabs)/explore' : '/auth') as never)}
                style={[styles.emptyBtn, { backgroundColor: colors.brand }]}
              >
                <Text style={[TYPE.bodyStrong, { color: '#FFFFFF' }]}>
                  {user ? 'Explore Mock Tests' : 'Sign In'}
                </Text>
              </SpringPressable>
            </View>
          }
          renderItem={({ item, index }) => {
            const ex = Array.isArray(item.exams) ? item.exams[0] : item.exams;
            const passed = item.passed === true;
            const completed = item.status === 'completed';
            const badgeBg = !completed
              ? colors.rewardSoft
              : passed
              ? colors.successSoft
              : colors.dangerSoft;
            const badgeInk = !completed
              ? colors.reward
              : passed
              ? colors.success
              : colors.danger;
            const badgeLabel = !completed ? 'IN PROGRESS' : passed ? 'PASSED' : 'REVIEW';

            return (
              <Animated.View entering={FadeInDown.delay(Math.min(index, 8) * 45).duration(340)}>
                <View
                  style={[
                    styles.card,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  <View style={styles.cardTop}>
                    <Text style={[TYPE.caption, { color: colors.inkMuted }]}>
                      {formatDate(item.completed_at ?? item.started_at)}
                    </Text>
                    <View style={[styles.badge, { backgroundColor: badgeBg }]}>
                      <Text style={[styles.badgeText, { color: badgeInk }]}>{badgeLabel}</Text>
                    </View>
                  </View>

                  <View style={styles.cardBottom}>
                    <View style={{ flex: 1, paddingRight: 12 }}>
                      <Text style={[TYPE.bodyStrong, { color: colors.inkPrimary, fontSize: 16 }]}>
                        {ex?.title ?? 'JLPT Mock Exam'}
                      </Text>
                      <Text style={[TYPE.caption, { color: colors.inkSecondary, marginTop: 3 }]}>
                        {ex?.level ? `Level ${ex.level}` : 'Full Simulation'}
                      </Text>
                    </View>
                    <Text style={[styles.scoreText, { color: colors.inkPrimary }]}>
                      {item.total_score ?? 0}
                      <Text style={[styles.scoreMax, { color: colors.inkMuted }]}>
                        /{ex?.max_total_score ?? 180}
                      </Text>
                    </Text>
                  </View>
                </View>
              </Animated.View>
            );
          }}
        />
      )}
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
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  listContent: { paddingHorizontal: 20, gap: 12, paddingBottom: 124 },
  card: {
    borderRadius: RADII.card,
    borderWidth: 1,
    padding: 18,
    gap: 12,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  badgeText: { fontSize: 11, fontWeight: '800', letterSpacing: 0.6 },
  cardBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  scoreText: { fontSize: 22, fontWeight: '800', fontVariant: ['tabular-nums'] },
  scoreMax: { fontSize: 14, fontWeight: '600' },
  emptyCard: {
    borderRadius: RADII.card,
    borderWidth: 1,
    padding: 28,
    alignItems: 'center',
    marginTop: 24,
  },
  emptyIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  emptyBtn: { paddingHorizontal: 22, paddingVertical: 13, borderRadius: RADII.button },
});
