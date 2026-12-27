import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import * as SecureStore from 'expo-secure-store';
import type { Session, User } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { getSafeErrorMessage, logAdminDiagnostic } from '@/utils/safeError';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';

WebBrowser.maybeCompleteAuthSession();
import type { JlptLevel, SupportedLang, UserProfile } from '@/types/jlpt';

export interface MfaEnrollInfo {
  factorId: string;
  secret: string;
  uri: string;
}

type ExtendedProfile = UserProfile & {
  unlocked_levels?: JlptLevel[];
  active_device_id?: string | null;
};

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  profile: ExtendedProfile | null;
  hasActivePro: boolean;
  unlockedLevels: JlptLevel[];
  hasLevelAccess: (level: JlptLevel) => boolean;
  isLoading: boolean;
  mfaRequired: boolean;
  mfaEnabled: boolean;
  signIn: (email: string, password: string) => Promise<{ mfaRequired: boolean }>;
  signInWithOAuth: (provider: 'google' | 'facebook') => Promise<{ mfaRequired: boolean }>;
  signUp: (email: string, password: string) => Promise<{ needsEmailConfirm: boolean }>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  updatePreferredLang: (lang: SupportedLang) => Promise<void>;
  enrollMfa: () => Promise<MfaEnrollInfo>;
  verifyMfaEnrollment: (factorId: string, code: string) => Promise<void>;
  verifyMfaLogin: (code: string) => Promise<void>;
  disableMfa: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);
const DEVICE_ID_KEY = 'nihonsync_device_id_v1';

async function getOrCreateDeviceId(): Promise<string> {
  const existing = await SecureStore.getItemAsync(DEVICE_ID_KEY).catch(() => null);
  if (existing && existing.length >= 12) return existing;
  const generated = `ns-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}-${Math.random().toString(36).slice(2, 10)}`;
  await SecureStore.setItemAsync(DEVICE_ID_KEY, generated).catch(() => {});
  return generated;
}

function computeHasActivePro(profile: ExtendedProfile | null): boolean {
  if (!profile?.is_pro) return false;
  if (!profile.pro_expires_at) return true;
  return Date.parse(profile.pro_expires_at) > Date.now();
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [rawSession, setRawSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<ExtendedProfile | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [mfaRequired, setMfaRequired] = useState(false);
  const [mfaEnabled, setMfaEnabled] = useState(false);

  const verifySingleDevice = useCallback(async (): Promise<boolean> => {
    try {
      const deviceId = await getOrCreateDeviceId();
      const { data, error } = await supabase.rpc('bind_user_device', {
        p_device_id: deviceId,
      });
      if (error) {
        logAdminDiagnostic('bind_user_device', error);
        return true;
      }
      const res = data as { allowed?: boolean; reason?: string } | null;
      if (res && res.allowed === false && res.reason === 'device_mismatch') {
        await supabase.auth.signOut();
        setRawSession(null);
        setProfile(null);
        return false;
      }
      return true;
    } catch {
      return true;
    }
  }, []);

  const syncMfaState = useCallback(async (activeSession: Session | null) => {
    if (!activeSession) {
      setMfaRequired(false);
      setMfaEnabled(false);
      return false;
    }
    const [{ data: aal }, { data: factors }] = await Promise.all([
      supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
      supabase.auth.mfa.listFactors(),
    ]);
    const verifiedTotp = (factors?.totp ?? []).some((f) => f.status === 'verified');
    setMfaEnabled(verifiedTotp);
    const needsChallenge = Boolean(
      verifiedTotp && aal?.currentLevel === 'aal1' && aal?.nextLevel === 'aal2'
    );
    setMfaRequired(needsChallenge);
    return needsChallenge;
  }, []);

  const loadProfile = useCallback(async (userId: string) => {
    const { data, error } = await supabase
      .from('profiles')
      .select('id, is_pro, pro_expires_at, preferred_lang, unlocked_levels, active_device_id, updated_at')
      .eq('id', userId)
      .single();

    if (!error && data) {
      setProfile(data as ExtendedProfile);
    }
  }, []);

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(async ({ data }) => {
      if (!active) return;
      if (data.session?.user.id) {
        const deviceOk = await verifySingleDevice();
        if (!active) return;
        if (!deviceOk) {
          setIsLoading(false);
          return;
        }
        setRawSession(data.session);
        const needsChallenge = await syncMfaState(data.session);
        if (!needsChallenge) {
          await loadProfile(data.session.user.id);
        }
      } else {
        setRawSession(null);
      }
      if (active) setIsLoading(false);
    });

    const { data: sub } = supabase.auth.onAuthStateChange(async (_event, nextSession) => {
      setRawSession(nextSession);
      const needsChallenge = await syncMfaState(nextSession);
      if (nextSession?.user.id && !needsChallenge) {
        await loadProfile(nextSession.user.id);
      } else if (!nextSession) {
        setProfile(null);
      }
    });

    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [loadProfile, syncMfaState, verifySingleDevice]);

  const signIn = useCallback(
    async (email: string, password: string) => {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });
      if (error) {
        logAdminDiagnostic('signIn', error);
        throw new Error(getSafeErrorMessage(error, 'Unable to sign in. Check your details.'));
      }
      const deviceOk = await verifySingleDevice();
      if (!deviceOk) {
        throw new Error('This account is already linked to another device. Purchases cannot be shared across devices.');
      }
      const needsChallenge = await syncMfaState(data.session);
      if (!needsChallenge && data.session?.user.id) {
        await loadProfile(data.session.user.id);
      }
      return { mfaRequired: needsChallenge };
    },
    [loadProfile, syncMfaState, verifySingleDevice]
  );

  const signInWithOAuth = useCallback(
    async (provider: 'google' | 'facebook'): Promise<{ mfaRequired: boolean }> => {
      const redirectTo = Linking.createURL('auth/callback');
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider,
        options: {
          redirectTo,
          skipBrowserRedirect: true,
          queryParams: provider === 'google' ? { prompt: 'select_account' } : undefined,
        },
      });
      if (error || !data?.url) {
        logAdminDiagnostic(`signInWithOAuth:${provider}`, error);
        throw new Error(getSafeErrorMessage(error, `Unable to start ${provider} sign-in.`));
      }

      const res = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
      if (res.type !== 'success' || !res.url) {
        throw new Error('Sign-in was cancelled.');
      }

      const parsed = new URL(res.url);
      const code = parsed.searchParams.get('code');
      const hashParams = new URLSearchParams(parsed.hash.replace(/^#/, ''));
      const accessToken = hashParams.get('access_token') ?? parsed.searchParams.get('access_token');
      const refreshToken = hashParams.get('refresh_token') ?? parsed.searchParams.get('refresh_token');

      let sessionData: Session | null = null;
      if (code) {
        const { data: exData, error: exErr } = await supabase.auth.exchangeCodeForSession(code);
        if (exErr) {
          logAdminDiagnostic(`signInWithOAuth:exchange:${provider}`, exErr);
          throw new Error(getSafeErrorMessage(exErr, 'Unable to complete sign-in.'));
        }
        sessionData = exData.session;
      } else if (accessToken && refreshToken) {
        const { data: setData, error: setErr } = await supabase.auth.setSession({
          access_token: accessToken,
          refresh_token: refreshToken,
        });
        if (setErr) {
          logAdminDiagnostic(`signInWithOAuth:setSession:${provider}`, setErr);
          throw new Error(getSafeErrorMessage(setErr, 'Unable to complete sign-in.'));
        }
        sessionData = setData.session;
      } else {
        const errDesc =
          parsed.searchParams.get('error_description') ??
          hashParams.get('error_description') ??
          'Unable to complete sign-in.';
        throw new Error(errDesc);
      }

      const deviceOk = await verifySingleDevice();
      if (!deviceOk) {
        throw new Error(
          'This account is already linked to another device. Purchases cannot be shared across devices.'
        );
      }
      const needsChallenge = await syncMfaState(sessionData);
      if (!needsChallenge && sessionData?.user.id) {
        await loadProfile(sessionData.user.id);
      }
      return { mfaRequired: needsChallenge };
    },
    [loadProfile, syncMfaState, verifySingleDevice]
  );

  const signUp = useCallback(async (email: string, password: string) => {
    const { data, error } = await supabase.auth.signUp({
      email: email.trim().toLowerCase(),
      password,
      options: {
        data: {
          dpdp_age_confirmed_18_plus: true,
          dpdp_consent_at: new Date().toISOString(),
        },
      },
    });
    if (error) {
      logAdminDiagnostic('signUp', error);
      throw new Error(getSafeErrorMessage(error, 'Unable to create account right now.'));
    }
    if (data.session?.user.id) {
      await verifySingleDevice();
    }
    return { needsEmailConfirm: !data.session };
  }, [verifySingleDevice]);

  const signOut = useCallback(async () => {
    const { error } = await supabase.auth.signOut();
    if (error) {
      logAdminDiagnostic('signOut', error);
      throw new Error(getSafeErrorMessage(error, 'Unable to sign out right now.'));
    }
    setProfile(null);
    setMfaRequired(false);
    setMfaEnabled(false);
  }, []);

  const refreshProfile = useCallback(async () => {
    if (rawSession?.user.id && !mfaRequired) {
      await loadProfile(rawSession.user.id);
    }
  }, [rawSession?.user.id, mfaRequired, loadProfile]);

  const updatePreferredLang = useCallback(
    async (lang: SupportedLang) => {
      if (!rawSession?.user.id || mfaRequired) return;
      const { error } = await supabase
        .from('profiles')
        .update({ preferred_lang: lang, updated_at: new Date().toISOString() })
        .eq('id', rawSession.user.id);
      if (error) {
        logAdminDiagnostic('updatePreferredLang', error);
        throw new Error(getSafeErrorMessage(error, 'Unable to save language preference.'));
      }
      setProfile((prev) => (prev ? { ...prev, preferred_lang: lang } : prev));
    },
    [rawSession?.user.id, mfaRequired]
  );

  const enrollMfa = useCallback(async (): Promise<MfaEnrollInfo> => {
    const { data, error } = await supabase.auth.mfa.enroll({
      factorType: 'totp',
      friendlyName: 'NihonSync Authenticator',
    });
    if (error || !data?.totp) {
      logAdminDiagnostic('enrollMfa', error);
      throw new Error(getSafeErrorMessage(error, 'Unable to start 2FA setup.'));
    }
    return { factorId: data.id, secret: data.totp.secret, uri: data.totp.uri };
  }, []);

  const verifyMfaEnrollment = useCallback(
    async (factorId: string, code: string) => {
      const { data: challenge, error: chErr } = await supabase.auth.mfa.challenge({ factorId });
      if (chErr || !challenge) {
        logAdminDiagnostic('verifyMfaEnrollment:challenge', chErr);
        throw new Error(getSafeErrorMessage(chErr, 'Invalid 6-digit authenticator code.'));
      }
      const { error: verErr } = await supabase.auth.mfa.verify({
        factorId,
        challengeId: challenge.id,
        code: code.trim(),
      });
      if (verErr) {
        logAdminDiagnostic('verifyMfaEnrollment:verify', verErr);
        throw new Error(getSafeErrorMessage(verErr, 'Invalid 6-digit authenticator code.'));
      }
      await syncMfaState(rawSession);
    },
    [rawSession, syncMfaState]
  );

  const verifyMfaLogin = useCallback(
    async (code: string) => {
      const { data: factors, error: fErr } = await supabase.auth.mfa.listFactors();
      const totp = (factors?.totp ?? []).find((f) => f.status === 'verified');
      if (fErr || !totp) {
        logAdminDiagnostic('verifyMfaLogin:factors', fErr);
        throw new Error('No verified 2FA factor found.');
      }
      const { data: challenge, error: chErr } = await supabase.auth.mfa.challenge({
        factorId: totp.id,
      });
      if (chErr || !challenge) {
        logAdminDiagnostic('verifyMfaLogin:challenge', chErr);
        throw new Error(getSafeErrorMessage(chErr, 'Invalid 6-digit authenticator code.'));
      }
      const { error: verErr } = await supabase.auth.mfa.verify({
        factorId: totp.id,
        challengeId: challenge.id,
        code: code.trim(),
      });
      if (verErr) {
        logAdminDiagnostic('verifyMfaLogin:verify', verErr);
        throw new Error(getSafeErrorMessage(verErr, 'Invalid 6-digit authenticator code.'));
      }
      const { data: sessData } = await supabase.auth.getSession();
      setRawSession(sessData.session);
      setMfaRequired(false);
      setMfaEnabled(true);
      if (sessData.session?.user.id) {
        await loadProfile(sessData.session.user.id);
      }
    },
    [loadProfile]
  );

  const disableMfa = useCallback(async () => {
    const { data: factors } = await supabase.auth.mfa.listFactors();
    const verified = (factors?.totp ?? []).filter((f) => f.status === 'verified');
    for (const f of verified) {
      const { error } = await supabase.auth.mfa.unenroll({ factorId: f.id });
      if (error) {
        logAdminDiagnostic('disableMfa', error);
        throw new Error(getSafeErrorMessage(error, 'Unable to disable 2FA right now.'));
      }
    }
    setMfaEnabled(false);
    setMfaRequired(false);
  }, []);

  const session = mfaRequired ? null : rawSession;
  const hasActivePro = computeHasActivePro(profile);
  const unlockedLevels = useMemo<JlptLevel[]>(
    () => (Array.isArray(profile?.unlocked_levels) ? profile.unlocked_levels : []),
    [profile?.unlocked_levels]
  );

  const hasLevelAccess = useCallback(
    (level: JlptLevel) => hasActivePro || unlockedLevels.includes(level),
    [hasActivePro, unlockedLevels]
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      user: session?.user ?? null,
      profile,
      hasActivePro,
      unlockedLevels,
      hasLevelAccess,
      isLoading,
      mfaRequired,
      mfaEnabled,
      signIn,
      signInWithOAuth,
      signUp,
      signOut,
      refreshProfile,
      updatePreferredLang,
      enrollMfa,
      verifyMfaEnrollment,
      verifyMfaLogin,
      disableMfa,
    }),
    [
      session,
      profile,
      hasActivePro,
      unlockedLevels,
      hasLevelAccess,
      isLoading,
      mfaRequired,
      mfaEnabled,
      signIn,
      signUp,
      signOut,
      refreshProfile,
      updatePreferredLang,
      enrollMfa,
      verifyMfaEnrollment,
      verifyMfaLogin,
      disableMfa,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
