import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  BookOpen,
  Check,
  ChevronRight,
  FileText,
  Globe,
  Info,
  ShieldCheck,
  X,
} from 'lucide-react-native';
import { type MfaEnrollInfo, useAuth } from '@/context/AuthContext';
import { type ThemePreference, usePreferences } from '@/context/PreferencesContext';
import { StaggeredEntrance } from '@/components/MotionPrimitives';
import { NihonSyncMark } from '@/components/NihonSyncMark';
import { RADII } from '@/theme/tokens';
import { TYPE } from '@/theme/typography';
import { getSafeErrorMessage } from '@/utils/safeError';
import type { SupportedLang } from '@/types/jlpt';

const LANGUAGES: { code: SupportedLang; label: string; native: string }[] = [
  { code: 'en', label: 'English', native: 'English' },
  { code: 'bn', label: 'Bengali', native: 'বাংলা' },
  { code: 'hi', label: 'Hindi', native: 'हिन्दी' },
  { code: 'id', label: 'Indonesian', native: 'Bahasa Indonesia' },
  { code: 'th', label: 'Thai', native: 'ไทย' },
  { code: 'vi', label: 'Vietnamese', native: 'Tiếng Việt' },
  { code: 'zh', label: 'Chinese', native: '中文' },
  { code: 'ko', label: 'Korean', native: '한국어' },
];

export default function SettingsTabScreen() {
  const {
    profile,
    mfaEnabled,
    updatePreferredLang,
    enrollMfa,
    verifyMfaEnrollment,
    disableMfa,
  } = useAuth();
  const {
    colors,
    themeMode,
    themePreference,
    showFurigana,
    preferredLang,
    adConsent,
    setThemePreference,
    setShowFurigana,
    setPreferredLang,
    setAdConsent,
  } = usePreferences();

  const [langModalVisible, setLangModalVisible] = useState(false);
  const [guideVisible, setGuideVisible] = useState(false);
  const [mfaSetup, setMfaSetup] = useState<MfaEnrollInfo | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [mfaBusy, setMfaBusy] = useState(false);
  const [policyVisible, setPolicyVisible] = useState(false);

  const activeLang = profile?.preferred_lang ?? preferredLang;
  const activeLangObj = LANGUAGES.find((l) => l.code === activeLang) ?? LANGUAGES[0]!;

  const handleSelectLang = async (lang: SupportedLang) => {
    setLangModalVisible(false);
    await setPreferredLang(lang);
    try {
      await updatePreferredLang(lang);
    } catch {
      // Keep local global selection even if guest/offline
    }
  };

  const handleStartMfa = async () => {
    setMfaBusy(true);
    try {
      const info = await enrollMfa();
      setMfaSetup(info);
      setMfaCode('');
    } catch (err) {
      Alert.alert('Two-Factor Auth', getSafeErrorMessage(err, 'Unable to start 2FA setup.'));
    } finally {
      setMfaBusy(false);
    }
  };

  const handleVerifyMfa = async () => {
    if (!mfaSetup || mfaCode.trim().length < 6) {
      Alert.alert('Two-Factor Auth', 'Enter the 6-digit code from your authenticator app.');
      return;
    }
    setMfaBusy(true);
    try {
      await verifyMfaEnrollment(mfaSetup.factorId, mfaCode);
      setMfaSetup(null);
      setMfaCode('');
      Alert.alert('Two-Factor Auth', '2FA is now active on your account.');
    } catch (err) {
      Alert.alert('Two-Factor Auth', getSafeErrorMessage(err, 'Invalid 6-digit code.'));
    } finally {
      setMfaBusy(false);
    }
  };

  const handleDisableMfa = () => {
    Alert.alert('Disable Two-Factor Auth?', 'Your account will only require email and password.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Disable',
        style: 'destructive',
        onPress: () => {
          void disableMfa().catch((err) =>
            Alert.alert('Two-Factor Auth', getSafeErrorMessage(err, 'Unable to disable 2FA.'))
          );
        },
      },
    ]);
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.canvas }]} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <View>
            <Text style={[TYPE.overline, { color: colors.brand }]}>PREFERENCES</Text>
            <Text style={[TYPE.display, { color: colors.inkPrimary, marginTop: 2 }]}>
              Settings
            </Text>
          </View>
          <NihonSyncMark size={28} variant={themeMode === 'dark' ? 'dark' : 'light'} />
        </View>

        <StaggeredEntrance index={0} style={styles.section}>
          <Text style={[TYPE.overline, styles.sectionTitle, { color: colors.inkMuted }]}>
            STUDY & GLOBAL LANGUAGE
          </Text>
          <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border, gap: 16 }]}>
            <Pressable onPress={() => setLangModalVisible(true)} style={styles.prefRow}>
              <View style={styles.rowIconWrap}>
                <Globe size={18} color={colors.brand} />
                <View style={{ flex: 1 }}>
                  <Text style={[TYPE.bodyStrong, { color: colors.inkPrimary }]}>
                    Global Language
                  </Text>
                  <Text style={[TYPE.caption, { color: colors.inkMuted, marginTop: 2 }]}>
                    Explanations, meanings & review notes
                  </Text>
                </View>
              </View>
              <View style={styles.valueChevron}>
                <Text style={[TYPE.caption, { color: colors.brand, fontWeight: '700' }]}>
                  {activeLangObj.native}
                </Text>
                <ChevronRight size={18} color={colors.inkMuted} />
              </View>
            </Pressable>

            <View style={[styles.divider, { backgroundColor: colors.border }]} />

            <View style={styles.prefRow}>
              <View style={{ flex: 1 }}>
                <Text style={[TYPE.bodyStrong, { color: colors.inkPrimary }]}>
                  Show Furigana
                </Text>
                <Text style={[TYPE.caption, { color: colors.inkMuted, marginTop: 3 }]}>
                  Display reading guides above kanji during mock tests
                </Text>
              </View>
              <Switch
                value={showFurigana}
                onValueChange={(v) => void setShowFurigana(v)}
                trackColor={{ false: colors.border, true: colors.brand }}
                thumbColor="#FFFFFF"
              />
            </View>
          </View>
        </StaggeredEntrance>

        <StaggeredEntrance index={1} style={styles.section}>
          <Text style={[TYPE.overline, styles.sectionTitle, { color: colors.inkMuted }]}>
            PRIVACY & SECURITY (DPDP)
          </Text>
          <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border, gap: 16 }]}>
            <View style={styles.prefRow}>
              <View style={styles.rowIconWrap}>
                <ShieldCheck size={18} color={mfaEnabled ? colors.success : colors.brand} />
                <View style={{ flex: 1 }}>
                  <Text style={[TYPE.bodyStrong, { color: colors.inkPrimary }]}>
                    Two-Factor Auth (TOTP)
                  </Text>
                  <Text style={[TYPE.caption, { color: colors.inkMuted, marginTop: 2 }]}>
                    {mfaEnabled ? 'Enabled via Authenticator App' : 'Protect your account with 6-digit codes'}
                  </Text>
                </View>
              </View>
              <Pressable
                disabled={mfaBusy}
                onPress={mfaEnabled ? handleDisableMfa : () => void handleStartMfa()}
                style={[
                  styles.smallBtn,
                  { backgroundColor: mfaEnabled ? colors.surfaceSubtle : colors.brand },
                ]}
              >
                {mfaBusy ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: '700',
                      color: mfaEnabled ? colors.inkPrimary : '#FFFFFF',
                    }}
                  >
                    {mfaEnabled ? 'Disable' : 'Enable'}
                  </Text>
                )}
              </Pressable>
            </View>

            <View style={[styles.divider, { backgroundColor: colors.border }]} />

            <View style={styles.prefRow}>
              <View style={{ flex: 1 }}>
                <Text style={[TYPE.bodyStrong, { color: colors.inkPrimary }]}>
                  Rewarded Ads & Tracking Consent
                </Text>
                <Text style={[TYPE.caption, { color: colors.inkMuted, marginTop: 3 }]}>
                  Allow rewarded ads to unlock mock exams
                </Text>
              </View>
              <Switch
                value={adConsent === true}
                onValueChange={(v) => void setAdConsent(v)}
                trackColor={{ false: colors.border, true: colors.brand }}
                thumbColor="#FFFFFF"
              />
            </View>

            <View style={[styles.divider, { backgroundColor: colors.border }]} />

            <Pressable onPress={() => setPolicyVisible(true)} style={styles.prefRow}>
              <View style={styles.rowIconWrap}>
                <FileText size={17} color={colors.brand} />
                <View style={{ flex: 1 }}>
                  <Text style={[TYPE.bodyStrong, { color: colors.inkPrimary }]}>
                    Privacy & 72h Breach Policy
                  </Text>
                  <Text style={[TYPE.caption, { color: colors.inkMuted, marginTop: 2 }]}>
                    DPDP age gate, token encryption & single-device rule
                  </Text>
                </View>
              </View>
              <ChevronRight size={18} color={colors.inkMuted} />
            </Pressable>
          </View>
        </StaggeredEntrance>

        <StaggeredEntrance index={2} style={styles.section}>
          <Text style={[TYPE.overline, styles.sectionTitle, { color: colors.inkMuted }]}>
            APPEARANCE & GUIDE
          </Text>
          <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border, gap: 18 }]}>
            <View>
              <Text style={[TYPE.bodyStrong, { color: colors.inkPrimary, marginBottom: 10 }]}>
                Theme Mode
              </Text>
              <View style={[styles.segmentWrap, { backgroundColor: colors.surfaceSubtle }]}>
                {(['system', 'light', 'dark'] as ThemePreference[]).map((mode) => {
                  const active = themePreference === mode;
                  return (
                    <Pressable
                      key={mode}
                      onPress={() => void setThemePreference(mode)}
                      style={[styles.segmentItem, active && { backgroundColor: colors.brand }]}
                    >
                      <Text
                        style={[
                          styles.segmentText,
                          { color: active ? '#FFFFFF' : colors.inkSecondary },
                        ]}
                      >
                        {mode.charAt(0).toUpperCase() + mode.slice(1)}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View style={[styles.divider, { backgroundColor: colors.border }]} />

            <Pressable onPress={() => setGuideVisible(true)} style={styles.prefRow}>
              <View style={styles.rowIconWrap}>
                <BookOpen size={17} color={colors.brand} />
                <View style={{ flex: 1 }}>
                  <Text style={[TYPE.bodyStrong, { color: colors.inkPrimary }]}>
                    Introduction & How to Use
                  </Text>
                  <Text style={[TYPE.caption, { color: colors.inkMuted, marginTop: 2 }]}>
                    Quick guide to JLPT sections, scoring & unlocks
                  </Text>
                </View>
              </View>
              <ChevronRight size={18} color={colors.inkMuted} />
            </Pressable>

            <View style={[styles.divider, { backgroundColor: colors.border }]} />

            <View style={styles.prefRow}>
              <View style={styles.rowIconWrap}>
                <Info size={17} color={colors.inkMuted} />
                <View>
                  <Text style={[TYPE.bodyStrong, { color: colors.inkPrimary }]}>
                    NihonSync Mobile
                  </Text>
                  <Text style={[TYPE.caption, { color: colors.inkMuted, marginTop: 2 }]}>
                    v1.0.0 · N5–N1 JLPT Simulator
                  </Text>
                </View>
              </View>
            </View>
          </View>
        </StaggeredEntrance>
      </ScrollView>

      {/* Global Language Picker Modal */}
      <Modal visible={langModalVisible} transparent animationType="slide" onRequestClose={() => setLangModalVisible(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={styles.modalHeader}>
              <Text style={[TYPE.title, { color: colors.inkPrimary }]}>Choose Global Language</Text>
              <Pressable onPress={() => setLangModalVisible(false)}>
                <X size={20} color={colors.inkMuted} />
              </Pressable>
            </View>
            {LANGUAGES.map((lang) => {
              const selected = activeLang === lang.code;
              return (
                <Pressable
                  key={lang.code}
                  onPress={() => void handleSelectLang(lang.code)}
                  style={[
                    styles.langOptionRow,
                    {
                      backgroundColor: selected ? colors.brandSoft : colors.surfaceSubtle,
                      borderColor: selected ? colors.brand : colors.border,
                    },
                  ]}
                >
                  <View>
                    <Text style={[TYPE.bodyStrong, { color: colors.inkPrimary }]}>{lang.native}</Text>
                    <Text style={[TYPE.caption, { color: colors.inkMuted }]}>{lang.label}</Text>
                  </View>
                  {selected ? <Check size={18} color={colors.brand} /> : null}
                </Pressable>
              );
            })}
          </View>
        </View>
      </Modal>

      {/* Introduction & How to Use Modal */}
      <Modal visible={guideVisible} transparent animationType="slide" onRequestClose={() => setGuideVisible(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={styles.modalHeader}>
              <Text style={[TYPE.title, { color: colors.inkPrimary }]}>How to Use NihonSync</Text>
              <Pressable onPress={() => setGuideVisible(false)}>
                <X size={20} color={colors.inkMuted} />
              </Pressable>
            </View>
            <Text style={[TYPE.caption, { color: colors.inkSecondary, lineHeight: 21 }]}>
              1. Pick your level (N5–N1) in Explore. Set #01 of every level is free to try.{'\n\n'}
              2. Take timed Vocabulary, Grammar, Reading, and Listening sections with real audio chimes and optional Furigana.{'\n\n'}
              3. Review full 180-point scorecards and answer explanations in your Global Language inside the Results tab.{'\n\n'}
              4. Unlock any level permanently for the price of a cup of coffee, or grab the All-Level Lifetime Pass.
            </Text>
            <Pressable
              onPress={() => setGuideVisible(false)}
              style={[styles.primaryModalBtn, { backgroundColor: colors.brand }]}
            >
              <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 15 }}>Got It</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* TOTP Enrollment Modal */}
      <Modal visible={Boolean(mfaSetup)} transparent animationType="fade" onRequestClose={() => setMfaSetup(null)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={styles.modalHeader}>
              <Text style={[TYPE.title, { color: colors.inkPrimary }]}>Set Up 2FA (TOTP)</Text>
              <Pressable onPress={() => setMfaSetup(null)}>
                <X size={20} color={colors.inkMuted} />
              </Pressable>
            </View>
            <Text style={[TYPE.caption, { color: colors.inkSecondary }]}>
              Add this setup key to Google Authenticator, Authy, or 1Password, then enter the 6-digit code:
            </Text>
            <Text selectable style={[styles.secretBox, { backgroundColor: colors.surfaceSubtle, color: colors.inkPrimary }]}>
              {mfaSetup?.secret}
            </Text>
            {mfaSetup?.uri ? (
              <Pressable
                onPress={() => void Linking.openURL(mfaSetup.uri).catch(() => {})}
                style={[styles.outlineBtn, { borderColor: colors.border }]}
              >
                <Text style={[TYPE.bodyStrong, { color: colors.brand }]}>Open Authenticator App</Text>
              </Pressable>
            ) : null}
            <TextInput
              value={mfaCode}
              onChangeText={setMfaCode}
              placeholder="6-digit code"
              placeholderTextColor={colors.inkMuted}
              keyboardType="number-pad"
              maxLength={6}
              style={[styles.codeInput, { backgroundColor: colors.surfaceSubtle, borderColor: colors.border, color: colors.inkPrimary }]}
            />
            <Pressable
              disabled={mfaBusy}
              onPress={() => void handleVerifyMfa()}
              style={[styles.primaryModalBtn, { backgroundColor: colors.brand }]}
            >
              <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 15 }}>Verify & Enable 2FA</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Privacy & 72h Breach Policy Modal */}
      <Modal visible={policyVisible} transparent animationType="slide" onRequestClose={() => setPolicyVisible(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={styles.modalHeader}>
              <Text style={[TYPE.title, { color: colors.inkPrimary }]}>Privacy & 72h Breach Policy</Text>
              <Pressable onPress={() => setPolicyVisible(false)}>
                <X size={20} color={colors.inkMuted} />
              </Pressable>
            </View>
            <Text style={[TYPE.caption, { color: colors.inkSecondary, lineHeight: 20 }]}>
              • Age Gate: Accounts require 18+ confirmation or verified parental consent under DPDP rules.{'\n'}
              • Single-Device Binding: Each account & purchase is locked to one device to prevent unauthorized sharing.{'\n'}
              • Token Security: Auth tokens are encrypted in iOS Keychain / Android Keystore.{'\n'}
              • 72-Hour Breach Protocol: Incidents are contained immediately and reported within 72 hours.
            </Text>
            <Pressable
              onPress={() => setPolicyVisible(false)}
              style={[styles.primaryModalBtn, { backgroundColor: colors.brand }]}
            >
              <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 15 }}>Close</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 124, gap: 20 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  section: { gap: 10 },
  sectionTitle: { paddingHorizontal: 4 },
  card: { borderRadius: RADII.card, borderWidth: 1, padding: 18 },
  prefRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  rowIconWrap: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  valueChevron: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  divider: { height: 1, width: '100%' },
  smallBtn: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10 },
  segmentWrap: { flexDirection: 'row', borderRadius: 12, padding: 4, gap: 4 },
  segmentItem: { flex: 1, paddingVertical: 9, borderRadius: 9, alignItems: 'center' },
  segmentText: { fontSize: 13, fontWeight: '700' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.58)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: { borderRadius: 20, borderWidth: 1, padding: 20, gap: 12 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  langOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1,
  },
  secretBox: { padding: 12, borderRadius: 10, fontFamily: 'monospace', fontSize: 14, textAlign: 'center' },
  outlineBtn: { borderWidth: 1, borderRadius: 12, paddingVertical: 10, alignItems: 'center' },
  codeInput: { borderWidth: 1, borderRadius: 12, padding: 12, fontSize: 18, textAlign: 'center', letterSpacing: 4 },
  primaryModalBtn: { borderRadius: 12, paddingVertical: 13, alignItems: 'center', marginTop: 4 },
});
