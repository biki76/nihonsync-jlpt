import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, useColorScheme } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  ONBOARDING_STORAGE_KEY,
  PALETTES,
  type ThemeMode,
  type ThemePalette,
} from '@/theme/tokens';
import type { SupportedLang } from '@/types/jlpt';

export type ThemePreference = 'system' | 'light' | 'dark';

interface PreferencesContextValue {
  themePreference: ThemePreference;
  themeMode: ThemeMode;
  colors: ThemePalette;
  showFurigana: boolean;
  preferredLang: SupportedLang;
  reduceMotion: boolean;
  onboardingDone: boolean;
  onboardingLoaded: boolean;
  adConsent: boolean | null;
  firstConsentDone: boolean;
  setThemePreference: (pref: ThemePreference) => Promise<void>;
  setShowFurigana: (value: boolean) => Promise<void>;
  setPreferredLang: (lang: SupportedLang) => Promise<void>;
  setAdConsent: (granted: boolean) => Promise<void>;
  acceptFirstInstallConsent: (allowAds: boolean) => Promise<void>;
  completeOnboarding: () => Promise<void>;
}

const KEY_THEME = 'nihonsync:theme_pref';
const KEY_FURIGANA = 'nihonsync:show_furigana';
const KEY_LANG = 'nihonsync:global_lang_v1';
const KEY_AD_CONSENT = 'nihonsync:ad_consent_v1';
const KEY_FIRST_CONSENT = 'nihonsync:first_consent_v1';

const VALID_LANGS: SupportedLang[] = ['en', 'bn', 'hi', 'id', 'th', 'vi', 'zh', 'ko'];

const PreferencesContext = createContext<PreferencesContextValue | null>(null);

export function PreferencesProvider({ children }: { children: React.ReactNode }) {
  const systemScheme = useColorScheme();
  const [themePreference, setThemePrefState] = useState<ThemePreference>('system');
  const [showFurigana, setShowFuriganaState] = useState<boolean>(true);
  const [preferredLang, setPreferredLangState] = useState<SupportedLang>('en');
  const [adConsent, setAdConsentState] = useState<boolean | null>(null);
  const [firstConsentDone, setFirstConsentDone] = useState<boolean>(false);
  const [reduceMotion, setReduceMotion] = useState<boolean>(false);
  const [onboardingDone, setOnboardingDone] = useState<boolean>(false);
  const [onboardingLoaded, setOnboardingLoaded] = useState<boolean>(false);

  useEffect(() => {
    Promise.all([
      AsyncStorage.getItem(KEY_THEME),
      AsyncStorage.getItem(KEY_FURIGANA),
      AsyncStorage.getItem(KEY_LANG),
      AsyncStorage.getItem(KEY_AD_CONSENT),
      AsyncStorage.getItem(KEY_FIRST_CONSENT),
      AsyncStorage.getItem(ONBOARDING_STORAGE_KEY),
      AccessibilityInfo.isReduceMotionEnabled(),
    ])
      .then(([savedTheme, savedFurigana, savedLang, savedConsent, savedFirst, savedOnboarding, isReduced]) => {
        if (savedTheme === 'light' || savedTheme === 'dark' || savedTheme === 'system') {
          setThemePrefState(savedTheme);
        }
        if (savedFurigana === 'true' || savedFurigana === 'false') {
          setShowFuriganaState(savedFurigana === 'true');
        }
        if (savedLang && VALID_LANGS.includes(savedLang as SupportedLang)) {
          setPreferredLangState(savedLang as SupportedLang);
        }
        if (savedConsent === 'true' || savedConsent === 'false') {
          setAdConsentState(savedConsent === 'true');
        }
        setFirstConsentDone(savedFirst === 'true');
        setOnboardingDone(savedOnboarding === 'true');
        setReduceMotion(Boolean(isReduced));
      })
      .catch(() => {
        setOnboardingDone(true);
      })
      .finally(() => {
        setOnboardingLoaded(true);
      });

    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => sub.remove();
  }, []);

  const setThemePreference = useCallback(async (pref: ThemePreference) => {
    setThemePrefState(pref);
    await AsyncStorage.setItem(KEY_THEME, pref);
  }, []);

  const setShowFurigana = useCallback(async (value: boolean) => {
    setShowFuriganaState(value);
    await AsyncStorage.setItem(KEY_FURIGANA, value ? 'true' : 'false');
  }, []);

  const setPreferredLang = useCallback(async (lang: SupportedLang) => {
    setPreferredLangState(lang);
    await AsyncStorage.setItem(KEY_LANG, lang);
  }, []);

  const setAdConsent = useCallback(async (granted: boolean) => {
    setAdConsentState(granted);
    await AsyncStorage.setItem(KEY_AD_CONSENT, granted ? 'true' : 'false');
  }, []);

  const acceptFirstInstallConsent = useCallback(async (allowAds: boolean) => {
    setAdConsentState(allowAds);
    setFirstConsentDone(true);
    await Promise.all([
      AsyncStorage.setItem(KEY_AD_CONSENT, allowAds ? 'true' : 'false'),
      AsyncStorage.setItem(KEY_FIRST_CONSENT, 'true'),
    ]);
  }, []);

  const completeOnboarding = useCallback(async () => {
    setOnboardingDone(true);
    await AsyncStorage.setItem(ONBOARDING_STORAGE_KEY, 'true');
  }, []);

  const themeMode: ThemeMode =
    themePreference === 'system'
      ? systemScheme === 'dark'
        ? 'dark'
        : 'light'
      : themePreference;

  const value = useMemo<PreferencesContextValue>(
    () => ({
      themePreference,
      themeMode,
      colors: PALETTES[themeMode],
      showFurigana,
      preferredLang,
      reduceMotion,
      onboardingDone,
      onboardingLoaded,
      adConsent,
      firstConsentDone,
      setThemePreference,
      setShowFurigana,
      setPreferredLang,
      setAdConsent,
      acceptFirstInstallConsent,
      completeOnboarding,
    }),
    [
      acceptFirstInstallConsent,
      adConsent,
      completeOnboarding,
      firstConsentDone,
      onboardingDone,
      onboardingLoaded,
      preferredLang,
      reduceMotion,
      setAdConsent,
      setPreferredLang,
      setShowFurigana,
      setThemePreference,
      showFurigana,
      themeMode,
      themePreference,
    ]
  );

  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}

export function usePreferences(): PreferencesContextValue {
  const ctx = useContext(PreferencesContext);
  if (!ctx) {
    throw new Error('usePreferences must be used within PreferencesProvider');
  }
  return ctx;
}
