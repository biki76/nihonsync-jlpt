import { recordRewardedAdView } from '@/services/examService';
import { playStartIoRewardedVideo } from '@/utils/ads';
import type { RewardedAdProgress } from '@/types/jlpt';

export interface RewardedAdCallbacks {
  onCountdownTick?: (secondsLeft: number) => void;
}

/**
 * Plays a real Start.io Rewarded Video ad and credits the view in Supabase
 * only after Start.io's native onVideoCompleted() callback fires.
 */
export async function watchRewardedAdForExam(
  examId: string,
  callbacks?: RewardedAdCallbacks
): Promise<RewardedAdProgress> {
  callbacks?.onCountdownTick?.(0);
  const completed = await playStartIoRewardedVideo();
  if (!completed) {
    throw new Error('Please watch the full video ad to earn unlock credit.');
  }
  return recordRewardedAdView(examId);
}
