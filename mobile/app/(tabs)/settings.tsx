import React from 'react';
import { StyleSheet, Text, useColorScheme, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PALETTES, SPACING } from '@/theme/tokens';

export default function SettingsScreen() {
  const mode = useColorScheme() === 'dark' ? 'dark' : 'light';
  const colors = PALETTES[mode];

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.canvas }]}>
      <View style={styles.container}>
        <Text style={[styles.title, { color: colors.inkPrimary }]}>Settings</Text>
        <Text style={[styles.sub, { color: colors.inkSecondary }]}>
          8-language explanations, Furigana toggle, theme preference, and NihonSync Pro subscription management will be wired in Phase 2.
        </Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  container: { padding: SPACING.lg, gap: 8 },
  title: { fontSize: 26, fontWeight: '800' },
  sub: { fontSize: 14, lineHeight: 20 },
});
