import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { searchPlaces, type Place } from '@/lib/api';
import type { Coords } from '@/hooks/useCurrentPosition';

type Props = {
  label: string;
  placeholder?: string;
  value: Place | null; // the chosen place, or null
  onChange: (place: Place | null) => void;
  near: Coords | null; // bias results towards here
  allowMyLocation?: boolean; // offer "My current location" as an option
};

// A text box that suggests places as you type (via the server, which asks Mapbox).
export default function PlaceSearch({ label, placeholder, value, onChange, near, allowMyLocation }: Props) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Place[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const trimmed = query.trim();
  const searching = !value && trimmed.length >= 2;

  // Search 350 ms after the user stops typing, and cancel the previous request,
  // so a slow old response can't overwrite a newer one.
  useEffect(() => {
    if (!searching) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        setResults(await searchPlaces(trimmed, near, controller.signal));
      } catch (e) {
        if (controller.signal.aborted) return;
        setResults([]);
        setError(e instanceof Error ? e.message : 'Search failed.');
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 350);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
    // near is only a hint; don't search again every time it changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trimmed, searching]);

  function choose(place: Place) {
    onChange(place);
    setQuery('');
    setResults([]);
  }

  // A place is chosen: show it, with a way to change it.
  if (value) {
    return (
      <View style={styles.wrapper}>
        <Text style={styles.label}>{label}</Text>
        <View style={styles.chosen}>
          <View style={styles.flex}>
            <Text style={styles.placeName}>{value.name}</Text>
            {!!value.address && <Text style={styles.address}>{value.address}</Text>}
          </View>
          <Pressable onPress={() => onChange(null)} hitSlop={8}>
            <Text style={styles.change}>Change</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.wrapper}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        style={styles.input}
        value={query}
        onChangeText={setQuery}
        placeholder={placeholder}
        placeholderTextColor="#999"
        autoCorrect={false}
      />

      {allowMyLocation && near && !trimmed && (
        <Pressable style={styles.option} onPress={() => choose({ name: 'My current location', ...near })}>
          <Text style={styles.placeName}>📍 My current location</Text>
        </Pressable>
      )}

      {searching && loading && <ActivityIndicator style={styles.spinner} />}
      {searching && !!error && <Text style={styles.error}>{error}</Text>}
      {searching && !loading && !error && results.length === 0 && (
        <Text style={styles.address}>No places found.</Text>
      )}

      {searching &&
        results.map((place, i) => (
          <Pressable
            key={`${place.latitude},${place.longitude},${i}`}
            style={({ pressed }) => [styles.option, pressed && styles.optionPressed]}
            onPress={() => choose(place)}
          >
            <Text style={styles.placeName}>{place.name}</Text>
            {!!place.address && <Text style={styles.address}>{place.address}</Text>}
          </Pressable>
        ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { gap: 6 },
  flex: { flex: 1 },
  label: { fontSize: 14, fontWeight: '600', color: '#333' },
  input: {
    borderWidth: 1,
    borderColor: '#ccc',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
    color: '#111',
  },
  option: { paddingVertical: 10, paddingHorizontal: 12, borderRadius: 8, backgroundColor: '#f6f8fa' },
  optionPressed: { backgroundColor: '#e7ecf2' },
  chosen: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderColor: '#1f6feb',
    borderRadius: 8,
    padding: 12,
    backgroundColor: '#f0f6ff',
  },
  placeName: { fontSize: 15, fontWeight: '600', color: '#111' },
  address: { fontSize: 13, color: '#666' },
  change: { color: '#1f6feb', fontWeight: '600' },
  spinner: { alignSelf: 'flex-start', marginVertical: 4 },
  error: { color: '#cf222e', fontSize: 13 },
});
