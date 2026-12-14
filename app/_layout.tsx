import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { NotificationProvider } from '@/features/notifications/notification-provider';
import { useSyncExternalStore } from 'react';
import { recovery } from '@/features/auth/oauth/runtime';
import { StatusBar } from 'expo-status-bar';

import { AuthProvider, useAuth } from '@/features/auth/auth-provider';

import { useAppTheme } from '@/hooks/use-app-theme';
import { postScreenOptions } from '@/features/discover/navigation-options';
import { useReducedMotion } from '@/hooks/use-reduced-motion';

export { AppErrorBoundary as ErrorBoundary } from '@/components/app-error-boundary';

export default function RootLayout() {
  return (
    <AuthProvider>
      <RootNavigator />
    </AuthProvider>
  );
}

export function RootNavigator() {
  const { status } = useAuth();
  const reset = useSyncExternalStore(recovery.subscribe, recovery.snapshot, recovery.snapshot);
  const recovering = ['ready', 'updating', 'success', 'failed'].includes(reset.phase);
  const { isDark, colors } = useAppTheme();
  const reduced = useReducedMotion();
  const baseTheme = isDark ? DarkTheme : DefaultTheme;

  return (
    <ThemeProvider
      value={{
        ...baseTheme,
        colors: {
          ...baseTheme.colors,
          primary: colors.brandText,
          background: colors.background,
          card: colors.surface,
          text: colors.textPrimary,
          border: colors.border,
          notification: colors.brandPrimary,
        },
      }}
    >
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <NotificationProvider>
        <Stack
          screenOptions={{
            headerShown: false,
            headerTransparent: false,
            animation: reduced ? 'none' : 'default',
          }}
        >
          <Stack.Protected
            guard={status === 'loading' || status === 'error' || status === 'unconfigured'}
          >
            <Stack.Screen name="session" />
          </Stack.Protected>
          <Stack.Protected guard={status === 'signed-out' && !recovering}>
            <Stack.Screen name="sign-in" />
            <Stack.Screen name="sign-up" />
            <Stack.Screen name="forgot-password" />
          </Stack.Protected>
          <Stack.Protected guard={status === 'signed-out' && recovering}>
            <Stack.Screen name="set-new-password" />
          </Stack.Protected>
          <Stack.Protected guard={status === 'onboarding'}>
            <Stack.Screen name="onboarding" />
          </Stack.Protected>
          <Stack.Protected guard={status === 'ready'}>
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="photo" />
            <Stack.Screen
              name="past-words"
              options={{
                headerShown: true,
                title: 'Past Words',
                gestureEnabled: true,
                headerBackButtonDisplayMode: 'minimal',
              }}
            />
            <Stack.Screen name="post" options={postScreenOptions} />
            <Stack.Screen
              name="comment"
              options={{
                headerShown: true,
                title: 'Conversation',
                gestureEnabled: true,
                headerBackButtonDisplayMode: 'minimal',
              }}
            />
            <Stack.Screen
              name="explore"
              options={{
                headerShown: true,
                title: 'Search',
                gestureEnabled: true,
                headerBackButtonDisplayMode: 'minimal',
              }}
            />
            <Stack.Screen
              name="explore-concept"
              options={{
                headerShown: true,
                title: 'Word',
                gestureEnabled: true,
                headerBackButtonDisplayMode: 'minimal',
              }}
            />
            <Stack.Screen name="vocabulary-concept" />
            <Stack.Screen name="blocked-users" />
            <Stack.Screen name="moderation" />
            <Stack.Screen name="notification-settings" />
            <Stack.Screen name="edit-profile" />
            <Stack.Screen name="learning-settings" />
            <Stack.Screen
              name="people"
              options={{
                headerShown: true,
                title: 'Search',
                gestureEnabled: true,
                headerBackButtonDisplayMode: 'minimal',
              }}
            />
            <Stack.Screen name="public-profile" />
            <Stack.Screen name="connections" />
            <Stack.Screen name="notifications" />
          </Stack.Protected>
          <Stack.Protected guard={status === 'ready' || status === 'onboarding'}>
            <Stack.Screen name="account-settings" />
          </Stack.Protected>
          <Stack.Screen name="auth/callback" />
        </Stack>
      </NotificationProvider>
    </ThemeProvider>
  );
}
