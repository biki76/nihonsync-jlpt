import { NativeModules, Platform } from 'react-native';

interface StartIoNative {
  setConsent?: (granted: boolean) => void;
  showInterstitial?: () => void;
  showRewardedVideo?: () => Promise<boolean>;
}

const nativeAds: StartIoNative | undefined =
  Platform.OS === 'android' ? NativeModules.StartIoAds : undefined;

let adsConsentGranted = true;
let lastAdShownAt = 0;
const MIN_AD_COOLDOWN_MS = 120_000;

export function syncAdConsent(granted: boolean): void {
  adsConsentGranted = granted;
  try {
    nativeAds?.setConsent?.(granted);
  } catch {
    // Ignore on unsupported runtimes
  }
}

export function showPostExamAdIfFree(isPaidUser: boolean): void {
  if (isPaidUser || !adsConsentGranted || Platform.OS !== 'android') return;
  const now = Date.now();
  if (now - lastAdShownAt < MIN_AD_COOLDOWN_MS) return;
  lastAdShownAt = now;
  try {
    nativeAds?.showInterstitial?.();
  } catch {
    // Ignore if ad not ready
  }
}

export async function playStartIoRewardedVideo(): Promise<boolean> {
  if (Platform.OS !== 'android' || !nativeAds?.showRewardedVideo) {
    throw new Error('Rewarded video ads are only available in the installed Android app.');
  }
  return nativeAds.showRewardedVideo();
}
