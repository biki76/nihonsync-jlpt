import React, { useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { Crown, Globe, LogOut, Palette } from 'lucide-react-native';
import { useAuth } from '@/context/AuthContext';
import { usePreferences, type ThemePreference } from '@/context/PreferencesContext';
import { FuriganaText } from '@/components/FuriganaText';
import { RADII } from '@/theme/tokens';
import type { SupportedLang } from '@/types/jlpt';

const LANGUAGES: { code: SupportedLang; flag: string; label: string }[] = [
  { code: 'en', flag: '🇬🇧', label: 'English' },
  { code: 'bn', flag: '🇧🇩', label: 'বাংলা' },
  { code: 'hi', flag: '🇮🇳', label: 'हिन्दी' },
  { code: 'id', flag: '🇮🇩', label: 'Indonesia' },
  { code: 'th', flag: '🇹🇭', label: 'ไทย' },
  { code: 'vi', flag: '🇻🇳', label: 'Tiếng Việt' },
  { code: 'zh', flag: '🇨🇳', label: '中文' },
  { code: 'ko', flag: '🇰🇷', label: '한국어' },
];

export default function SettingsScreen() {
  const { user, profile, hasActivePro, signOut, updatePreferredLang } = useAuth();
  const { colors, showFurigana, setShowFurigana, themePreference, setThemePreference } =
    usePreferences();
  const [savingLang, setSavingLang] = useState(false);

  const currentLang: SupportedLang = profile?.preferred_lang ?? 'en';

  const handleSelectLang = async (code: SupportedLang) => {
    if (savingLang || code === currentLang) return;
    Haptics.selectionAsync().catch(() => {});
    setSavingLang(true);
    try {
      await updatePreferredLang(code);
    } catch (err) {
      Alert.alert('Language Update Failed', err instanceof Error ? err.message : 'Try again.');
    } finally {
      setSavingLang(false);
    }
  };

  const confirmSignOut = () => {
    Alert.alert('Sign Out', 'You can sign back in anytime to sync your JLPT progress.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign Out',
        style: 'destructive',
        onPress: () => {
          signOut().catch(() => {});
        },
      },
    ]);
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.canvas }]}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Text style={[styles.title, { color: colors.inkPrimary }]}>Settings</Text>

        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.rowBetween}>
            <View style={styles.flex}>
              <Text style={[styles.cardTitle, { color: colors.inkPrimary }]}>
                {user?.email ?? 'Signed In'}
              </Text>
              <Text style={[styles.cardSub, { color: colors.inkSecondary }]}>
                {hasActivePro ? 'NihonSync Pro · Ad-Free' : 'Free Plan · 3-Ad 24h Unlocks'}
              </Text>
            </View>
            <View
              style={[
                styles.statusPill,
                { backgroundColor: hasActivePro ? colors.successSoft : colors.proSoft },
              ]}
            >
              <Crown size={14} color={hasActivePro ? colors.success : colors.pro} />
              <Text
                style={[
                  styles.statusText,
                  { color: hasActivePro ? colors.success : colors.pro },
                ]}
              >
                {hasActivePro ? 'PRO' : 'FREE'}
              </Text>
            </View>
          </View>
        </View>

        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.rowBetween}>
            <View style={styles.flex}>
              <Text style={[styles.cardTitle, { color: colors.inkPrimary }]}>
                Furigana (ふりがな)
              </Text>
              <Text style={[styles.cardSub, { color: colors.inkSecondary }]}>
                Zero-shift reading aid above kanji
              </Text>
            </View>
            <Switch
              value={showFurigana}
              onValueChange={(val) => {
                Haptics.selectionAsync().catch(() => {});
                setShowFurigana(val).catch(() => {});
              }}
              trackColor={{ false: colors.surfaceSubtle, true: colors.brand }}
              thumbColor="#FFFFFF"
            />
          </View>
          <View style={[styles.previewBox, { backgroundColor: colors.surfaceSubtle }]}>
            <FuriganaText
              html="<ruby>日本語<rt>にほんご</rt></ruby>の<u><ruby>試験<rt>しけん</rt></ruby></u>を<ruby>頑張<rt>がんば</rt></ruby>りましょう。"
              showFurigana={showFurigana}
              fontSize={18}
              textColor={colors.inkPrimary}
              furiganaColor={colors.brand}
              underlineColor={colors.brand}
            />
          </View>
        </View>

        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.sectionHeader}>
            <Palette size={18} color={colors.brand} />
            <Text style={[styles.cardTitle, { color: colors.inkPrimary }]}>Appearance</Text>
          </View>
          <View style={[styles.themeBar, { backgroundColor: colors.surfaceSubtle }]}>
            {(['system', 'light', 'dark'] as ThemePreference[]).map((pref) => {
              const active = themePreference === pref;
              return (
                <Pressable
                  key={pref}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    setThemePreference(pref).catch(() => {});
                  }}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  style={[styles.themeChip, active && { backgroundColor: colors.brand }]}
                >
                  <Text
                    style={[
                      styles.themeText,
                      { color: active ? '#FFFFFF' : colors.inkSecondary },
                    ]}
                  >
                    {pref.charAt(0).toUpperCase() + pref.slice(1)}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.sectionHeader}>
            <Globe size={18} color={colors.brand} />
            <Text style={[styles.cardTitle, { color: colors.inkPrimary }]}>
              Explanation Language
            </Text>
          </View>
          <View style={styles.langGrid}>
            {LANGUAGES.map((lang) => {
              const active = currentLang === lang.code;
              return (
                <Pressable
                  key={lang.code}
                  onPress={() => handleSelectLang(lang.code)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  style={[
                    styles.langChip,
                    {
                      backgroundColor: active ? colors.brandSoft : colors.surfaceSubtle,
                      borderColor: active ? colors.brand : 'transparent',
                    },
                  ]}
                >
                  <Text style={styles.flag}>{lang.flag}</Text>
                  <Text
                    style={[
                      styles.langLabel,
                      { color: active ? colors.brand : colors.inkPrimary },
                    ]}
                  >
                    {lang.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <Pressable
          onPress={confirmSignOut}
          accessibilityRole="button"
          style={[styles.signOutBtn, { backgroundColor: colors.dangerSoft }]}
        >
          <LogOut size={18} color={colors.danger} />
          <Text style={[styles.signOutText, { color: colors.danger }]}>Sign Out</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  flex: { flex: 1 },
  content: { padding: 24, paddingBottom: 128, gap: 16 },
  title: { fontSize: 28, fontWeight: '800', letterSpacing: -0.5 },
  card: { padding: 20, borderRadius: 22, borderWidth: 1, gap: 12 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cardTitle: { fontSize: 16, fontWeight: '800' },
  cardSub: { fontSize: 14, marginTop: 2 },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: RADII.pill,
  },
  statusText: { fontSize: 12, fontWeight: '800' },
  previewBox: { padding: 16, borderRadius: RADII.md },
  themeBar: { flexDirection: 'row', padding: 4, borderRadius: RADII.pill, gap: 4 },
  themeChip: {
    flex: 1,
    minHeight: 44,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  themeText: { fontSize: 14, fontWeight: '700' },
  langGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  langChip: {
    width: '48%',
    minHeight: 48,
    paddingHorizontal: 12,
    borderRadius: RADII.md,
    borderWidth: 1.5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  flag: { fontSize: 18 },
  langLabel: { fontSize: 14, fontWeight: '700' },
  signOutBtn: {
    minHeight: 52,
    borderRadius: RADII.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  signOutText: { fontSize: 16, fontWeight: '800' },
});
