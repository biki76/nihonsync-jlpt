#!/usr/bin/env python3
"""
Surgically wires P0 Quick Wins into ExamWorkspace.tsx and MockTestCatalog.tsx
while preserving all original Warm Porcelain Washi / Pure Sumi / Hanko Vermilion colors.
"""

from pathlib import Path

ROOT = Path(".")


def replace_exact(text: str, old: str, new: str, label: str) -> str:
    if new in text:
        print(f"  [OK] {label} already applied")
        return text
    if old not in text:
        raise RuntimeError(f"Anchor not found for: {label}")
    print(f"  [PATCHED] {label}")
    return text.replace(old, new, 1)


def patch_mock_test_catalog() -> None:
    p = ROOT / "src/components/catalog/MockTestCatalog.tsx"
    print(f"Patching {p}...")
    text = p.read_text(encoding="utf-8")

    # 1. Restore mb-3 + crisp 5-col mobile N5-N1 labels (JLPT N5 on sm+, N5 on mobile)
    text = replace_exact(
        text,
        '''      {/* JLPT Level Pills (N5–N1) */}
      <div className="grid grid-cols-5 gap-1.5 sm:inline-flex sm:flex-wrap sm:gap-2">
        {LEVELS.map((lvl) => {
          const active = selectedLevel === lvl;
          return (
            <button
              key={lvl}
              type="button"
              onClick={() => {
                setSelectedLevel(lvl);
                setSampleChoice(null);
              }}
              className={`min-h-[44px] rounded-xl px-4 py-2.5 text-xs font-extrabold transition ${
                active
                  ? "bg-[#E04F33] text-white shadow-xs"
                  : "border border-[#E5E2DC] bg-white text-[#0F172A] hover:border-[#E04F33] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#F4F4F5]"
              }`}
            >
              JLPT {lvl}
            </button>
          );
        })}
      </div>''',
        '''      {/* JLPT Level Pills (N5–N1) */}
      <div className="mb-3 grid grid-cols-5 gap-1.5 sm:inline-flex sm:flex-wrap sm:gap-2">
        {LEVELS.map((lvl) => {
          const active = selectedLevel === lvl;
          return (
            <button
              key={lvl}
              type="button"
              onClick={() => {
                setSelectedLevel(lvl);
                setSampleChoice(null);
              }}
              className={`min-h-[44px] rounded-xl px-1.5 py-2.5 text-center text-xs font-extrabold transition sm:px-4 ${
                active
                  ? "bg-[#E04F33] text-white shadow-xs"
                  : "border border-[#E5E2DC] bg-white text-[#0F172A] hover:border-[#E04F33] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#F4F4F5]"
              }`}
            >
              <span className="hidden sm:inline">JLPT </span>
              {lvl}
            </button>
          );
        })}
      </div>''',
        "5-col mobile N5-N1 bar spacing & compact mobile labels",
    )

    # 2. Single-row horizontal scrollable filter rail on mobile, flex-wrap on sm+
    text = replace_exact(
        text,
        '''      {/* Category Filter Pills (Flexible wrapping for non-English labels) */}
      <div className="mb-6 flex flex-wrap gap-2">''',
        '''      {/* Category Filter Pills (Single-row mobile rail; flexible wrap on sm+) */}
      <div className="mb-6 flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar sm:flex-wrap">''',
        "Category filter horizontal mobile rail",
    )

    text = replace_exact(
        text,
        'className={`min-h-[44px] rounded-xl px-3.5 py-2.5 text-xs font-bold leading-snug transition ${',
        'className={`min-h-[44px] shrink-0 whitespace-nowrap rounded-xl px-3.5 py-2.5 text-xs font-bold leading-snug transition sm:whitespace-normal ${',
        "Category filter pill shrink-0 on mobile",
    )

    p.write_text(text, encoding="utf-8")


def patch_exam_workspace() -> None:
    p = ROOT / "src/components/exam/ExamWorkspace.tsx"
    print(f"Patching {p}...")
    text = p.read_text(encoding="utf-8")

    # 1. Add useEffect import
    text = replace_exact(
        text,
        'import { useCallback, useMemo, useRef, useState } from "react";',
        'import { useCallback, useEffect, useMemo, useRef, useState } from "react";',
        "useEffect import",
    )

    # 2. Add P0 component & offline queue imports
    text = replace_exact(
        text,
        'import { ReadingSplitPane } from "@/components/exam/ReadingSplitPane";',
        '''import { ReadingSplitPane } from "@/components/exam/ReadingSplitPane";
import { SyncStatusPill } from "@/components/exam/SyncStatusPill";
import { MobileExamBottomBar } from "@/components/exam/MobileExamBottomBar";
import {
  clearPendingAnswers,
  enqueuePendingAnswer,
  flushPendingAnswers,
  readPendingAnswers,
  removePendingAnswer,
} from "@/lib/offlineAnswerQueue";''',
        "P0 SyncStatusPill, MobileExamBottomBar & offlineAnswerQueue imports",
    )

    # 3. Add pendingCount state + offline recovery & auto-flush effect
    text = replace_exact(
        text,
        '''  const [saveState, setSaveState] = useState<
    "idle" | "saving" | "saved" | "error"
  >("idle");''',
        '''  const [saveState, setSaveState] = useState<
    "idle" | "saving" | "saved" | "error"
  >("idle");
  const [pendingCount, setPendingCount] = useState<number>(0);''',
        "pendingCount state",
    )

    # 4. Wire offline queue into handleSelectOption, handleToggleFlag, auto-flush & handleAdvanceSection
    text = replace_exact(
        text,
        '''  async function handleSelectOption(questionId: string, optionIndex: number) {
    setActiveQuestionId(questionId);
    const prev = answersMap[questionId] ?? {
      selectedOption: null,
      isFlagged: false,
    };

    const nextEntry = {
      selectedOption: optionIndex,
      isFlagged: prev.isFlagged,
    };

    setAnswersMap((curr) => ({ ...curr, [questionId]: nextEntry }));
    setSaveState("saving");

    const res = await saveAnswer(
      attempt.id,
      questionId,
      nextEntry.selectedOption,
      nextEntry.isFlagged
    );
    setSaveState(res.ok ? "saved" : "error");
  }

  async function handleToggleFlag(questionId: string) {
    setActiveQuestionId(questionId);
    const prev = answersMap[questionId] ?? {
      selectedOption: null,
      isFlagged: false,
    };

    const nextEntry = {
      selectedOption: prev.selectedOption,
      isFlagged: !prev.isFlagged,
    };

    setAnswersMap((curr) => ({ ...curr, [questionId]: nextEntry }));
    setSaveState("saving");

    const res = await saveAnswer(
      attempt.id,
      questionId,
      nextEntry.selectedOption,
      nextEntry.isFlagged
    );
    setSaveState(res.ok ? "saved" : "error");
  }

  function scrollToQuestion(questionId: string) {
    setActiveQuestionId(questionId);
    setMobilePaletteOpen(false);
    const el = document.getElementById(`question-${questionId}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }

  const handleAdvanceSection = useCallback(async () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setIsSubmittingSection(true);

    try {
      const result = await submitCurrentSection(attempt.id);
      if (result.completed && result.redirectTo) {
        router.push(result.redirectTo);
      } else {
        submittingRef.current = false;
        setIsSubmittingSection(false);
        router.refresh();
      }
    } catch {
      submittingRef.current = false;
      setIsSubmittingSection(false);
    }
  }, [attempt.id, router]);''',
        '''  const flushQueuedAnswers = useCallback(async () => {
    const queued = readPendingAnswers(attempt.id);
    if (queued.length === 0) {
      setPendingCount(0);
      return;
    }
    setSaveState("saving");
    const outcome = await flushPendingAnswers(attempt.id, (item) =>
      saveAnswer(
        attempt.id,
        item.questionId,
        item.selectedOption,
        item.isFlagged
      )
    );
    setPendingCount(outcome.remaining);
    setSaveState(outcome.remaining > 0 ? "error" : "saved");
  }, [attempt.id]);

  useEffect(() => {
    const queued = readPendingAnswers(attempt.id);
    if (queued.length > 0) {
      setAnswersMap((curr) => {
        const merged = { ...curr };
        for (const item of queued) {
          merged[item.questionId] = {
            selectedOption: item.selectedOption,
            isFlagged: item.isFlagged,
          };
        }
        return merged;
      });
      setPendingCount(queued.length);
      if (typeof navigator === "undefined" || navigator.onLine) {
        void flushQueuedAnswers();
      } else {
        setSaveState("error");
      }
    }

    const handleOnline = () => {
      void flushQueuedAnswers();
    };
    window.addEventListener("online", handleOnline);
    return () => window.removeEventListener("online", handleOnline);
  }, [attempt.id, flushQueuedAnswers]);

  useEffect(() => {
    if (!mobilePaletteOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobilePaletteOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobilePaletteOpen]);

  async function persistAnswer(
    questionId: string,
    nextEntry: { selectedOption: number | null; isFlagged: boolean }
  ) {
    setSaveState("saving");
    try {
      const res = await saveAnswer(
        attempt.id,
        questionId,
        nextEntry.selectedOption,
        nextEntry.isFlagged
      );
      if (res.ok) {
        const remaining = removePendingAnswer(attempt.id, questionId);
        setPendingCount(remaining.length);
        if (remaining.length > 0) {
          void flushQueuedAnswers();
        } else {
          setSaveState("saved");
        }
      } else {
        const queued = enqueuePendingAnswer(attempt.id, {
          questionId,
          selectedOption: nextEntry.selectedOption,
          isFlagged: nextEntry.isFlagged,
        });
        setPendingCount(queued.length);
        setSaveState("error");
      }
    } catch {
      const queued = enqueuePendingAnswer(attempt.id, {
        questionId,
        selectedOption: nextEntry.selectedOption,
        isFlagged: nextEntry.isFlagged,
      });
      setPendingCount(queued.length);
      setSaveState("error");
    }
  }

  async function handleSelectOption(questionId: string, optionIndex: number) {
    setActiveQuestionId(questionId);
    const prev = answersMap[questionId] ?? {
      selectedOption: null,
      isFlagged: false,
    };

    const nextEntry = {
      selectedOption: optionIndex,
      isFlagged: prev.isFlagged,
    };

    setAnswersMap((curr) => ({ ...curr, [questionId]: nextEntry }));
    await persistAnswer(questionId, nextEntry);
  }

  async function handleToggleFlag(questionId: string) {
    setActiveQuestionId(questionId);
    const prev = answersMap[questionId] ?? {
      selectedOption: null,
      isFlagged: false,
    };

    const nextEntry = {
      selectedOption: prev.selectedOption,
      isFlagged: !prev.isFlagged,
    };

    setAnswersMap((curr) => ({ ...curr, [questionId]: nextEntry }));
    await persistAnswer(questionId, nextEntry);
  }

  function scrollToQuestion(questionId: string) {
    setActiveQuestionId(questionId);
    setMobilePaletteOpen(false);
    const el = document.getElementById(`question-${questionId}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }

  const handleAdvanceSection = useCallback(async () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setIsSubmittingSection(true);

    try {
      await flushQueuedAnswers();
      const result = await submitCurrentSection(attempt.id);
      if (result.completed && result.redirectTo) {
        clearPendingAnswers(attempt.id);
        router.push(result.redirectTo);
      } else {
        submittingRef.current = false;
        setIsSubmittingSection(false);
        router.refresh();
      }
    } catch {
      submittingRef.current = false;
      setIsSubmittingSection(false);
    }
  }, [attempt.id, flushQueuedAnswers, router]);''',
        "Offline retry queue, online auto-flush & pre-submit flush",
    )

    # 5. Unclutter sticky mobile top bar (SyncStatusPill visible on all sizes;
    #    move Palette & Next/Finish to MobileExamBottomBar on <lg)
    text = replace_exact(
        text,
        '''          <div className="flex items-center gap-2 sm:gap-3">
            <div className="hidden items-center gap-1 text-xs sm:flex">
              {saveState === "saving" && (
                <span className="inline-flex items-center gap-1 text-[#52525B] dark:text-[#A1A1AA]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#E04F33]" />
                  Saving...
                </span>
              )}
              {saveState === "saved" && (
                <span className="inline-flex items-center gap-1 font-semibold text-[#E04F33]">
                  <Check className="h-3.5 w-3.5" />
                  Saved
                </span>
              )}
              {saveState === "error" && (
                <span className="font-semibold text-[#E04F33]">Save failed</span>
              )}
            </div>

            <SectionTimer
              key={`${attempt.id}-${activeSection.section_number}-${attempt.section_started_at}`}
              sectionStartedAt={attempt.section_started_at}
              timeLimitMinutes={activeSection.time_limit_minutes}
              serverNowIso={serverNowIso}
              onExpire={handleAdvanceSection}
            />

            <button
              type="button"
              onClick={() => setMobilePaletteOpen((v) => !v)}
              className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-[#E6E2DA] bg-white px-2.5 py-1.5 text-xs font-bold text-[#18181B] dark:border-[#2E2E32] dark:bg-[#18181B] dark:text-[#F4F4F5] lg:hidden"
              aria-label="Toggle question palette"
            >
              <LayoutGrid className="h-4 w-4 text-[#E04F33]" />
              <span className="tabular-nums">
                {paletteItems.filter((i) => i.isAnswered).length}/
                {paletteItems.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setShowFurigana((v) => !v)}
              className={`min-h-[38px] rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                showFurigana
                  ? "border-[#E04F33] bg-[#FDF2EF] text-[#E04F33] dark:bg-[#E04F33]/15"
                  : "border-[#E6E2DA] bg-white text-[#52525B] dark:border-[#2E2E32] dark:bg-[#18181B] dark:text-[#A1A1AA]"
              }`}
            >
              ふりがな: {showFurigana ? "ON" : "OFF"}
            </button>

            <button
              type="button"
              disabled={isSubmittingSection}
              onClick={handleManualSubmitClick}
              className="inline-flex min-h-[38px] items-center gap-1 rounded-xl bg-[#E04F33] px-3.5 py-1.5 text-xs font-bold text-white shadow-xs transition hover:bg-[#C83E24] disabled:opacity-60"
            >
              {isSubmittingSection ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <>
                  <span>{isLastSection ? "Finish Exam" : "Next Section"}</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </>
              )}
            </button>
          </div>''',
        '''          <div className="flex items-center gap-2 sm:gap-2.5">
            <SyncStatusPill
              state={saveState}
              pendingCount={pendingCount}
              onRetry={() => void flushQueuedAnswers()}
            />

            <SectionTimer
              key={`${attempt.id}-${activeSection.section_number}-${attempt.section_started_at}`}
              sectionStartedAt={attempt.section_started_at}
              timeLimitMinutes={activeSection.time_limit_minutes}
              serverNowIso={serverNowIso}
              onExpire={handleAdvanceSection}
            />

            <button
              type="button"
              onClick={() => setShowFurigana((v) => !v)}
              aria-pressed={showFurigana}
              className={`min-h-[40px] rounded-xl border px-2.5 py-1.5 text-xs font-bold transition sm:px-3 ${
                showFurigana
                  ? "border-[#E04F33] bg-[#FDF2EF] text-[#E04F33] dark:bg-[#E04F33]/15"
                  : "border-[#E6E2DA] bg-white text-[#52525B] dark:border-[#2E2E32] dark:bg-[#18181B] dark:text-[#A1A1AA]"
              }`}
            >
              <span className="sm:hidden">ふり</span>
              <span className="hidden sm:inline">
                ふりがな: {showFurigana ? "ON" : "OFF"}
              </span>
            </button>

            <button
              type="button"
              disabled={isSubmittingSection}
              onClick={handleManualSubmitClick}
              className="hidden min-h-[40px] items-center gap-1 rounded-xl bg-[#E04F33] px-3.5 py-1.5 text-xs font-bold text-white shadow-xs transition hover:bg-[#C83E24] disabled:opacity-60 lg:inline-flex"
            >
              {isSubmittingSection ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <>
                  <span>{isLastSection ? "Finish Exam" : "Next Section"}</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </>
              )}
            </button>
          </div>''',
        "Uncluttered mobile top bar + SyncStatusPill",
    )

    # 6. Upgrade mobile palette modal to accessible thumb-friendly bottom sheet
    text = replace_exact(
        text,
        '''      {mobilePaletteOpen && (
        <div className="fixed inset-0 z-40 bg-black/50 lg:hidden">
          <div className="mx-auto mt-16 max-w-md px-4">
            <div className="relative">
              <button
                type="button"
                onClick={() => setMobilePaletteOpen(false)}
                className="absolute right-3 top-3 rounded-lg p-1 text-[#52525B] hover:bg-[#F3F1ED] dark:text-[#A1A1AA] dark:hover:bg-[#27272A]"
              >
                <X className="h-4 w-4" />
              </button>
              <QuestionPalette
                items={paletteItems}
                activeQuestionId={activeQuestionId}
                onSelectQuestion={scrollToQuestion}
              />
            </div>
          </div>
        </div>
      )}

      <main className="mx-auto grid max-w-6xl gap-6 px-4 py-6 sm:px-6 lg:grid-cols-[1fr_270px]">''',
        '''      {mobilePaletteOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Question Palette"
          onClick={() => setMobilePaletteOpen(false)}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 backdrop-blur-[1px] lg:hidden"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-h-[82dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl border-t border-[#E6E2DA] bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-2xl dark:border-[#2E2E32] dark:bg-[#18181B]"
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[#E6E2DA] dark:bg-[#2E2E32]" />
            <div className="relative">
              <button
                type="button"
                aria-label="Close question palette"
                onClick={() => setMobilePaletteOpen(false)}
                className="absolute right-2 top-2 inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#52525B] hover:bg-[#F3F1ED] dark:text-[#A1A1AA] dark:hover:bg-[#27272A]"
              >
                <X className="h-4 w-4" />
              </button>
              <QuestionPalette
                items={paletteItems}
                activeQuestionId={activeQuestionId}
                onSelectQuestion={scrollToQuestion}
              />
            </div>
          </div>
        </div>
      )}

      <main className="mx-auto grid max-w-6xl gap-6 px-4 pt-6 pb-24 sm:px-6 lg:grid-cols-[1fr_270px] lg:pb-8">''',
        "Accessible bottom-sheet mobile palette + main bottom padding",
    )

    # 7. Mount MobileExamBottomBar at bottom of workspace
    text = replace_exact(
        text,
        '''      </main>
    </div>
  );
}''',
        '''      </main>

      <MobileExamBottomBar
        answeredCount={paletteItems.filter((i) => i.isAnswered).length}
        totalCount={paletteItems.length}
        flaggedCount={paletteItems.filter((i) => i.isFlagged).length}
        isLastSection={isLastSection}
        isSubmitting={isSubmittingSection}
        onOpenPalette={() => setMobilePaletteOpen(true)}
        onSubmitSection={handleManualSubmitClick}
      />
    </div>
  );
}''',
        "Mount MobileExamBottomBar",
    )

    p.write_text(text, encoding="utf-8")


if __name__ == "__main__":
    patch_mock_test_catalog()
    patch_exam_workspace()
    print("\nALL P0 WORKSPACE & CATALOG PATCHES APPLIED SUCCESSFULLY.")
