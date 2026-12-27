import { redirect } from "next/navigation";
import { auth, currentUser } from "@clerk/nextjs/server";
import { createClient } from "@/utils/supabase/server";
import { GlobalHeader } from "@/components/layout/GlobalHeader";
import { MockTestCatalog } from "@/components/catalog/MockTestCatalog";
import { SEED_EXAMS } from "@/data/seedExams";
import type { Exam, SupportedLang, UserAttempt } from "@/types/jlpt";

export default async function DashboardPage() {
  const { userId } = await auth();
  if (!userId) {
    redirect("/sign-in");
  }

  const user = await currentUser();
  const userEmail = user?.primaryEmailAddress?.emailAddress ?? null;

  const supabase = await createClient();
  const { data: dbExams } = await supabase
    .from("exams")
    .select("*")
    .eq("is_published", true)
    .order("level", { ascending: false })
    .order("test_number", { ascending: true });

  const examMap = new Map<string, Exam>();
  for (const seed of SEED_EXAMS) {
    examMap.set(seed.exam_code, seed);
  }
  if (dbExams && dbExams.length > 0) {
    for (const row of dbExams as Exam[]) {
      examMap.set(row.exam_code, row);
    }
  }
  const allExams = Array.from(examMap.values());

  const initialIsPro = false;
  const initialLang: SupportedLang = "en";
  const dbAttempts: UserAttempt[] = [];

  return (
    <div className="min-h-screen bg-[#FAF9F7] text-[#0F172A] dark:bg-[#111113] dark:text-[#F4F4F5]">
      <GlobalHeader userEmail={userEmail} />

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8">
        <MockTestCatalog
          exams={allExams}
          attempts={dbAttempts}
          initialIsPro={initialIsPro}
          initialLang={initialLang}
          userEmail={userEmail}
        />
      </main>
    </div>
  );
}
