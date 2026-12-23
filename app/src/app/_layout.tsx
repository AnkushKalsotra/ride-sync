import Ionicons from '@expo/vector-icons/Ionicons';
import {
  BarlowSemiCondensed_600SemiBold,
  BarlowSemiCondensed_700Bold,
  BarlowSemiCondensed_800ExtraBold_Italic,
  useFonts,
} from '@expo-google-fonts/barlow-semi-condensed';
import { router, Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { Press } from '@/components/ui';
import { WakingBanner } from '@/components/WakingBanner';
import { wakeServer } from '@/lib/api';
import { SessionProvider, useSession } from '@/lib/session';
import { C, FONT } from '@/lib/theme';

SplashScreen.preventAutoHideAsync().catch(() => {});

export default function RootLayout() {
  return (
    <SessionProvider>
      <Screens />
    </SessionProvider>
  );
}

function Screens() {
  const { user, loading } = useSession();
  const [fontsLoaded, fontError] = useFonts({
    BarlowSemiCondensed_600SemiBold,
    BarlowSemiCondensed_700Bold,
    BarlowSemiCondensed_800ExtraBold_Italic,
  });
  const ready = !loading && (fontsLoaded || !!fontError);

  // The free server may be asleep: start waking it as soon as the app opens.
  useEffect(() => void wakeServer(), []);
  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => {});
  }, [ready]);
  if (!ready) return null;

  const modal = {
    presentation: 'modal',
    headerShown: true,
    headerBackVisible: false,
    headerRight: () => (
      <Press onPress={() => router.back()} label="Close" hitSlop={12}>
        <Ionicons name="close" size={26} color={C.ink} />
      </Press>
    ),
  } as const;
  return (
    <>
      <Stack
        screenOptions={{
          headerShown: false,
          headerTransparent: false, // iOS 26 headers are see-through by default and would cover the content
          headerShadowVisible: false,
          headerStyle: { backgroundColor: C.bg },
          headerTintColor: C.green,
          headerTitleStyle: { fontFamily: FONT.bold, fontSize: 20, color: C.ink },
          contentStyle: { backgroundColor: C.bg },
        }}
      >
        {/* Home sends signed-out people to Welcome, and Welcome sends signed-in people Home. */}
        <Stack.Screen name="index" />
        <Stack.Screen name="welcome" options={{ animation: 'fade' }} />
        <Stack.Protected guard={!!user}>
          <Stack.Screen name="create" options={{ ...modal, title: 'Plan a ride' }} />
          <Stack.Screen name="join/index" options={{ ...modal, title: 'Join a ride' }} />
          <Stack.Screen name="profile" options={{ ...modal, title: 'Your profile' }} />
          <Stack.Screen name="map" />
        </Stack.Protected>
        {/* Opened from links, signed in or not. */}
        <Stack.Screen name="join/[code]" />
        <Stack.Screen name="auth" />
      </Stack>
      <WakingBanner />
      <StatusBar style="auto" />
    </>
  );
}
