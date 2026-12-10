import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import type { SupportedLang, UserProfile } from '@/types/jlpt';

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  profile: UserProfile | null;
  hasActivePro: boolean;
  isLoading: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string) => Promise<{ needsEmailConfirm: boolean }>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  updatePreferredLang: (lang: SupportedLang) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function computeHasActivePro(profile: UserProfile | null): boolean {
  if (!profile?.is_pro) return false;
  if (!profile.pro_expires_at) return true;
  return Date.parse(profile.pro_expires_at) > Date.now();
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const loadProfile = useCallback(async (userId: string) => {
    const { data, error } = await supabase
      .from('profiles')
      .select('id, is_pro, pro_expires_at, preferred_lang, updated_at')
      .eq('id', userId)
      .single();

    if (!error && data) {
      setProfile(data as UserProfile);
    }
  }, []);

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(async ({ data }) => {
      if (!active) return;
      setSession(data.session);
      if (data.session?.user.id) {
        await loadProfile(data.session.user.id);
      }
      if (active) setIsLoading(false);
    });

    const { data: sub } = supabase.auth.onAuthStateChange(async (_event, nextSession) => {
      setSession(nextSession);
      if (nextSession?.user.id) {
        await loadProfile(nextSession.user.id);
      } else {
        setProfile(null);
      }
    });

    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [loadProfile]);

  const signIn = useCallback(async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    });
    if (error) throw new Error(error.message);
  }, []);

  const signUp = useCallback(async (email: string, password: string) => {
    const { data, error } = await supabase.auth.signUp({
      email: email.trim().toLowerCase(),
      password,
    });
    if (error) throw new Error(error.message);
    return { needsEmailConfirm: !data.session };
  }, []);

  const signOut = useCallback(async () => {
    const { error } = await supabase.auth.signOut();
    if (error) throw new Error(error.message);
    setProfile(null);
  }, []);

  const refreshProfile = useCallback(async () => {
    if (session?.user.id) {
      await loadProfile(session.user.id);
    }
  }, [session?.user.id, loadProfile]);

  const updatePreferredLang = useCallback(
    async (lang: SupportedLang) => {
      if (!session?.user.id) return;
      const { error } = await supabase
        .from('profiles')
        .update({ preferred_lang: lang, updated_at: new Date().toISOString() })
        .eq('id', session.user.id);
      if (error) throw new Error(error.message);
      setProfile((prev) => (prev ? { ...prev, preferred_lang: lang } : prev));
    },
    [session?.user.id]
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      user: session?.user ?? null,
      profile,
      hasActivePro: computeHasActivePro(profile),
      isLoading,
      signIn,
      signUp,
      signOut,
      refreshProfile,
      updatePreferredLang,
    }),
    [session, profile, isLoading, signIn, signUp, signOut, refreshProfile, updatePreferredLang]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
