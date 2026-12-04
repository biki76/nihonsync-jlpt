"use client";

import { Check, CloudOff, Loader2 } from "lucide-react";

export type SyncState = "idle" | "saving" | "saved" | "error";

interface SyncStatusPillProps {
  state: SyncState;
  pendingCount: number;
  onRetry?: () => void;
}

export function SyncStatusPill({
  state,
  pendingCount,
  onRetry,
}: SyncStatusPillProps) {
  if (state === "error" || pendingCount > 0) {
    return (
      <button
        type="button"
        onClick={onRetry}
        role="status"
        aria-live="polite"
        title="Answers are saved on this device and will sync automatically when back online. Tap to retry."
        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#D97706]/50 bg-[#FFFBEB] px-2.5 py-1 text-xs font-bold text-[#B45309] transition hover:bg-[#FEF3C7] dark:border-[#F59E0B]/40 dark:bg-[#78350F]/30 dark:text-[#FBBF24]"
      >
        <CloudOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span className="hidden sm:inline">
          Saved locally ({pendingCount || 1}) · Retry
        </span>
        <span className="tabular-nums sm:hidden">{pendingCount || 1}</span>
      </button>
    );
  }

  if (state === "saving") {
    return (
      <span
        role="status"
        aria-live="polite"
        className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border border-[#E6E2DA] bg-[#F3F1ED] px-2.5 py-1 text-xs font-semibold text-[#52525B] dark:border-[#2E2E32] dark:bg-[#27272A] dark:text-[#A1A1AA]"
      >
        <Loader2
          className="h-3.5 w-3.5 shrink-0 text-[#E04F33] motion-safe:animate-spin"
          aria-hidden="true"
        />
        <span className="hidden sm:inline">Saving…</span>
      </span>
    );
  }

  return (
    <span
      role="status"
      aria-live="polite"
      aria-label="All answers saved"
      className="inline-flex min-h-[34px] items-center gap-1 rounded-xl border border-[#E6E2DA] bg-[#FAF9F7] px-2.5 py-1 text-xs font-semibold text-[#52525B] dark:border-[#2E2E32] dark:bg-[#111113] dark:text-[#A1A1AA]"
    >
      <Check
        className="h-3.5 w-3.5 shrink-0 text-[#E04F33]"
        aria-hidden="true"
      />
      <span className="hidden sm:inline">Saved</span>
    </span>
  );
}
