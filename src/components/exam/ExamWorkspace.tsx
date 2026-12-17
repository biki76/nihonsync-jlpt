"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Check,
  ChevronRight,
  Flag,
  LayoutGrid,
  Loader2,
  X,
} from "lucide-react";
import { SectionTimer } from "@/components/exam/SectionTimer";
import {
  QuestionPalette,
  type PaletteItem,
} from "@/components/exam/QuestionPalette";
import { JapaneseHtmlText } from "@/components/exam/JapaneseHtmlText";
import { ReadingSplitPane } from "@/components/exam/ReadingSplitPane";
import { SyncStatusPill } from "@/components/exam/SyncStatusPill";
import { MobileExamBottomBar } from "@/components/exam/MobileExamBottomBar";
import {
  clearPendingAnswers,
  enqueuePendingAnswer,
  flushPendingAnswers,
  readPendingAnswers,
  removePendingAnswer,
} from "@/lib/offlineAnswerQueue";
import { StarQuestionDisplay } from "@/components/exam/StarQuestionDisplay";
import { ListeningAudioPlayer } from "@/components/exam/ListeningAudioPlayer";
import {
  saveAnswer,
  submitCurrentSection,
} from "@/app/actions/examActions";
import type {
  Exam,
  ExamSection,
  MondaiGroup,
  PublicQuestion,
  UserAnswer,
  UserAttempt,
} from "@/types/jlpt";

export interface MondaiWithQuestions extends MondaiGroup {
  questions: PublicQuestion[];
}

interface ExamWorkspaceProps {
  exam: Exam;
  attempt: UserAttempt;
  sections: ExamSection[];
  activeSection: ExamSection;
  mondaiGroups: MondaiWithQuestions[];
  initialAnswers: UserAnswer[];
  serverNowIso: string;
}

const OPTION_LETTERS = ["A", "B", "C", "D"];

export function ExamWorkspace({
  exam,
  attempt,
  sections,
  activeSection,
  mondaiGroups,
  initialAnswers,
  serverNowIso,
}: ExamWorkspaceProps) {
  const router = useRouter();
  const submittingRef = useRef(false);

  const [answersMap, setAnswersMap] = useState<
    Record<string, { selectedOption: number | null; isFlagged: boolean }>
  >(() => {
    const initial: Record<
      string,
      { selectedOption: number | null; isFlagged: boolean }
    > = {};
    for (const ans of initialAnswers) {
      initial[ans.question_id] = {
        selectedOption: ans.selected_option,
        isFlagged: ans.is_flagged,
      };
    }
    return initial;
  });

  const [saveState, setSaveState] = useState<
    "idle" | "saving" | "saved" | "error"
  >("idle");
  const [pendingCount, setPendingCount] = useState<number>(0);
  const [showFurigana, setShowFurigana] = useState(true);
  const [mobilePaletteOpen, setMobilePaletteOpen] = useState(false);
  const [activeQuestionId, setActiveQuestionId] = useState<string | null>(
    mondaiGroups[0]?.questions[0]?.id ?? null
  );
  const [isSubmittingSection, setIsSubmittingSection] = useState(false);
  const [confirmModalOpen, setConfirmModalOpen] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const allQuestions = useMemo(
    () => mondaiGroups.flatMap((mg) => mg.questions),
    [mondaiGroups]
  );

  const paletteItems: PaletteItem[] = useMemo(
    () =>
      allQuestions.map((q) => {
        const entry = answersMap[q.id];
        return {
          questionId: q.id,
          questionNumber: q.question_number,
          isAnswered:
            entry?.selectedOption !== null && entry?.selectedOption !== undefined,
          isFlagged: Boolean(entry?.isFlagged),
        };
      }),
    [allQuestions, answersMap]
  );

  const flushQueuedAnswers = useCallback(async () => {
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

  useEffect(() => {
    const block = (e: Event) => e.preventDefault();
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && ["c", "x", "p", "s", "u"].includes(e.key.toLowerCase())) {
        e.preventDefault();
      }
    };
    document.addEventListener("copy", block);
    document.addEventListener("cut", block);
    document.addEventListener("contextmenu", block);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("copy", block);
      document.removeEventListener("cut", block);
      document.removeEventListener("contextmenu", block);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  const handleAdvanceSection = useCallback(async () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setIsSubmittingSection(true);
    setConfirmModalOpen(false);
    setSubmitError(null);

    try {
      await flushQueuedAnswers();
      const result = await submitCurrentSection(attempt.id);
      if (result?.completed && result?.redirectTo) {
        clearPendingAnswers(attempt.id);
        window.location.href = result.redirectTo;
      } else {
        window.location.reload();
      }
    } catch (err) {
      submittingRef.current = false;
      setIsSubmittingSection(false);
      setSubmitError(
        err instanceof Error ? err.message : "Could not advance section. Please check your connection and try again."
      );
    }
  }, [attempt.id, flushQueuedAnswers]);

  function handleManualSubmitClick() {
    setSubmitError(null);
    setConfirmModalOpen(true);
  }

  function renderQuestionCard(mg: MondaiWithQuestions, q: PublicQuestion) {
    const currentAnswer = answersMap[q.id];
    const selected = currentAnswer?.selectedOption ?? null;
    const flagged = Boolean(currentAnswer?.isFlagged);
    const isStarQuestion = mg.question_type === "sentence_grammar_2_star";
    const isThreeOptionQuickResponse = q.options.length === 3;

    return (
      <div
        key={q.id}
        id={`question-${q.id}`}
        className={`rounded-[16px] border bg-white p-5 shadow-xs transition dark:bg-[#18181B] ${
          flagged
            ? "border-[#E04F33] ring-1 ring-[#E04F33]/30"
            : "border-[#E6E2DA] dark:border-[#2E2E32]"
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#F3F1ED] text-xs font-bold text-[#18181B] tabular-nums dark:bg-[#27272A] dark:text-[#F4F4F5]">
              {q.question_number}
            </span>
            <span className="text-xs text-[#52525B] tabular-nums dark:text-[#A1A1AA]">
              {q.points} {q.points === 1 ? "pt" : "pts"}
            </span>
          </div>

          <button
            type="button"
            onClick={() => handleToggleFlag(q.id)}
            className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-bold transition ${
              flagged
                ? "border-[#E04F33] bg-[#FDF2EF] text-[#E04F33] dark:bg-[#E04F33]/15"
                : "border-[#E6E2DA] bg-white text-[#52525B] hover:border-[#E04F33] hover:text-[#18181B] dark:border-[#2E2E32] dark:bg-[#18181B] dark:text-[#A1A1AA]"
            }`}
          >
            <Flag
              className={`h-3.5 w-3.5 ${flagged ? "fill-[#E04F33]" : ""}`}
            />
            <span>{flagged ? "Flagged" : "Flag"}</span>
          </button>
        </div>

        {q.audio_url && (
          <ListeningAudioPlayer
            audioUrl={q.audio_url}
            imageUrl={q.image_url}
            mode="exam"
            maxPlays={2}
          />
        )}

        {isStarQuestion ? (
          <StarQuestionDisplay
            promptHtml={q.prompt_html}
            options={q.options}
            selectedOption={selected}
          />
        ) : (
          <JapaneseHtmlText
            html={q.prompt_html}
            className="mt-3 text-base font-medium text-[#18181B] dark:text-[#F4F4F5] sm:text-lg"
          />
        )}

        <div
          className={`mt-4 grid gap-2.5 ${
            isThreeOptionQuickResponse ? "grid-cols-1" : "sm:grid-cols-2"
          }`}
        >
          {q.options.map((opt, idx) => {
            const isSelected = selected === opt.index;
            const letter = OPTION_LETTERS[idx] ?? String(opt.index);

            return (
              <button
                key={opt.index}
                type="button"
                onClick={() => handleSelectOption(q.id, opt.index)}
                className={`flex min-h-[48px] items-center justify-between gap-3 rounded-xl px-3.5 py-3 text-left transition ${
                  isSelected
                    ? "border-[1.5px] border-[#E04F33] bg-[#FDF2EF] text-[#18181B] dark:bg-[#E04F33]/15 dark:text-[#F4F4F5]"
                    : "border border-[#E6E2DA] bg-white text-[#18181B] hover:border-[#E04F33]/50 dark:border-[#2E2E32] dark:bg-[#18181B] dark:text-[#F4F4F5]"
                }`}
              >
                <div className="flex items-center gap-3">
                  <span
                    className={`flex h-[28px] w-[28px] shrink-0 items-center justify-center rounded-[8px] text-xs font-bold tabular-nums ${
                      isSelected
                        ? "bg-[#E04F33] text-white"
                        : "bg-[#F3F1ED] text-[#18181B] dark:bg-[#27272A] dark:text-[#F4F4F5]"
                    }`}
                  >
                    {letter}
                  </span>
                  <JapaneseHtmlText
                    as="span"
                    html={opt.text}
                    className="text-sm font-medium sm:text-base"
                  />
                </div>
                {isSelected && (
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#E04F33] text-white">
                    <Check className="h-3 w-3 stroke-[3]" />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  const isLastSection = activeSection.section_number >= sections.length;

  return (
    <div
      className={`min-h-screen bg-[#FAF9F7] text-[#18181B] dark:bg-[#111113] dark:text-[#F4F4F5] ${
        showFurigana ? "" : "hide-furigana"
      }`}
    >
      <header className="sticky top-0 z-30 border-b border-[#E6E2DA] bg-white/95 backdrop-blur dark:border-[#2E2E32] dark:bg-[#18181B]/95">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <span className="rounded-lg bg-[#18181B] px-2.5 py-1 text-xs font-bold text-white dark:bg-[#F4F4F5] dark:text-[#18181B]">
              {exam.level}
            </span>
            <div>
              <p className="text-xs font-bold sm:text-sm">
                {exam.title}
              </p>
              <p className="text-[11px] text-[#52525B] dark:text-[#A1A1AA]">
                Section {activeSection.section_number}/{sections.length}:{" "}
                <span className="font-jp font-semibold text-[#18181B] dark:text-[#F4F4F5]">
                  {activeSection.section_title_ja}
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5">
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
          </div>
        </div>
      </header>

      {mobilePaletteOpen && (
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

      <main className="mx-auto grid max-w-6xl gap-6 px-4 pt-6 pb-24 sm:px-6 lg:grid-cols-[1fr_270px] lg:pb-8">
        <div className="space-y-8">
          {mondaiGroups.length === 0 ? (
            <div className="rounded-[16px] border border-[#E6E2DA] bg-white p-8 text-center text-sm text-[#52525B] dark:border-[#2E2E32] dark:bg-[#18181B] dark:text-[#A1A1AA]">
              No questions found for this section.
            </div>
          ) : (
            mondaiGroups.map((mg) => {
              const questionCards = mg.questions.map((q) =>
                renderQuestionCard(mg, q)
              );

              return (
                <section key={mg.id} className="space-y-4">
                  <div className="rounded-[16px] border border-[#E6E2DA] bg-white p-5 shadow-xs dark:border-[#2E2E32] dark:bg-[#18181B]">
                    <span className="inline-block rounded-lg bg-[#FDF2EF] px-2.5 py-1 text-xs font-bold text-[#E04F33] dark:bg-[#E04F33]/15">
                      問題 {mg.mondai_number}
                    </span>
                    <JapaneseHtmlText
                      html={mg.instruction_ja}
                      className="mt-2 text-base font-medium text-[#18181B] dark:text-[#F4F4F5]"
                    />
                  </div>

                  {mg.passage_html ? (
                    <ReadingSplitPane
                      mondaiNumber={mg.mondai_number}
                      passageHtml={mg.passage_html}
                    >
                      {questionCards}
                    </ReadingSplitPane>
                  ) : (
                    <div className="space-y-4">{questionCards}</div>
                  )}
                </section>
              );
            })
          )}
        </div>

        <aside className="hidden lg:block">
          <div className="relative z-0 lg:sticky lg:top-24">
            <QuestionPalette
              items={paletteItems}
              activeQuestionId={activeQuestionId}
              onSelectQuestion={scrollToQuestion}
            />
          </div>
        </aside>
      </main>

      <MobileExamBottomBar
        answeredCount={paletteItems.filter((i) => i.isAnswered).length}
        totalCount={paletteItems.length}
        flaggedCount={paletteItems.filter((i) => i.isFlagged).length}
        isLastSection={isLastSection}
        isSubmitting={isSubmittingSection}
        onOpenPalette={() => setMobilePaletteOpen(true)}
        onSubmitSection={handleManualSubmitClick}
      />

      {submitError && (
        <div className="fixed bottom-20 left-4 right-4 z-50 mx-auto max-w-md rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700 shadow-lg dark:border-red-800 dark:bg-red-950/90 dark:text-red-200">
          {submitError}
        </div>
      )}
      {confirmModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setConfirmModalOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl border border-[#E5E2DC] bg-white p-5 shadow-2xl dark:border-[#27272A] dark:bg-[#18181B]"
          >
            <h3 className="text-base font-extrabold text-[#0F172A] dark:text-[#F4F4F5]">
              {activeSection.section_number >= sections.length
                ? "Finish & Grade Exam?"
                : `Move to Section ${activeSection.section_number + 1}?`}
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-[#475569] dark:text-[#A1A1AA]">
              You still have {paletteItems.filter((p) => !p.isAnswered).length} unanswered question(s) in this section. Sections are one-way and cannot be reopened.
            </p>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => setConfirmModalOpen(false)}
                className="flex-1 rounded-xl border border-[#E5E2DC] px-3 py-2.5 text-xs font-bold text-[#475569] dark:border-[#2E2E32] dark:text-[#A1A1AA]"
              >
                Review
              </button>
              <button
                type="button"
                disabled={isSubmittingSection}
                onClick={() => void handleAdvanceSection()}
                className="flex-1 rounded-xl bg-[#E04F33] px-3 py-2.5 text-xs font-bold text-white disabled:opacity-60"
              >
                {isSubmittingSection
                  ? "Submitting..."
                  : activeSection.section_number >= sections.length
                    ? "Finish & Grade"
                    : "Next Section →"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
