import { useState } from 'react';
import { router } from 'expo-router';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import Field from '@/components/Field';
import PlaceSearch from '@/components/PlaceSearch';
import { useCurrentPosition } from '@/hooks/useCurrentPosition';
import { createTrip, type Place } from '@/lib/api';

// Create Trip screen: the "/create" route.
export default function CreateTrip() {
  const [name, setName] = useState('');
  const [source, setSource] = useState<Place | null>(null);
  const [destination, setDestination] = useState<Place | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const here = useCurrentPosition(); // for "near me" results and "My current location"

  const missing = [!name.trim() && 'trip name', !source && 'source', !destination && 'destination'].filter(Boolean);
  const canStart = missing.length === 0 && !saving;

  async function start() {
    if (!source || !destination) return;
    setSaving(true);
    setError(null);
    try {
      // The server looks up the route, saves the trip in Postgres, and returns it.
      const { trip } = await createTrip({ name: name.trim(), source, destination });
      router.push({ pathname: '/map', params: { id: trip.id } });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create the trip.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      <Field label="Trip name" value={name} onChangeText={setName} placeholder="Sunday ride" />
      <PlaceSearch
        label="Source"
        placeholder="Search a starting place"
        value={source}
        onChange={setSource}
        near={here}
        allowMyLocation
      />
      <PlaceSearch
        label="Destination"
        placeholder="Search where you're going"
        value={destination}
        onChange={setDestination}
        near={here}
      />

      <Pressable
        style={({ pressed }) => [styles.button, !canStart && styles.disabled, pressed && styles.pressed]}
        disabled={!canStart}
        onPress={start}
      >
        {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Start</Text>}
      </Pressable>
      {!!error && <Text style={styles.error}>{error}</Text>}
      {!error && missing.length > 0 && <Text style={styles.hint}>Fill in: {missing.join(', ')}</Text>}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 24, gap: 16, backgroundColor: '#fff', flexGrow: 1 },
  button: { backgroundColor: '#1f6feb', borderRadius: 8, paddingVertical: 14, alignItems: 'center', marginTop: 8 },
  disabled: { backgroundColor: '#9bbcf5' },
  pressed: { opacity: 0.7 },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  hint: { color: '#555', fontSize: 14, textAlign: 'center' },
  error: { color: '#cf222e', fontSize: 14, textAlign: 'center' },
});
