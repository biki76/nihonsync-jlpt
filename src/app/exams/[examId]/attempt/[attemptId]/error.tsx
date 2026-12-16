"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle, Home, RotateCcw } from "lucide-react";

export default function ExamAttemptError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("ExamAttemptError boundary:", error);
  }, [error]);

  return (
    <main className="flex min-h-[80dvh] items-center justify-center bg-[#FAF9F7] px-4 py-12 dark:bg-[#111113]">
      <div className="w-full max-w-md rounded-[16px] border border-[#E6E2DA] bg-white p-6 text-center shadow-sm dark:border-[#2E2E32] dark:bg-[#18181B]">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#FDF2EF] text-[#E04F33] dark:bg-[#241614]">
          <AlertTriangle className="h-6 w-6" aria-hidden="true" />
        </div>
        <h1 className="mt-4 text-lg font-bold text-[#18181B] dark:text-[#F4F4F5]">
          Exam session interrupted
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-[#52525B] dark:text-[#A1A1AA]">
          Your answers and server timer are preserved. Tap Retry to reload the
          exam workspace.
        </p>
        <div className="mt-5 flex flex-col gap-2.5 sm:flex-row">
          <button
            type="button"
            onClick={() => reset()}
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#E04F33] px-4 py-2 text-sm font-bold text-white transition hover:bg-[#C83E24]"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            <span>Retry Exam</span>
          </button>
          <Link
            href="/dashboard"
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl border border-[#E6E2DA] px-4 py-2 text-sm font-semibold text-[#18181B] transition hover:border-[#E04F33] dark:border-[#2E2E32] dark:text-[#F4F4F5]"
          >
            <Home className="h-4 w-4" aria-hidden="true" />
            <span>Dashboard</span>
          </Link>
        </div>
      </div>
    </main>
  );
}
