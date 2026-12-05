"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Clock, Eye, EyeOff } from "lucide-react";

interface SectionTimerProps {
  sectionStartedAt: string;
  timeLimitMinutes: number;
  serverNowIso: string;
  onExpire: () => void;
}

function formatSeconds(totalSec: number): string {
  const clamped = Math.max(0, totalSec);
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function SectionTimer({
  sectionStartedAt,
  timeLimitMinutes,
  serverNowIso,
  onExpire,
}: SectionTimerProps) {
  const expiredRef = useRef(false);
  const autoRevealed5mRef = useRef(false);
  const autoRevealed1mRef = useRef(false);
  const announcedRef = useRef<Set<number>>(new Set());

  // Authoritative offset between server clock and client clock at hydration
  const clockOffsetRef = useRef<number>(
    Date.parse(serverNowIso) - Date.now()
  );

  const deadlineMs =
    Date.parse(sectionStartedAt) + timeLimitMinutes * 60 * 1000;

  const computeRemaining = useCallback(() => {
    const estimatedServerNow = Date.now() + clockOffsetRef.current;
    return Math.max(0, Math.ceil((deadlineMs - estimatedServerNow) / 1000));
  }, [deadlineMs]);

  const [remainingSec, setRemainingSec] = useState<number>(computeRemaining);
  const [isHidden, setIsHidden] = useState<boolean>(false);
  const [briefPulse, setBriefPulse] = useState<boolean>(false);
  const [politeAnnouncement, setPoliteAnnouncement] = useState<string>("");
  const [assertiveAnnouncement, setAssertiveAnnouncement] =
    useState<string>("");

  useEffect(() => {
    expiredRef.current = false;
    autoRevealed5mRef.current = false;
    autoRevealed1mRef.current = false;
    announcedRef.current = new Set();
    clockOffsetRef.current = Date.parse(serverNowIso) - Date.now();
    setRemainingSec(computeRemaining());
    setIsHidden(false);
    setBriefPulse(false);
    setPoliteAnnouncement("");
    setAssertiveAnnouncement("");
  }, [sectionStartedAt, timeLimitMinutes, serverNowIso, computeRemaining]);

  useEffect(() => {
    let pulseTimer: number | null = null;

    const triggerBriefPulse = () => {
      setBriefPulse(true);
      if (pulseTimer) window.clearTimeout(pulseTimer);
      pulseTimer = window.setTimeout(() => setBriefPulse(false), 2400);
    };

    const interval = window.setInterval(() => {
      const next = computeRemaining();
      setRemainingSec(next);

      // Auto-reveal hidden clock at 05:00 and 01:00 safety checkpoints
      if (next <= 300 && next > 60 && !autoRevealed5mRef.current) {
        autoRevealed5mRef.current = true;
        setIsHidden(false);
      }
      if (next <= 60 && !autoRevealed1mRef.current) {
        autoRevealed1mRef.current = true;
        setIsHidden(false);
        triggerBriefPulse();
      }
      if (next === 30 && !announcedRef.current.has(30)) {
        announcedRef.current.add(30);
        triggerBriefPulse();
      }

      // Non-spammy WCAG milestone announcements
      if (next <= 600 && next > 590 && !announcedRef.current.has(600)) {
        announcedRef.current.add(600);
        setPoliteAnnouncement("10 minutes remaining in this section.");
      } else if (next <= 300 && next > 290 && !announcedRef.current.has(300)) {
        announcedRef.current.add(300);
        setPoliteAnnouncement(
          "5 minutes remaining in this section. Check the Palette for unanswered questions."
        );
      } else if (next <= 60 && next > 50 && !announcedRef.current.has(60)) {
        announcedRef.current.add(60);
        setAssertiveAnnouncement(
          "1 minute remaining. Your answers will auto-submit at 00:00."
        );
      }

      if (next <= 0 && !expiredRef.current) {
        expiredRef.current = true;
        setAssertiveAnnouncement(
          "Time expired. Submitting your section answers now."
        );
        window.clearInterval(interval);
        onExpire();
      }
    }, 500);

    return () => {
      window.clearInterval(interval);
      if (pulseTimer) window.clearTimeout(pulseTimer);
    };
  }, [computeRemaining, onExpire]);

  const isCritical = remainingSec < 60;
  const isWarning = remainingSec >= 60 && remainingSec < 300;
  const canHide = !isCritical;
  const effectiveHidden = isHidden && canHide;

  let badgeStyle =
    "border-[#E6E2DA] bg-[#FAF9F7] text-[#18181B] hover:border-[#18181B]/40 dark:border-[#2E2E32] dark:bg-[#111113] dark:text-[#F4F4F5]";
  if (isCritical) {
    badgeStyle =
      "border-[#E04F33] bg-[#FDF2EF] text-[#B91C1C] dark:border-[#E04F33] dark:bg-[#241614] dark:text-[#F87171]";
  } else if (isWarning) {
    badgeStyle =
      "border-[#D97706]/50 bg-[#FFFBEB] text-[#B45309] dark:border-[#F59E0B]/40 dark:bg-[#78350F]/30 dark:text-[#FBBF24]";
  }

  return (
    <div className="inline-flex items-center">
      {/* Visually hidden WCAG milestone regions (never announces every second) */}
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {politeAnnouncement}
      </span>
      <span className="sr-only" role="alert" aria-live="assertive" aria-atomic="true">
        {assertiveAnnouncement}
      </span>

      <button
        type="button"
        onClick={() => {
          if (canHide) setIsHidden((v) => !v);
        }}
        aria-pressed={effectiveHidden}
        aria-label={
          effectiveHidden
            ? "Countdown timer hidden. Activate to show remaining time."
            : canHide
            ? `Remaining section time ${formatSeconds(remainingSec)}. Activate to hide countdown while timer keeps running.`
            : `Remaining section time ${formatSeconds(remainingSec)}. Less than 1 minute remaining.`
        }
        title={
          effectiveHidden
            ? "Timer hidden (running on server) — tap to show"
            : canHide
            ? "Tap to hide clock for focus (auto-shows at 5:00 and 1:00)"
            : "Final minute — auto-submits at 00:00"
        }
        className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-bold tabular-nums transition sm:px-3 sm:text-sm ${badgeStyle} ${
          briefPulse
            ? "ring-2 ring-[#E04F33]/50 ring-offset-1 motion-safe:animate-pulse dark:ring-offset-[#18181B]"
            : ""
        } ${canHide ? "cursor-pointer" : "cursor-default"}`}
      >
        {effectiveHidden ? (
          <>
            <EyeOff className="h-3.5 w-3.5 shrink-0 opacity-75" aria-hidden="true" />
            <span className="text-[11px] font-semibold sm:text-xs">
              <span className="sm:hidden">Hidden</span>
              <span className="hidden sm:inline">Timer hidden</span>
            </span>
          </>
        ) : (
          <>
            <Clock className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" aria-hidden="true" />
            <span>{formatSeconds(remainingSec)}</span>
            {canHide && (
              <Eye
                className="ml-0.5 hidden h-3 w-3 shrink-0 opacity-45 sm:inline"
                aria-hidden="true"
              />
            )}
          </>
        )}
      </button>
    </div>
  );
}
