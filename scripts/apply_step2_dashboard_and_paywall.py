#!/usr/bin/env python3
"""
Step 2 & 3 Patch:
  1. Makes Interactive Furigana & 8-Language Preview collapsible (closed by default)
     so Mock Tests #01-#02 appear immediately above the fold on mobile.
  2. Removes client-only fake setIsPro(true) demo bypass (NS-002 compliance).
  3. Fixes remaining dark:bg-[#E04F33]/15 sample tint to solid dark:bg-[#241614].
"""

from pathlib import Path

p = Path("src/components/catalog/MockTestCatalog.tsx")
text = p.read_text(encoding="utf-8")


def replace_exact(src: str, old: str, new: str, label: str) -> str:
    if new in src:
        print(f"  [OK] {label} already applied")
        return src
    if old not in src:
        raise RuntimeError(f"Anchor not found for: {label}")
    print(f"  [PATCHED] {label}")
    return src.replace(old, new, 1)


# 1. Add ChevronDown, ChevronUp imports
text = replace_exact(
    text,
    'import { BookOpen, CheckCircle2, Crown, Sparkles } from "lucide-react";',
    'import { BookOpen, CheckCircle2, ChevronDown, ChevronUp, Crown, Sparkles } from "lucide-react";',
    "Chevron icons import",
)

# 2. Remove mutable client-only isPro state & add showSamplePreview toggle
text = replace_exact(
    text,
    """  const [selectedLevel, setSelectedLevel] = useState<JlptLevel>("N5");
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("all");
  const [isPro, setIsPro] = useState<boolean>(initialIsPro);
  const [paywallExam, setPaywallExam] = useState<Exam | null>(null);
  const [sampleChoice, setSampleChoice] = useState<number | null>(null);""",
    """  const [selectedLevel, setSelectedLevel] = useState<JlptLevel>("N5");
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("all");
  const isPro = initialIsPro;
  const [paywallExam, setPaywallExam] = useState<Exam | null>(null);
  const [sampleChoice, setSampleChoice] = useState<number | null>(null);
  const [showSamplePreview, setShowSamplePreview] = useState<boolean>(false);""",
    "Server-authoritative isPro + collapsible sample state",
)

# 3. Convert Interactive Furigana Preview into compact collapsible accordion
text = replace_exact(
    text,
    """      {/* Interactive Furigana & 8-Language Sample Preview Card */}
      <div className="mb-8 rounded-[16px] border border-[#E5E2DC] bg-white p-5 shadow-xs dark:border-[#27272A] dark:bg-[#18181B]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-[#E04F33]">
            <BookOpen className="h-4 w-4 shrink-0" />
            <span>
              {t.sampleHeader} ({selectedLevel})
            </span>
          </div>
          <span className="rounded-md bg-[#F3F2EE] px-2.5 py-1 text-[11px] font-bold text-[#475569] dark:bg-[#222226] dark:text-[#A1A1AA]">
            {sampleQuestion.section_code}
          </span>
        </div>

        <JapaneseHtmlText
          html={sampleQuestion.prompt_html}
          className="mt-3 text-base font-medium text-[#0F172A] dark:text-[#F4F4F5] sm:text-lg"
        />

        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          {sampleQuestion.options.map((opt: QuestionOption, idx: number) => {
            const letter = ["A", "B", "C", "D"][idx] ?? String(opt.index);
            const chosen = sampleChoice === opt.index;
            const isCorrect = opt.index === sampleQuestion.correct_option;

            let cardStyle =
              "border border-[#E5E2DC] bg-[#FAF9F7] hover:border-[#E04F33] dark:border-[#27272A] dark:bg-[#111113]";
            if (sampleChoice !== null && isCorrect) {
              cardStyle =
                "border-[1.5px] border-[#15803D] bg-[#F0FDF4] text-[#14532D] dark:bg-[#15803D]/15 dark:text-[#86EFAC]";
            } else if (chosen && !isCorrect) {
              cardStyle =
                "border-[1.5px] border-[#E04F33] bg-[#FDF2EF] text-[#E04F33] dark:bg-[#E04F33]/15";
            }

            return (
              <button
                key={opt.index}
                type="button"
                onClick={() => setSampleChoice(opt.index)}
                className={`flex min-h-[46px] items-center justify-between rounded-xl px-3.5 py-2.5 text-left transition ${cardStyle}`}
              >
                <div className="flex items-center gap-2.5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-white text-xs font-extrabold text-[#0F172A] shadow-2xs dark:bg-[#18181B] dark:text-[#F4F4F5]">
                    {letter}
                  </span>
                  <JapaneseHtmlText
                    as="span"
                    html={opt.text}
                    className="text-sm font-medium"
                  />
                </div>
                {sampleChoice !== null && isCorrect && (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-[#15803D]" />
                )}
              </button>
            );
          })}
        </div>

        {sampleChoice !== null && (
          <div className="mt-3.5 rounded-xl border border-[#E04F33]/30 bg-[#FDF2EF] p-3.5 text-xs leading-relaxed text-[#0F172A] dark:bg-[#241614] dark:text-[#F4F4F5]">
            <span className="font-extrabold text-[#E04F33]">
              [{activeLang.toUpperCase()}] Explanation:{" "}
            </span>
            <span>{sampleExplanation}</span>
          </div>
        )}
      </div>""",
    """      {/* Collapsible Interactive Furigana & 8-Language Sample Preview */}
      <div className="mb-5 rounded-[16px] border border-[#E5E2DC] bg-white shadow-xs dark:border-[#27272A] dark:bg-[#18181B]">
        <button
          type="button"
          onClick={() => setShowSamplePreview((v) => !v)}
          aria-expanded={showSamplePreview}
          className="flex min-h-[48px] w-full items-center justify-between gap-2 px-4 py-3 text-left transition hover:bg-[#FAF9F7] dark:hover:bg-[#222226]/50"
        >
          <div className="flex min-w-0 items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-[#E04F33]">
            <BookOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="truncate">
              {t.sampleHeader} ({selectedLevel})
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span className="hidden rounded-md bg-[#F3F2EE] px-2 py-0.5 text-[11px] font-bold text-[#52525B] dark:bg-[#222226] dark:text-[#A1A1AA] sm:inline-block">
              {sampleQuestion.section_code}
            </span>
            <span className="inline-flex items-center gap-1 text-xs font-bold text-[#52525B] dark:text-[#A1A1AA]">
              <span>{showSamplePreview ? "Hide" : "Try"}</span>
              {showSamplePreview ? (
                <ChevronUp className="h-4 w-4" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
              )}
            </span>
          </div>
        </button>

        {showSamplePreview && (
          <div className="border-t border-[#E5E2DC] p-4 dark:border-[#27272A] sm:p-5">
            <JapaneseHtmlText
              html={sampleQuestion.prompt_html}
              className="text-base font-medium text-[#18181B] dark:text-[#F4F4F5] sm:text-lg"
            />

            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              {sampleQuestion.options.map((opt: QuestionOption, idx: number) => {
                const letter = ["A", "B", "C", "D"][idx] ?? String(opt.index);
                const chosen = sampleChoice === opt.index;
                const isCorrect = opt.index === sampleQuestion.correct_option;

                let cardStyle =
                  "border border-[#E5E2DC] bg-[#FAF9F7] hover:border-[#E04F33] dark:border-[#27272A] dark:bg-[#111113]";
                if (sampleChoice !== null && isCorrect) {
                  cardStyle =
                    "border-[1.5px] border-[#15803D] bg-[#F0FDF4] text-[#14532D] dark:bg-[#15803D]/15 dark:text-[#86EFAC]";
                } else if (chosen && !isCorrect) {
                  cardStyle =
                    "border-[1.5px] border-[#E04F33] bg-[#FDF2EF] text-[#E04F33] dark:bg-[#241614]";
                }

                return (
                  <button
                    key={opt.index}
                    type="button"
                    onClick={() => setSampleChoice(opt.index)}
                    className={`flex min-h-[46px] items-center justify-between rounded-xl px-3.5 py-2.5 text-left transition ${cardStyle}`}
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-white text-xs font-extrabold text-[#18181B] shadow-2xs dark:bg-[#18181B] dark:text-[#F4F4F5]">
                        {letter}
                      </span>
                      <JapaneseHtmlText
                        as="span"
                        html={opt.text}
                        className="text-sm font-medium"
                      />
                    </div>
                    {sampleChoice !== null && isCorrect && (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-[#15803D]" />
                    )}
                  </button>
                );
              })}
            </div>

            {sampleChoice !== null && (
              <div className="mt-3.5 rounded-xl border border-[#E04F33]/30 bg-[#FDF2EF] p-3.5 text-xs leading-relaxed text-[#18181B] dark:bg-[#241614] dark:text-[#F4F4F5]">
                <span className="font-extrabold text-[#E04F33]">
                  [{activeLang.toUpperCase()}] Explanation:{" "}
                </span>
                <span>{sampleExplanation}</span>
              </div>
            )}
          </div>
        )}
      </div>""",
    "Collapsible Furigana & 8-Language Preview",
)

# 4. Remove onUnlockDemo bypass from PaywallModal mount
text = replace_exact(
    text,
    """      {/* Pro Unlock Modal */}
      {paywallExam && (
        <PaywallModal
          exam={paywallExam}
          badge={t.modalBadge}
          title={t.modalTitle}
          subtitle={t.modalSubtitle}
          ctaLabel={t.modalCta}
          laterLabel={t.modalLater}
          onClose={() => setPaywallExam(null)}
          onUnlockDemo={() => {
            setIsPro(true);
            setPaywallExam(null);
          }}
        />
      )}""",
    """      {/* Pro Unlock Modal */}
      {paywallExam && (
        <PaywallModal
          exam={paywallExam}
          badge={t.modalBadge}
          title={t.modalTitle}
          subtitle={t.modalSubtitle}
          ctaLabel={t.modalCta}
          laterLabel={t.modalLater}
          onClose={() => setPaywallExam(null)}
        />
      )}""",
    "Remove client-only onUnlockDemo bypass",
)

p.write_text(text, encoding="utf-8")
print("\nDONE: Applied Step 2 (Dashboard above-the-fold) & Step 3 (Paywall Blueprint).")
