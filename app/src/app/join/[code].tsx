import { useEffect, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { joinTrip } from '@/lib/api';
import { useSession } from '@/lib/session';

// Opened from a shared join link: /join/<CODE>.
// Joins the trip and goes straight to its map.
export default function JoinByLink() {
  const { code } = useLocalSearchParams<{ code: string }>();
  const { user, loading } = useSession();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (loading || !code) return;
    if (!user) {
      // Ask for a name first; Home keeps the code and pre-fills it.
      router.replace({ pathname: '/', params: { code } });
      return;
    }
    let cancelled = false;
    joinTrip(code)
      .then(({ trip }) => !cancelled && router.replace({ pathname: '/map', params: { id: trip.id } }))
      .catch((e) => !cancelled && setError(e instanceof Error ? e.message : 'Could not join.'));
    return () => {
      cancelled = true;
    };
  }, [code, user, loading]);

  return (
    <View style={styles.center}>
      {error ? (
        <>
          <Text style={styles.error}>{error}</Text>
          <Pressable onPress={() => router.replace('/')}>
            <Text style={styles.link}>Go home</Text>
          </Pressable>
        </>
      ) : (
        <>
          <ActivityIndicator />
          <Text style={styles.text}>Joining trip {code}…</Text>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24, backgroundColor: '#fff' },
  text: { color: '#555' },
  error: { color: '#cf222e', fontSize: 15, textAlign: 'center' },
  link: { color: '#1f6feb', fontWeight: '600' },
});
