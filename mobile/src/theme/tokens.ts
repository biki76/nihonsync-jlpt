export type ThemeMode = 'light' | 'dark';

export const ONBOARDING_STORAGE_KEY = 'nihonsync:onboarding_done_v2';
export const TALL_GLYPH_LANGS = new Set<string>(['bn', 'hi', 'th']);

export const RADII = {
  sm: 10,
  md: 14,
  lg: 20,
  xl: 24,
  card: 20,
  button: 16,
  input: 14,
  pill: 999,
} as const;

export const SPACING = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
} as const;

export interface ThemePalette {
  canvas: string;
  surface: string;
  surfaceSubtle: string;
  border: string;
  inkPrimary: string;
  inkSecondary: string;
  inkMuted: string;
  brand: string;
  brandSoft: string;
  success: string;
  successFill: string;
  successSoft: string;
  reward: string;
  rewardFill: string;
  rewardSoft: string;
  pro: string;
  proSoft: string;
  danger: string;
  dangerSoft: string;
  tabBarBg: string;
  tabBarActiveBg: string;
  tabBarActiveInk: string;
  tabBarInactiveInk: string;
}

export const PALETTES: Record<ThemeMode, ThemePalette> = {
  light: {
    canvas: '#FAF8F4',
    surface: '#FFFFFF',
    surfaceSubtle: '#F1EDE6',
    border: '#E5DFD5',
    inkPrimary: '#0F172A',
    inkSecondary: 'rgba(15, 23, 42, 0.76)',
    inkMuted: 'rgba(15, 23, 42, 0.50)',
    brand: '#E04F33',
    brandSoft: 'rgba(224, 79, 51, 0.13)',
    success: '#0D9488',
    successFill: '#14B8A6',
    successSoft: 'rgba(13, 148, 136, 0.12)',
    reward: '#D97706',
    rewardFill: '#F59E0B',
    rewardSoft: 'rgba(217, 119, 6, 0.13)',
    pro: '#4F46E5',
    proSoft: 'rgba(79, 70, 229, 0.12)',
    danger: '#DC2626',
    dangerSoft: 'rgba(220, 38, 38, 0.12)',
    tabBarBg: '#FFFFFF',
    tabBarActiveBg: '#E04F33',
    tabBarActiveInk: '#FFFFFF',
    tabBarInactiveInk: 'rgba(15, 23, 42, 0.54)',
  },
  dark: {
    canvas: '#090E1A',
    surface: '#111A2E',
    surfaceSubtle: '#18233B',
    border: '#243252',
    inkPrimary: '#FAF8F4',
    inkSecondary: 'rgba(250, 248, 244, 0.78)',
    inkMuted: 'rgba(250, 248, 244, 0.52)',
    brand: '#F05D40',
    brandSoft: 'rgba(240, 93, 64, 0.18)',
    success: '#2DD4BF',
    successFill: '#14B8A6',
    successSoft: 'rgba(45, 212, 191, 0.15)',
    reward: '#FBBF24',
    rewardFill: '#F59E0B',
    rewardSoft: 'rgba(251, 191, 36, 0.16)',
    pro: '#818CF8',
    proSoft: 'rgba(129, 140, 248, 0.18)',
    danger: '#F87171',
    dangerSoft: 'rgba(248, 113, 113, 0.16)',
    tabBarBg: '#131D33',
    tabBarActiveBg: 'rgba(240, 93, 64, 0.24)',
    tabBarActiveInk: '#FFFFFF',
    tabBarInactiveInk: 'rgba(250, 248, 244, 0.54)',
  },
};
