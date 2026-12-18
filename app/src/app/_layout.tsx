import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SessionProvider } from '@/lib/session';

// The root layout wraps every screen. SessionProvider makes the signed-in rider
// available everywhere; the Stack gives a header with a back button.
export default function RootLayout() {
  return (
    <SessionProvider>
      {/* On iOS 26 the header is see-through by default and screens start underneath it,
          which hid the top of each screen. A solid header makes content start below it. */}
      <Stack screenOptions={{ headerTransparent: false }}>
        <Stack.Screen name="index" options={{ title: 'RideSync' }} />
        <Stack.Screen name="create" options={{ title: 'Create trip' }} />
        <Stack.Screen name="map" options={{ title: 'Map' }} />
        <Stack.Screen name="join/[code]" options={{ title: 'Joining trip' }} />
      </Stack>
      <StatusBar style="auto" />
    </SessionProvider>
  );
}
