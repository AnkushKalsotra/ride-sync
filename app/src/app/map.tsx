import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Linking, Platform, Share, StyleSheet, Text, useWindowDimensions, Vibration, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import MapView, { Marker, Polyline, type LatLng, type Region } from 'react-native-maps';
import Ionicons from '@expo/vector-icons/Ionicons';
import { BikeMarker, type BikeOnMap } from '@/components/BikeMarker';
import { Loading } from '@/components/Loading';
import { NavBanner } from '@/components/NavBanner';
import { RideSheet, RiderCard, stoppedFor, type Rider } from '@/components/RideSheet';
import { Press, RoundButton } from '@/components/ui';
import { useLiveLocation } from '@/hooks/useLiveLocation';
import { useTripSocket, type RiderEvent, type RiderPosition } from '@/hooks/useTripSocket';
import { getTrip, type TripDetails } from '@/lib/api';
import { formatDuration } from '@/lib/format';
import { groupByDistance, metresBetween, offsetMetres, timeAgo } from '@/lib/geo';
import { inviteLink } from '@/lib/links';
import { DARK_MAP_STYLE } from '@/lib/mapStyle';
import { formatDistance, navigate, prepareRoute, splitRoute } from '@/lib/navigation';
import { MY_COLOR, riderColor } from '@/lib/riders';
import { useSession } from '@/lib/session';
import { C, FONT, R, SHADOW, T } from '@/lib/theme';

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
    setError(null);
    getTrip(id)
      .then(setDetails)
      .catch((e) => setError(e instanceof Error ? e.message : 'Could not load the trip.'));
  }, [id]);
  useEffect(loadTrip, [loadTrip]); // eslint-disable-line react-hooks/set-state-in-effect -- fetch on open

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
      setToast(`${e.name} is riding again`);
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
                  ? `${r.name}, stopped ${stoppedFor(r, now)}`
                  : r.live || r.isMe
                    ? r.name
                    : `${r.name}, ${timeAgo(r.at, now)}`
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
      { edgePadding: { top: insets.top + 90, right: 50, bottom: Math.max(bottomH, 180) + 40, left: 50 }, animated: true },
    );
  }, [trip, insets.top, bottomH]);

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
    await Share.share({
      message: `Ride with me to ${trip.destination.name} on RideSync.\nCode: ${trip.join_code}\n${inviteLink(trip.join_code)}`,
    }).catch(() => {});
  }

  const goHome = () => (router.canGoBack() ? router.back() : router.replace('/'));

  // A failed refresh shouldn't take away a map that's already showing.
  if (!details || !trip) {
    return (
      <View style={styles.flex}>
        <Loading text="Opening the ride" error={error} action="Try again" onAction={loadTrip} />
        <View style={[styles.topBar, { top: insets.top + 8 }]}>
          <RoundButton icon="chevron-back" label="Back" onPress={goHome} />
        </View>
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
        return `${formatDistance(Math.abs(d))} ${d < 0 ? 'behind you' : 'ahead of you'}`;
      }
    }
    return me ? `${formatDistance(metresBetween(me, r))} away` : '';
  };
  const liveCount = riders.filter((r) => r.live).length;
  const offRoute = !!nav && nav.offRouteM > OFF_ROUTE_M;
  const mySpeedKmh = myPosition?.speed != null ? Math.round(myPosition.speed * 3.6) : null;
  const etaMin = nav ? Math.round(((nav.remainingM / trip.distance_m) * trip.duration_s) / 60) : null;
  const arrival = etaMin != null ? new Date(now + etaMin * 60_000) : null;
  const start = trip.route.coordinates[0];
  const end = trip.route.coordinates[trip.route.coordinates.length - 1];

  return (
    <View style={styles.flex}>
      <StatusBar style={riding ? 'light' : 'dark'} />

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
        <Marker coordinate={{ latitude: start[1], longitude: start[0] }} title={trip.source.name} pinColor="#0a7350" />
        <Marker coordinate={{ latitude: end[1], longitude: end[0] }} title={trip.destination.name} pinColor="#b3261e" />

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
        <View style={[styles.streetPill, { bottom: bottomH + 16 }]} pointerEvents="none">
          <Text style={styles.streetText} numberOfLines={1}>
            {nav.currentStreet}
          </Text>
        </View>
      )}

      {/* ---- top bar: back, ride name, share ---- */}
      {!riding && (
        <View style={[styles.topBar, { top: insets.top + 8 }]} pointerEvents="box-none">
          <RoundButton icon="chevron-back" label="Back" onPress={goHome} />
          <View style={styles.titlePill}>
            <Text style={styles.titleText} numberOfLines={1}>
              {trip.name}
            </Text>
            <View style={styles.titleStatus}>
              <View style={[styles.dot, { backgroundColor: connected ? '#23a26d' : C.yellow }]} />
              <Text style={[T.small, { fontSize: 13, lineHeight: 16 }]}>{connected ? `${liveCount} live` : 'Reconnecting'}</Text>
            </View>
          </View>
          <RoundButton icon="share-outline" label="Invite riders" onPress={share} />
        </View>
      )}

      {/* ---- map controls, above the bottom panel ---- */}
      <View style={[styles.controls, { bottom: bottomH + (stopped.length > 0 || toast ? 108 : 14) }]} pointerEvents="box-none">
        {paused && mode.kind !== 'overview' && (
          <Press onPress={() => setPaused(false)} style={styles.recentre}>
            <Ionicons name="navigate" size={16} color="#fff" />
            <Text style={styles.recentreText}>Re-centre</Text>
          </Press>
        )}
        {riding ? (
          <RoundButton icon="close" label="Leave ride view" dark onPress={() => setCameraMode({ kind: 'overview' })} />
        ) : (
          <>
            <RoundButton icon="map-outline" label="Show the whole route" onPress={() => setCameraMode({ kind: 'overview' })} />
            <RoundButton
              icon="locate"
              label={mode.kind === 'follow-me' ? 'Stop following me' : 'Follow me'}
              on={mode.kind === 'follow-me'}
              disabled={!me}
              onPress={() => setCameraMode(mode.kind === 'follow-me' ? { kind: 'overview' } : { kind: 'follow-me' })}
            />
          </>
        )}
      </View>

      {stopped.length > 0 ? (
        <View style={[styles.alert, { bottom: bottomH + 10 }]} accessibilityLiveRegion="assertive">
          <Ionicons name="pause-circle" size={30} color="#fff" />
          <View style={styles.flex}>
            <Text style={styles.alertTitle} numberOfLines={1}>
              {stopped[0].name}
            </Text>
            <Text style={styles.alertSub} numberOfLines={2}>
              {[`Stopped for ${stoppedFor(stopped[0], now)}`, whereIs(stopped[0]), stopped.length > 1 && `${stopped.length - 1} more`].filter(Boolean).join(', ')}
            </Text>
          </View>
          <Press
            style={styles.alertButton}
            onPress={() => {
              setSelectedId(stopped[0].id);
              setCameraMode({ kind: 'follow-rider', id: stopped[0].id });
            }}
          >
            <Text style={[styles.alertButtonText, { color: C.stop }]}>Show</Text>
          </Press>
          <Press
            style={[styles.alertButton, styles.alertButtonQuiet]}
            onPress={() => setDismissed((d) => new Set(d).add(`${stopped[0].id}:${stopped[0].stoppedSince}`))}
          >
            <Text style={styles.alertButtonText}>OK</Text>
          </Press>
        </View>
      ) : (
        toast && (
          <View style={[styles.toast, { bottom: bottomH + 14 }]} pointerEvents="none" accessibilityLiveRegion="polite">
            <Ionicons name="play" size={16} color="#fff" />
            <Text style={styles.toastText}>{toast}</Text>
          </View>
        )
      )}

      {riding && !selected ? (
        <View style={[styles.rideBar, { paddingBottom: insets.bottom + 14 }]} onLayout={(e) => setBottomH(e.nativeEvent.layout.height)}>
          <View style={styles.speed}>
            <Text style={styles.speedValue}>{mySpeedKmh ?? '0'}</Text>
            <Text style={styles.rideLabel}>km/h</Text>
          </View>
          <View style={styles.rideInfo}>
            <Text style={styles.eta}>{arrival ? arrival.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : 'Waiting for GPS'}</Text>
            {nav && etaMin != null && (
              <Text style={styles.rideSub}>
                {formatDistance(nav.remainingM)}, {formatDuration(etaMin * 60)}
              </Text>
            )}
            {!connected && <Text style={[styles.rideLabel, { color: C.yellow }]}>Reconnecting to the group</Text>}
          </View>
          <Press style={styles.ridersButton} label={`${liveCount} riders live. Show everyone`} onPress={() => setCameraMode({ kind: 'overview' })}>
            <Ionicons name="people" size={20} color="#fff" />
            <Text style={styles.ridersCount}>{liveCount}</Text>
          </Press>
        </View>
      ) : (
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 14 }]} onLayout={(e) => setBottomH(e.nativeEvent.layout.height)}>
          {selected ? (
            <RiderCard
              rider={selected}
              avatarUrl={details.members.find((m) => m.id === selected.id)?.avatar_url}
              where={selected.isMe ? null : whereIs(selected)}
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
            <RideSheet
              details={details}
              riders={riders}
              myId={user?.id}
              now={now}
              location={location}
              whereIs={whereIs}
              onSelect={setSelectedId}
              onShare={share}
              onStart={() => setCameraMode({ kind: 'ride' })}
              onOpenSettings={() => Linking.openSettings()}
            />
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  navTop: { position: 'absolute', left: 12, right: 12 },
  streetPill: { position: 'absolute', alignSelf: 'center', backgroundColor: C.night, borderRadius: R.pill, paddingHorizontal: 18, paddingVertical: 8, maxWidth: '70%', ...SHADOW },
  streetText: { color: '#fff', fontFamily: FONT.semi, fontSize: 18 },
  topBar: { position: 'absolute', left: 14, right: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  titlePill: { flexShrink: 1, minHeight: 46, backgroundColor: '#fff', borderRadius: R.pill, paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center', ...SHADOW },
  titleText: { fontFamily: FONT.bold, fontSize: 18, lineHeight: 21, color: C.ink },
  titleStatus: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  controls: { position: 'absolute', right: 14, gap: 10, alignItems: 'flex-end' },
  recentre: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: C.green, borderRadius: R.pill, paddingHorizontal: 16, height: 44, ...SHADOW },
  recentreText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  alert: { position: 'absolute', left: 14, right: 14, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: C.stop, borderRadius: R.card, padding: 14, ...SHADOW },
  alertTitle: { color: '#fff', fontFamily: FONT.bold, fontSize: 19 },
  alertSub: { color: '#ffe9dc', fontSize: 14, marginTop: 1 },
  alertButton: { backgroundColor: '#fff', paddingHorizontal: 14, minHeight: 44, justifyContent: 'center', borderRadius: 12 },
  alertButtonQuiet: { backgroundColor: 'rgba(0,0,0,0.22)' },
  alertButtonText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  toast: { position: 'absolute', alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.green, borderRadius: R.pill, paddingHorizontal: 18, paddingVertical: 11, ...SHADOW },
  toastText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  rideBar: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', alignItems: 'center', gap: 16, backgroundColor: C.night, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingTop: 16, paddingHorizontal: 20, ...SHADOW },
  speed: { width: 76, height: 76, borderRadius: 38, borderWidth: 4, borderColor: C.yellow, alignItems: 'center', justifyContent: 'center' },
  speedValue: { color: '#fff', fontFamily: FONT.bold, fontSize: 30, lineHeight: 32, fontVariant: ['tabular-nums'] },
  rideLabel: { color: '#a9b8b1', fontSize: 12 },
  rideInfo: { flex: 1 },
  eta: { color: '#fff', fontFamily: FONT.bold, fontSize: 30, lineHeight: 34, fontVariant: ['tabular-nums'] },
  rideSub: { color: '#d3ddd8', fontSize: 16, fontWeight: '600' },
  ridersButton: { flexDirection: 'row', gap: 6, alignItems: 'center', backgroundColor: C.nightSoft, borderRadius: R.control, paddingHorizontal: 14, minHeight: 50 },
  ridersCount: { color: '#fff', fontFamily: FONT.bold, fontSize: 22 },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 20, ...SHADOW },
});
