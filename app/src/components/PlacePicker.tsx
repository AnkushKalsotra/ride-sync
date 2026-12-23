import { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Modal, Platform, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Notice, Press, type IconName } from '@/components/ui';
import type { Coords } from '@/hooks/useCurrentPosition';
import { searchPlaces, type Place } from '@/lib/api';
import { C, FONT, R, T } from '@/lib/theme';

type Props = {
  visible: boolean;
  title: string;
  near: Coords | null; // bias results towards here
  allowMyLocation?: boolean;
  onPick: (place: Place) => void;
  onClose: () => void;
};

// A full screen for finding a place: suggestions appear as you type (server → Mapbox).
export function PlacePicker({ visible, onClose, ...rest }: Props) {
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <Search {...rest} onClose={onClose} />
    </Modal>
  );
}

function Search({ title, near, allowMyLocation, onPick, onClose }: Omit<Props, 'visible'>) {
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Place[] | null>(null); // null: nothing searched yet
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const trimmed = query.trim();

  // Search 350 ms after the last key, and cancel the previous request,
  // so a slow old answer can't replace a newer one.
  useEffect(() => {
    if (trimmed.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        setResults(await searchPlaces(trimmed, near, controller.signal));
      } catch (e) {
        if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'Search failed.');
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
  }, [trimmed, attempt]);

  const shown = trimmed.length < 2 || error ? [] : (results ?? []);
  return (
    <KeyboardAvoidingView style={[styles.page, Platform.OS === 'android' && { paddingTop: insets.top }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={styles.head}>
        <Text style={[styles.title, { flex: 1 }]}>{title}</Text>
        <Press onPress={onClose} hitSlop={12}>
          <Text style={[T.strong, { color: C.green }]}>Cancel</Text>
        </Press>
      </View>
      <View style={styles.box}>
        <Ionicons name="search" size={20} color={C.faint} />
        <TextInput
          style={styles.input}
          value={query}
          onChangeText={setQuery}
          placeholder="Search for a place"
          placeholderTextColor={C.faint}
          accessibilityLabel="Search for a place"
          autoFocus
          autoCorrect={false}
          returnKeyType="search"
          clearButtonMode="while-editing"
        />
        {loading && <ActivityIndicator color={C.green} />}
      </View>
      <FlatList
        data={shown}
        keyExtractor={(p, i) => `${p.latitude},${p.longitude},${i}`}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: insets.bottom + 20 }}
        ListHeaderComponent={
          <>
            {error && <Notice text={error} action="Retry" onAction={() => setAttempt((n) => n + 1)} />}
            {allowMyLocation && near && trimmed.length < 2 && (
              <Row icon="navigate" name="My current location" onPress={() => onPick({ name: 'My current location', ...near })} />
            )}
          </>
        }
        ListEmptyComponent={
          trimmed.length >= 2 && results && !loading && !error ? (
            <Text style={[T.body, { paddingVertical: 20 }]}>No places match “{trimmed}”. Try adding the town or city.</Text>
          ) : undefined
        }
        renderItem={({ item }) => <Row icon="location-outline" name={item.name} address={item.address} onPress={() => onPick(item)} />}
      />
    </KeyboardAvoidingView>
  );
}

function Row({ icon, name, address, onPress }: { icon: IconName; name: string; address?: string; onPress: () => void }) {
  return (
    <Press onPress={onPress} style={styles.row}>
      <View style={styles.rowIcon}>
        <Ionicons name={icon} size={20} color={C.green} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={T.strong} numberOfLines={1}>
          {name}
        </Text>
        {!!address && (
          <Text style={T.small} numberOfLines={1}>
            {address}
          </Text>
        )}
      </View>
    </Press>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.bg },
  head: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingTop: 20, paddingBottom: 14 },
  title: { fontFamily: FONT.bold, fontSize: 24, color: C.ink },
  box: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 20, marginBottom: 8, paddingHorizontal: 14, minHeight: 52, backgroundColor: '#fff', borderRadius: R.control, borderWidth: 1.5, borderColor: C.green },
  input: { flex: 1, fontSize: 17, color: C.ink, paddingVertical: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: C.line },
  rowIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: C.greenSoft, alignItems: 'center', justifyContent: 'center' },
});
