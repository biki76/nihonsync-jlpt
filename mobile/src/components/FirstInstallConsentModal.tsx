import React from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { ShieldCheck } from 'lucide-react-native';
import { usePreferences } from '@/context/PreferencesContext';
import { RADII } from '@/theme/tokens';
import { syncAdConsent } from '@/utils/ads';

export function FirstInstallConsentModal() {
  const { colors, onboardingDone, onboardingLoaded, firstConsentDone, acceptFirstInstallConsent } =
    usePreferences();

  if (!onboardingLoaded || !onboardingDone || firstConsentDone) return null;

  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent>
      <View style={styles.backdrop}>
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={[styles.iconWrap, { backgroundColor: colors.brandSoft }]}>
            <ShieldCheck size={28} color={colors.brand} />
          </View>
          <Text style={[styles.title, { color: colors.inkPrimary }]}>
            Privacy & Consent Notice
          </Text>
          <Text style={[styles.body, { color: colors.inkSecondary }]}>
            Before you start, please review and accept our DPDP Privacy & 72-Hour Breach Policy:
            {'\n\n'}• Your session tokens are encrypted on-device (Keystore/Keychain).
            {'\n'}• Accounts are bound to one device to protect your purchases.
            {'\n'}• Optional rewarded ads only run with your consent (changeable anytime in Settings).
          </Text>
          <Pressable
            onPress={() => { syncAdConsent(true); void acceptFirstInstallConsent(true); }}
            style={[styles.primaryBtn, { backgroundColor: colors.brand }]}
          >
            <Text style={styles.primaryText}>Accept Privacy & Rewarded Ads</Text>
          </Pressable>
          <Pressable
            onPress={() => { syncAdConsent(false); void acceptFirstInstallConsent(false); }}
            style={[styles.secondaryBtn, { borderColor: colors.border }]}
          >
            <Text style={[styles.secondaryText, { color: colors.inkSecondary }]}>
              Accept Privacy Only (No Ads)
            </Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.68)',
    justifyContent: 'center',
    padding: 22,
  },
  card: { borderRadius: 24, borderWidth: 1, padding: 22, gap: 14 },
  iconWrap: {
    width: 54,
    height: 54,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
  },
  title: { fontSize: 21, fontWeight: '800', textAlign: 'center' },
  body: { fontSize: 13.5, lineHeight: 20 },
  primaryBtn: { minHeight: 50, borderRadius: RADII.md, alignItems: 'center', justifyContent: 'center' },
  primaryText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  secondaryBtn: { minHeight: 46, borderRadius: RADII.md, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  secondaryText: { fontSize: 14, fontWeight: '700' },
});
