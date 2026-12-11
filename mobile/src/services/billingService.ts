export type ProPlanId = 'monthly' | 'yearly';

export interface ProPlanOption {
  id: ProPlanId;
  title: string;
  priceLabel: string;
  cadenceLabel: string;
  badge?: string;
}

export const PRO_PLANS: ProPlanOption[] = [
  {
    id: 'yearly',
    title: 'Annual Pro',
    priceLabel: '$39.99',
    cadenceLabel: 'per year · $3.33/mo',
    badge: 'SAVE 33%',
  },
  {
    id: 'monthly',
    title: 'Monthly Pro',
    priceLabel: '$4.99',
    cadenceLabel: 'per month · cancel anytime',
  },
];

export interface PurchaseResult {
  status: 'not_configured' | 'purchased' | 'cancelled';
  message: string;
}

/**
 * Store-billing adapter.
 * Currently runs in preview mode (Expo Go compatible).
 * Plug in react-native-purchases (RevenueCat) here once Google Play /
 * App Store subscription products are created.
 */
export async function purchaseProPlan(planId: ProPlanId): Promise<PurchaseResult> {
  return {
    status: 'not_configured',
    message: `In-app checkout for ${planId} Pro will go live once Google Play & App Store billing is connected. Pro accounts activated on the web sync here automatically.`,
  };
}
