import { redirect } from "next/navigation";
import { auth, currentUser } from "@clerk/nextjs/server";
import { createAdminClient } from "@/utils/supabase/admin";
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
  const admin = createAdminClient();

  // Auto-provision profile row for new Clerk users without overwriting existing settings
  await admin
    .from("profiles")
    .upsert({ id: userId }, { onConflict: "id", ignoreDuplicates: true });

  const [{ data: profile }, { data: dbExams }, { data: attemptsData }] =
    await Promise.all([
      admin
        .from("profiles")
        .select("is_pro, pro_expires_at, preferred_lang")
        .eq("id", userId)
        .maybeSingle(),
      admin
        .from("exams")
        .select("*")
        .eq("is_published", true)
        .order("level", { ascending: false })
        .order("test_number", { ascending: true }),
      admin
        .from("user_attempts")
        .select(
          "id, user_id, exam_id, status, current_section, started_at, section_started_at, completed_at, section_scores, total_score, passed, exams(exam_code, level, title, max_total_score)"
        )
        .eq("user_id", userId)
        .order("started_at", { ascending: false }),
    ]);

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

  const initialIsPro =
    Boolean(profile?.is_pro) &&
    (!profile?.pro_expires_at ||
      Date.parse(profile.pro_expires_at) > Date.now());
  const initialLang = (profile?.preferred_lang as SupportedLang) || "en";
  const dbAttempts = (attemptsData as unknown as UserAttempt[]) ?? [];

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
