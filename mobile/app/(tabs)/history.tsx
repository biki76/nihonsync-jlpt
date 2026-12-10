import React from 'react';
import { StyleSheet, Text, useColorScheme, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PALETTES, SPACING } from '@/theme/tokens';

export default function HistoryScreen() {
  const mode = useColorScheme() === 'dark' ? 'dark' : 'light';
  const colors = PALETTES[mode];

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.canvas }]}>
      <View style={styles.container}>
        <Text style={[styles.title, { color: colors.inkPrimary }]}>Practice History</Text>
        <Text style={[styles.sub, { color: colors.inkSecondary }]}>
          Completed JLPT Practice Scorecards and sectional pass/fail breakdowns will appear here once signed in.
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
