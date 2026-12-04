"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Lock,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
} from "lucide-react";
import { createClient } from "@/utils/supabase/client";

const AUDIO_PLAY_EVENT = "nihonsync:audio-play";

export interface ListeningAudioPlayerProps {
  audioUrl?: string | null;
  src?: string | null;
  imageUrl?: string | null;
  mode?: "exam" | "review";
  maxPlays?: number;
  transcriptJa?: string | null;
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "00:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function resolveMediaUrl(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  const clean = trimmed.replace(/^\/+/, "").replace(/^jlpt-media\//, "");
  try {
    const supabase = createClient();
    return (
      supabase.storage.from("jlpt-media").getPublicUrl(clean).data?.publicUrl ||
      null
    );
  } catch {
    return null;
  }
}

export function ListeningAudioPlayer({
  audioUrl,
  src,
  imageUrl,
  mode = "exam",
  maxPlays = 2,
}: ListeningAudioPlayerProps) {
  const playerId = useId();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const maxTimeRef = useRef<number>(0);

  const [isPlaying, setIsPlaying] = useState(false);
  const [playCount, setPlayCount] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [rate, setRate] = useState(1);
  const [hasError, setHasError] = useState(false);
  const [retryKey, setRetryKey] = useState(0);

  const resolvedAudio = useMemo(
    () => resolveMediaUrl(audioUrl ?? src),
    [audioUrl, src]
  );
  const resolvedImage = useMemo(() => resolveMediaUrl(imageUrl), [imageUrl]);
  const isExam = mode === "exam";
  const isPausedMid =
    !isPlaying &&
    currentTime > 0.25 &&
    (duration <= 0 || currentTime < duration - 0.25);
  const exhausted = isExam && !isPlaying && !isPausedMid && playCount >= maxPlays;

  useEffect(() => {
    setIsPlaying(false);
    setPlayCount(0);
    setCurrentTime(0);
    setDuration(0);
    setHasError(false);
    maxTimeRef.current = 0;
  }, [resolvedAudio]);

  useEffect(() => {
    const onOtherPlay = (e: Event) => {
      const id = (e as CustomEvent<{ playerId: string }>).detail?.playerId;
      if (id !== playerId && audioRef.current && !audioRef.current.paused) {
        audioRef.current.pause();
        setIsPlaying(false);
      }
    };
    window.addEventListener(AUDIO_PLAY_EVENT, onOtherPlay);
    return () => window.removeEventListener(AUDIO_PLAY_EVENT, onOtherPlay);
  }, [playerId]);

  const togglePlay = async () => {
    const audio = audioRef.current;
    if (!audio || !resolvedAudio || hasError) return;
    if (!audio.paused) {
      audio.pause();
      setIsPlaying(false);
      return;
    }
    const fresh = audio.ended || audio.currentTime < 0.25 || playCount === 0;
    if (isExam && fresh && playCount >= maxPlays) return;
    window.dispatchEvent(
      new CustomEvent(AUDIO_PLAY_EVENT, { detail: { playerId } })
    );
    if (audio.ended) {
      audio.currentTime = 0;
      maxTimeRef.current = 0;
    }
    audio.playbackRate = isExam ? 1 : rate;
    try {
      setHasError(false);
      await audio.play();
      setIsPlaying(true);
      if (fresh) setPlayCount((p) => p + 1);
    } catch {
      setIsPlaying(false);
      setHasError(true);
    }
  };

  const pct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const clampedPlays = Math.min(playCount, maxPlays);

  return (
    <div translate="no" className="relative z-0 my-4 space-y-3">
      {/* Full-Width Distraction-Free Listening Visual Sheet (問題用紙) — Zero Zoom Controls */}
      {resolvedImage && (
        <div className="overflow-hidden rounded-xl border border-[#E6E2DA] bg-white shadow-xs dark:border-[#2E2E32]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={resolvedImage}
            alt="JLPT Listening Visual Sheet"
            className="block h-auto w-full object-contain"
          />
        </div>
      )}

      {/* Audio Control Deck */}
      <div className="rounded-xl border border-[#E6E2DA] bg-[#FAF9F7] p-3.5 dark:border-[#2E2E32] dark:bg-[#111113]">
        {resolvedAudio && (
          <audio
            key={`${resolvedAudio}-${retryKey}`}
            ref={audioRef}
            src={resolvedAudio}
            preload="metadata"
            onLoadedMetadata={(e) => {
              setDuration(e.currentTarget.duration || 0);
              setHasError(false);
            }}
            onTimeUpdate={() => {
              if (!audioRef.current) return;
              setCurrentTime(audioRef.current.currentTime);
              if (!audioRef.current.seeking) {
                maxTimeRef.current = audioRef.current.currentTime;
              }
            }}
            onSeeking={() => {
              if (
                audioRef.current &&
                isExam &&
                Math.abs(audioRef.current.currentTime - maxTimeRef.current) >
                  0.35
              ) {
                audioRef.current.currentTime = maxTimeRef.current;
              }
            }}
            onEnded={() => {
              setIsPlaying(false);
              setCurrentTime(0);
              maxTimeRef.current = 0;
            }}
            onError={() => {
              setIsPlaying(false);
              setHasError(true);
            }}
          />
        )}

        {hasError ? (
          <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[#E04F33]/35 bg-[#FDF2EF] p-3 text-xs dark:border-[#E04F33]/40 dark:bg-[#241614]">
            <span className="flex items-center gap-1.5 font-semibold text-[#18181B] dark:text-[#F4F4F5]">
              <AlertCircle
                className="h-4 w-4 shrink-0 text-[#E04F33]"
                aria-hidden="true"
              />
              {isExam
                ? "Couldn't load this audio clip. Check your connection and tap Retry (doesn't count as a play)."
                : "Audio track could not be loaded — you can still read the full Japanese transcript below."}
            </span>
            <button
              type="button"
              onClick={() => {
                setHasError(false);
                setRetryKey((k) => k + 1);
              }}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#E04F33]/30 bg-white px-3 py-1.5 font-bold text-[#E04F33] transition hover:bg-[#FDF2EF] dark:bg-[#18181B]"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Retry Audio
            </button>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <button
                type="button"
                disabled={!resolvedAudio || exhausted}
                onClick={togglePlay}
                className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold text-white transition disabled:cursor-not-allowed ${
                  exhausted || !resolvedAudio
                    ? "bg-[#52525B]/60 dark:bg-[#3F3F46]"
                    : isPlaying
                    ? "bg-[#B45309] hover:bg-[#92400E]"
                    : "bg-[#E04F33] hover:bg-[#C83E24]"
                }`}
              >
                {isPlaying ? (
                  <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
                ) : (
                  <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                )}
                <span suppressHydrationWarning>
                  {isPlaying
                    ? "Pause Audio"
                    : exhausted
                    ? `${maxPlays}/${maxPlays} Plays Complete`
                    : isPausedMid
                    ? "Resume Audio"
                    : playCount > 0
                    ? "Play Again"
                    : "Play Audio"}
                </span>
              </button>

              {isExam ? (
                <div
                  title="Official JLPT listening mode: scrubbing and speed changes are disabled during timed exams."
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#E6E2DA] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#52525B] dark:border-[#2E2E32] dark:bg-[#18181B] dark:text-[#A1A1AA]"
                >
                  <Lock className="h-3.5 w-3.5 shrink-0 text-[#E04F33]" aria-hidden="true" />
                  <span className="tabular-nums" suppressHydrationWarning>
                    {clampedPlays === 0
                      ? `Exam Audio • ${maxPlays} plays available`
                      : `Exam Audio • Play ${clampedPlays} of ${maxPlays}`}
                  </span>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      if (audioRef.current) {
                        audioRef.current.currentTime = 0;
                        setCurrentTime(0);
                      }
                    }}
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#E6E2DA] bg-white px-2.5 py-1 text-xs font-semibold text-[#18181B] transition hover:border-[#E04F33] dark:border-[#2E2E32] dark:bg-[#18181B] dark:text-[#F4F4F5]"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    Restart
                  </button>
                  {[0.75, 1, 1.25].map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => {
                        setRate(r);
                        if (audioRef.current) audioRef.current.playbackRate = r;
                      }}
                      className={`min-h-[36px] rounded-lg px-2.5 py-1 text-xs font-bold tabular-nums transition ${
                        rate === r
                          ? "bg-[#E04F33] text-white"
                          : "border border-[#E6E2DA] bg-white text-[#52525B] hover:border-[#E04F33] dark:border-[#2E2E32] dark:bg-[#18181B] dark:text-[#A1A1AA]"
                      }`}
                    >
                      {r}x
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Playback Meter (Non-Scrubbable in Exam Mode / Interactive Range in Review Mode) */}
            <div className="mt-3 flex items-center gap-2.5">
              <span className="w-10 text-[11px] font-semibold tabular-nums text-[#52525B] dark:text-[#A1A1AA]">
                {formatTime(currentTime)}
              </span>

              {isExam ? (
                <div
                  role="progressbar"
                  aria-label="Exam audio playback progress (scrubbing locked)"
                  aria-valuenow={Math.round(pct)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  className="h-2 flex-1 overflow-hidden rounded-full bg-[#E6E2DA] dark:bg-[#27272A]"
                >
                  <div
                    className="h-full rounded-full bg-[#18181B] transition-[width] duration-150 dark:bg-[#F4F4F5]"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              ) : (
                <input
                  type="range"
                  min={0}
                  max={duration || 100}
                  step={0.1}
                  value={Math.min(currentTime, duration || 100)}
                  aria-label="Seek review audio"
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    setCurrentTime(next);
                    if (audioRef.current) {
                      audioRef.current.currentTime = next;
                    }
                  }}
                  className="h-2 flex-1 cursor-pointer accent-[#E04F33]"
                />
              )}

              <span className="w-10 text-right text-[11px] font-semibold tabular-nums text-[#52525B] dark:text-[#A1A1AA]">
                {formatTime(duration)}
              </span>
            </div>

            {/* Calm Contextual Exam Hint */}
            {isExam && (
              <p className="mt-2 text-[11px] font-medium text-[#52525B] dark:text-[#A1A1AA]">
                {isPausedMid
                  ? "Paused — resuming won't use your second play."
                  : exhausted
                  ? "Select your best answer below to continue."
                  : "Real JLPT mode: scrubbing & speed controls unlock in Review after submission."}
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
