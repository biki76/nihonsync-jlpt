import React, { useEffect, useState } from 'react';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { AuthProvider } from '@/context/AuthContext';
import { PreferencesProvider, usePreferences } from '@/context/PreferencesContext';
import { AnimatedSplash } from '@/components/AnimatedSplash';
import { FirstInstallConsentModal } from '@/components/FirstInstallConsentModal';

function RootNavigator() {
  const router = useRouter();
  const segments = useSegments();
  const { themeMode, onboardingDone, onboardingLoaded } = usePreferences();
  const [splashVisible, setSplashVisible] = useState(true);

  useEffect(() => {
    if (!onboardingLoaded) return;
    const rootSegment = segments[0] as string | undefined;
    if (!onboardingDone && rootSegment !== 'onboarding' && rootSegment !== 'auth') {
      router.replace('/onboarding' as never);
    } else if (onboardingDone && rootSegment === 'onboarding') {
      router.replace('/(tabs)' as never);
    }
  }, [onboardingDone, onboardingLoaded, segments, router]);

  return (
    <>
      <StatusBar style={themeMode === 'dark' ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="onboarding" options={{ animation: 'fade' }} />
        <Stack.Screen name="results" options={{ animation: 'slide_from_right' }} />
        <Stack.Screen name="auth" options={{ presentation: 'modal' }} />
        <Stack.Screen name="pro" options={{ presentation: 'modal' }} />
        <Stack.Screen name="exam/[id]" />
      </Stack>
      <FirstInstallConsentModal />
      {splashVisible && (
        <AnimatedSplash
          ready={onboardingLoaded}
          onFinish={() => setSplashVisible(false)}
        />
      )}
    </>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <AuthProvider>
        <PreferencesProvider>
          <RootNavigator />
        </PreferencesProvider>
      </AuthProvider>
    </GestureHandlerRootView>
  );
}
