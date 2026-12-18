import { useEffect, useMemo, useRef, useState } from 'react';
import { Stack, useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import MapView, { Marker, Polyline, type LatLng } from 'react-native-maps';
import LocationPanel from '@/components/LocationPanel';
import { useLiveLocation } from '@/hooks/useLiveLocation';
import { getTrip, type Trip } from '@/lib/api';

// Map screen: the "/map?id=<trip id>" route.
export default function MapScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [trip, setTrip] = useState<Trip | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [following, setFollowing] = useState(false);
  const mapRef = useRef<MapView>(null);
  const location = useLiveLocation();
  const me = location.coords;

  // Load the saved trip (with its route) from the server.
  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    getTrip(id)
      .then((t) => !cancelled && setTrip(t))
      .catch((e) => !cancelled && setError(e instanceof Error ? e.message : 'Could not load the trip.'));
    return () => {
      cancelled = true;
    };
  }, [id]);

  // GeoJSON stores [longitude, latitude]; the map wants { latitude, longitude }.
  const routeCoords: LatLng[] = useMemo(
    () => trip?.route.coordinates.map(([longitude, latitude]) => ({ latitude, longitude })) ?? [],
    [trip],
  );

  function showWholeRoute() {
    setFollowing(false);
    mapRef.current?.fitToCoordinates(routeCoords, {
      edgePadding: { top: 60, right: 40, bottom: 220, left: 40 },
      animated: true,
    });
  }

  // Follow mode: keep the camera centred on you as you move.
  useEffect(() => {
    if (following && me) {
      mapRef.current?.animateCamera({ center: { latitude: me.latitude, longitude: me.longitude } }, { duration: 500 });
    }
  }, [following, me]);

  if (error) {
    return (
      <View style={styles.center}>
        <Text style={styles.error}>{error}</Text>
      </View>
    );
  }
  if (!trip) {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
      </View>
    );
  }

  const start = routeCoords[0];
  const end = routeCoords[routeCoords.length - 1];

  return (
    <View style={styles.flex}>
      <Stack.Screen options={{ title: trip.name }} />

      <MapView
        ref={mapRef}
        style={styles.flex}
        initialRegion={{
          latitude: trip.source.latitude,
          longitude: trip.source.longitude,
          latitudeDelta: 0.1,
          longitudeDelta: 0.1,
        }}
        onMapReady={showWholeRoute}
        onPanDrag={() => setFollowing(false)} // moving the map by hand stops following
      >
        <Polyline coordinates={routeCoords} strokeColor="#1f6feb" strokeWidth={5} />
        {start && <Marker coordinate={start} title={trip.source.name} pinColor="green" />}
        {end && <Marker coordinate={end} title={trip.destination.name} pinColor="red" />}
        {me && (
          <Marker
            coordinate={{ latitude: me.latitude, longitude: me.longitude }}
            title="You"
            anchor={{ x: 0.5, y: 0.5 }}
            tracksViewChanges={false}
          >
            <View style={styles.meDot} />
          </Marker>
        )}
      </MapView>

      <View style={styles.controls}>
        <Pressable style={[styles.chip, following && styles.chipOn]} onPress={() => setFollowing((f) => !f)} disabled={!me}>
          <Text style={[styles.chipText, following && styles.chipTextOn]}>{following ? 'Following you' : 'Follow me'}</Text>
        </Pressable>
        <Pressable style={styles.chip} onPress={showWholeRoute}>
          <Text style={styles.chipText}>Whole route</Text>
        </Pressable>
      </View>

      <View style={styles.sheet}>
        <Text style={styles.title} numberOfLines={1}>
          {trip.source.name} → {trip.destination.name}
        </Text>
        <Text style={styles.sub}>
          {(trip.distance_m / 1000).toFixed(1)} km · about {Math.round(trip.duration_s / 60)} min
        </Text>
        <LocationPanel location={location} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  error: { color: '#cf222e', fontSize: 15, textAlign: 'center' },
  meDot: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#1f6feb',
    borderWidth: 3,
    borderColor: '#fff',
  },
  controls: { position: 'absolute', top: 12, right: 12, gap: 8, alignItems: 'flex-end' },
  chip: {
    backgroundColor: '#fff',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 3,
  },
  chipOn: { backgroundColor: '#1f6feb' },
  chipText: { fontWeight: '600', color: '#1f6feb' },
  chipTextOn: { color: '#fff' },
  sheet: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 28,
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 16,
    gap: 8,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  title: { fontSize: 17, fontWeight: '700' },
  sub: { fontSize: 14, color: '#555', marginBottom: 4 },
});
