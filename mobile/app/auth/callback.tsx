import React, { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Linking from 'expo-linking';
import { useAuth } from '@/context/AuthContext';
import { usePreferences } from '@/context/PreferencesContext';
import { supabase } from '@/lib/supabase';

export default function AuthCallbackScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    code?: string;
    access_token?: string;
    refresh_token?: string;
  }>();
  const incomingUrl = Linking.useURL();
  const { refreshProfile } = useAuth();
  const { colors } = usePreferences();

  useEffect(() => {
    let active = true;

    const finish = async () => {
      try {
        const { data: existing } = await supabase.auth.getSession();
        if (existing.session) {
          await refreshProfile();
          if (active) router.replace('/(tabs)' as never);
          return;
        }

        const rawUrl = incomingUrl ?? (await Linking.getInitialURL());
        let code = typeof params.code === 'string' ? params.code : null;
        let accessToken = typeof params.access_token === 'string' ? params.access_token : null;
        let refreshToken = typeof params.refresh_token === 'string' ? params.refresh_token : null;

        if (rawUrl) {
          try {
            const parsed = new URL(rawUrl);
            const hash = new URLSearchParams(parsed.hash.replace(/^#/, ''));
            code = code ?? parsed.searchParams.get('code');
            accessToken = accessToken ?? hash.get('access_token') ?? parsed.searchParams.get('access_token');
            refreshToken = refreshToken ?? hash.get('refresh_token') ?? parsed.searchParams.get('refresh_token');
          } catch {
            // Ignore malformed URL
          }
        }

        if (code) {
          const { error } = await supabase.auth.exchangeCodeForSession(code);
          if (error) throw error;
          await refreshProfile();
          if (active) router.replace('/(tabs)' as never);
          return;
        }

        if (accessToken && refreshToken) {
          const { error } = await supabase.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken,
          });
          if (error) throw error;
          await refreshProfile();
          if (active) router.replace('/(tabs)' as never);
          return;
        }

        if (active) router.replace('/auth' as never);
      } catch {
        if (active) router.replace('/auth' as never);
      }
    };

    void finish();
    return () => {
      active = false;
    };
  }, [incomingUrl, params.access_token, params.code, params.refresh_token, refreshProfile, router]);

  return (
    <View style={[styles.wrap, { backgroundColor: colors.canvas }]}>
      <ActivityIndicator size="large" color={colors.brand} />
      <Text style={[styles.text, { color: colors.inkSecondary }]}>Completing sign-in...</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
  text: { fontSize: 15, fontWeight: '600' },
});
