import { supabase } from '@/lib/supabase';

const MEDIA_BUCKET = 'jlpt-media';

export function resolveMediaUrl(pathOrUrl: string | null | undefined): string | null {
  if (!pathOrUrl) return null;
  const trimmed = pathOrUrl.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  const cleanPath = trimmed.replace(/^\/+/, '');
  const { data } = supabase.storage.from(MEDIA_BUCKET).getPublicUrl(cleanPath);
  return data?.publicUrl || null;
}
