import { supabase } from '@/lib/supabase';

export function resolveMediaUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;

  const cleaned = trimmed.replace(/^\/+/, '').replace(/^jlpt-media\//i, '');
  const { data } = supabase.storage.from('jlpt-media').getPublicUrl(cleaned);
  return data.publicUrl;
}
