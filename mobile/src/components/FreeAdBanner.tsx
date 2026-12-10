import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Sparkles } from 'lucide-react-native';
import { usePreferences } from '@/context/PreferencesContext';
import { RADII } from '@/theme/tokens';

interface FreeAdBannerProps {
  onGoPro: () => void;
}

export function FreeAdBanner({ onGoPro }: FreeAdBannerProps) {
  const { colors } = usePreferences();

  return (
    <View style={[styles.banner, { backgroundColor: colors.surfaceSubtle, borderColor: colors.border }]}>
      <View style={styles.left}>
        <Text style={[styles.tag, { color: colors.inkMuted }]}>FREE PLAN · AD-SUPPORTED</Text>
        <Text style={[styles.copy, { color: colors.inkSecondary }]}>
          Go Pro to remove ads and unlock all 100 JLPT sets.
        </Text>
      </View>
      <Pressable
        onPress={onGoPro}
        accessibilityRole="button"
        accessibilityLabel="Upgrade to NihonSync Pro"
        style={[styles.cta, { backgroundColor: colors.pro }]}
      >
        <Sparkles size={14} color="#FFFFFF" />
        <Text style={styles.ctaText}>Pro</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    padding: 16,
    borderRadius: RADII.md,
    borderWidth: 1,
  },
  left: { flex: 1, gap: 4 },
  tag: { fontSize: 11, fontWeight: '800', letterSpacing: 0.6 },
  copy: { fontSize: 13, lineHeight: 18 },
  cta: {
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: RADII.pill,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  ctaText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
});
