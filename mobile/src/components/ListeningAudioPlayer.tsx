import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Audio, type AVPlaybackStatus } from 'expo-av';
import * as Haptics from 'expo-haptics';
import { ChevronDown, ChevronUp, Headphones, Pause, Play, RotateCcw } from 'lucide-react-native';
import { usePreferences } from '@/context/PreferencesContext';
import { RADII } from '@/theme/tokens';

// Single-track coordinator: starting one track pauses any other playing track.
let activePauseCallback: (() => Promise<void>) | null = null;

interface ListeningAudioPlayerProps {
  audioUrl: string;
  mode: 'exam' | 'review';
  transcriptJa?: string | null;
}

const SPEEDS = [0.75, 1.0, 1.25] as const;

function formatMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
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
  const soundRef = useRef<Audio.Sound | null>(null);
  const [loading, setLoading] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [hasStartedCurrentPlay, setHasStartedCurrentPlay] = useState(false);
  const [playsUsed, setPlaysUsed] = useState(0);
  const [positionMs, setPositionMs] = useState(0);
  const [durationMs, setDurationMs] = useState(0);
  const [rate, setRate] = useState<number>(1.0);
  const [showTranscript, setShowTranscript] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const maxPlays = 2;
  const isLocked = mode === 'exam' && playsUsed >= maxPlays && !hasStartedCurrentPlay;

  useEffect(() => {
    setIsPlaying(false);
    setHasStartedCurrentPlay(false);
    setPlaysUsed(0);
    setPositionMs(0);
    setDurationMs(0);
    setErrorMsg(null);
    return () => {
      if (soundRef.current) {
        soundRef.current.unloadAsync().catch(() => {});
        soundRef.current = null;
      }
    };
  }, [audioUrl]);

  const onStatusUpdate = (status: AVPlaybackStatus) => {
    if (!status.isLoaded) return;
    setPositionMs(status.positionMillis);
    setDurationMs(status.durationMillis ?? 0);
    setIsPlaying(status.isPlaying);
    if (status.didJustFinish) {
      setIsPlaying(false);
      setHasStartedCurrentPlay(false);
      soundRef.current?.setPositionAsync(0).catch(() => {});
    }
  };

  const pauseThisTrack = async () => {
    if (soundRef.current) {
      await soundRef.current.pauseAsync().catch(() => {});
    }
    setIsPlaying(false);
  };

  const handleTogglePlay = async () => {
    if (loading || isLocked) return;
    setErrorMsg(null);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});

    try {
      if (isPlaying && soundRef.current) {
        await soundRef.current.pauseAsync();
        return;
      }

      if (activePauseCallback && activePauseCallback !== pauseThisTrack) {
        await activePauseCallback();
      }
      activePauseCallback = pauseThisTrack;

      if (!soundRef.current) {
        setLoading(true);
        await Audio.setAudioModeAsync({
          playsInSilentModeIOS: true,
          staysActiveInBackground: false,
        });
        const { sound } = await Audio.Sound.createAsync(
          { uri: audioUrl },
          { shouldPlay: false, rate, shouldCorrectPitch: true },
          onStatusUpdate
        );
        soundRef.current = sound;
        setLoading(false);
      }

      if (!hasStartedCurrentPlay) {
        if (mode === 'exam') {
          setPlaysUsed((prev) => prev + 1);
        }
        setHasStartedCurrentPlay(true);
      }

      await soundRef.current.playAsync();
    } catch {
      setLoading(false);
      setErrorMsg('Audio could not load. Check your connection and retry.');
    }
  };

  const handleCycleSpeed = async () => {
    if (mode !== 'review') return;
    const idx = SPEEDS.indexOf(rate as (typeof SPEEDS)[number]);
    const nextRate = SPEEDS[(idx + 1) % SPEEDS.length] ?? 1.0;
    setRate(nextRate);
    if (soundRef.current) {
      await soundRef.current.setRateAsync(nextRate, true).catch(() => {});
    }
  };

  const handleReplayReview = async () => {
    if (mode !== 'review' || !soundRef.current) return;
    await soundRef.current.setPositionAsync(0).catch(() => {});
    await soundRef.current.playAsync().catch(() => {});
  };

  const progressPct = durationMs > 0 ? Math.min(100, (positionMs / durationMs) * 100) : 0;

  return (
    <View style={[styles.card, { backgroundColor: colors.surfaceSubtle, borderColor: colors.border }]}>
      <View style={styles.topRow}>
        <View style={styles.titleRow}>
          <Headphones size={16} color={colors.pro} />
          <Text style={[styles.label, { color: colors.inkPrimary }]}>
            Listening Track
          </Text>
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
          disabled={loading || isLocked}
          onPress={handleTogglePlay}
          accessibilityRole="button"
          accessibilityLabel={isPlaying ? 'Pause audio' : 'Play audio'}
          style={[
            styles.playBtn,
            {
              backgroundColor: isLocked ? colors.border : colors.brand,
            },
          ]}
        >
          {loading ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : isPlaying ? (
            <Pause size={18} color="#FFFFFF" />
          ) : (
            <Play size={18} color="#FFFFFF" />
          )}
        </Pressable>

        <View style={styles.meterWrap}>
          {/* Non-scrubbable meter in exam mode */}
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
              {formatMs(positionMs)}
            </Text>
            <Text style={[styles.timeText, { color: colors.inkMuted }]}>
              {durationMs > 0 ? formatMs(durationMs) : '--:--'}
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
