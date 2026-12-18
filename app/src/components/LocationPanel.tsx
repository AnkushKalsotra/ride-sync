import { useEffect, useState, type ReactNode } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import type { LiveLocation } from '@/hooks/useLiveLocation';

// Speed comes in metres per second. iOS reports -1 (and some phones null)
// when it doesn't know the speed yet.
function formatSpeed(mps: number | null): string {
  if (mps == null || mps < 0) return '—';
  return `${(mps * 3.6).toFixed(1)} km/h`;
}

// Shows the live location state. The screen owns the location stream and passes
// it in, so the map marker and this panel share one GPS subscription.
export default function LocationPanel({ location }: { location: LiveLocation }) {
  const { status, coords, updatedAt, error } = location;

  // The current time, refreshed every second so "x s ago" stays current between GPS updates.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  if (status === 'checking') {
    return <Message text="Getting your location…" />;
  }
  if (status === 'denied') {
    return (
      <Message text="Location access is off. RideSync needs it to show you on the map.">
        <Pressable style={styles.button} onPress={() => Linking.openSettings()}>
          <Text style={styles.buttonText}>Open settings</Text>
        </Pressable>
      </Message>
    );
  }
  if (status === 'services-off') {
    return <Message text="Location services are turned off on this phone. Turn them on in Settings." />;
  }
  if (status === 'error' || !coords) {
    return <Message text={`Couldn't get your location${error ? `: ${error}` : '.'}`} />;
  }

  const secondsAgo = updatedAt ? Math.max(0, Math.round((now - updatedAt) / 1000)) : null;

  return (
    <View style={styles.row}>
      <Stat label="Speed" value={formatSpeed(coords.speed)} />
      <Stat label="Accuracy" value={coords.accuracy != null ? `±${Math.round(coords.accuracy)} m` : '—'} />
      <Stat label="Updated" value={secondsAgo != null ? `${secondsAgo} s ago` : '—'} />
    </View>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.value}>{value}</Text>
    </View>
  );
}

function Message({ text, children }: { text: string; children?: ReactNode }) {
  return (
    <View style={styles.message}>
      <Text style={styles.messageText}>{text}</Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  stat: { gap: 2 },
  label: { fontSize: 12, color: '#666' },
  value: { fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'] },
  message: { gap: 8 },
  messageText: { fontSize: 14, color: '#333' },
  button: { backgroundColor: '#1f6feb', borderRadius: 8, paddingVertical: 10, alignItems: 'center' },
  buttonText: { color: '#fff', fontWeight: '600' },
});
