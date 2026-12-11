import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import * as Haptics from 'expo-haptics';
import { ChevronDown, ChevronUp, Headphones, Pause, Play, RotateCcw } from 'lucide-react-native';
import { usePreferences } from '@/context/PreferencesContext';
import { RADII } from '@/theme/tokens';

// Single-track coordinator: starting one track pauses any other playing track.
let activePauseCallback: (() => void) | null = null;

interface ListeningAudioPlayerProps {
  audioUrl: string;
  mode: 'exam' | 'review';
  transcriptJa?: string | null;
}

const SPEEDS = [0.75, 1.0, 1.25] as const;

function formatSec(sec: number): string {
  const totalSec = Math.max(0, Math.floor(sec));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function ListeningAudioPlayer({
  audioUrl,
  mode,
  transcriptJa,
}: ListeningAudioPlayerProps) {
  const { colors } = usePreferences();
  const player = useAudioPlayer({ uri: audioUrl });
  const status = useAudioPlayerStatus(player);

  const [hasStartedCurrentPlay, setHasStartedCurrentPlay] = useState(false);
  const [playsUsed, setPlaysUsed] = useState(0);
  const [rate, setRate] = useState<number>(1.0);
  const [showTranscript, setShowTranscript] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const maxPlays = 2;
  const isPlaying = Boolean(status.playing);
  const positionSec = status.currentTime ?? 0;
  const durationSec = status.duration ?? 0;
  const isLocked = mode === 'exam' && playsUsed >= maxPlays && !hasStartedCurrentPlay;

  useEffect(() => {
    setHasStartedCurrentPlay(false);
    setPlaysUsed(0);
    setErrorMsg(null);
  }, [audioUrl]);

  useEffect(() => {
    if (status.didJustFinish) {
      setHasStartedCurrentPlay(false);
      player.seekTo(0);
    }
  }, [status.didJustFinish, player]);

  const pauseThisTrack = () => {
    try {
      player.pause();
    } catch {
      // ignore if already released
    }
  };

  const handleTogglePlay = async () => {
    if (isLocked) return;
    setErrorMsg(null);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});

    try {
      if (isPlaying) {
        player.pause();
        return;
      }

      if (activePauseCallback && activePauseCallback !== pauseThisTrack) {
        activePauseCallback();
      }
      activePauseCallback = pauseThisTrack;

      await setAudioModeAsync({
        playsInSilentMode: true,
        shouldPlayInBackground: false,
      });

      if (!hasStartedCurrentPlay) {
        if (mode === 'exam') {
          setPlaysUsed((prev) => prev + 1);
        }
        setHasStartedCurrentPlay(true);
      }

      player.play();
    } catch {
      setErrorMsg('Audio could not play. Check your connection and retry.');
    }
  };

  const handleCycleSpeed = () => {
    if (mode !== 'review') return;
    const idx = SPEEDS.indexOf(rate as (typeof SPEEDS)[number]);
    const nextRate = SPEEDS[(idx + 1) % SPEEDS.length] ?? 1.0;
    setRate(nextRate);
    try {
      player.setPlaybackRate(nextRate);
    } catch {
      // ignore unsupported rate
    }
  };

  const handleReplayReview = () => {
    if (mode !== 'review') return;
    player.seekTo(0);
    player.play();
  };

  const progressPct = durationSec > 0 ? Math.min(100, (positionSec / durationSec) * 100) : 0;

  return (
    <View style={[styles.card, { backgroundColor: colors.surfaceSubtle, borderColor: colors.border }]}>
      <View style={styles.topRow}>
        <View style={styles.titleRow}>
          <Headphones size={16} color={colors.pro} />
          <Text style={[styles.label, { color: colors.inkPrimary }]}>Listening Track</Text>
        </View>
        {mode === 'exam' ? (
          <View
            style={[
              styles.playCountPill,
              { backgroundColor: isLocked ? colors.dangerSoft : colors.proSoft },
            ]}
          >
            <Text
              style={[
                styles.playCountText,
                { color: isLocked ? colors.danger : colors.pro },
              ]}
            >
              {isLocked ? '2/2 Plays Used' : `Play ${Math.min(playsUsed, maxPlays)}/${maxPlays}`}
            </Text>
          </View>
        ) : (
          <View style={styles.reviewControls}>
            <Pressable
              onPress={handleCycleSpeed}
              accessibilityRole="button"
              style={[styles.speedBtn, { backgroundColor: colors.surface }]}
            >
              <Text style={[styles.speedText, { color: colors.brand }]}>{rate}×</Text>
            </Pressable>
            <Pressable
              onPress={handleReplayReview}
              accessibilityRole="button"
              accessibilityLabel="Restart audio"
              style={[styles.speedBtn, { backgroundColor: colors.surface }]}
            >
              <RotateCcw size={14} color={colors.inkPrimary} />
            </Pressable>
          </View>
        )}
      </View>

      <View style={styles.controlsRow}>
        <Pressable
          disabled={isLocked}
          onPress={handleTogglePlay}
          accessibilityRole="button"
          accessibilityLabel={isPlaying ? 'Pause audio' : 'Play audio'}
          style={[
            styles.playBtn,
            { backgroundColor: isLocked ? colors.border : colors.brand },
          ]}
        >
          {isPlaying ? (
            <Pause size={18} color="#FFFFFF" />
          ) : (
            <Play size={18} color="#FFFFFF" />
          )}
        </Pressable>

        <View style={styles.meterWrap}>
          <View style={[styles.trackBg, { backgroundColor: colors.surface }]}>
            <View
              style={[
                styles.trackFill,
                { width: `${progressPct}%`, backgroundColor: colors.brand },
              ]}
            />
          </View>
          <View style={styles.timeRow}>
            <Text style={[styles.timeText, { color: colors.inkMuted }]}>
              {formatSec(positionSec)}
            </Text>
            <Text style={[styles.timeText, { color: colors.inkMuted }]}>
              {durationSec > 0 ? formatSec(durationSec) : '--:--'}
            </Text>
          </View>
        </View>
      </View>

      {errorMsg ? (
        <Text style={[styles.errorText, { color: colors.danger }]}>{errorMsg}</Text>
      ) : null}

      {mode === 'review' && transcriptJa ? (
        <View style={[styles.transcriptWrap, { borderColor: colors.border }]}>
          <Pressable
            onPress={() => setShowTranscript((prev) => !prev)}
            accessibilityRole="button"
            style={styles.transcriptToggle}
          >
            <Text style={[styles.transcriptLabel, { color: colors.brand }]}>
              {showTranscript ? 'Hide Japanese Transcript' : 'Show Japanese Transcript'}
            </Text>
            {showTranscript ? (
              <ChevronUp size={16} color={colors.brand} />
            ) : (
              <ChevronDown size={16} color={colors.brand} />
            )}
          </Pressable>
          {showTranscript ? (
            <Text style={[styles.transcriptBody, { color: colors.inkPrimary }]}>
              {transcriptJa}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: 16, borderRadius: RADII.lg, borderWidth: 1, gap: 12 },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  label: { fontSize: 14, fontWeight: '800' },
  playCountPill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: RADII.pill },
  playCountText: { fontSize: 12, fontWeight: '800', fontVariant: ['tabular-nums'] },
  reviewControls: { flexDirection: 'row', gap: 8 },
  speedBtn: {
    minWidth: 44,
    minHeight: 36,
    paddingHorizontal: 10,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  speedText: { fontSize: 13, fontWeight: '800', fontVariant: ['tabular-nums'] },
  controlsRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  playBtn: {
    width: 48,
    height: 48,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  meterWrap: { flex: 1, gap: 6 },
  trackBg: { height: 8, borderRadius: RADII.pill, overflow: 'hidden' },
  trackFill: { height: '100%', borderRadius: RADII.pill },
  timeRow: { flexDirection: 'row', justifyContent: 'space-between' },
  timeText: { fontSize: 12, fontWeight: '600', fontVariant: ['tabular-nums'] },
  errorText: { fontSize: 13, fontWeight: '600' },
  transcriptWrap: { borderTopWidth: 1, paddingTop: 10, gap: 8 },
  transcriptToggle: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  transcriptLabel: { fontSize: 14, fontWeight: '700' },
  transcriptBody: { fontSize: 15, lineHeight: 24 },
});
