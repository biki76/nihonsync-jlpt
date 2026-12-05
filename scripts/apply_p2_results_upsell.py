#!/usr/bin/env python3
"""
Adds a Personalized Post-Exam Weakest-Section Pro Recommendation card
to src/app/attempts/[attemptId]/results/page.tsx for Free-tier users.
"""

from pathlib import Path

p = Path("src/app/attempts/[attemptId]/results/page.tsx")
text = p.read_text(encoding="utf-8")


def replace_exact(src: str, old: str, new: str, label: str) -> str:
    if new in src:
        print(f"  [OK] {label} already applied")
        return src
    if old not in src:
        raise RuntimeError(f"Anchor not found for: {label}")
    print(f"  [PATCHED] {label}")
    return src.replace(old, new, 1)


# 1. Import ArrowRight, Crown, Sparkles
text = replace_exact(
    text,
    """import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  RotateCcw,
  Target,
  XCircle,
} from "lucide-react";""",
    """import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  Crown,
  RotateCcw,
  Sparkles,
  Target,
  XCircle,
} from "lucide-react";""",
    "lucide-react Pro card icons import",
)

# 2. Fetch is_pro & pro_expires_at alongside preferred_lang
text = replace_exact(
    text,
    """      supabase
        .from("profiles")
        .select("preferred_lang")
        .eq("id", user.id)
        .single(),""",
    """      supabase
        .from("profiles")
        .select("preferred_lang, is_pro, pro_expires_at")
        .eq("id", user.id)
        .single(),""",
    "Fetch is_pro & pro_expires_at from profiles",
)

# 3. Derive isProActive
text = replace_exact(
    text,
    '  const preferredLang = (profileData?.preferred_lang as SupportedLang) || "en";',
    '''  const preferredLang = (profileData?.preferred_lang as SupportedLang) || "en";
  const isProActive =
    Boolean(profileData?.is_pro) &&
    (!profileData?.pro_expires_at ||
      Date.parse(profileData.pro_expires_at) > Date.now());''',
    "Compute server-verified isProActive",
)

# 4. Compute weakest section right after failReasons
text = replace_exact(
    text,
    """    if (listeningScore < minListening) {
      failReasons.push(
        `Listening (${listeningScore}) was below the ${minListening} pt sectional minimum`
      );
    }
  }""",
    """    if (listeningScore < minListening) {
      failReasons.push(
        `Listening (${listeningScore}) was below the ${minListening} pt sectional minimum`
      );
    }
  }

  const sectionPerf = isSeparatedThreeScore
    ? [
        {
          name: "Language Knowledge (Vocabulary & Grammar)",
          score: scores.language_knowledge ?? scores.VOCAB ?? 0,
          max: 60,
          min: minimums.language_knowledge ?? 19,
        },
        {
          name: "Reading Comprehension",
          score: scores.reading ?? scores.GRAMMAR_READING ?? 0,
          max: 60,
          min: minimums.reading ?? 19,
        },
        {
          name: "Listening Comprehension",
          score: listeningScore,
          max: maxListening,
          min: minListening,
        },
      ]
    : [
        {
          name: "Language Knowledge & Reading",
          score: combinedLangReadScore,
          max: maxLangRead,
          min: minLangRead,
        },
        {
          name: "Listening Comprehension",
          score: listeningScore,
          max: maxListening,
          min: minListening,
        },
      ];

  const weakestSection = [...sectionPerf].sort(
    (a, b) => a.score / a.max - b.score / b.max
  )[0];""",
    "Compute weakestSection performance target",
)

# 5. Mount contextual Weakest-Section Pro Card below Sectional Breakdown (Free users only)
text = replace_exact(
    text,
    """            <ScoreBar
              label="Listening Comprehension"
              score={listeningScore}
              maxScore={maxListening}
              minRequired={minListening}
            />
          </div>
        </div>

        {/* Interactive 8-Language Answer Review Panel */}""",
    """            <ScoreBar
              label="Listening Comprehension"
              score={listeningScore}
              maxScore={maxListening}
              minRequired={minListening}
            />
          </div>
        </div>

        {/* Contextual Weakest-Section Practice Card (Free Tier Only) */}
        {!isProActive && weakestSection && (
          <div className="rounded-[16px] border border-[#E04F33]/35 bg-[#FDF2EF] p-5 shadow-xs dark:border-[#E04F33]/40 dark:bg-[#241614] sm:p-6">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <div className="flex items-start gap-3.5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#E04F33] text-white shadow-xs">
                  <Crown className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded-md bg-[#E04F33] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
                      <Sparkles className="h-3 w-3" aria-hidden="true" />
                      Targeted Next Step
                    </span>
                    <span className="text-xs font-bold tabular-nums text-[#E04F33]">
                      {weakestSection.name}: {weakestSection.score}/
                      {weakestSection.max} (min {weakestSection.min})
                    </span>
                  </div>

                  <h2 className="mt-1.5 text-sm font-extrabold text-[#18181B] dark:text-[#F4F4F5] sm:text-base">
                    {weakestSection.score < weakestSection.min
                      ? `Boost your ${weakestSection.name} past the ${weakestSection.min}-pt pass bar`
                      : `Turn your JLPT ${exam.level} pass into exam-day consistency`}
                  </h2>

                  <p className="mt-1 text-xs leading-relaxed text-[#52525B] dark:text-[#A1A1AA]">
                    You&apos;ve tested on the free starter mocks. Unlock 18 more
                    full-length JLPT {exam.level} exams (Tests 3–20) with timed{" "}
                    {weakestSection.name.toLowerCase()} sets, full Japanese
                    transcripts, and 8-language reviews in NihonSync Pro.
                  </p>
                </div>
              </div>

              <Link
                href="/dashboard"
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#E04F33] px-4 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-[#C83E24]"
              >
                <span>Explore JLPT {exam.level} Tests 3–20</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>
          </div>
        )}

        {/* Interactive 8-Language Answer Review Panel */}""",
    "Mount Personalized Weakest-Section Pro Card",
)

p.write_text(text, encoding="utf-8")
print("DONE: Patched results/page.tsx with Personalized Weakest-Section Pro Card.")
