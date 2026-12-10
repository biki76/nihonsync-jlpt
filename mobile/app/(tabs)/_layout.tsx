import React from 'react';
import { Tabs } from 'expo-router';
import { FloatingTabBar } from '@/components/FloatingTabBar';
import { usePreferences } from '@/context/PreferencesContext';

export default function TabsLayout() {
  const { themeMode } = usePreferences();

  return (
    <Tabs
      screenOptions={{ headerShown: false }}
      tabBar={(props) => <FloatingTabBar {...props} mode={themeMode} />}
    >
      <Tabs.Screen name="index" options={{ title: 'Exams' }} />
      <Tabs.Screen name="history" options={{ title: 'History' }} />
      <Tabs.Screen name="settings" options={{ title: 'Settings' }} />
    </Tabs>
  );
}
