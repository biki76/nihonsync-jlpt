import { supabase } from '@/lib/supabase';
import { getSafeErrorMessage, logAdminDiagnostic } from '@/utils/safeError';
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
  isPro: boolean,
  unlockedLevels: JlptLevel[] = []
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

  if (examsErr) {
    logAdminDiagnostic('fetchExamsWithAccess:exams', examsErr);
    throw new Error(getSafeErrorMessage(examsErr, 'Unable to load exams right now.'));
  }
  if (unlocksErr && unlocksErr.code !== 'PGRST116') {
    logAdminDiagnostic('fetchExamsWithAccess:unlocks', unlocksErr);
    throw new Error(getSafeErrorMessage(unlocksErr, 'Unable to load exam access status.'));
  }

  const unlockMap = new Map<string, ExamAdUnlock>();
  for (const row of (unlocks ?? []) as ExamAdUnlock[]) {
    unlockMap.set(row.exam_id, row);
  }

  const hasLevelUnlock = isPro || unlockedLevels.includes(level);
  const nowMs = Date.now();

  return ((exams ?? []) as ExamRecord[]).map((exam) => {
    const unlock = unlockMap.get(exam.id);
    const unlockedMs = unlock?.unlocked_until ? Date.parse(unlock.unlocked_until) : 0;
    const isAdEligible = exam.test_number === 2 || exam.test_number === 3;
    const hasActiveAdUnlock = isAdEligible && unlockedMs > nowMs;
    const expiredAdUnlock = unlockedMs > 0 && unlockedMs <= nowMs;
    const isFreeFirstSet = exam.test_number === 1;
    return {
      ...exam,
      is_premium: !isFreeFirstSet,
      ads_watched: hasActiveAdUnlock ? 3 : expiredAdUnlock ? 0 : (unlock?.ads_watched ?? 0),
      unlocked_until: hasActiveAdUnlock ? (unlock?.unlocked_until ?? null) : null,
      has_active_ad_unlock: hasActiveAdUnlock,
      can_start: isFreeFirstSet || hasLevelUnlock || hasActiveAdUnlock,
    };
  });
}

export async function recordRewardedAdView(examId: string): Promise<RewardedAdProgress> {
  const { data, error } = await supabase.rpc('record_rewarded_ad_view', {
    p_exam_id: examId,
  });
  if (error) {
    logAdminDiagnostic('recordRewardedAdView', error);
    throw new Error(getSafeErrorMessage(error, 'Unable to verify rewarded ad. Try again.'));
  }
  return data as RewardedAdProgress;
}

export async function startExamAttempt(examId: string): Promise<UserAttempt> {
  const { data, error } = await supabase.rpc('start_exam_attempt', {
    p_exam_id: examId,
  });
  if (error) {
    logAdminDiagnostic('startExamAttempt', error);
    throw new Error(getSafeErrorMessage(error, 'Unable to start exam. Please try again.'));
  }
  return data as UserAttempt;
}

export async function submitCurrentSection(attemptId: string): Promise<UserAttempt> {
  const { data, error } = await supabase.rpc('submit_current_section', {
    p_attempt_id: attemptId,
  });
  if (error) {
    logAdminDiagnostic('submitCurrentSection', error);
    throw new Error(getSafeErrorMessage(error, 'Unable to submit section. Check your connection.'));
  }
  return data as UserAttempt;
}

export async function gradeAndCompleteAttempt(attemptId: string): Promise<UserAttempt> {
  const { data, error } = await supabase.rpc('grade_and_complete_attempt', {
    p_attempt_id: attemptId,
  });
  if (error) {
    logAdminDiagnostic('gradeAndCompleteAttempt', error);
    throw new Error(getSafeErrorMessage(error, 'Unable to grade attempt. Check your connection.'));
  }
  return data as UserAttempt;
}
