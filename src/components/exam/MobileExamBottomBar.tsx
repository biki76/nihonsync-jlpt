"use client";

import { ArrowRight, CheckCircle2, Flag, LayoutGrid } from "lucide-react";

interface MobileExamBottomBarProps {
  answeredCount: number;
  totalCount: number;
  flaggedCount?: number;
  isLastSection: boolean;
  isSubmitting: boolean;
  onOpenPalette: () => void;
  onSubmitSection: () => void;
  paletteLabel?: string;
  submitLabel?: string;
}

export function MobileExamBottomBar({
  answeredCount,
  totalCount,
  flaggedCount = 0,
  isLastSection,
  isSubmitting,
  onOpenPalette,
  onSubmitSection,
  paletteLabel = "Palette",
  submitLabel,
}: MobileExamBottomBarProps) {
  const resolvedSubmitLabel =
    submitLabel ?? (isLastSection ? "Finish Exam" : "Next Section");

  return (
    <nav
      aria-label="Exam mobile controls"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--border-hairline)] bg-[var(--bg-card)]/95 px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur-sm lg:hidden"
    >
      <div className="mx-auto flex max-w-3xl items-center justify-between gap-2.5">
        <button
          type="button"
          onClick={onOpenPalette}
          className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3.5 text-sm font-semibold text-[var(--text-ink)] transition-colors active:opacity-80"
        >
          <LayoutGrid className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{paletteLabel}</span>
          <span className="rounded-md bg-[var(--bg-card)] px-1.5 py-0.5 text-xs font-bold tabular-nums text-[var(--text-muted)]">
            {answeredCount}/{totalCount}
          </span>
          {flaggedCount > 0 && (
            <span
              className="inline-flex items-center gap-0.5 rounded-md bg-[#FFFBEB] px-1.5 py-0.5 text-xs font-bold tabular-nums text-[#B45309] dark:bg-[#78350F]/40 dark:text-[#FBBF24]"
              aria-label={`${flaggedCount} flagged`}
            >
              <Flag className="h-3 w-3" aria-hidden="true" />
              {flaggedCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={onSubmitSection}
          disabled={isSubmitting}
          className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#E04F33] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#C83E24] disabled:cursor-not-allowed disabled:opacity-60"
        >
          <span>{isSubmitting ? "Submitting…" : resolvedSubmitLabel}</span>
          {isLastSection ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
          )}
        </button>
      </div>
    </nav>
  );
}
