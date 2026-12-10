import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, useColorScheme } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { PALETTES, type ThemeMode, type ThemePalette } from '@/theme/tokens';

export type ThemePreference = 'system' | 'light' | 'dark';

interface PreferencesContextValue {
  themePreference: ThemePreference;
  themeMode: ThemeMode;
  colors: ThemePalette;
  showFurigana: boolean;
  reduceMotion: boolean;
  setThemePreference: (pref: ThemePreference) => Promise<void>;
  setShowFurigana: (value: boolean) => Promise<void>;
}

const KEY_THEME = 'nihonsync:theme_pref';
const KEY_FURIGANA = 'nihonsync:show_furigana';

const PreferencesContext = createContext<PreferencesContextValue | null>(null);

export function PreferencesProvider({ children }: { children: React.ReactNode }) {
  const systemScheme = useColorScheme();
  const [themePreference, setThemePrefState] = useState<ThemePreference>('system');
  const [showFurigana, setShowFuriganaState] = useState<boolean>(true);
  const [reduceMotion, setReduceMotion] = useState<boolean>(false);

  useEffect(() => {
    Promise.all([
      AsyncStorage.getItem(KEY_THEME),
      AsyncStorage.getItem(KEY_FURIGANA),
      AccessibilityInfo.isReduceMotionEnabled(),
    ])
      .then(([savedTheme, savedFurigana, isReduced]) => {
        if (savedTheme === 'light' || savedTheme === 'dark' || savedTheme === 'system') {
          setThemePrefState(savedTheme);
        }
        if (savedFurigana === 'true' || savedFurigana === 'false') {
          setShowFuriganaState(savedFurigana === 'true');
        }
        setReduceMotion(Boolean(isReduced));
      })
      .catch(() => {});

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
      reduceMotion,
      setThemePreference,
      setShowFurigana,
    }),
    [themePreference, themeMode, showFurigana, reduceMotion, setThemePreference, setShowFurigana]
  );

  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}

export function usePreferences(): PreferencesContextValue {
  const ctx = useContext(PreferencesContext);
  if (!ctx) throw new Error('usePreferences must be used inside PreferencesProvider');
  return ctx;
}
