"use client";

import { useMemo, useState } from "react";
import { Flag } from "lucide-react";

export interface PaletteItem {
  questionId: string;
  questionNumber: number;
  isAnswered: boolean;
  isFlagged: boolean;
}

interface QuestionPaletteProps {
  items: PaletteItem[];
  activeQuestionId: string | null;
  onSelectQuestion: (questionId: string) => void;
}

type PaletteFilter = "all" | "unanswered" | "flagged";

export function QuestionPalette({
  items,
  activeQuestionId,
  onSelectQuestion,
}: QuestionPaletteProps) {
  const [filter, setFilter] = useState<PaletteFilter>("all");

  const answeredCount = useMemo(
    () => items.filter((i) => i.isAnswered).length,
    [items]
  );
  const unansweredCount = items.length - answeredCount;
  const flaggedCount = useMemo(
    () => items.filter((i) => i.isFlagged).length,
    [items]
  );

  const visibleItems = useMemo(() => {
    if (filter === "unanswered") return items.filter((i) => !i.isAnswered);
    if (filter === "flagged") return items.filter((i) => i.isFlagged);
    return items;
  }, [items, filter]);

  const progressPct =
    items.length > 0 ? Math.round((answeredCount / items.length) * 100) : 0;

  return (
    <div className="rounded-[16px] border border-[#E6E2DA] bg-white p-4 shadow-xs dark:border-[#2E2E32] dark:bg-[#18181B]">
      {/* Header & Progress Bar */}
      <div className="flex items-center justify-between pr-8 lg:pr-0">
        <h3 className="text-xs font-bold uppercase tracking-wider text-[#52525B] dark:text-[#A1A1AA]">
          Question Palette
        </h3>
        <span className="text-xs font-extrabold tabular-nums text-[#18181B] dark:text-[#F4F4F5]">
          {answeredCount}/{items.length}
        </span>
      </div>

      <div
        className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#F3F1ED] dark:bg-[#27272A]"
        role="progressbar"
        aria-valuenow={progressPct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Section completion progress"
      >
        <div
          className="h-full rounded-full bg-[#E04F33] transition-all"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {/* Quick Filter Pills for Rapid Final-5-Minute Sweep */}
      <div className="mt-3 grid grid-cols-3 gap-1.5">
        {(
          [
            { key: "all", label: "All", count: items.length },
            { key: "unanswered", label: "Left", count: unansweredCount },
            { key: "flagged", label: "Flag", count: flaggedCount },
          ] as { key: PaletteFilter; label: string; count: number }[]
        ).map((tab) => {
          const active = filter === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setFilter(tab.key)}
              aria-pressed={active}
              className={`min-h-[36px] rounded-lg px-2 py-1 text-[11px] font-bold tabular-nums transition ${
                active
                  ? "bg-[#18181B] text-white dark:bg-[#F4F4F5] dark:text-[#18181B]"
                  : "border border-[#E6E2DA] bg-[#FAF9F7] text-[#52525B] hover:border-[#E04F33] dark:border-[#2E2E32] dark:bg-[#111113] dark:text-[#A1A1AA]"
              }`}
            >
              {tab.label} ({tab.count})
            </button>
          );
        })}
      </div>

      {/* Shape + Color Legend */}
      <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[#52525B] dark:text-[#A1A1AA]">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-xs bg-[#18181B] dark:bg-[#F4F4F5]" />
          Answered
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-flex h-3 w-3 items-center justify-center rounded-xs border border-[#E04F33] bg-[#FDF2EF] dark:bg-[#241614]">
            <Flag className="h-2 w-2 fill-[#E04F33] text-[#E04F33]" aria-hidden="true" />
          </span>
          Flagged
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-xs border border-dashed border-[#A1A1AA] bg-[#FAF9F7] dark:border-[#52525B] dark:bg-[#111113]" />
          Empty
        </span>
      </div>

      {/* 44px Touch-Target Question Tile Grid */}
      {visibleItems.length === 0 ? (
        <div className="mt-3.5 rounded-xl border border-dashed border-[#E6E2DA] bg-[#FAF9F7] px-3 py-5 text-center text-xs font-medium text-[#52525B] dark:border-[#2E2E32] dark:bg-[#111113] dark:text-[#A1A1AA]">
          {filter === "unanswered"
            ? "All questions in this section are answered."
            : "No flagged questions in this section."}
        </div>
      ) : (
        <div className="mt-3.5 grid grid-cols-5 gap-2">
          {visibleItems.map((item) => {
            const isCurrent = activeQuestionId === item.questionId;

            let tileStyle =
              "border-dashed border-[#C7C2B8] bg-[#FAF9F7] text-[#52525B] hover:border-[#18181B] dark:border-[#3F3F46] dark:bg-[#111113] dark:text-[#A1A1AA]";
            if (item.isFlagged) {
              tileStyle =
                "border-[#E04F33] bg-[#FDF2EF] text-[#E04F33] font-bold dark:bg-[#241614] dark:text-[#F4846E]";
            } else if (item.isAnswered) {
              tileStyle =
                "border-[#18181B] bg-[#18181B] text-white font-bold dark:border-[#F4F4F5] dark:bg-[#F4F4F5] dark:text-[#18181B]";
            }

            const statusParts: string[] = [];
            statusParts.push(item.isAnswered ? "answered" : "unanswered");
            if (item.isFlagged) statusParts.push("flagged");
            if (isCurrent) statusParts.push("current");

            return (
              <button
                key={item.questionId}
                type="button"
                onClick={() => onSelectQuestion(item.questionId)}
                aria-label={`Question ${item.questionNumber}, ${statusParts.join(", ")}`}
                aria-current={isCurrent ? "step" : undefined}
                className={`relative flex min-h-[44px] items-center justify-center rounded-xl border text-xs tabular-nums transition ${tileStyle} ${
                  isCurrent
                    ? "ring-2 ring-[#E04F33] ring-offset-2 dark:ring-offset-[#18181B]"
                    : ""
                }`}
              >
                <span>{item.questionNumber}</span>
                {item.isFlagged && (
                  <Flag
                    className="absolute right-1 top-1 h-2.5 w-2.5 fill-[#E04F33] text-[#E04F33]"
                    aria-hidden="true"
                  />
                )}
                {item.isFlagged && item.isAnswered && (
                  <span
                    className="absolute bottom-1 h-1.5 w-1.5 rounded-full bg-[#18181B] dark:bg-[#F4F4F5]"
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
