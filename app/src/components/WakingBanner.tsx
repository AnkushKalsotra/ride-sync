import { useSyncExternalStore } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { isWaking, onWakingChange } from '@/lib/api';
import { C, R, SHADOW, T } from '@/lib/theme';

// Shown over every screen while the sleeping server starts, so waiting makes sense.
export function WakingBanner() {
  const waking = useSyncExternalStore(onWakingChange, isWaking);
  const insets = useSafeAreaInsets();
  if (!waking) return null;
  return (
    <View style={[styles.banner, { bottom: insets.bottom + 16 }]} pointerEvents="none" accessibilityLiveRegion="polite">
      <ActivityIndicator color={C.yellow} />
      <Text style={[T.small, { color: '#fff', flexShrink: 1 }]}>Starting the server. This can take a minute.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { position: 'absolute', alignSelf: 'center', maxWidth: '90%', flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: C.ink, borderRadius: R.pill, paddingHorizontal: 18, paddingVertical: 12, ...SHADOW },
});
