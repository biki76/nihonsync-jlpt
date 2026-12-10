import { recordRewardedAdView } from '@/services/examService';
import type { RewardedAdProgress } from '@/types/jlpt';

export interface RewardedAdCallbacks {
  onCountdownTick?: (secondsLeft: number) => void;
}

/**
 * Runs a 3-second dev-mode rewarded ad flow in Expo Go and records the
 * verified view via Supabase RPC. Replace the timer block with
 * react-native-google-mobile-ads RewardedAd.show() in the EAS native build.
 */
export async function watchRewardedAdForExam(
  examId: string,
  callbacks?: RewardedAdCallbacks
): Promise<RewardedAdProgress> {
  const simulatedSeconds = 3;
  for (let sec = simulatedSeconds; sec > 0; sec -= 1) {
    callbacks?.onCountdownTick?.(sec);
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  callbacks?.onCountdownTick?.(0);
  return recordRewardedAdView(examId);
}
