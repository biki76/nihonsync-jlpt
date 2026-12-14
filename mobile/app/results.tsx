import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '@/context/AuthContext';
import { usePreferences } from '@/context/PreferencesContext';
import { supabase } from '@/lib/supabase';
import { ChevronBackIcon, DocumentIcon } from '@/components/AppIcons';
import { RADII } from '@/theme/tokens';
import { showPostExamAdIfFree } from '@/utils/ads';

interface AttemptRow {
  id: string;
  exam_id?: string | null;
  status?: string | null;
  total_score?: number | null;
  max_score?: number | null;
  passed?: boolean | null;
  completed_at?: string | null;
  created_at?: string | null;
  exam_title?: string | null;
  jlpt_level?: string | null;
}

export default function ResultsWindowScreen() {
  const router = useRouter();
  const { user, hasActivePro } = useAuth();
  const { colors } = usePreferences();
  const [rows, setRows] = useState<AttemptRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    showPostExamAdIfFree(hasActivePro);
  }, [hasActivePro]);

  const loadAttempts = useCallback(async () => {
    if (!user?.id) {
      setRows([]);
      setLoading(false);
      setRefreshing(false);
      return;
    }
    try {
      const { data, error } = await supabase
        .from('exam_attempts')
        .select('id, exam_id, status, total_score, max_score, passed, completed_at, created_at')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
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

  const formatDate = (iso?: string | null) => {
    if (!iso) return 'Recent';
    const d = new Date(iso);
    return Number.isNaN(d.getTime())
      ? 'Recent'
      : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.canvas }]}>
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <Pressable
          onPress={() => router.back()}
          style={[styles.backBtn, { backgroundColor: colors.surfaceSubtle }]}
          hitSlop={10}
        >
          <ChevronBackIcon size={22} color={colors.inkPrimary} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={[styles.headerTitle, { color: colors.inkPrimary }]}>
            Mock Test Results
          </Text>
          <Text style={[styles.headerSub, { color: colors.inkMuted }]}>
            Your complete JLPT attempt log
          </Text>
        </View>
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
                <DocumentIcon size={32} color={colors.brand} />
              </View>
              <Text style={[styles.emptyTitle, { color: colors.inkPrimary }]}>
                {user ? 'No mock test logs yet' : 'Sign in to view results'}
              </Text>
              <Text style={[styles.emptyBody, { color: colors.inkSecondary }]}>
                {user
                  ? 'Complete any JLPT mock test and your scorecard will appear here.'
                  : 'Sign in from your Account tab to sync and track your mock test history.'}
              </Text>
              <Pressable
                onPress={() => router.replace((user ? '/(tabs)/explore' : '/auth') as never)}
                style={[styles.emptyBtn, { backgroundColor: colors.brand }]}
              >
                <Text style={styles.emptyBtnText}>
                  {user ? 'Browse Mock Tests' : 'Sign In'}
                </Text>
              </Pressable>
            </View>
          }
          renderItem={({ item }) => {
            const passed = item.passed === true;
            const completed = item.status === 'completed' || item.completed_at != null;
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
            const badgeLabel = !completed ? 'In Progress' : passed ? 'PASSED' : 'REVIEW';

            return (
              <View
                style={[
                  styles.card,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                ]}
              >
                <View style={styles.cardTop}>
                  <Text style={[styles.cardDate, { color: colors.inkMuted }]}>
                    {formatDate(item.completed_at ?? item.created_at)}
                  </Text>
                  <View style={[styles.badge, { backgroundColor: badgeBg }]}>
                    <Text style={[styles.badgeText, { color: badgeInk }]}>{badgeLabel}</Text>
                  </View>
                </View>

                <View style={styles.cardBottom}>
                  <View>
                    <Text style={[styles.cardTitle, { color: colors.inkPrimary }]}>
                      {item.exam_title ?? 'JLPT Mock Test'}
                    </Text>
                    <Text style={[styles.cardMeta, { color: colors.inkSecondary }]}>
                      {item.jlpt_level ? `Level ${item.jlpt_level}` : 'Full Simulation'}
                    </Text>
                  </View>
                  <Text style={[styles.scoreText, { color: colors.inkPrimary }]}>
                    {item.total_score ?? 0}
                    <Text style={[styles.scoreMax, { color: colors.inkMuted }]}>
                      /{item.max_score ?? 180}
                    </Text>
                  </Text>
                </View>
              </View>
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
    gap: 14,
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { fontSize: 20, fontWeight: '800', letterSpacing: -0.3 },
  headerSub: { fontSize: 12, fontWeight: '500', marginTop: 2 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  listContent: { padding: 18, gap: 12, paddingBottom: 40 },
  card: {
    borderRadius: RADII.card,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  cardDate: { fontSize: 12, fontWeight: '600' },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  badgeText: { fontSize: 11, fontWeight: '800', letterSpacing: 0.6 },
  cardBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  cardTitle: { fontSize: 16, fontWeight: '700' },
  cardMeta: { fontSize: 13, marginTop: 2 },
  scoreText: { fontSize: 22, fontWeight: '800' },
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
  emptyTitle: { fontSize: 18, fontWeight: '800', marginBottom: 6 },
  emptyBody: { fontSize: 14, textAlign: 'center', lineHeight: 20, marginBottom: 18 },
  emptyBtn: { paddingHorizontal: 22, paddingVertical: 12, borderRadius: RADII.button },
  emptyBtnText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
});
