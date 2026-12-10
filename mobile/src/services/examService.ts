import { supabase } from '@/lib/supabase';
import type {
  ExamAdUnlock,
  ExamRecord,
  ExamWithAccess,
  JlptLevel,
  RewardedAdProgress,
  UserAttempt,
} from '@/types/jlpt';

export async function fetchExamsWithAccess(
  level: JlptLevel,
  isPro: boolean
): Promise<ExamWithAccess[]> {
  const [{ data: exams, error: examsErr }, { data: unlocks, error: unlocksErr }] =
    await Promise.all([
      supabase
        .from('exams')
        .select('*')
        .eq('level', level)
        .eq('is_published', true)
        .order('test_number', { ascending: true }),
      supabase.from('exam_ad_unlocks').select('exam_id, ads_watched, unlocked_until'),
    ]);

  if (examsErr) throw new Error(examsErr.message);
  if (unlocksErr && unlocksErr.code !== 'PGRST116') {
    throw new Error(unlocksErr.message);
  }

  const unlockMap = new Map<string, ExamAdUnlock>();
  for (const row of (unlocks ?? []) as ExamAdUnlock[]) {
    unlockMap.set(row.exam_id, row);
  }

  const nowMs = Date.now();
  return ((exams ?? []) as ExamRecord[]).map((exam) => {
    const unlock = unlockMap.get(exam.id);
    const unlockedMs = unlock?.unlocked_until ? Date.parse(unlock.unlocked_until) : 0;
    const hasActiveAdUnlock = unlockedMs > nowMs;
    return {
      ...exam,
      ads_watched: hasActiveAdUnlock ? 3 : (unlock?.ads_watched ?? 0),
      unlocked_until: hasActiveAdUnlock ? (unlock?.unlocked_until ?? null) : null,
      has_active_ad_unlock: hasActiveAdUnlock,
      can_start: !exam.is_premium || isPro || hasActiveAdUnlock,
    };
  });
}

export async function recordRewardedAdView(examId: string): Promise<RewardedAdProgress> {
  const { data, error } = await supabase.rpc('record_rewarded_ad_view', {
    p_exam_id: examId,
  });
  if (error) throw new Error(error.message);
  return data as RewardedAdProgress;
}

export async function startExamAttempt(examId: string): Promise<UserAttempt> {
  const { data, error } = await supabase.rpc('start_exam_attempt', {
    p_exam_id: examId,
  });
  if (error) throw new Error(error.message);
  return data as UserAttempt;
}

export async function submitCurrentSection(attemptId: string): Promise<UserAttempt> {
  const { data, error } = await supabase.rpc('submit_current_section', {
    p_attempt_id: attemptId,
  });
  if (error) throw new Error(error.message);
  return data as UserAttempt;
}

export async function gradeAndCompleteAttempt(attemptId: string): Promise<UserAttempt> {
  const { data, error } = await supabase.rpc('grade_and_complete_attempt', {
    p_attempt_id: attemptId,
  });
  if (error) throw new Error(error.message);
  return data as UserAttempt;
}
