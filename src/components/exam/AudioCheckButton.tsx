"use client";

import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Square, Volume2, VolumeX } from "lucide-react";

/**
 * Builds a clean in-memory dual-tone chime WAV Blob so mobile browsers
 * test real HTML5 <audio> playback (silent switch, media volume, autoplay)
 * with zero network dependency and zero exam-audio leakage.
 */
function buildChimeWavUrl(): string {
  const sampleRate = 22050;
  const durationSec = 0.7;
  const numSamples = Math.floor(sampleRate * durationSec);
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, numSamples * 2, true);

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    let sample = 0;
    if (t < 0.32) {
      const env = Math.min(1, t * 40) * Math.exp(-t * 8);
      sample += Math.sin(2 * Math.PI * 523.25 * t) * 0.35 * env; // C5
    }
    if (t >= 0.2) {
      const t2 = t - 0.2;
      const env2 = Math.min(1, t2 * 40) * Math.exp(-t2 * 6);
      sample += Math.sin(2 * Math.PI * 659.25 * t2) * 0.35 * env2; // E5
    }
    const clamped = Math.max(-1, Math.min(1, sample));
    view.setInt16(44 + i * 2, Math.round(clamped * 32767), true);
  }

  const blob = new Blob([buffer], { type: "audio/wav" });
  return URL.createObjectURL(blob);
}

const SAMPLE_JA_LINE =
  "これから聴解試験の音声テストを始めます。はっきり聞こえますか。";

export function AudioCheckButton() {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const blobUrlRef = useRef<string | null>(null);
  const fallbackTimerRef = useRef<number | null>(null);

  const [status, setStatus] = useState<
    "idle" | "playing" | "tested_voice" | "tested_chime" | "error"
  >("idle");

  useEffect(() => {
    return () => {
      if (fallbackTimerRef.current) {
        window.clearTimeout(fallbackTimerRef.current);
      }
      if (audioRef.current) {
        audioRef.current.pause();
      }
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
      if (blobUrlRef.current) {
        URL.revokeObjectURL(blobUrlRef.current);
      }
    };
  }, []);

  function stopTest() {
    if (fallbackTimerRef.current) {
      window.clearTimeout(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setStatus("idle");
  }

  function speakJapaneseCheck() {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      setStatus("tested_chime");
      return;
    }

    try {
      const synth = window.speechSynthesis;
      synth.cancel();

      const voices = synth.getVoices();
      const jaVoice =
        voices.find((v) => v.lang.toLowerCase().startsWith("ja")) ?? null;

      if (!jaVoice && voices.length > 0) {
        setStatus("tested_chime");
        return;
      }

      const utterance = new SpeechSynthesisUtterance(SAMPLE_JA_LINE);
      utterance.lang = "ja-JP";
      utterance.rate = 0.95;
      if (jaVoice) utterance.voice = jaVoice;

      let settled = false;
      const finish = (nextStatus: "tested_voice" | "tested_chime") => {
        if (settled) return;
        settled = true;
        if (fallbackTimerRef.current) {
          window.clearTimeout(fallbackTimerRef.current);
          fallbackTimerRef.current = null;
        }
        setStatus(nextStatus);
      };

      utterance.onend = () => finish("tested_voice");
      utterance.onerror = () => finish("tested_chime");

      // Guard against Android WebViews that never fire speechSynthesis.onend
      fallbackTimerRef.current = window.setTimeout(
        () => finish("tested_voice"),
        5500
      );

      synth.speak(utterance);
    } catch {
      setStatus("tested_chime");
    }
  }

  async function runAudioCheck() {
    if (status === "playing") {
      stopTest();
      return;
    }

    setStatus("playing");

    try {
      if (!blobUrlRef.current) {
        blobUrlRef.current = buildChimeWavUrl();
      }
      if (!audioRef.current) {
        audioRef.current = new Audio(blobUrlRef.current);
      }

      const audio = audioRef.current;
      audio.currentTime = 0;
      audio.onended = () => {
        speakJapaneseCheck();
      };
      audio.onerror = () => {
        speakJapaneseCheck();
      };

      await audio.play();
    } catch {
      setStatus("error");
    }
  }

  const isPlaying = status === "playing";
  const isVerified = status === "tested_voice" || status === "tested_chime";

  return (
    <div className="rounded-xl border border-[#E6E2DA] bg-[#FAF9F7] p-4 dark:border-[#2E2E32] dark:bg-[#111113]">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-bold text-[#18181B] dark:text-[#F4F4F5]">
              Listening Audio &amp; Speaker Check
            </p>
            {isVerified && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400">
                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                Audio Ready
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-[#52525B] dark:text-[#A1A1AA]">
            Test your speaker or headphone volume before entering Section 3
            (聴解). Turn off Silent/Mute mode on mobile.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void runAudioCheck()}
          className={`inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl border px-4 py-2 text-xs font-bold shadow-xs transition ${
            isPlaying
              ? "border-[#E04F33] bg-[#FDF2EF] text-[#E04F33] dark:bg-[#241614]"
              : "border-[#E6E2DA] bg-white text-[#18181B] hover:border-[#E04F33] hover:text-[#E04F33] dark:border-[#2E2E32] dark:bg-[#18181B] dark:text-[#F4F4F5]"
          }`}
        >
          {isPlaying ? (
            <>
              <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
              <span>Stop Test</span>
            </>
          ) : (
            <>
              <Volume2 className="h-4 w-4 text-[#E04F33]" aria-hidden="true" />
              <span>{isVerified ? "Replay Audio Test" : "Test Voice & Audio"}</span>
            </>
          )}
        </button>
      </div>

      {isPlaying && (
        <div
          lang="ja"
          role="status"
          aria-live="polite"
          className="mt-3 rounded-lg border border-[#E6E2DA] bg-white px-3 py-2 text-xs dark:border-[#2E2E32] dark:bg-[#18181B]"
        >
          <p className="font-jp font-semibold text-[#18181B] dark:text-[#F4F4F5]">
            「{SAMPLE_JA_LINE}」
          </p>
          <p className="mt-0.5 text-[11px] text-[#52525B] dark:text-[#A1A1AA]">
            Playing chime &amp; Japanese voice sample — adjust volume now.
          </p>
        </div>
      )}

      {status === "error" && (
        <div
          role="alert"
          className="mt-3 flex items-center gap-2 rounded-lg border border-[#E04F33]/40 bg-[#FDF2EF] px-3 py-2 text-xs font-medium text-[#18181B] dark:bg-[#241614] dark:text-[#F4F4F5]"
        >
          <VolumeX className="h-4 w-4 shrink-0 text-[#E04F33]" aria-hidden="true" />
          <span>
            Browser blocked audio playback. Unmute your device and tap &ldquo;Test
            Voice &amp; Audio&rdquo; again.
          </span>
        </div>
      )}
    </div>
  );
}
