import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

// The root layout wraps every screen. A Stack gives a header with a back
// button, and each screen pushed on top slides in from the right.
export default function RootLayout() {
  return (
    <>
      {/* On iOS 26 the header is see-through by default and screens start underneath it,
          which hid the top of each screen. A solid header makes content start below it. */}
      <Stack screenOptions={{ headerTransparent: false }}>
        <Stack.Screen name="index" options={{ title: 'RideSync' }} />
        <Stack.Screen name="create" options={{ title: 'Create trip' }} />
        <Stack.Screen name="map" options={{ title: 'Map' }} />
      </Stack>
      <StatusBar style="auto" />
    </>
  );
}
