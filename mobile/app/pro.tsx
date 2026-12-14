import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import {
  CheckCircle2,
  Coffee,
  Crown,
  Lock,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react-native';
import { useAuth } from '@/context/AuthContext';
import { usePreferences } from '@/context/PreferencesContext';
import { supabase } from '@/lib/supabase';
import { RADII } from '@/theme/tokens';
import {
  BD_PAYMENT_ACCOUNTS,
  detectRegionCurrency,
  formatPlanPrice,
  type PlanCode,
} from '@/utils/pricing';
import { getSafeErrorMessage } from '@/utils/safeError';

const PLAN_ITEMS: { code: PlanCode; title: string; subtitle: string; badge?: string }[] = [
  { code: 'ALL', title: 'All-Level Lifetime Pass', subtitle: 'All 100 sets (N5–N1) · One-time payment', badge: 'SAVE 35%' },
  { code: 'N5', title: 'JLPT N5 Pack', subtitle: '20 full mock exams · One-time unlock', badge: '1 CUP OF COFFEE' },
  { code: 'N4', title: 'JLPT N4 Pack', subtitle: '20 full mock exams · One-time unlock' },
  { code: 'N3', title: 'JLPT N3 Pack', subtitle: '20 full mock exams · One-time unlock' },
  { code: 'N2', title: 'JLPT N2 Pack', subtitle: '20 full mock exams · One-time unlock' },
  { code: 'N1', title: 'JLPT N1 Pack', subtitle: '20 full mock exams · One-time unlock' },
];

export default function ProPaywallScreen() {
  const router = useRouter();
  const { user, hasActivePro, hasLevelAccess, refreshProfile } = useAuth();
  const { colors } = usePreferences();
  const region = useMemo(() => detectRegionCurrency(), []);

  const [selectedPlan, setSelectedPlan] = useState<PlanCode>('ALL');
  const [bdMethod, setBdMethod] = useState<'bkash' | 'rocket'>('bkash');
  const [showBdPay, setShowBdPay] = useState<boolean>(region.isBangladesh);
  const [trxId, setTrxId] = useState('');
  const [busy, setBusy] = useState(false);
  const [restoring, setRestoring] = useState(false);

  const selectedAccount = BD_PAYMENT_ACCOUNTS[bdMethod];
  const selectedLabel = PLAN_ITEMS.find((p) => p.code === selectedPlan)?.title || selectedPlan;

  const isPlanUnlocked = (code: PlanCode): boolean => {
    if (hasActivePro) return true;
    if (code === 'ALL') return false;
    return hasLevelAccess(code);
  };

  const handleRestore = async () => {
    if (!user) {
      router.push('/auth' as never);
      return;
    }
    setRestoring(true);
    try {
      await refreshProfile();
      Alert.alert('Synced', 'Your unlocked packs have been refreshed for this device.');
    } catch (err) {
      Alert.alert('Sync Failed', getSafeErrorMessage(err));
    } finally {
      setRestoring(false);
    }
  };

  const handleVerifyAndUnlock = async () => {
    if (!user) {
      Alert.alert('Sign In Required', 'Please sign in first so your unlock is tied to your account.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Sign In', onPress: () => router.push('/auth' as never) },
      ]);
      return;
    }

    const cleanTrx = trxId.trim().toUpperCase();
    if (!/^[A-Z0-9]{6,20}$/.test(cleanTrx)) {
      Alert.alert('Invalid TrxID', 'Please enter the Transaction ID (TrxID / TxnId) from your bKash or Rocket confirmation SMS.');
      return;
    }

    setBusy(true);
    try {
      const { data, error } = await supabase.functions.invoke('claim-sms-payment', {
        body: { trx_id: cleanTrx, plan_id: selectedPlan },
      });

      if (error) {
        let message = getSafeErrorMessage(error, 'Could not verify payment right now.');
        try {
          const ctx = (error as { context?: Response }).context;
          if (ctx) {
            const payload = await ctx.json();
            if (payload?.error) message = String(payload.error);
          }
        } catch {
          // Keep fallback message
        }
        Alert.alert('Verification Pending', message);
        return;
      }

      if (data?.unlocked) {
        await refreshProfile();
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        setTrxId('');
        Alert.alert(
          'Unlocked!',
          `${selectedLabel} is now unlocked on your account and bound to this device.`,
          [{ text: 'Start Practicing', onPress: () => router.back() }]
        );
      } else {
        Alert.alert('Not Unlocked Yet', data?.error || 'Wait 10–15 seconds and tap Verify again.');
      }
    } catch (err) {
      Alert.alert('Verification Error', getSafeErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleGlobalSupport = () => {
    const subject = encodeURIComponent(`NihonSync Unlock Request (${selectedPlan} - ${region.code})`);
    const body = encodeURIComponent(
      `Account: ${user?.email || 'Not signed in'}\nPlan: ${selectedLabel} (${formatPlanPrice(region, selectedPlan)})\nRegion: ${region.country}`
    );
    Linking.openURL(`mailto:support@nihonsync.app?subject=${subject}&body=${body}`).catch(() => {
      Alert.alert('Contact Support', 'Reach us on Telegram @Biki7612 for international payment options.');
    });
  };

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: colors.canvas }]} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <View style={styles.headerBadge}>
          <Coffee size={15} color={colors.pro} />
          <Text style={[styles.headerBadgeText, { color: colors.pro }]}>
            Unlock for the price of a cup of coffee
          </Text>
        </View>
        <Pressable
          onPress={() => router.back()}
          hitSlop={12}
          accessibilityLabel="Close"
          style={[styles.closeBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
        >
          <X size={18} color={colors.inkPrimary} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.hero}>
          <View style={[styles.crownWrap, { backgroundColor: colors.proSoft }]}>
            <Crown size={28} color={colors.pro} />
          </View>
          <Text style={[styles.title, { color: colors.inkPrimary }]}>
            {hasActivePro ? 'All Levels Unlocked' : 'Unlock Full JLPT Mock Tests'}
          </Text>
          <Text style={[styles.subtitle, { color: colors.inkSecondary }]}>
            Set #01 of every level is free. Unlock any level once—no monthly subscription.
            Showing {region.country} ({region.code}) pricing.
          </Text>
        </View>

        <View style={styles.plansWrap}>
          {PLAN_ITEMS.map((plan) => {
            const unlocked = isPlanUnlocked(plan.code);
            const selected = plan.code === selectedPlan;
            return (
              <Pressable
                key={plan.code}
                disabled={unlocked}
                onPress={() => {
                  Haptics.selectionAsync().catch(() => {});
                  setSelectedPlan(plan.code);
                }}
                accessibilityRole="radio"
                accessibilityState={{ selected, disabled: unlocked }}
                style={[
                  styles.planCard,
                  {
                    backgroundColor: selected && !unlocked ? colors.proSoft : colors.surface,
                    borderColor: unlocked
                      ? '#16A34A'
                      : selected
                        ? colors.pro
                        : colors.border,
                    opacity: unlocked ? 0.85 : 1,
                  },
                ]}
              >
                <View style={styles.planLeft}>
                  <View style={styles.planTitleRow}>
                    <Text style={[styles.planTitle, { color: colors.inkPrimary }]}>
                      {plan.title}
                    </Text>
                    {unlocked ? (
                      <View style={[styles.saveBadge, { backgroundColor: '#16A34A' }]}>
                        <Text style={styles.saveBadgeText}>UNLOCKED</Text>
                      </View>
                    ) : plan.badge ? (
                      <View style={[styles.saveBadge, { backgroundColor: colors.pro }]}>
                        <Text style={styles.saveBadgeText}>{plan.badge}</Text>
                      </View>
                    ) : null}
                  </View>
                  <Text style={[styles.planCadence, { color: colors.inkSecondary }]}>
                    {plan.subtitle}
                  </Text>
                </View>
                <View style={styles.priceCol}>
                  {unlocked ? (
                    <CheckCircle2 size={22} color="#16A34A" />
                  ) : (
                    <Text style={[styles.planPrice, { color: colors.inkPrimary }]}>
                      {formatPlanPrice(region, plan.code)}
                    </Text>
                  )}
                </View>
              </Pressable>
            );
          })}
        </View>

        {!hasActivePro && !isPlanUnlocked(selectedPlan) ? (
          <View style={[styles.payCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={styles.payHeaderRow}>
              <Sparkles size={16} color={colors.pro} />
              <Text style={[styles.payTitle, { color: colors.inkPrimary }]}>
                Instant Auto-Unlock · {selectedLabel}
              </Text>
            </View>

            {showBdPay ? (
              <>
                <View style={styles.methodRow}>
                  {(['bkash', 'rocket'] as const).map((m) => {
                    const active = bdMethod === m;
                    return (
                      <Pressable
                        key={m}
                        onPress={() => setBdMethod(m)}
                        style={[
                          styles.methodChip,
                          {
                            backgroundColor: active ? colors.proSoft : colors.canvas,
                            borderColor: active ? colors.pro : colors.border,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.methodChipText,
                            { color: active ? colors.pro : colors.inkSecondary },
                          ]}
                        >
                          {m === 'bkash' ? 'bKash' : 'Rocket / DBBL'}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                <View style={[styles.accountBox, { backgroundColor: colors.canvas, borderColor: colors.border }]}>
                  <Text style={[styles.accountStep, { color: colors.inkSecondary }]}>
                    1. Send Money exact amount ({formatPlanPrice(region, selectedPlan)}) to:
                  </Text>
                  <Text selectable style={[styles.accountNumber, { color: colors.inkPrimary }]}>
                    {selectedAccount.number}
                  </Text>
                  <Text style={[styles.accountNote, { color: colors.inkSecondary }]}>
                    {selectedAccount.note}
                    {'holder' in selectedAccount ? ` · ${selectedAccount.holder}` : ''}
                  </Text>
                </View>

                <Text style={[styles.inputLabel, { color: colors.inkSecondary }]}>
                  2. Paste your TrxID / TxnId from SMS to unlock instantly:
                </Text>
                <TextInput
                  value={trxId}
                  onChangeText={setTrxId}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  placeholder="e.g. 9AB12CD34E"
                  placeholderTextColor={colors.inkSecondary}
                  style={[
                    styles.input,
                    {
                      backgroundColor: colors.canvas,
                      borderColor: colors.border,
                      color: colors.inkPrimary,
                    },
                  ]}
                />

                <Pressable
                  onPress={handleVerifyAndUnlock}
                  disabled={busy}
                  style={[styles.primaryBtn, { backgroundColor: colors.pro, opacity: busy ? 0.7 : 1 }]}
                >
                  {busy ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text style={styles.primaryBtnText}>Verify & Unlock Instantly</Text>
                  )}
                </Pressable>
              </>
            ) : (
              <>
                <Text style={[styles.accountNote, { color: colors.inkSecondary, marginBottom: 12 }]}>
                  International one-time checkout ({formatPlanPrice(region, selectedPlan)}).
                  Have a Bangladesh bKash or Rocket account? Switch below for instant auto-unlock.
                </Text>
                <Pressable
                  onPress={handleGlobalSupport}
                  style={[styles.primaryBtn, { backgroundColor: colors.pro }]}
                >
                  <Text style={styles.primaryBtnText}>Request International Unlock</Text>
                </Pressable>
                <Pressable onPress={() => setShowBdPay(true)} style={styles.switchLink}>
                  <Text style={[styles.switchLinkText, { color: colors.pro }]}>
                    Pay with bKash / Rocket (BDT) instead
                  </Text>
                </Pressable>
              </>
            )}
          </View>
        ) : null}

        <View style={[styles.securityNote, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Lock size={15} color={colors.inkSecondary} />
          <Text style={[styles.securityText, { color: colors.inkSecondary }]}>
            One-time unlock bound to your account and this single device. Cannot be shared across devices.
          </Text>
        </View>

        <Pressable onPress={handleRestore} disabled={restoring} style={styles.restoreRow}>
          {restoring ? (
            <ActivityIndicator size="small" color={colors.inkSecondary} />
          ) : (
            <RefreshCw size={14} color={colors.inkSecondary} />
          )}
          <Text style={[styles.restoreText, { color: colors.inkSecondary }]}>
            Already unlocked? Refresh access
          </Text>
        </Pressable>

        <View style={styles.trustRow}>
          <ShieldCheck size={14} color={colors.inkSecondary} />
          <Text style={[styles.trustText, { color: colors.inkSecondary }]}>
            Automated SMS verification · Instant unlock on payment
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingTop: 8,
    paddingBottom: 6,
  },
  headerBadge: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  headerBadgeText: { fontSize: 12, fontWeight: '700' },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: { paddingHorizontal: 18, paddingBottom: 32, gap: 14 },
  hero: { alignItems: 'center', marginTop: 6, marginBottom: 4, gap: 8 },
  crownWrap: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 22, fontWeight: '800', textAlign: 'center' },
  subtitle: { fontSize: 13, lineHeight: 19, textAlign: 'center', maxWidth: 320 },
  plansWrap: { gap: 10 },
  planCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 14,
    borderRadius: RADII.lg,
    borderWidth: 1.5,
  },
  planLeft: { flex: 1, paddingRight: 10, gap: 3 },
  planTitleRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  planTitle: { fontSize: 15, fontWeight: '700' },
  saveBadge: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999 },
  saveBadgeText: { color: '#FFFFFF', fontSize: 10, fontWeight: '800' },
  planCadence: { fontSize: 12 },
  priceCol: { alignItems: 'flex-end', justifyContent: 'center' },
  planPrice: { fontSize: 17, fontWeight: '800' },
  payCard: {
    padding: 16,
    borderRadius: RADII.lg,
    borderWidth: 1,
    gap: 10,
  },
  payHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  payTitle: { fontSize: 15, fontWeight: '700' },
  methodRow: { flexDirection: 'row', gap: 8 },
  methodChip: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: RADII.md,
    borderWidth: 1.2,
    alignItems: 'center',
  },
  methodChipText: { fontSize: 13, fontWeight: '700' },
  accountBox: {
    padding: 12,
    borderRadius: RADII.md,
    borderWidth: 1,
    gap: 4,
  },
  accountStep: { fontSize: 12, fontWeight: '600' },
  accountNumber: { fontSize: 20, fontWeight: '800', letterSpacing: 0.6 },
  accountNote: { fontSize: 12, lineHeight: 17 },
  inputLabel: { fontSize: 12, fontWeight: '600', marginTop: 2 },
  input: {
    borderWidth: 1,
    borderRadius: RADII.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: 0.8,
  },
  primaryBtn: {
    paddingVertical: 14,
    borderRadius: RADII.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  primaryBtnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  switchLink: { alignItems: 'center', paddingVertical: 8 },
  switchLinkText: { fontSize: 13, fontWeight: '700' },
  securityNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: RADII.md,
    borderWidth: 1,
  },
  securityText: { flex: 1, fontSize: 12, lineHeight: 17 },
  restoreRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 6,
  },
  restoreText: { fontSize: 13, fontWeight: '600' },
  trustRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  trustText: { fontSize: 11 },
});
