import type { JlptLevel } from '@/types/jlpt';

export type PlanCode = JlptLevel | 'ALL';

export interface RegionCurrency {
  code: string;
  symbol: string;
  country: string;
  isBangladesh: boolean;
  prices: Record<PlanCode, number>;
}

const REGIONS: Record<'BD' | 'IN' | 'JP' | 'VN' | 'ID' | 'GLOBAL', RegionCurrency> = {
  BD: {
    code: 'BDT',
    symbol: '৳',
    country: 'Bangladesh',
    isBangladesh: true,
    prices: { N5: 99, N4: 129, N3: 149, N2: 179, N1: 199, ALL: 499 },
  },
  IN: {
    code: 'INR',
    symbol: '₹',
    country: 'India',
    isBangladesh: false,
    prices: { N5: 79, N4: 99, N3: 129, N2: 149, N1: 179, ALL: 399 },
  },
  JP: {
    code: 'JPY',
    symbol: '¥',
    country: 'Japan',
    isBangladesh: false,
    prices: { N5: 150, N4: 200, N3: 250, N2: 300, N1: 350, ALL: 750 },
  },
  VN: {
    code: 'VND',
    symbol: '₫',
    country: 'Vietnam',
    isBangladesh: false,
    prices: { N5: 25000, N4: 35000, N3: 45000, N2: 55000, N1: 65000, ALL: 129000 },
  },
  ID: {
    code: 'IDR',
    symbol: 'Rp',
    country: 'Indonesia',
    isBangladesh: false,
    prices: { N5: 15000, N4: 22000, N3: 29000, N2: 35000, N1: 42000, ALL: 79000 },
  },
  GLOBAL: {
    code: 'USD',
    symbol: '$',
    country: 'International',
    isBangladesh: false,
    prices: { N5: 0.99, N4: 1.49, N3: 1.99, N2: 2.49, N1: 2.99, ALL: 4.99 },
  },
};

export function detectRegionCurrency(): RegionCurrency {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    const locale = Intl.DateTimeFormat().resolvedOptions().locale || '';
    if (tz.includes('Dhaka') || locale.endsWith('-BD') || locale.startsWith('bn')) return REGIONS.BD;
    if (tz.includes('Kolkata') || locale.endsWith('-IN')) return REGIONS.IN;
    if (tz.includes('Tokyo') || locale.endsWith('-JP')) return REGIONS.JP;
    if (tz.includes('Ho_Chi_Minh') || tz.includes('Saigon') || locale.endsWith('-VN')) return REGIONS.VN;
    if (tz.includes('Jakarta') || locale.endsWith('-ID')) return REGIONS.ID;
  } catch {
    // Fallback to global
  }
  return REGIONS.GLOBAL;
}

export function formatPlanPrice(region: RegionCurrency, plan: PlanCode): string {
  const val = region.prices[plan];
  if (region.code === 'USD') return `${region.symbol}${val.toFixed(2)}`;
  return `${region.symbol}${val.toLocaleString()}`;
}

export const BD_PAYMENT_ACCOUNTS = {
  bkash: {
    label: 'bKash (Send Money)',
    number: '01856872576',
    note: 'bKash Personal · Send Money / Bangla QR',
  },
  rocket: {
    label: 'Rocket / DBBL / NexusPay',
    number: '017770781253',
    holder: 'MD BIKI AKRAM',
    note: 'Dutch-Bangla Bank · Rocket / NexusPay / Bangla QR',
  },
};
