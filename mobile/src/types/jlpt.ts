export type JlptLevel = 'N5' | 'N4' | 'N3' | 'N2' | 'N1';
export type SupportedLang = 'en' | 'bn' | 'hi' | 'id' | 'th' | 'vi' | 'zh' | 'ko';

export interface UserProfile {
  id: string;
  is_pro: boolean;
  pro_expires_at: string | null;
  preferred_lang: SupportedLang;
  updated_at: string;
}

export interface ExamRecord {
  id: string;
  exam_code: string;
  level: JlptLevel;
  test_number: number;
  title: string;
  is_premium: boolean;
  total_time_minutes: number;
  total_score_required: number;
  max_total_score: number;
  sectional_minimums: Record<string, number>;
  is_published: boolean;
}

export interface ExamAdUnlock {
  exam_id: string;
  ads_watched: number;
  unlocked_until: string | null;
}

export interface RewardedAdProgress {
  ads_watched: number;
  required_ads: number;
  is_unlocked: boolean;
  unlocked_until: string | null;
}

export interface ExamWithAccess extends ExamRecord {
  ads_watched: number;
  unlocked_until: string | null;
  has_active_ad_unlock: boolean;
  can_start: boolean;
}

export interface UserAttempt {
  id: string;
  user_id: string;
  exam_id: string;
  status: 'in_progress' | 'completed';
  current_section: number;
  started_at: string;
  section_started_at: string;
  completed_at: string | null;
  section_scores: Record<string, number> | null;
  total_score: number | null;
  passed: boolean | null;
}
