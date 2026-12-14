const IS_DEV = typeof __DEV__ !== 'undefined' && __DEV__;

export function logAdminDiagnostic(context: string, err: unknown): void {
  if (IS_DEV) {
    console.log(`[NihonSync Diagnostic: ${context}]`, err);
  }
}

export function getSafeErrorMessage(
  err: unknown,
  fallback = 'Something went wrong. Please try again.'
): string {
  const raw =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : '';
  const msg = raw.toLowerCase();

  if (!msg) return fallback;
  if (msg.includes('already linked to another device')) {
    return 'This account is already linked to another device. Purchases cannot be shared across devices.';
  }
  if (msg.includes('invalid login credentials') || msg.includes('invalid_credentials')) {
    return 'Incorrect email or password.';
  }
  if (msg.includes('email not confirmed')) {
    return 'Please confirm your email address before signing in.';
  }
  if (msg.includes('already registered') || msg.includes('user_already_exists')) {
    return 'An account with this email already exists.';
  }
  if (msg.includes('rate_limit') || msg.includes('too many requests') || msg.includes('429')) {
    return 'Too many attempts. Please wait a moment and try again.';
  }
  if (msg.includes('mfa') || msg.includes('totp') || msg.includes('verification code')) {
    return 'Invalid or expired 6-digit authenticator code.';
  }
  if (msg.includes('network') || msg.includes('fetch') || msg.includes('timeout')) {
    return 'Network connection error. Check your internet and try again.';
  }
  if (msg.includes('jwt') || msg.includes('session') || msg.includes('unauthorized')) {
    return 'Your session has expired. Please sign in again.';
  }
  return fallback;
}
