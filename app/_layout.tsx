import {
  InstrumentSans_400Regular,
  InstrumentSans_500Medium,
  InstrumentSans_600SemiBold,
  InstrumentSans_700Bold,
  useFonts,
} from '@expo-google-fonts/instrument-sans';
import { DarkTheme, DefaultTheme, ThemeProvider } from '@react-navigation/native';
import * as Notifications from 'expo-notifications';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect } from 'react';
import { AppState, useColorScheme } from 'react-native';
import 'react-native-reanimated';

import { useThemeColors } from '../hooks/useThemeColors';
import { forgetPhoneAccount, syncPhone } from '../services/phoneSyncTask';
import { cancelReminders, scheduleReminders } from '../services/reminders';
import { useAuthStore } from '../store/authStore';
import { useCalendarStore } from '../store/calendarStore';
import { useContactsStore } from '../store/contactsStore';
import { useEmailStore } from '../store/emailStore';
import { usePrefsStore } from '../store/prefsStore';
import { useTasksStore } from '../store/tasksStore';

SplashScreen.preventAutoHideAsync();

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

useAuthStore.subscribe((state, previous) => {
  for (const { account } of previous.accounts) {
    if (!state.accounts.some((entry) => entry.account.id === account.id)) forgetPhoneAccount(account).catch(() => undefined);
  }
});

// Mail and calendar data of one account must never be visible from another.
useAuthStore.subscribe((state, previous) => {
  if (state.account?.id === previous.account?.id) return;
  useEmailStore.getState().reset();
  useCalendarStore.getState().reset();
  useTasksStore.getState().reset();
  useContactsStore.getState().reset();
  if (previous.account) void cancelReminders();
});

export default function RootLayout() {
  const dark = useColorScheme() === 'dark';
  const colors = useThemeColors();
  const status = useAuthStore((s) => s.status);
  const accountId = useAuthStore((s) => s.account?.id);
  const reminders = usePrefsStore((s) => s.calendarReminders);
  const leadMinutes = usePrefsStore((s) => s.leadMinutes);
  const [fontsLoaded, fontError] = useFonts({
    InstrumentSans_400Regular,
    InstrumentSans_500Medium,
    InstrumentSans_600SemiBold,
    InstrumentSans_700Bold,
  });
  const ready = status !== 'idle' && (fontsLoaded || !!fontError);

  useEffect(() => {
    void useAuthStore.getState().restore();
  }, []);

  useEffect(() => {
    if (ready) void SplashScreen.hideAsync();
  }, [ready]);

  useEffect(() => {
    if (!accountId) return;
    void syncPhone();
    const subscription = AppState.addEventListener('change', (state) => {
      // Also when leaving the app, to send what was just changed.
      if (state !== 'inactive') void syncPhone();
    });
    return () => subscription.remove();
  }, [accountId]);

  useEffect(() => {
    if (!accountId || !reminders) return;
    void scheduleReminders();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void scheduleReminders();
    });
    return () => subscription.remove();
  }, [accountId, reminders, leadMinutes]);

  if (!ready) return null;

  const base = dark ? DarkTheme : DefaultTheme;
  const theme = {
    ...base,
    colors: { ...base.colors, primary: colors.link, background: colors.canvas, card: colors.surface, text: colors.text, border: colors.line },
  };
  const signedIn = status === 'authenticated';
  return (
    <ThemeProvider value={theme}>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Protected guard={signedIn}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="email/[id]" />
          <Stack.Screen name="email/compose" options={{ presentation: 'fullScreenModal' }} />
          <Stack.Screen name="add-account" options={{ presentation: 'modal' }} />
        </Stack.Protected>
        <Stack.Protected guard={!signedIn}>
          <Stack.Screen name="(auth)" />
        </Stack.Protected>
        <Stack.Screen name="+not-found" />
      </Stack>
      <StatusBar style="auto" />
    </ThemeProvider>
  );
}
