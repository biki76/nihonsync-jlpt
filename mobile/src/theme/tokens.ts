export type ThemeMode = 'light' | 'dark';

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
    canvas: '#F7F9FC',
    surface: '#FFFFFF',
    surfaceSubtle: '#EEF2F7',
    border: '#E2E8F0',
    inkPrimary: '#0F172A',
    inkSecondary: '#475569',
    inkMuted: '#64748B',
    brand: '#2563EB',
    brandSoft: '#EFF6FF',
    success: '#047857',
    successFill: '#10B981',
    successSoft: '#ECFDF5',
    reward: '#C2410C',
    rewardFill: '#F97316',
    rewardSoft: '#FFF7ED',
    pro: '#6D28D9',
    proSoft: '#F5F3FF',
    danger: '#DC2626',
    dangerSoft: '#FEF2F2',
    tabBarBg: '#0F172A',
    tabBarActiveBg: '#FFFFFF',
    tabBarActiveInk: '#0F172A',
    tabBarInactiveInk: '#94A3B8',
  },
  dark: {
    canvas: '#0B0F19',
    surface: '#141B2D',
    surfaceSubtle: '#1E293B',
    border: '#2A364F',
    inkPrimary: '#F8FAFC',
    inkSecondary: '#CBD5E1',
    inkMuted: '#94A3B8',
    brand: '#3B82F6',
    brandSoft: 'rgba(59, 130, 246, 0.16)',
    success: '#34D399',
    successFill: '#10B981',
    successSoft: 'rgba(16, 185, 129, 0.16)',
    reward: '#FB923C',
    rewardFill: '#F97316',
    rewardSoft: 'rgba(249, 115, 22, 0.16)',
    pro: '#A78BFA',
    proSoft: 'rgba(167, 139, 250, 0.16)',
    danger: '#F87171',
    dangerSoft: 'rgba(248, 113, 113, 0.16)',
    tabBarBg: '#1E293B',
    tabBarActiveBg: '#3B82F6',
    tabBarActiveInk: '#FFFFFF',
    tabBarInactiveInk: '#94A3B8',
  },
};

export const RADII = {
  sm: 10,
  md: 16,
  lg: 22,
  pill: 999,
} as const;

export const SPACING = {
  xs: 4,
  sm: 8,
  md: 14,
  lg: 20,
  xl: 28,
} as const;

export const TALL_GLYPH_LANGS = new Set(['bn', 'hi', 'th', 'vi']);
