import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Stack, useLocalSearchParams } from 'expo-router';
import * as Linking from 'expo-linking';
import { ActivityIndicator, Platform, Pressable, ScrollView, Share, StyleSheet, Text, useWindowDimensions, Vibration, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import MapView, { Marker, Polyline, type LatLng, type Region } from 'react-native-maps';
import { BikeMarker, type BikeOnMap } from '@/components/BikeMarker';
import LocationPanel from '@/components/LocationPanel';
import { NavBanner } from '@/components/NavBanner';
import { useLiveLocation } from '@/hooks/useLiveLocation';
import { useTripSocket, type RiderEvent, type RiderPosition } from '@/hooks/useTripSocket';
import { getTrip, type TripDetails } from '@/lib/api';
import { groupByDistance, metresBetween, offsetMetres, timeAgo } from '@/lib/geo';
import { formatDistance, navigate, prepareRoute, splitRoute } from '@/lib/navigation';
import { MY_COLOR, riderColor } from '@/lib/riders';
import { useSession } from '@/lib/session';
import { DARK_MAP_STYLE } from '@/lib/mapStyle';

// Map screen: the "/map?id=<trip id>" route. Works in Expo Go (Apple Maps on
// iPhone, Google Maps on Android).
//
// - Overview: north-up map of the whole route; "Follow me" keeps you centred.
// - Ride view: navigation style. Dark map, tilted camera behind your bike that
//   turns with you, next-turn banner, street name, speed / distance left / arrival.
// - Tap a bike (or a name) for that rider's card; "Follow" keeps them on screen.
// - Moving the map by hand pauses following; "Re-centre" resumes it.
// - Stopped riders: the server says when someone pulls over for 2+ minutes. The phone
//   vibrates and shows an alert card (Show / OK), and "riding again" when they move on.

const STALE_AFTER_MS = 60_000; // no update for a minute: shown as "last seen"
const HIDE_AFTER_MS = 10 * 60_000; // gone for 10 minutes: off the map (still in the rider list)
const OFF_ROUTE_M = 60; // further than this from the route line: "Off route"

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
  stoppedSince: number | null; // stopped for 2+ minutes (from the server)
};

// "3 min" for how long a rider has been stopped.
function stoppedFor(r: Rider, now: number): string {
  return `${Math.max(1, Math.round((now - (r.stoppedSince ?? now)) / 60_000))} min`;
}

type CameraMode = { kind: 'overview' } | { kind: 'follow-me' } | { kind: 'ride' } | { kind: 'follow-rider'; id: string };

export default function MapScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user, token } = useSession();
  const { height: screenH } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [details, setDetails] = useState<TripDetails | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<CameraMode>({ kind: 'overview' });
  const [paused, setPaused] = useState(false); // the user moved the map by hand
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [latDelta, setLatDelta] = useState(0.1); // current zoom
  const [now, setNow] = useState(() => Date.now());
  const [dismissed, setDismissed] = useState<Set<string>>(() => new Set()); // stop alerts closed with OK
  const [toast, setToast] = useState<string | null>(null); // "Priya is riding again"
  const [bottomH, setBottomH] = useState(0); // height of the bottom panel, to put the alert above it
  const mapRef = useRef<MapView>(null);
  const location = useLiveLocation();
  const me = location.coords;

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
  const onRiderEvent = useCallback((e: RiderEvent) => {
    if (e.kind === 'stopped') {
      Vibration.vibrate([0, 400, 200, 400]);
    } else {
      setToast(`▶ ${e.name} is riding again`);
    }
  }, []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(t);
  }, [toast]);
  const { riders: others, connected } = useTripSocket({
    tripId: id,
    token,
    myUserId: user?.id,
    me: myPosition,
    onMemberJoined: loadTrip,
    onRiderEvent,
  });

  const trip = details?.trip;
  const prepared = useMemo(() => (trip ? prepareRoute(trip.route.coordinates, trip.steps ?? []) : null), [trip]);
  const nav = useMemo(() => (trip && prepared && me ? navigate(prepared, trip.steps ?? [], me) : null), [trip, prepared, me]);
  const routeParts = useMemo(() => {
    if (!trip || !prepared) return { done: [] as LatLng[], ahead: [] as LatLng[] };
    if (!nav) return { done: [], ahead: trip.route.coordinates.map(([longitude, latitude]) => ({ latitude, longitude })) };
    return splitRoute(trip.route.coordinates, prepared, nav.offRouteM > OFF_ROUTE_M ? 0 : nav.alongM);
  }, [trip, prepared, nav]);

  // Everyone with a known position: us (GPS) and the others (live from the server).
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
      stoppedSince: r.stoppedSince ?? null,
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
        stoppedSince: null,
      });
    }
    return list;
  }, [others, me, user, location.course, myPosition, now]);

  const riding = mode.kind === 'ride';
  // Which way the camera faces: overview is north-up (rotation off); ride view faces our direction.
  const cameraHeading = riding ? (location.course ?? 0) : 0;
  const bikeSize = riding ? 72 : 48;

  // Riders closer than about a bike's width on screen ride "together": spread their
  // bikes into a formation (staggered pairs behind the leader) so all stay visible.
  const metresPerPoint = (latDelta * 111_000) / screenH;
  const { bikes } = useMemo(() => {
    // Riders gone for a while (went home, phone off) leave the map but stay in the rider list.
    const onMap = riders.filter((r) => r.isMe || now - r.at < HIDE_AFTER_MS);
    const groups = groupByDistance(onMap, Math.max(6, bikeSize * 0.6 * metresPerPoint));
    const bikes: BikeOnMap[] = [];
    for (const g of groups) {
      const lead = g.items.find((r) => r.isMe) ?? g.items[0];
      const rest = g.items.filter((r) => r !== lead);
      const heading = lead.heading ?? 0;
      const lateral = bikeSize * 0.42 * metresPerPoint;
      const back = bikeSize * 0.55 * metresPerPoint;
      [lead, ...rest].forEach((r, k) => {
        let spot = { latitude: lead.latitude, longitude: lead.longitude };
        if (k > 0) {
          const row = Math.ceil(k / 2);
          spot = offsetMetres(offsetMetres(spot, heading + 180, row * back), heading + (k % 2 ? -90 : 90), lateral);
        }
        bikes.push({
          id: r.id,
          ...spot,
          heading: g.items.length > 1 ? heading : (r.heading ?? 0),
          color: r.isMe ? MY_COLOR : riderColor(r.id),
          label:
            k === 0
              ? g.items.length > 1
                ? `${lead.name} +${rest.length}`
                : r.stoppedSince != null && !r.isMe
                  ? `${r.name} · ⏸ ${stoppedFor(r, now)}`
                  : r.live || r.isMe
                    ? r.name
                    : `${r.name} · ${timeAgo(r.at, now)}`
              : null,
          faded: !r.live,
          isMe: r.isMe,
        });
      });
    }
    // draw back-to-front so nearer bikes overlap farther ones
    return { bikes: bikes.sort((a, b) => (a.isMe ? 1 : b.isMe ? -1 : b.latitude - a.latitude)) };
  }, [riders, metresPerPoint, bikeSize, now]);

  // ---- camera ----

  const showWholeRoute = useCallback(() => {
    if (!trip) return;
    mapRef.current?.fitToCoordinates(
      trip.route.coordinates.map(([longitude, latitude]) => ({ latitude, longitude })),
      { edgePadding: { top: 80, right: 50, bottom: Math.round(screenH * 0.36), left: 50 }, animated: true },
    );
  }, [trip, screenH]);

  const followed = mode.kind === 'follow-rider' ? riders.find((r) => r.id === mode.id) : riders.find((r) => r.isMe);
  useEffect(() => {
    if (paused || mode.kind === 'overview' || !followed) return;
    const center = { latitude: followed.latitude, longitude: followed.longitude };
    if (mode.kind === 'ride') {
      mapRef.current?.animateCamera(
        { center, heading: followed.heading ?? 0, pitch: 60, altitude: 220, zoom: 18.2 },
        { duration: 900 },
      );
    } else {
      mapRef.current?.animateCamera({ center }, { duration: 700 });
    }
  }, [mode, paused, followed?.latitude, followed?.longitude, followed?.heading]); // eslint-disable-line react-hooks/exhaustive-deps

  function setCameraMode(next: CameraMode) {
    setPaused(false);
    if (mode.kind === 'ride' && next.kind !== 'ride') {
      mapRef.current?.animateCamera({ pitch: 0, heading: 0 }, { duration: 500 });
    }
    setMode(next);
    if (next.kind === 'overview') setTimeout(showWholeRoute, mode.kind === 'ride' ? 520 : 0);
  }

  async function share() {
    if (!trip) return;
    const link = Linking.createURL(`/join/${trip.join_code}`);
    await Share.share({ message: `Join my ride "${trip.name}" on RideSync.\nCode: ${trip.join_code}\n${link}` });
  }

  if (error) {
    return (
      <View style={styles.center}>
        <Text style={styles.error}>{error}</Text>
      </View>
    );
  }
  if (!details || !trip) {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
      </View>
    );
  }

  const selected = riders.find((r) => r.id === selectedId) ?? null;
  const stopped = riders.filter(
    (r) => !r.isMe && r.stoppedSince != null && now - r.at < HIDE_AFTER_MS && !dismissed.has(`${r.id}:${r.stoppedSince}`),
  );
  // Where a rider is compared to us: along the route if we can, else straight-line.
  const whereIs = (r: Rider): string => {
    if (prepared && nav && trip) {
      const theirs = navigate(prepared, trip.steps ?? [], r);
      if (theirs.offRouteM <= OFF_ROUTE_M && nav.offRouteM <= OFF_ROUTE_M) {
        const d = theirs.alongM - nav.alongM;
        return `${formatDistance(Math.abs(d))} ${d < 0 ? 'behind you' : 'ahead'}`;
      }
    }
    return me ? `${formatDistance(metresBetween(me, r))} away` : '';
  };
  const offRoute = !!nav && nav.offRouteM > OFF_ROUTE_M;
  const mySpeedKmh = myPosition?.speed != null ? Math.round(myPosition.speed * 3.6) : null;
  const etaMin = nav ? Math.round(((nav.remainingM / trip.distance_m) * trip.duration_s) / 60) : null;
  const arrival = etaMin != null ? new Date(now + etaMin * 60_000) : null;
  const start = trip.route.coordinates[0];
  const end = trip.route.coordinates[trip.route.coordinates.length - 1];

  return (
    <View style={styles.flex}>
      <Stack.Screen
        options={{
          title: trip.name,
          headerShown: !riding, // ride view uses the whole screen, like a navigation app
          headerRight: () => (
            <Pressable onPress={share} hitSlop={10}>
              <Text style={styles.headerButton}>Share</Text>
            </Pressable>
          ),
        }}
      />

      <MapView
        ref={mapRef}
        style={styles.flex}
        initialRegion={{ latitude: trip.source.latitude, longitude: trip.source.longitude, latitudeDelta: 0.1, longitudeDelta: 0.1 }}
        onMapReady={showWholeRoute}
        onRegionChangeComplete={(r: Region) => setLatDelta(r.latitudeDelta)}
        onPanDrag={() => mode.kind !== 'overview' && !paused && setPaused(true)}
        onPress={() => setSelectedId(null)}
        rotateEnabled={false} // the app controls rotation: ride view faces your direction
        pitchEnabled={riding}
        showsBuildings
        showsCompass={false}
        showsPointsOfInterests={!riding}
        showsTraffic={false}
        // navigation look in ride view: dark map (iPhone) / dark style (Android)
        userInterfaceStyle={riding ? 'dark' : 'light'}
        mapType={Platform.OS === 'ios' && riding ? 'mutedStandard' : 'standard'}
        customMapStyle={Platform.OS === 'android' && riding ? DARK_MAP_STYLE : undefined}
        // ride view: put your bike in the lower part of the screen, with the road ahead above
        mapPadding={riding ? { top: insets.top + 120, right: 0, bottom: Math.round(screenH * 0.3), left: 0 } : { top: 0, right: 0, bottom: 0, left: 0 }}
      >
        {/* route: already ridden (dim), and ahead (glow + bright core) */}
        {routeParts.done.length > 1 && <Polyline coordinates={routeParts.done} strokeColor={riding ? 'rgba(140,160,190,0.55)' : 'rgba(31,111,235,0.35)'} strokeWidth={riding ? 8 : 5} />}
        {routeParts.ahead.length > 1 && (
          <>
            <Polyline coordinates={routeParts.ahead} strokeColor="rgba(57,197,207,0.35)" strokeWidth={riding ? 20 : 12} />
            <Polyline coordinates={routeParts.ahead} strokeColor={riding ? '#5ee7f2' : '#1f6feb'} strokeWidth={riding ? 9 : 5} />
          </>
        )}
        <Marker coordinate={{ latitude: start[1], longitude: start[0] }} title={trip.source.name} pinColor="green" />
        <Marker coordinate={{ latitude: end[1], longitude: end[0] }} title={trip.destination.name} pinColor="red" />

        {bikes.map((b) => (
          <BikeMarker key={b.id} bike={b} cameraHeading={cameraHeading} size={bikeSize} onPress={setSelectedId} />
        ))}
      </MapView>

      {/* ---- ride view overlays ---- */}
      {riding && nav && (
        <View style={[styles.navTop, { top: insets.top + 8 }]} pointerEvents="none">
          <NavBanner nav={nav} offRoute={offRoute} />
        </View>
      )}
      {riding && !!nav?.currentStreet && !offRoute && (
        <View style={[styles.streetPill, { bottom: Math.round(screenH * 0.3) - 64 }]} pointerEvents="none">
          <Text style={styles.streetText} numberOfLines={1}>
            {nav.currentStreet}
          </Text>
        </View>
      )}

      <View style={[styles.controls, riding && { top: insets.top + (nav?.next || offRoute ? 150 : 12) }]}>
        {paused && mode.kind !== 'overview' && <Chip label="Re-centre" onPress={() => setPaused(false)} active />}
        {riding ? (
          <Chip label="Exit" onPress={() => setCameraMode({ kind: 'overview' })} dark />
        ) : (
          <>
            <Chip label="▶ Ride view" onPress={() => setCameraMode({ kind: 'ride' })} disabled={!me} active />
            <Chip
              label={mode.kind === 'follow-me' ? 'Following you' : 'Follow me'}
              onPress={() => setCameraMode(mode.kind === 'follow-me' ? { kind: 'overview' } : { kind: 'follow-me' })}
              disabled={!me}
            />
            <Chip label="Whole route" onPress={() => setCameraMode({ kind: 'overview' })} />
          </>
        )}
      </View>

      {stopped.length > 0 ? (
        <View style={[styles.alert, { bottom: bottomH + 8 }]}>
          <Text style={styles.alertIcon}>⏸</Text>
          <View style={styles.flex}>
            <Text style={styles.alertTitle} numberOfLines={1}>
              {stopped[0].name} has stopped
            </Text>
            <Text style={styles.alertSub} numberOfLines={1}>
              {[stoppedFor(stopped[0], now), whereIs(stopped[0])].filter(Boolean).join(' · ')}
              {stopped.length > 1 ? `  ·  +${stopped.length - 1} more` : ''}
            </Text>
          </View>
          <Pressable
            style={styles.alertButton}
            onPress={() => {
              setSelectedId(stopped[0].id);
              setCameraMode({ kind: 'follow-rider', id: stopped[0].id });
            }}
          >
            <Text style={styles.alertButtonText}>Show</Text>
          </Pressable>
          <Pressable
            style={[styles.alertButton, styles.alertButtonQuiet]}
            onPress={() => setDismissed((d) => new Set(d).add(`${stopped[0].id}:${stopped[0].stoppedSince}`))}
          >
            <Text style={styles.alertButtonText}>OK</Text>
          </Pressable>
        </View>
      ) : (
        toast && (
          <View style={[styles.toast, { bottom: bottomH + 8 }]} pointerEvents="none">
            <Text style={styles.toastText}>{toast}</Text>
          </View>
        )
      )}

      {!connected && (
        <View style={[styles.banner, riding && { top: undefined, bottom: 150 }]}>
          <Text style={styles.bannerText}>Reconnecting to live locations…</Text>
        </View>
      )}

      {riding && !selected ? (
        <View style={[styles.rideBar, { paddingBottom: insets.bottom + 12 }]} onLayout={(e) => setBottomH(e.nativeEvent.layout.height)}>
          <View style={styles.speed}>
            <Text style={styles.speedValue}>{mySpeedKmh ?? '–'}</Text>
            <Text style={styles.speedUnit}>km/h</Text>
          </View>
          <View style={styles.rideInfo}>
            <Text style={styles.eta}>{arrival ? arrival.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '–'}</Text>
            <Text style={styles.rideSub}>
              {nav ? `${formatDistance(nav.remainingM)} · ${etaMin} min` : 'Waiting for GPS…'}
            </Text>
          </View>
          <Pressable style={styles.ridersButton} onPress={() => setCameraMode({ kind: 'overview' })}>
            <Text style={styles.ridersCount}>{riders.length}</Text>
            <Text style={styles.ridersLabel}>riders</Text>
          </Pressable>
        </View>
      ) : (
        <View style={[styles.sheet, { bottom: insets.bottom + 12 }]} onLayout={(e) => setBottomH(e.nativeEvent.layout.height + insets.bottom + 12)}>
          {selected ? (
            <RiderCard
              rider={selected}
              me={riders.find((r) => r.isMe) ?? null}
              isLeader={selected.id === trip.leader_id}
              now={now}
              following={mode.kind === 'follow-rider' && mode.id === selected.id}
              onFollow={() =>
                setCameraMode(
                  mode.kind === 'follow-rider' && mode.id === selected.id
                    ? { kind: 'overview' }
                    : selected.isMe
                      ? { kind: 'follow-me' }
                      : { kind: 'follow-rider', id: selected.id },
                )
              }
              onClose={() => setSelectedId(null)}
            />
          ) : (
            <>
              <Text style={styles.title} numberOfLines={1}>
                {trip.source.name} → {trip.destination.name}
              </Text>
              <Text style={styles.sub}>
                {(trip.distance_m / 1000).toFixed(1)} km · about {Math.round(trip.duration_s / 60)} min · code{' '}
                <Text style={styles.code}>{trip.join_code}</Text>
              </Text>
              <RiderList details={details} riders={riders} myId={user?.id} now={now} onSelect={setSelectedId} />
              <LocationPanel location={location} />
            </>
          )}
        </View>
      )}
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
        <Stat
          label="Status"
          value={rider.isMe ? 'You' : rider.stoppedSince != null ? `Stopped ${stoppedFor(rider, now)}` : rider.live ? 'Live' : `Seen ${timeAgo(rider.at, now)}`}
        />
        <Stat label="Speed" value={speed} />
        <Stat label="From you" value={distance == null ? '—' : formatDistance(distance)} />
      </View>
      <Pressable style={[styles.followButton, following && styles.followOn]} onPress={onFollow}>
        <Text style={[styles.followText, following && styles.followTextOn]}>
          {following ? 'Stop following' : `Follow ${rider.isMe ? 'me' : rider.name}`}
        </Text>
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
        const status = isMe ? 'you' : !r ? 'not started' : r.stoppedSince != null ? `stopped ${stoppedFor(r, now)}` : r.live ? 'live' : timeAgo(r.at, now);
        return (
          <Pressable key={m.id} style={styles.rider} onPress={() => r && onSelect(m.id)} disabled={!r}>
            <View style={[styles.dot, { backgroundColor: isMe ? MY_COLOR : riderColor(m.id) }]} />
            <Text style={styles.riderName}>
              {m.id === details.trip.leader_id ? '⭐ ' : ''}
              {isMe ? 'You' : m.name}
            </Text>
            <Text style={[styles.riderStatus, status === 'live' && styles.live, status.startsWith('stopped') && styles.stoppedText]}>{status}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

function Chip({ label, onPress, active, disabled, dark }: { label: string; onPress: () => void; active?: boolean; disabled?: boolean; dark?: boolean }) {
  return (
    <Pressable style={[styles.chip, active && styles.chipOn, dark && styles.chipDark, disabled && styles.chipDisabled]} onPress={onPress} disabled={disabled}>
      <Text style={[styles.chipText, (active || dark) && styles.chipTextOn]}>{label}</Text>
    </Pressable>
  );
}

const shadow = { shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 5 };

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  error: { color: '#cf222e', fontSize: 15, textAlign: 'center' },
  headerButton: { color: '#1f6feb', fontSize: 16, fontWeight: '600' },
  navTop: { position: 'absolute', left: 12, right: 12 },
  streetPill: {
    position: 'absolute',
    alignSelf: 'center',
    backgroundColor: '#0b5cad',
    borderRadius: 20,
    paddingHorizontal: 18,
    paddingVertical: 8,
    maxWidth: '80%',
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.85)',
    ...shadow,
  },
  streetText: { color: '#fff', fontSize: 17, fontWeight: '700' },
  controls: { position: 'absolute', top: 12, right: 12, gap: 8, alignItems: 'flex-end' },
  chip: { backgroundColor: '#fff', paddingHorizontal: 14, paddingVertical: 9, borderRadius: 20, ...shadow },
  chipOn: { backgroundColor: '#1f6feb' },
  chipDark: { backgroundColor: 'rgba(22,27,34,0.85)' },
  chipDisabled: { opacity: 0.5 },
  chipText: { fontWeight: '700', color: '#1f6feb' },
  chipTextOn: { color: '#fff' },
  banner: { position: 'absolute', top: 12, left: 12, backgroundColor: '#fff8c5', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 12, ...shadow },
  bannerText: { fontSize: 13, color: '#7d4e00' },
  alert: {
    position: 'absolute',
    left: 12,
    right: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#bc4c00',
    borderRadius: 16,
    paddingVertical: 12,
    paddingHorizontal: 14,
    ...shadow,
  },
  alertIcon: { fontSize: 22, color: '#fff' },
  alertTitle: { color: '#fff', fontSize: 16, fontWeight: '800' },
  alertSub: { color: 'rgba(255,255,255,0.9)', fontSize: 13, marginTop: 2 },
  alertButton: { backgroundColor: 'rgba(255,255,255,0.25)', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12 },
  alertButtonQuiet: { backgroundColor: 'rgba(0,0,0,0.18)' },
  alertButtonText: { color: '#fff', fontWeight: '800' },
  toast: {
    position: 'absolute',
    alignSelf: 'center',
    backgroundColor: '#1a7f37',
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 9,
    ...shadow,
  },
  toastText: { color: '#fff', fontWeight: '700' },
  rideBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    backgroundColor: '#161b22',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingTop: 14,
    paddingHorizontal: 20,
    ...shadow,
  },
  speed: { width: 70, height: 70, borderRadius: 35, borderWidth: 3, borderColor: '#5ee7f2', alignItems: 'center', justifyContent: 'center' },
  speedValue: { color: '#fff', fontSize: 24, fontWeight: '800', fontVariant: ['tabular-nums'] },
  speedUnit: { color: '#9aa6b2', fontSize: 11, marginTop: -2 },
  rideInfo: { flex: 1 },
  eta: { color: '#3fb950', fontSize: 26, fontWeight: '800', fontVariant: ['tabular-nums'] },
  rideSub: { color: '#c9d1d9', fontSize: 15, fontWeight: '600' },
  ridersButton: { alignItems: 'center', backgroundColor: '#21262d', borderRadius: 14, paddingHorizontal: 14, paddingVertical: 8 },
  ridersCount: { color: '#fff', fontSize: 20, fontWeight: '800' },
  ridersLabel: { color: '#9aa6b2', fontSize: 11 },
  sheet: { position: 'absolute', left: 12, right: 12, backgroundColor: '#fff', borderRadius: 16, padding: 14, gap: 10, ...shadow },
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
  stoppedText: { color: '#bc4c00', fontWeight: '700' },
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
