export interface ProfileEntitlement {
  is_pro?: boolean | null;
  pro_expires_at?: string | null;
}

export function getEffectiveProStatus(
  profile: ProfileEntitlement | null | undefined
): boolean {
  if (!profile?.is_pro) return false;
  if (!profile.pro_expires_at) return true;
  const expiresMs = Date.parse(profile.pro_expires_at);
  return Number.isFinite(expiresMs) && expiresMs > Date.now();
}
