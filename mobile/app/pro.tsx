import React, { useState } from 'react';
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
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import {
  CheckCircle2,
  Crown,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react-native';
import { useAuth } from '@/context/AuthContext';
import { usePreferences } from '@/context/PreferencesContext';
import {
  PRO_PLANS,
  purchaseProPlan,
  type ProPlanId,
} from '@/services/billingService';
import { RADII } from '@/theme/tokens';

const PERKS = [
  'Instant access to all 100 JLPT mock exams (N5–N1)',
  '100% ad-free across Dashboard, History, and Review',
  'Skip 3-ad unlocks — start any Pro set immediately',
  'Synced progress & 8-language explanations on Web + Mobile',
];

export default function ProPaywallScreen() {
  const router = useRouter();
  const { hasActivePro, profile, refreshProfile } = useAuth();
  const { colors } = usePreferences();

  const [selectedPlan, setSelectedPlan] = useState<ProPlanId>('yearly');
  const [busy, setBusy] = useState(false);
  const [restoring, setRestoring] = useState(false);

  const handleSubscribe = async () => {
    if (busy) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    setBusy(true);
    try {
      const res = await purchaseProPlan(selectedPlan);
      if (res.status === 'purchased') {
        await refreshProfile();
        router.back();
        return;
      }
      Alert.alert('NihonSync Pro', res.message);
    } catch (err) {
      Alert.alert('Checkout Error', err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const handleRestore = async () => {
    if (restoring) return;
    setRestoring(true);
    try {
      await refreshProfile();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      Alert.alert(
        'Sync Complete',
        hasActivePro
          ? 'Your NihonSync Pro membership is active.'
          : 'No active Pro subscription found on this account yet.'
      );
    } catch {
      Alert.alert('Restore Failed', 'Check your connection and try again.');
    } finally {
      setRestoring(false);
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.canvas }]}>
      <View style={styles.topBar}>
        <View style={[styles.badge, { backgroundColor: colors.proSoft }]}>
          <Crown size={14} color={colors.pro} />
          <Text style={[styles.badgeText, { color: colors.pro }]}>NIHONSYNC PRO</Text>
        </View>
        <Pressable
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel="Close Pro screen"
          style={[styles.closeBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
        >
          <X size={20} color={colors.inkPrimary} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.heroBlock}>
          <Text style={[styles.title, { color: colors.inkPrimary }]}>
            {hasActivePro ? 'You Are a Pro Member' : 'Master JLPT Without Limits'}
          </Text>
          <Text style={[styles.sub, { color: colors.inkSecondary }]}>
            {hasActivePro
              ? 'All 100 timed mock exams and ad-free studying are unlocked on your account.'
              : 'Train with every N5–N1 mock exam, zero ads, and full 8-language review.'}
          </Text>
        </View>

        {/* Perks Card */}
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          {PERKS.map((perk) => (
            <View key={perk} style={styles.perkRow}>
              <CheckCircle2 size={18} color={colors.successFill} />
              <Text style={[styles.perkText, { color: colors.inkPrimary }]}>{perk}</Text>
            </View>
          ))}
        </View>

        {hasActivePro ? (
          <View
            style={[
              styles.activeCard,
              { backgroundColor: colors.successSoft, borderColor: colors.successFill },
            ]}
          >
            <ShieldCheck size={24} color={colors.success} />
            <Text style={[styles.activeTitle, { color: colors.success }]}>
              NihonSync Pro Active
            </Text>
            <Text style={[styles.activeSub, { color: colors.inkPrimary }]}>
              {profile?.pro_expires_at
                ? `Valid until ${new Date(profile.pro_expires_at).toLocaleDateString()}`
                : 'Active across Web and Mobile'}
            </Text>
          </View>
        ) : (
          <View style={styles.plansWrap}>
            {PRO_PLANS.map((plan) => {
              const selected = plan.id === selectedPlan;
              return (
                <Pressable
                  key={plan.id}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    setSelectedPlan(plan.id);
                  }}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  style={[
                    styles.planCard,
                    {
                      backgroundColor: selected ? colors.proSoft : colors.surface,
                      borderColor: selected ? colors.pro : colors.border,
                    },
                  ]}
                >
                  <View style={styles.planLeft}>
                    <View style={styles.planTitleRow}>
                      <Text style={[styles.planTitle, { color: colors.inkPrimary }]}>
                        {plan.title}
                      </Text>
                      {plan.badge ? (
                        <View style={[styles.saveBadge, { backgroundColor: colors.pro }]}>
                          <Text style={styles.saveBadgeText}>{plan.badge}</Text>
                        </View>
                      ) : null}
                    </View>
                    <Text style={[styles.planCadence, { color: colors.inkSecondary }]}>
                      {plan.cadenceLabel}
                    </Text>
                  </View>
                  <Text style={[styles.planPrice, { color: colors.inkPrimary }]}>
                    {plan.priceLabel}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        )}

        <Text style={[styles.noteText, { color: colors.inkMuted }]}>
          Prefer to stay free? You can always unlock any single Pro mock exam for 24 hours by watching 3 short rewarded ads.
        </Text>
      </ScrollView>

      {/* Thumb-Zone Sticky Footer */}
      {!hasActivePro ? (
        <View
          style={[
            styles.footer,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <Pressable
            disabled={busy}
            onPress={handleSubscribe}
            accessibilityRole="button"
            style={[styles.primaryBtn, { backgroundColor: colors.pro, opacity: busy ? 0.75 : 1 }]}
          >
            {busy ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <>
                <Sparkles size={18} color="#FFFFFF" />
                <Text style={styles.primaryBtnText}>
                  Continue with {selectedPlan === 'yearly' ? 'Annual Pro' : 'Monthly Pro'}
                </Text>
              </>
            )}
          </Pressable>

          <Pressable
            disabled={restoring}
            onPress={handleRestore}
            accessibilityRole="button"
            style={styles.restoreBtn}
          >
            <RefreshCw size={14} color={colors.inkSecondary} />
            <Text style={[styles.restoreText, { color: colors.inkSecondary }]}>
              {restoring ? 'Syncing account...' : 'Restore Purchases / Sync Web Pro'}
            </Text>
          </Pressable>
        </View>
      ) : null}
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
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: RADII.pill,
  },
  badgeText: { fontSize: 12, fontWeight: '800', letterSpacing: 0.5 },
  closeBtn: {
    width: 44,
    height: 44,
    borderRadius: RADII.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: { padding: 24, gap: 20, paddingBottom: 32 },
  heroBlock: { gap: 8 },
  title: { fontSize: 28, fontWeight: '800', letterSpacing: -0.5 },
  sub: { fontSize: 15, lineHeight: 22 },
  card: { padding: 20, borderRadius: 22, borderWidth: 1, gap: 14 },
  perkRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  perkText: { fontSize: 15, flex: 1, lineHeight: 21, fontWeight: '600' },
  activeCard: {
    padding: 20,
    borderRadius: 22,
    borderWidth: 1.5,
    alignItems: 'center',
    gap: 6,
  },
  activeTitle: { fontSize: 18, fontWeight: '800' },
  activeSub: { fontSize: 14 },
  plansWrap: { gap: 12 },
  planCard: {
    padding: 18,
    borderRadius: 20,
    borderWidth: 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  planLeft: { flex: 1, gap: 4 },
  planTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  planTitle: { fontSize: 17, fontWeight: '800' },
  saveBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: RADII.pill },
  saveBadgeText: { color: '#FFFFFF', fontSize: 10, fontWeight: '800' },
  planCadence: { fontSize: 13, fontWeight: '600' },
  planPrice: { fontSize: 20, fontWeight: '800', fontVariant: ['tabular-nums'] },
  noteText: { fontSize: 13, lineHeight: 19, textAlign: 'center' },
  footer: {
    paddingHorizontal: 24,
    paddingTop: 12,
    paddingBottom: 16,
    borderTopWidth: 1,
    gap: 8,
  },
  primaryBtn: {
    minHeight: 54,
    borderRadius: RADII.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryBtnText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  restoreBtn: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  restoreText: { fontSize: 13, fontWeight: '700' },
});
