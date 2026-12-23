import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { PlacePicker } from '@/components/PlacePicker';
import { Button, Field, Notice, Press } from '@/components/ui';
import { useCurrentPosition } from '@/hooks/useCurrentPosition';
import { createTrip, type Place } from '@/lib/api';
import { failure, success } from '@/lib/haptics';
import { C, R, T } from '@/lib/theme';

// Plan a ride: "/create". Starts from where you are unless you pick somewhere else,
// so usually the destination is the only thing to fill in.
export default function PlanRide() {
  const here = useCurrentPosition();
  const insets = useSafeAreaInsets();
  const [name, setName] = useState('');
  const [chosenStart, setStart] = useState<Place | null>(null);
  const [destination, setDestination] = useState<Place | null>(null);
  const [picking, setPicking] = useState<'start' | 'destination' | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const start: Place | null = chosenStart ?? (here ? { name: 'My current location', ...here } : null);
  const suggested = destination ? `Ride to ${destination.name}`.slice(0, 100) : '';

  async function create() {
    if (!start || !destination) return;
    setSaving(true);
    setError(null);
    try {
      const { trip } = await createTrip({ name: name.trim() || suggested, source: start, destination });
      success();
      router.replace({ pathname: '/map', params: { id: trip.id } });
    } catch (e) {
      failure();
      setError(e instanceof Error ? e.message : 'Could not create the ride.');
      setSaving(false);
    }
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={80}>
      <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        <View style={styles.route}>
          <Stop icon="radio-button-on" color={C.green} label="From" place={start} empty="Choose a starting place" onPress={() => setPicking('start')} />
          <View style={styles.joint} />
          <Stop icon="location" color={C.danger} label="To" place={destination} empty="Where are you riding?" onPress={() => setPicking('destination')} />
        </View>
        <Field label="Ride name (optional)" value={name} onChangeText={setName} placeholder={suggested || 'Sunday morning ride'} maxLength={100} returnKeyType="done" />
      </ScrollView>

      <View style={[styles.foot, { paddingBottom: insets.bottom + 16 }]}>
        {!!error && <Notice text={error} />}
        <Button title="Create ride" onPress={create} disabled={!start || !destination} loading={saving} />
      </View>

      <PlacePicker
        visible={picking !== null}
        title={picking === 'start' ? 'Starting place' : 'Destination'}
        near={here}
        allowMyLocation={picking === 'start'}
        onClose={() => setPicking(null)}
        onPick={(place) => {
          if (picking === 'start') setStart(place);
          else setDestination(place);
          setPicking(null);
        }}
      />
    </KeyboardAvoidingView>
  );
}

function Stop({ icon, color, label, place, empty, onPress }: { icon: 'radio-button-on' | 'location'; color: string; label: string; place: Place | null; empty: string; onPress: () => void }) {
  return (
    <Press onPress={onPress} style={styles.stop} label={`${label}: ${place?.name ?? empty}`}>
      <Ionicons name={icon} size={22} color={color} style={styles.stopIcon} />
      <View style={{ flex: 1 }}>
        <Text style={T.small}>{label}</Text>
        <Text style={[T.strong, !place && { color: C.faint }]} numberOfLines={1}>
          {place?.name ?? empty}
        </Text>
        {!!place?.address && (
          <Text style={T.small} numberOfLines={1}>
            {place.address}
          </Text>
        )}
      </View>
      <Ionicons name="chevron-forward" size={18} color={C.faint} />
    </Press>
  );
}

const styles = StyleSheet.create({
  page: { padding: 20, gap: 24 },
  route: { backgroundColor: C.card, borderRadius: R.card, padding: 6 },
  stop: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14, minHeight: 68 },
  stopIcon: { width: 24, textAlign: 'center' },
  joint: { height: 1, backgroundColor: C.line, marginLeft: 52, marginRight: 14 },
  foot: { paddingHorizontal: 20, paddingTop: 12, gap: 12 },
});
