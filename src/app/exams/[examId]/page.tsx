import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import {
  ArrowLeft,
  Award,
  Clock,
  Crown,
  Headphones,
  Lock,
  PlayCircle,
  ShieldAlert,
  ShieldCheck,
  Timer,
} from "lucide-react";
import { auth } from "@clerk/nextjs/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { startExamAttempt } from "@/app/actions/examActions";
import { AudioCheckButton } from "@/components/exam/AudioCheckButton";
import type { Exam, ExamSection } from "@/types/jlpt";

interface ExamBriefingPageProps {
  params: Promise<{ examId: string }>;
}

function formatMinLabel(key: string): string {
  return key
    .split("_")
    .map((w) => (w === "and" ? "&" : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(" ");
}

export default async function ExamBriefingPage({
  params,
}: ExamBriefingPageProps) {
  const { examId } = await params;
  const supabase = createAdminClient();

  const { userId } = await auth();
  const user = userId ? { id: userId } : null;

  if (!user) {
    redirect("/sign-in");
  }

  const [
    { data: examData },
    { data: sectionsData },
    { data: profile },
    { data: activeAttempt },
  ] = await Promise.all([
    supabase
      .from("exams")
      .select("*")
      .eq("id", examId)
      .eq("is_published", true)
      .single(),
    supabase
      .from("exam_sections")
      .select("*")
      .eq("exam_id", examId)
      .order("section_number", { ascending: true }),
    supabase
      .from("profiles")
      .select("is_pro, pro_expires_at")
      .eq("id", user.id)
      .single(),
    supabase
      .from("user_attempts")
      .select("id, current_section")
      .eq("user_id", user.id)
      .eq("exam_id", examId)
      .eq("status", "in_progress")
      .order("started_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  if (!examData) {
    notFound();
  }

  const exam = examData as Exam;
  const sections = (sectionsData as ExamSection[]) ?? [];
  const isPro =
    Boolean(profile?.is_pro) &&
    (!profile?.pro_expires_at ||
      Date.parse(profile.pro_expires_at) > Date.now());
  const isLocked = exam.is_premium && !isPro;

  const startAction = startExamAttempt.bind(null, exam.id);

  return (
    <div className="min-h-screen bg-[#FAF9F7] text-[#18181B] dark:bg-[#111113] dark:text-[#F4F4F5]">
      <header className="sticky top-0 z-20 border-b border-[#E6E2DA] bg-white/95 backdrop-blur dark:border-[#2E2E32] dark:bg-[#18181B]/95">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-2 px-4 py-3 sm:px-6">
          <Link
            href="/dashboard"
            className="inline-flex min-h-[44px] items-center gap-1.5 text-xs font-bold text-[#52525B] transition hover:text-[#E04F33] dark:text-[#A1A1AA]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Back to Catalog</span>
          </Link>
          <span className="truncate text-xs font-bold uppercase tracking-wider text-[#52525B] dark:text-[#A1A1AA]">
            {exam.exam_code}
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
        {/* Exam Header & Dual-Condition Pass Rules */}
        <div className="rounded-[16px] border border-[#E6E2DA] bg-white p-5 shadow-xs dark:border-[#2E2E32] dark:bg-[#18181B] sm:p-6">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-lg bg-[#18181B] px-2.5 py-1 text-xs font-bold text-white dark:bg-[#F4F4F5] dark:text-[#18181B]">
              JLPT {exam.level}
            </span>
            {exam.is_premium ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#FDF2EF] px-2.5 py-1 text-xs font-bold text-[#E04F33] dark:bg-[#241614]">
                <Crown className="h-3 w-3" aria-hidden="true" /> NihonSync Pro
              </span>
            ) : (
              <span className="rounded-full border border-[#E6E2DA] bg-[#F3F1ED] px-2.5 py-1 text-xs font-bold text-[#18181B] dark:border-[#2E2E32] dark:bg-[#27272A] dark:text-[#F4F4F5]">
                Free Mock Test
              </span>
            )}
          </div>

          <h1 className="mt-3 text-2xl font-bold text-[#18181B] dark:text-[#F4F4F5] sm:text-3xl">
            {exam.title}
          </h1>

          <div className="mt-5 grid gap-3 tabular-nums sm:grid-cols-3">
            <div className="rounded-xl border border-[#E6E2DA] bg-[#FAF9F7] p-3.5 dark:border-[#2E2E32] dark:bg-[#111113]">
              <div className="flex items-center gap-1.5 text-xs text-[#52525B] dark:text-[#A1A1AA]">
                <Clock className="h-3.5 w-3.5 text-[#E04F33]" aria-hidden="true" />
                <span>Total Duration</span>
              </div>
              <p className="mt-1 text-lg font-bold">
                {exam.total_time_minutes} mins
              </p>
            </div>

            <div className="rounded-xl border border-[#E6E2DA] bg-[#FAF9F7] p-3.5 dark:border-[#2E2E32] dark:bg-[#111113]">
              <div className="flex items-center gap-1.5 text-xs text-[#52525B] dark:text-[#A1A1AA]">
                <Award className="h-3.5 w-3.5 text-[#E04F33]" aria-hidden="true" />
                <span>Overall Pass Mark</span>
              </div>
              <p className="mt-1 text-lg font-bold">
                {exam.total_score_required} / {exam.max_total_score} pts
              </p>
            </div>

            <div className="rounded-xl border border-[#E6E2DA] bg-[#FAF9F7] p-3.5 dark:border-[#2E2E32] dark:bg-[#111113]">
              <div className="flex items-center gap-1.5 text-xs text-[#52525B] dark:text-[#A1A1AA]">
                <ShieldAlert className="h-3.5 w-3.5 text-[#E04F33]" aria-hidden="true" />
                <span>Sectional Minimums</span>
              </div>
              <div className="mt-1 space-y-0.5 text-xs font-semibold">
                {Object.entries(exam.sectional_minimums || {}).map(([k, v]) => (
                  <div key={k}>
                    {formatMinLabel(k)}: &ge;{v} pts
                  </div>
                ))}
              </div>
            </div>
          </div>

          <p className="mt-3.5 rounded-xl border border-[#E6E2DA] bg-[#FAF9F7] px-3.5 py-2.5 text-xs leading-relaxed text-[#52525B] dark:border-[#2E2E32] dark:bg-[#111113] dark:text-[#A1A1AA]">
            <strong className="font-bold text-[#18181B] dark:text-[#F4F4F5]">
              Dual-Condition JLPT Pass Rule:
            </strong>{" "}
            To earn{" "}
            <span className="whitespace-nowrap font-jp font-bold text-[#18181B] dark:text-[#F4F4F5]">
              合格 (Passed)
            </span>
            , you must reach <strong>both</strong> the overall pass mark (
            {exam.total_score_required}/{exam.max_total_score}) and every
            sectional minimum above. Scores are simulated practice estimates.
          </p>
        </div>

        {/* Section Breakdown + Audio Check */}
        <div className="rounded-[16px] border border-[#E6E2DA] bg-white p-5 shadow-xs dark:border-[#2E2E32] dark:bg-[#18181B] sm:p-6">
          <h2 className="text-base font-bold">
            Exam Structure &amp; Timed Sections
          </h2>
          <p className="mt-1 text-xs text-[#52525B] dark:text-[#A1A1AA]">
            Complete all {sections.length} phases in order. Your progress saves
            automatically as you answer.
          </p>

          <div className="mt-4 divide-y divide-[#E6E2DA] rounded-xl border border-[#E6E2DA] dark:divide-[#2E2E32] dark:border-[#2E2E32]">
            {sections.map((sec) => (
              <div
                key={sec.id}
                className="flex flex-col justify-between gap-2 p-4 sm:flex-row sm:items-center"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md bg-[#F3F1ED] px-2 py-0.5 text-xs font-bold text-[#18181B] dark:bg-[#27272A] dark:text-[#F4F4F5]">
                      Section {sec.section_number}
                    </span>
                    <span lang="ja" className="font-jp text-sm font-bold">
                      {sec.section_title_ja}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-[#52525B] dark:text-[#A1A1AA]">
                    {sec.section_title_en}
                  </p>
                </div>

                <div className="inline-flex items-center gap-1.5 text-xs font-bold tabular-nums text-[#E04F33]">
                  <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{sec.time_limit_minutes} minutes</span>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-5">
            <AudioCheckButton />
          </div>
        </div>

        {/* 3-Rule Exam Room Contract + Start Action (or Pro Lock Card) */}
        {isLocked ? (
          <div className="rounded-[16px] border border-[#E04F33]/40 bg-[#FDF2EF] p-6 shadow-xs dark:border-[#E04F33]/40 dark:bg-[#241614]">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#E04F33] text-white">
                <Lock className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="flex-1">
                <h3 className="text-base font-bold text-[#18181B] dark:text-[#F4F4F5]">
                  NihonSync Pro Upgrade Required
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-[#52525B] dark:text-[#A1A1AA]">
                  Mock Tests 1 and 2 are free for all learners. Mock Test{" "}
                  {exam.test_number} ({exam.exam_code}) is part of the NihonSync
                  Pro library (Tests 3–20 across N5–N1).
                </p>
                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <Link
                    href="/dashboard"
                    className="inline-flex min-h-[44px] items-center rounded-xl bg-[#E04F33] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#C83E24]"
                  >
                    Return to Mock Test Catalog
                  </Link>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="rounded-[16px] border border-[#E6E2DA] bg-white p-5 shadow-xs dark:border-[#2E2E32] dark:bg-[#18181B] sm:p-6">
            <h2 className="text-sm font-bold text-[#18181B] dark:text-[#F4F4F5]">
              Before You Enter — Exam Room Rules
            </h2>

            <ul className="mt-3.5 grid gap-3 sm:grid-cols-3">
              <li className="rounded-xl border border-[#E6E2DA] bg-[#FAF9F7] p-3.5 dark:border-[#2E2E32] dark:bg-[#111113]">
                <div className="flex items-center gap-2 text-xs font-bold text-[#18181B] dark:text-[#F4F4F5]">
                  <ShieldCheck className="h-4 w-4 shrink-0 text-[#E04F33]" aria-hidden="true" />
                  <span>One-Way Sections</span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-[#52525B] dark:text-[#A1A1AA]">
                  Once you submit a section or time reaches 00:00, it locks
                  permanently and moves to the next section.
                </p>
              </li>

              <li className="rounded-xl border border-[#E6E2DA] bg-[#FAF9F7] p-3.5 dark:border-[#2E2E32] dark:bg-[#111113]">
                <div className="flex items-center gap-2 text-xs font-bold text-[#18181B] dark:text-[#F4F4F5]">
                  <Timer className="h-4 w-4 shrink-0 text-[#E04F33]" aria-hidden="true" />
                  <span>Server-Backed Timer</span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-[#52525B] dark:text-[#A1A1AA]">
                  The timer runs on the server even if you refresh or close the
                  tab. Answers sync automatically and queue safely if offline.
                </p>
              </li>

              <li className="rounded-xl border border-[#E6E2DA] bg-[#FAF9F7] p-3.5 dark:border-[#2E2E32] dark:bg-[#111113]">
                <div className="flex items-center gap-2 text-xs font-bold text-[#18181B] dark:text-[#F4F4F5]">
                  <Headphones className="h-4 w-4 shrink-0 text-[#E04F33]" aria-hidden="true" />
                  <span>Authentic Listening</span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-[#52525B] dark:text-[#A1A1AA]">
                  Section 3 allows up to 2 plays per clip with scrubbing locked
                  (pausing won&apos;t use a play). Full controls &amp; transcripts
                  unlock in Review.
                </p>
              </li>
            </ul>

            <form action={startAction} className="mt-5">
              <button
                type="submit"
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#E04F33] px-6 py-3 text-sm font-bold text-white shadow-xs transition hover:bg-[#C83E24] sm:w-auto"
              >
                <PlayCircle className="h-4 w-4" aria-hidden="true" />
                <span>
                  {activeAttempt
                    ? `Resume Exam (Section ${activeAttempt.current_section})`
                    : "Start Timed Exam Now"}
                </span>
              </button>
            </form>
          </div>
        )}
      </main>
    </div>
  );
}
