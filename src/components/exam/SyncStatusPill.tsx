"use client";

import { Check, CloudOff, RefreshCw } from "lucide-react";

export type SyncState = "saved" | "saving" | "offline";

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
  if (state === "offline" || pendingCount > 0) {
    return (
      <button
        type="button"
        onClick={onRetry}
        role="status"
        aria-live="polite"
        title="Answers are stored on this device and will sync when back online. Tap to retry now."
        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-[#D97706]/50 bg-[#FFFBEB] px-2.5 py-1 text-xs font-semibold text-[#B45309] transition-colors hover:bg-[#FEF3C7] dark:border-[#F59E0B]/40 dark:bg-[#78350F]/30 dark:text-[#FBBF24]"
      >
        <CloudOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span className="hidden sm:inline">
          Saved locally ({pendingCount || 1}) · Retry
        </span>
        <span className="tabular-nums sm:hidden">
          {pendingCount || 1} pending
        </span>
      </button>
    );
  }

  if (state === "saving") {
    return (
      <span
        role="status"
        aria-live="polite"
        className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--text-muted)]"
      >
        <RefreshCw
          className="h-3.5 w-3.5 shrink-0 motion-safe:animate-spin"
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
      className="inline-flex items-center gap-1 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--text-muted)]"
    >
      <Check className="h-3.5 w-3.5 shrink-0 text-[#15803D] dark:text-[#22C55E]" aria-hidden="true" />
      <span className="hidden sm:inline">Saved</span>
    </span>
  );
}
