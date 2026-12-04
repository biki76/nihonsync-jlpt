"use client";

import { ChevronRight, CheckCircle2, Flag, LayoutGrid, Loader2 } from "lucide-react";

interface MobileExamBottomBarProps {
  answeredCount: number;
  totalCount: number;
  flaggedCount: number;
  isLastSection: boolean;
  isSubmitting: boolean;
  onOpenPalette: () => void;
  onSubmitSection: () => void;
}

export function MobileExamBottomBar({
  answeredCount,
  totalCount,
  flaggedCount,
  isLastSection,
  isSubmitting,
  onOpenPalette,
  onSubmitSection,
}: MobileExamBottomBarProps) {
  return (
    <nav
      aria-label="Exam mobile controls"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-[#E6E2DA] bg-white/95 px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur dark:border-[#2E2E32] dark:bg-[#18181B]/95 lg:hidden"
    >
      <div className="mx-auto flex max-w-3xl items-center justify-between gap-2.5">
        <button
          type="button"
          onClick={onOpenPalette}
          className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl border border-[#E6E2DA] bg-[#FAF9F7] px-3 text-xs font-bold text-[#18181B] transition active:opacity-80 dark:border-[#2E2E32] dark:bg-[#111113] dark:text-[#F4F4F5]"
        >
          <LayoutGrid className="h-4 w-4 shrink-0 text-[#E04F33]" aria-hidden="true" />
          <span>Palette</span>
          <span className="rounded-md bg-white px-1.5 py-0.5 text-[11px] font-extrabold tabular-nums text-[#52525B] dark:bg-[#18181B] dark:text-[#A1A1AA]">
            {answeredCount}/{totalCount}
          </span>
          {flaggedCount > 0 && (
            <span
              className="inline-flex items-center gap-0.5 rounded-md bg-[#FDF2EF] px-1.5 py-0.5 text-[11px] font-extrabold tabular-nums text-[#E04F33] dark:bg-[#E04F33]/15"
              aria-label={`${flaggedCount} flagged`}
            >
              <Flag className="h-3 w-3 fill-[#E04F33]" aria-hidden="true" />
              {flaggedCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={onSubmitSection}
          disabled={isSubmitting}
          className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#E04F33] px-4 text-xs font-bold text-white shadow-xs transition hover:bg-[#C83E24] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isSubmitting ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <>
              <span>{isLastSection ? "Finish Exam" : "Next Section"}</span>
              {isLastSection ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
            </>
          )}
        </button>
      </div>
    </nav>
  );
}
