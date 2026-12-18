import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Stack, useLocalSearchParams } from 'expo-router';
import * as Linking from 'expo-linking';
import { ActivityIndicator, Pressable, ScrollView, Share, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Camera, CircleLayer, LineLayer, MapView, Models, ShapeSource, StyleImport, SymbolLayer } from '@rnmapbox/maps';
import LocationPanel from '@/components/LocationPanel';
import { formationPositions, RiderBike, RiderLabels, type BikeLabel, type BikeOnMap } from '@/components/RiderLayers';
import { useLiveLocation } from '@/hooks/useLiveLocation';
import { useTripSocket, type RiderPosition } from '@/hooks/useTripSocket';
import { getTrip, type TripDetails } from '@/lib/api';
import { groupByDistance, metresBetween, timeAgo } from '@/lib/geo';
import { lightPresetForNow, MAP_STYLE, MAPBOX_TOKEN, metresPerPixel } from '@/lib/mapbox';
import { BIKE_MODELS, MY_COLOR, riderColor, riderModelId } from '@/lib/riders';
import { useSession } from '@/lib/session';

// Map screen: the "/map?id=<trip id>" route, on Mapbox with 3D bikes.
//
// - Overview: north-up map of the whole route. "Follow me" keeps you centred.
// - Ride view: 3D camera behind your bike, turning with your direction of travel.
// - Tap a bike (or a name in the list) for that rider's card; "Follow" keeps them on screen.
// - Moving the map by hand pauses any following; "Re-centre" resumes it.

const STALE_AFTER_MS = 60_000; // no update for a minute: shown as "last seen"
const RIDE_ZOOM = 17.6;
const RIDE_PITCH = 62;

type Rider = {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  heading: number | null;
  speed: number | null; // m/s
  live: boolean;
  at: number;
  isMe: boolean;
};

type CameraMode = { kind: 'overview' } | { kind: 'follow-me' } | { kind: 'ride' } | { kind: 'follow-rider'; id: string };

export default function MapScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user, token } = useSession();
  const { height: screenH } = useWindowDimensions();
  const [details, setDetails] = useState<TripDetails | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<CameraMode>({ kind: 'overview' });
  const [paused, setPaused] = useState(false); // the user moved the map by hand
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(12);
  const [now, setNow] = useState(() => Date.now());
  const cameraRef = useRef<Camera>(null);
  const location = useLiveLocation();
  const me = location.coords;

  // Tick every 5 s so "last seen" and live/stale states stay current.
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(t);
  }, []);

  const loadTrip = useCallback(() => {
    if (!id) return;
    getTrip(id)
      .then(setDetails)
      .catch((e) => setError(e instanceof Error ? e.message : 'Could not load the trip.'));
  }, [id]);
  useEffect(loadTrip, [loadTrip]);

  const myPosition = useMemo(
    () =>
      me
        ? {
            latitude: me.latitude,
            longitude: me.longitude,
            speed: me.speed != null && me.speed >= 0 ? me.speed : null,
            heading: location.course,
            accuracy: me.accuracy,
          }
        : null,
    [me, location.course],
  );
  const { riders: others, connected } = useTripSocket({
    tripId: id,
    token,
    myUserId: user?.id,
    me: myPosition,
    onMemberJoined: loadTrip,
  });

  const trip = details?.trip;

  // Everyone with a known position: us (from GPS) and the others (live from the server).
  const riders: Rider[] = useMemo(() => {
    const list: Rider[] = others.map((r: RiderPosition) => ({
      id: r.userId,
      name: r.name,
      latitude: r.latitude,
      longitude: r.longitude,
      heading: r.heading,
      speed: r.speed,
      live: r.online && now - r.at < STALE_AFTER_MS,
      at: r.at,
      isMe: false,
    }));
    if (me && user) {
      list.unshift({
        id: user.id,
        name: 'You',
        latitude: me.latitude,
        longitude: me.longitude,
        heading: location.course,
        speed: myPosition?.speed ?? null,
        live: true,
        at: now,
        isMe: true,
      });
    }
    return list;
  }, [others, me, user, location.course, myPosition, now]);

  // Riders closer than ~14 px on screen (at least 7 m) ride "together": their
  // bikes are spread into a formation so all of them stay visible.
  const centreLat = me?.latitude ?? trip?.source.latitude ?? 0;
  const togetherM = Math.max(7, 14 * metresPerPixel(zoom, centreLat));
  const { bikes, labels } = useMemo(() => {
    const groups = groupByDistance(riders, togetherM);
    const bikes: BikeOnMap[] = [];
    const labels: BikeLabel[] = [];
    for (const g of groups) {
      const lead = g.items.find((r) => r.isMe) ?? g.items[0];
      const rest = g.items.filter((r) => r !== lead);
      const heading = lead.heading ?? 0;
      const anchor = { latitude: lead.latitude, longitude: lead.longitude };
      const spots = g.items.length > 1 ? formationPositions(anchor, heading, g.items.length) : [anchor];
      [lead, ...rest].forEach((r, i) =>
        bikes.push({
          id: r.id,
          ...spots[i],
          // in a group, everyone faces the leader's direction so the formation looks tidy
          heading: g.items.length > 1 ? heading : (r.heading ?? 0),
          modelId: riderModelId(r.id, r.isMe),
          color: r.isMe ? MY_COLOR : riderColor(r.id),
          faded: !r.live,
          isMe: r.isMe,
        }),
      );
      labels.push({
        key: g.items.map((r) => r.id).sort().join(','),
        ...anchor,
        text:
          g.items.length > 1
            ? `${lead.name} +${rest.length}`
            : lead.live || lead.isMe
              ? lead.name
              : `${lead.name} · ${timeAgo(lead.at, now)}`,
        color: lead.isMe ? MY_COLOR : riderColor(lead.id),
        isMe: lead.isMe,
      });
    }
    return { bikes, labels };
  }, [riders, togetherM, now]);

  const routeShape = useMemo<GeoJSON.Feature<GeoJSON.LineString> | null>(
    () => (trip ? { type: 'Feature', properties: {}, geometry: trip.route } : null),
    [trip],
  );
  const endpoints = useMemo<GeoJSON.FeatureCollection<GeoJSON.Point> | null>(
    () =>
      trip
        ? {
            type: 'FeatureCollection',
            features: [
              { type: 'Feature', properties: { kind: 'start', name: trip.source.name }, geometry: { type: 'Point', coordinates: trip.route.coordinates[0] } },
              { type: 'Feature', properties: { kind: 'end', name: trip.destination.name }, geometry: { type: 'Point', coordinates: trip.route.coordinates[trip.route.coordinates.length - 1] } },
            ],
          }
        : null,
    [trip],
  );

  // ---- camera ----

  const showWholeRoute = useCallback(() => {
    if (!trip) return;
    const lngs = trip.route.coordinates.map((c) => c[0]);
    const lats = trip.route.coordinates.map((c) => c[1]);
    cameraRef.current?.setCamera({
      bounds: {
        ne: [Math.max(...lngs), Math.max(...lats)],
        sw: [Math.min(...lngs), Math.min(...lats)],
        paddingTop: 90,
        paddingBottom: Math.round(screenH * 0.38),
        paddingLeft: 50,
        paddingRight: 50,
      },
      heading: 0,
      pitch: 0,
      animationDuration: 900,
      animationMode: 'easeTo',
    });
  }, [trip, screenH]);

  // Follow whatever the current mode tracks, unless the user has taken over.
  const followed = mode.kind === 'follow-rider' ? riders.find((r) => r.id === mode.id) : riders.find((r) => r.isMe);
  useEffect(() => {
    if (paused || mode.kind === 'overview' || !followed) return;
    const centre: [number, number] = [followed.longitude, followed.latitude];
    if (mode.kind === 'ride') {
      cameraRef.current?.setCamera({
        centerCoordinate: centre,
        heading: followed.heading ?? 0,
        pitch: RIDE_PITCH,
        zoomLevel: RIDE_ZOOM,
        padding: { paddingTop: 0, paddingBottom: Math.round(screenH * 0.42), paddingLeft: 0, paddingRight: 0 },
        animationDuration: 1000,
        animationMode: 'easeTo',
      });
    } else {
      cameraRef.current?.setCamera({ centerCoordinate: centre, animationDuration: 800, animationMode: 'easeTo' });
    }
  }, [mode, paused, followed?.latitude, followed?.longitude, followed?.heading, screenH]); // eslint-disable-line react-hooks/exhaustive-deps

  function setCameraMode(next: CameraMode) {
    setPaused(false);
    setMode(next);
    if (next.kind === 'overview') showWholeRoute();
    if (next.kind !== 'ride' && mode.kind === 'ride') {
      cameraRef.current?.setCamera({
        pitch: 0,
        heading: 0,
        zoomLevel: 15.5,
        padding: { paddingTop: 0, paddingBottom: 0, paddingLeft: 0, paddingRight: 0 },
        animationDuration: 700,
      });
    }
  }

  async function share() {
    if (!trip) return;
    const link = Linking.createURL(`/join/${trip.join_code}`);
    await Share.share({ message: `Join my ride "${trip.name}" on RideSync.\nCode: ${trip.join_code}\n${link}` });
  }

  // ---- render ----

  if (!MAPBOX_TOKEN) {
    return (
      <View style={styles.center}>
        <Text style={styles.error}>Map not set up: EXPO_PUBLIC_MAPBOX_TOKEN is missing in app/.env.</Text>
      </View>
    );
  }
  if (error) {
    return (
      <View style={styles.center}>
        <Text style={styles.error}>{error}</Text>
      </View>
    );
  }
  if (!details || !trip || !routeShape || !endpoints) {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
      </View>
    );
  }

  const riding = mode.kind === 'ride';
  const selected = riders.find((r) => r.id === selectedId) ?? null;
  const light = riding && lightPresetForNow() === 'day' ? 'dusk' : lightPresetForNow();

  return (
    <View style={styles.flex}>
      <Stack.Screen
        options={{
          title: trip.name,
          headerRight: () => (
            <Pressable onPress={share} hitSlop={10}>
              <Text style={styles.headerButton}>Share</Text>
            </Pressable>
          ),
        }}
      />

      <MapView
        style={styles.flex}
        styleURL={MAP_STYLE}
        scaleBarEnabled={false}
        compassEnabled={!riding}
        logoPosition={{ bottom: 8, left: 8 }}
        attributionPosition={{ bottom: 8, right: 8 }}
        onDidFinishLoadingMap={showWholeRoute}
        onMapIdle={(state) => setZoom(state.properties.zoom)}
        onCameraChanged={(state) => {
          // A finger on the map while following: hand control to the user.
          if (state.gestures.isGestureActive && mode.kind !== 'overview' && !paused) setPaused(true);
        }}
        onPress={() => setSelectedId(null)}
      >
        <StyleImport
          id="basemap"
          existing
          config={{
            lightPreset: light,
            show3dObjects: true,
            showPointOfInterestLabels: !riding,
          }}
        />
        <Camera
          ref={cameraRef}
          defaultSettings={{ centerCoordinate: [trip.source.longitude, trip.source.latitude], zoomLevel: 12 }}
        />
        <Models models={BIKE_MODELS} />

        {/* the route: a soft glow under a bright core line */}
        <ShapeSource id="route" shape={routeShape}>
          <LineLayer
            id="route-glow"
            style={{ lineColor: '#39c5cf', lineWidth: riding ? 22 : 14, lineOpacity: 0.35, lineBlur: 8, lineCap: 'round', lineJoin: 'round', lineEmissiveStrength: 1 }}
          />
          <LineLayer
            id="route-core"
            style={{ lineColor: riding ? '#5ee7f2' : '#1f6feb', lineWidth: riding ? 9 : 5, lineCap: 'round', lineJoin: 'round', lineEmissiveStrength: 1 }}
          />
        </ShapeSource>

        <ShapeSource id="endpoints" shape={endpoints}>
          <CircleLayer
            id="endpoints-dot"
            style={{
              circleRadius: 8,
              circleColor: ['match', ['get', 'kind'], 'start', '#2da44e', '#cf222e'],
              circleStrokeColor: '#ffffff',
              circleStrokeWidth: 3,
              circleEmissiveStrength: 1,
            }}
          />
          <SymbolLayer
            id="endpoints-name"
            style={{
              textField: ['get', 'name'],
              textSize: 12,
              textOffset: [0, 1.4],
              textAnchor: 'top',
              textColor: '#1f2328',
              textHaloColor: '#ffffff',
              textHaloWidth: 1.5,
              textEmissiveStrength: 1,
            }}
          />
        </ShapeSource>

        {bikes.map((b) => (
          <RiderBike key={b.id} bike={b} onPress={setSelectedId} />
        ))}
        <RiderLabels labels={labels} />
      </MapView>

      <View style={styles.controls}>
        {paused && mode.kind !== 'overview' && <Chip label="Re-centre" onPress={() => setPaused(false)} active />}
        {riding ? (
          <Chip label="Exit ride view" onPress={() => setCameraMode({ kind: 'overview' })} />
        ) : (
          <>
            <Chip label="Ride view (3D)" onPress={() => setCameraMode({ kind: 'ride' })} disabled={!me} />
            <Chip
              label={mode.kind === 'follow-me' ? 'Following you' : 'Follow me'}
              onPress={() => setCameraMode(mode.kind === 'follow-me' ? { kind: 'overview' } : { kind: 'follow-me' })}
              active={mode.kind === 'follow-me'}
              disabled={!me}
            />
          </>
        )}
        {!riding && <Chip label="Whole route" onPress={() => setCameraMode({ kind: 'overview' })} />}
      </View>

      {!connected && (
        <View style={styles.banner}>
          <Text style={styles.bannerText}>Reconnecting to live locations…</Text>
        </View>
      )}

      <View style={styles.sheet}>
        {selected ? (
          <RiderCard
            rider={selected}
            me={riders.find((r) => r.isMe) ?? null}
            isLeader={selected.id === trip.leader_id}
            now={now}
            following={mode.kind === 'follow-rider' && mode.id === selected.id}
            onFollow={() =>
              setCameraMode(
                mode.kind === 'follow-rider' && mode.id === selected.id ? { kind: 'overview' } : selected.isMe ? { kind: 'follow-me' } : { kind: 'follow-rider', id: selected.id },
              )
            }
            onClose={() => setSelectedId(null)}
          />
        ) : (
          <>
            {!riding && (
              <>
                <Text style={styles.title} numberOfLines={1}>
                  {trip.source.name} → {trip.destination.name}
                </Text>
                <Text style={styles.sub}>
                  {(trip.distance_m / 1000).toFixed(1)} km · about {Math.round(trip.duration_s / 60)} min · code{' '}
                  <Text style={styles.code}>{trip.join_code}</Text>
                </Text>
              </>
            )}
            <RiderList details={details} riders={riders} myId={user?.id} now={now} onSelect={setSelectedId} />
            <LocationPanel location={location} />
          </>
        )}
      </View>
    </View>
  );
}

function RiderCard({
  rider,
  me,
  isLeader,
  now,
  following,
  onFollow,
  onClose,
}: {
  rider: Rider;
  me: Rider | null;
  isLeader: boolean;
  now: number;
  following: boolean;
  onFollow: () => void;
  onClose: () => void;
}) {
  const distance = me && !rider.isMe ? metresBetween(me, rider) : null;
  const speed = rider.speed != null && rider.speed >= 0 ? `${(rider.speed * 3.6).toFixed(0)} km/h` : '—';
  return (
    <View style={styles.card}>
      <View style={styles.cardHead}>
        <View style={[styles.dotLarge, { backgroundColor: rider.isMe ? MY_COLOR : riderColor(rider.id) }]} />
        <Text style={styles.cardName}>
          {isLeader ? '⭐ ' : ''}
          {rider.name}
        </Text>
        <Pressable onPress={onClose} hitSlop={10}>
          <Text style={styles.close}>✕</Text>
        </Pressable>
      </View>
      <View style={styles.cardStats}>
        <Stat label="Status" value={rider.isMe ? 'You' : rider.live ? 'Live' : `Seen ${timeAgo(rider.at, now)}`} />
        <Stat label="Speed" value={speed} />
        <Stat label="From you" value={distance == null ? '—' : distance < 1000 ? `${Math.round(distance)} m` : `${(distance / 1000).toFixed(1)} km`} />
      </View>
      <Pressable style={[styles.followButton, following && styles.followOn]} onPress={onFollow}>
        <Text style={[styles.followText, following && styles.followTextOn]}>{following ? 'Stop following' : `Follow ${rider.isMe ? 'me' : rider.name}`}</Text>
      </Pressable>
    </View>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={styles.statValue}>{value}</Text>
    </View>
  );
}

// A chip per member: colour, leader star, name, and live / last seen / not started. Tap to select.
function RiderList({
  details,
  riders,
  myId,
  now,
  onSelect,
}: {
  details: TripDetails;
  riders: Rider[];
  myId: string | undefined;
  now: number;
  onSelect: (id: string) => void;
}) {
  const byId = new Map(riders.map((r) => [r.id, r]));
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.riders}>
      {details.members.map((m) => {
        const isMe = m.id === myId;
        const r = byId.get(m.id);
        const status = isMe ? 'you' : !r ? 'not started' : r.live ? 'live' : timeAgo(r.at, now);
        return (
          <Pressable key={m.id} style={styles.rider} onPress={() => r && onSelect(m.id)} disabled={!r}>
            <View style={[styles.dot, { backgroundColor: isMe ? MY_COLOR : riderColor(m.id) }]} />
            <Text style={styles.riderName}>
              {m.id === details.trip.leader_id ? '⭐ ' : ''}
              {isMe ? 'You' : m.name}
            </Text>
            <Text style={[styles.riderStatus, status === 'live' && styles.live]}>{status}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

function Chip({ label, onPress, active, disabled }: { label: string; onPress: () => void; active?: boolean; disabled?: boolean }) {
  return (
    <Pressable style={[styles.chip, active && styles.chipOn, disabled && styles.chipDisabled]} onPress={onPress} disabled={disabled}>
      <Text style={[styles.chipText, active && styles.chipTextOn]}>{label}</Text>
    </Pressable>
  );
}

const shadow = {
  shadowColor: '#000',
  shadowOpacity: 0.15,
  shadowRadius: 6,
  shadowOffset: { width: 0, height: 2 },
  elevation: 4,
};

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  error: { color: '#cf222e', fontSize: 15, textAlign: 'center' },
  headerButton: { color: '#1f6feb', fontSize: 16, fontWeight: '600' },
  controls: { position: 'absolute', top: 12, right: 12, gap: 8, alignItems: 'flex-end' },
  chip: { backgroundColor: '#fff', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, ...shadow },
  chipOn: { backgroundColor: '#1f6feb' },
  chipDisabled: { opacity: 0.5 },
  chipText: { fontWeight: '600', color: '#1f6feb' },
  chipTextOn: { color: '#fff' },
  banner: { position: 'absolute', top: 12, left: 12, backgroundColor: '#fff8c5', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 12, ...shadow },
  bannerText: { fontSize: 13, color: '#7d4e00' },
  sheet: { position: 'absolute', left: 12, right: 12, bottom: 34, backgroundColor: '#fff', borderRadius: 16, padding: 14, gap: 10, ...shadow },
  title: { fontSize: 17, fontWeight: '700' },
  sub: { fontSize: 14, color: '#555' },
  code: { fontWeight: '700', color: '#1f2328', letterSpacing: 1 },
  riders: { gap: 8 },
  rider: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#f6f8fa', borderRadius: 14, paddingHorizontal: 10, paddingVertical: 5 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  dotLarge: { width: 14, height: 14, borderRadius: 7 },
  riderName: { fontSize: 13, fontWeight: '600' },
  riderStatus: { fontSize: 12, color: '#666' },
  live: { color: '#1a7f37', fontWeight: '600' },
  card: { gap: 12 },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cardName: { flex: 1, fontSize: 18, fontWeight: '700' },
  close: { fontSize: 18, color: '#666' },
  cardStats: { flexDirection: 'row', justifyContent: 'space-between' },
  stat: { gap: 2 },
  statLabel: { fontSize: 12, color: '#666' },
  statValue: { fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'] },
  followButton: { borderWidth: 1.5, borderColor: '#1f6feb', borderRadius: 10, paddingVertical: 10, alignItems: 'center' },
  followOn: { backgroundColor: '#1f6feb' },
  followText: { color: '#1f6feb', fontWeight: '600' },
  followTextOn: { color: '#fff' },
});
