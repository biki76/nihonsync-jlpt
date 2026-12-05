"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { BookOpen, ChevronDown, ChevronUp, PanelBottomOpen, X } from "lucide-react";
import { JapaneseHtmlText } from "@/components/exam/JapaneseHtmlText";

interface ReadingSplitPaneProps {
  mondaiNumber: number;
  passageHtml: string;
  children: ReactNode;
}

export function ReadingSplitPane({
  mondaiNumber,
  passageHtml,
  children,
}: ReadingSplitPaneProps) {
  const [mobileExpanded, setMobileExpanded] = useState(true);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [passageInView, setPassageInView] = useState(true);
  const [questionsInView, setQuestionsInView] = useState(false);

  const passageRef = useRef<HTMLDivElement | null>(null);
  const questionsRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;

    const passageEl = passageRef.current;
    const questionsEl = questionsRef.current;

    const passageObserver = passageEl
      ? new IntersectionObserver(
          ([entry]) => {
            setPassageInView(entry.isIntersecting);
          },
          { threshold: 0.05 }
        )
      : null;

    const questionsObserver = questionsEl
      ? new IntersectionObserver(
          ([entry]) => {
            setQuestionsInView(entry.isIntersecting);
          },
          { rootMargin: "-18% 0px -32% 0px", threshold: 0 }
        )
      : null;

    if (passageEl && passageObserver) passageObserver.observe(passageEl);
    if (questionsEl && questionsObserver) questionsObserver.observe(questionsEl);

    return () => {
      passageObserver?.disconnect();
      questionsObserver?.disconnect();
    };
  }, []);

  useEffect(() => {
    if (!sheetOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSheetOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [sheetOpen]);

  const showFloatingTrigger = questionsInView && !passageInView && !sheetOpen;

  return (
    <div className="grid gap-5 lg:grid-cols-2 lg:items-start">
      {/* Inline passage card on mobile (zero overlap); sticky left pane on desktop */}
      <div
        ref={passageRef}
        className="relative z-0 rounded-[16px] border border-[#E6E2DA] bg-white shadow-xs dark:border-[#2E2E32] dark:bg-[#18181B] lg:sticky lg:top-24 lg:max-h-[calc(100vh-7rem)] lg:overflow-y-auto"
      >
        <div className="flex items-center justify-between gap-2 border-b border-[#E6E2DA] bg-[#FAF9F7] px-4 py-2.5 dark:border-[#2E2E32] dark:bg-[#111113]">
          <div className="flex min-w-0 items-center gap-2 text-xs font-bold text-[#E04F33]">
            <BookOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="truncate font-jp">
              問題 {mondaiNumber} • 読解 Passage
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 lg:hidden">
            <button
              type="button"
              onClick={() => setSheetOpen(true)}
              aria-label={`Open 問題 ${mondaiNumber} passage in floating sheet`}
              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#E6E2DA] bg-white px-2.5 py-1 text-[11px] font-bold text-[#18181B] transition hover:border-[#E04F33] dark:border-[#2E2E32] dark:bg-[#18181B] dark:text-[#F4F4F5]"
            >
              <PanelBottomOpen className="h-3.5 w-3.5 text-[#E04F33]" aria-hidden="true" />
              <span>Sheet</span>
            </button>

            <button
              type="button"
              onClick={() => setMobileExpanded((prev) => !prev)}
              aria-expanded={mobileExpanded}
              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#E6E2DA] bg-white px-2.5 py-1 text-[11px] font-bold text-[#52525B] transition hover:border-[#E04F33] dark:border-[#2E2E32] dark:bg-[#18181B] dark:text-[#A1A1AA]"
            >
              <span>{mobileExpanded ? "Hide" : "Show"}</span>
              {mobileExpanded ? (
                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        <div
          lang="ja"
          className={`${
            mobileExpanded ? "block p-4" : "hidden"
          } lg:block lg:p-5`}
        >
          <JapaneseHtmlText
            html={passageHtml}
            className="max-w-[65ch] space-y-3 text-base text-[#18181B] dark:text-[#F4F4F5]"
          />
        </div>
      </div>

      {/* Scrollable Associated Questions */}
      <div ref={questionsRef} className="relative z-0 space-y-5">
        {children}
      </div>

      {/* Floating Thumb-Zone Mobile Trigger (appears only when passage scrolled above questions) */}
      {showFloatingTrigger && (
        <button
          type="button"
          onClick={() => setSheetOpen(true)}
          aria-label={`Read 問題 ${mondaiNumber} passage`}
          className="fixed right-4 bottom-[74px] z-30 inline-flex min-h-[44px] items-center gap-2 rounded-full border-[1.5px] border-[#E04F33] bg-white/95 px-4 py-2 text-xs font-extrabold text-[#E04F33] shadow-lg backdrop-blur transition active:scale-95 dark:bg-[#18181B]/95 lg:hidden"
        >
          <BookOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="font-jp">問題 {mondaiNumber} Passage</span>
        </button>
      )}

      {/* Accessible Mobile Bottom Sheet for Reading Passage */}
      {sheetOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`問題 ${mondaiNumber} Reading Passage`}
          onClick={() => setSheetOpen(false)}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 backdrop-blur-[1px] lg:hidden"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[78dvh] w-full max-w-2xl flex-col rounded-t-2xl border-t border-[#E6E2DA] bg-white shadow-2xl dark:border-[#2E2E32] dark:bg-[#18181B]"
          >
            <div className="mx-auto mt-2.5 h-1 w-10 rounded-full bg-[#E6E2DA] dark:bg-[#2E2E32]" />
            <div className="flex items-center justify-between gap-2 border-b border-[#E6E2DA] px-4 py-3 dark:border-[#2E2E32]">
              <div className="flex items-center gap-2 text-xs font-extrabold text-[#E04F33]">
                <BookOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="font-jp">
                  問題 {mondaiNumber} • 読解 Passage
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSheetOpen(false)}
                aria-label="Close reading passage"
                className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-[#E6E2DA] bg-[#FAF9F7] px-3 py-1 text-xs font-bold text-[#18181B] dark:border-[#2E2E32] dark:bg-[#111113] dark:text-[#F4F4F5]"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Close</span>
              </button>
            </div>

            <div
              lang="ja"
              className="overflow-y-auto p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
            >
              <JapaneseHtmlText
                html={passageHtml}
                className="space-y-3 text-base text-[#18181B] dark:text-[#F4F4F5]"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
