import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useColorScheme, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle } from 'react-native-svg';
import { Crown, Play, Sparkles } from 'lucide-react-native';
import { PALETTES, RADII, SPACING } from '@/theme/tokens';
import type { JlptLevel } from '@/types/jlpt';

const LEVELS: JlptLevel[] = ['N5', 'N4', 'N3', 'N2', 'N1'];

export default function ExamsDashboardScreen() {
  const mode = useColorScheme() === 'dark' ? 'dark' : 'light';
  const colors = PALETTES[mode];
  const [selectedLevel, setSelectedLevel] = useState<JlptLevel>('N5');

  const readinessPct = 68;
  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference * (1 - readinessPct / 100);

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.canvas }]}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.headerRow}>
          <View>
            <Text style={[styles.greeting, { color: colors.inkMuted }]}>NihonSync JLPT</Text>
            <Text style={[styles.title, { color: colors.inkPrimary }]}>Exam Studio</Text>
          </View>
          <View style={[styles.proPill, { backgroundColor: colors.proSoft }]}>
            <Crown size={15} color={colors.pro} />
            <Text style={[styles.proPillText, { color: colors.pro }]}>Go Pro</Text>
          </View>
        </View>

        <View style={[styles.heroCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.heroLeft}>
            <Text style={[styles.heroEyebrow, { color: colors.brand }]}>
              {selectedLevel} PRACTICE READINESS
            </Text>
            <Text style={[styles.heroStat, { color: colors.inkPrimary }]}>
              {readinessPct}%
            </Text>
            <Text style={[styles.heroSub, { color: colors.inkSecondary }]}>
              Simulated Practice Estimate · 20 Sets
            </Text>
          </View>
          <Svg width={84} height={84} viewBox="0 0 84 84">
            <Circle
              cx={42}
              cy={42}
              r={radius}
              stroke={colors.surfaceSubtle}
              strokeWidth={8}
              fill="none"
            />
            <Circle
              cx={42}
              cy={42}
              r={radius}
              stroke={colors.successFill}
              strokeWidth={8}
              strokeLinecap="round"
              strokeDasharray={`${circumference}`}
              strokeDashoffset={strokeDashoffset}
              rotation={-90}
              origin="42, 42"
              fill="none"
            />
          </Svg>
        </View>

        <View style={[styles.levelBar, { backgroundColor: colors.surfaceSubtle }]}>
          {LEVELS.map((lvl) => {
            const active = lvl === selectedLevel;
            return (
              <Pressable
                key={lvl}
                onPress={() => setSelectedLevel(lvl)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={[
                  styles.levelChip,
                  active && { backgroundColor: colors.brand },
                ]}
              >
                <Text
                  style={[
                    styles.levelText,
                    { color: active ? '#FFFFFF' : colors.inkSecondary },
                  ]}
                >
                  {lvl}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View style={[styles.unlockBanner, { backgroundColor: colors.rewardSoft, borderColor: colors.border }]}>
          <Sparkles size={18} color={colors.reward} />
          <View style={styles.unlockCopy}>
            <Text style={[styles.unlockTitle, { color: colors.reward }]}>
              Unlock any Pro set for 24 hours
            </Text>
            <Text style={[styles.unlockSub, { color: colors.inkSecondary }]}>
              Watch 3 short rewarded ads to open a premium mock exam — zero ads inside the test room.
            </Text>
          </View>
        </View>

        <View style={[styles.examCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.examTop}>
            <View style={[styles.badge, { backgroundColor: colors.successSoft }]}>
              <Text style={[styles.badgeText, { color: colors.success }]}>FREE SET 01</Text>
            </View>
            <Text style={[styles.metaText, { color: colors.inkMuted }]}>90 min · Pass 80/180</Text>
          </View>
          <Text style={[styles.examTitle, { color: colors.inkPrimary }]}>
            JLPT {selectedLevel} Mock Exam 01
          </Text>
          <Pressable
            accessibilityRole="button"
            style={[styles.primaryBtn, { backgroundColor: colors.brand }]}
          >
            <Play size={16} color="#FFFFFF" />
            <Text style={styles.primaryBtnText}>Open Exam Briefing</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  content: { padding: SPACING.lg, paddingBottom: 120, gap: SPACING.md },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  greeting: { fontSize: 13, fontWeight: '600' },
  title: { fontSize: 26, fontWeight: '800', letterSpacing: -0.4 },
  proPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    minHeight: 40,
    borderRadius: RADII.pill,
  },
  proPillText: { fontSize: 13, fontWeight: '700' },
  heroCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: SPACING.lg,
    borderRadius: RADII.lg,
    borderWidth: 1,
  },
  heroLeft: { flex: 1, gap: 4 },
  heroEyebrow: { fontSize: 11, fontWeight: '800', letterSpacing: 0.7 },
  heroStat: { fontSize: 34, fontWeight: '800', fontVariant: ['tabular-nums'] },
  heroSub: { fontSize: 13 },
  levelBar: {
    flexDirection: 'row',
    padding: 4,
    borderRadius: RADII.pill,
    gap: 4,
  },
  levelChip: {
    flex: 1,
    minHeight: 44,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  levelText: { fontSize: 14, fontWeight: '700' },
  unlockBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    padding: SPACING.md,
    borderRadius: RADII.md,
    borderWidth: 1,
  },
  unlockCopy: { flex: 1, gap: 2 },
  unlockTitle: { fontSize: 14, fontWeight: '700' },
  unlockSub: { fontSize: 13, lineHeight: 18 },
  examCard: {
    padding: SPACING.lg,
    borderRadius: RADII.lg,
    borderWidth: 1,
    gap: 12,
  },
  examTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: RADII.pill },
  badgeText: { fontSize: 11, fontWeight: '800' },
  metaText: { fontSize: 12, fontWeight: '600', fontVariant: ['tabular-nums'] },
  examTitle: { fontSize: 18, fontWeight: '700' },
  primaryBtn: {
    minHeight: 48,
    borderRadius: RADII.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryBtnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
});
