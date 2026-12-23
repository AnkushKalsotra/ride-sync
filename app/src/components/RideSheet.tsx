import { useState } from 'react';
import { LayoutAnimation, PanResponder, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Avatar, AvatarStack, Button, Notice, Press } from '@/components/ui';
import type { LiveLocation } from '@/hooks/useLiveLocation';
import type { TripDetails } from '@/lib/api';
import { formatDuration } from '@/lib/format';
import { timeAgo } from '@/lib/geo';
import { MY_COLOR } from '@/lib/riders';
import { C, FONT, R, T } from '@/lib/theme';

// What sits in the map's bottom panel: the ride (small, or pulled up to show
// everyone and the invite code), or one rider's card.

export type Rider = {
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
export function stoppedFor(r: Rider, now: number): string {
  return `${Math.max(1, Math.round((now - (r.stoppedSince ?? now)) / 60_000))} min`;
}

// Why we can't show you on the map, if we can't.
function locationProblem({ status }: LiveLocation): { text: string; settings: boolean } | null {
  if (status === 'denied') return { text: 'Allow location so your group can see you.', settings: true };
  if (status === 'services-off') return { text: "Location is turned off for this phone. Turn it on in the phone's settings.", settings: false };
  if (status === 'error') return { text: "Couldn't get your location. Try moving outdoors.", settings: false };
  return null;
}

export function RideSheet({
  details,
  riders,
  myId,
  now,
  location,
  whereIs,
  onSelect,
  onShare,
  onStart,
  onOpenSettings,
}: {
  details: TripDetails;
  riders: Rider[];
  myId: string | undefined;
  now: number;
  location: LiveLocation;
  whereIs: (r: Rider) => string;
  onSelect: (id: string) => void;
  onShare: () => void;
  onStart: () => void;
  onOpenSettings: () => void;
}) {
  const { trip } = details;
  const { height } = useWindowDimensions();
  const [open, setOpen] = useState(false);
  const change = (next: boolean | ((o: boolean) => boolean)) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setOpen(next);
  };
  // Swipe the top of the panel up or down.
  const [pan] = useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dy) > 8 && Math.abs(g.dy) > Math.abs(g.dx),
      onPanResponderRelease: (_e, g) => {
        if (g.dy < -20) change(true);
        else if (g.dy > 20) change(false);
      },
    }),
  );
  const problem = locationProblem(location);
  const byId = new Map(riders.map((r) => [r.id, r]));
  // Who needs attention first: stopped, then riding, then last seen, then not started.
  const rank = (id: string) => {
    const r = byId.get(id);
    return !r ? 3 : r.live && r.stoppedSince != null ? 0 : r.live ? 1 : 2;
  };
  const members = [...details.members].sort((a, b) => rank(a.id) - rank(b.id));

  return (
    <View style={styles.panel}>
      <View {...pan.panHandlers}>
        <Press onPress={() => change((o) => !o)} label={open ? 'Show less' : 'Show riders and invite code'}>
          <View style={styles.handle} />
          <View style={styles.summary}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={T.heading} numberOfLines={1}>
                {trip.destination.name}
              </Text>
              <Text style={T.small} numberOfLines={1}>
                {(trip.distance_m / 1000).toFixed(trip.distance_m < 10_000 ? 1 : 0)} km, about {formatDuration(trip.duration_s)}
              </Text>
            </View>
            <AvatarStack people={members} ring="#fff" max={3} />
            <Ionicons name={open ? 'chevron-down' : 'chevron-up'} size={20} color={C.faint} />
          </View>
        </Press>
      </View>

      {open && (
        <>
          <ScrollView style={{ maxHeight: height * 0.32 }} bounces={false}>
            {members.map((m) => {
              const isMe = m.id === myId;
              const r = byId.get(m.id);
              const stopped = !isMe && r?.stoppedSince != null;
              const status = isMe
                ? 'You'
                : !r
                  ? 'Not on the map yet'
                  : stopped
                    ? `Stopped for ${stoppedFor(r, now)}, ${whereIs(r)}`
                    : r.live
                      ? whereIs(r) || 'Live'
                      : `Last seen ${timeAgo(r.at, now)}`;
              return (
                <Press key={m.id} onPress={() => onSelect(m.id)} disabled={!r} style={styles.rider}>
                  <Avatar id={m.id} name={m.name} url={m.avatar_url} color={isMe ? MY_COLOR : undefined} size={42} />
                  <View style={{ flex: 1 }}>
                    <Text style={T.strong} numberOfLines={1}>
                      {m.name}
                    </Text>
                    <Text style={[T.small, stopped && { color: C.stop, fontWeight: '600' }]} numberOfLines={1}>
                      {status}
                    </Text>
                  </View>
                  {m.id === trip.leader_id && <Text style={styles.leader}>Leader</Text>}
                  {r?.live && <View style={[styles.live, stopped && { backgroundColor: C.stop }]} />}
                </Press>
              );
            })}
          </ScrollView>
          <View style={styles.invite}>
            <View style={{ flex: 1 }}>
              <Text style={T.small}>Ride code</Text>
              <Text style={styles.code} selectable>
                {trip.join_code}
              </Text>
            </View>
            <Button title="Invite" icon="share-outline" kind="plain" onPress={onShare} />
          </View>
        </>
      )}

      {problem ? (
        <Notice text={problem.text} action={problem.settings ? 'Settings' : undefined} onAction={onOpenSettings} />
      ) : (
        <Button title={location.coords ? 'Start riding' : 'Finding your location'} icon="navigate" onPress={onStart} disabled={!location.coords} />
      )}
    </View>
  );
}

export function RiderCard({
  rider,
  avatarUrl,
  where,
  isLeader,
  now,
  following,
  onFollow,
  onClose,
}: {
  rider: Rider;
  avatarUrl?: string | null;
  where: string | null;
  isLeader: boolean;
  now: number;
  following: boolean;
  onFollow: () => void;
  onClose: () => void;
}) {
  const stopped = rider.stoppedSince != null;
  const status = rider.isMe ? "That's you" : stopped ? `Stopped for ${stoppedFor(rider, now)}` : rider.live ? 'Riding live' : `Last seen ${timeAgo(rider.at, now)}`;
  return (
    <View style={[styles.panel, { paddingTop: 18 }]}>
      <View style={styles.summary}>
        <Avatar id={rider.id} name={rider.name} url={avatarUrl} color={rider.isMe ? MY_COLOR : undefined} size={52} />
        <View style={{ flex: 1 }}>
          <Text style={T.heading} numberOfLines={1}>
            {rider.name}
          </Text>
          <Text style={[T.small, stopped && { color: C.stop, fontWeight: '600' }]}>
            {status}
            {isLeader ? ', leader' : ''}
          </Text>
        </View>
        <Press onPress={onClose} label="Close" hitSlop={10} style={styles.close}>
          <Ionicons name="close" size={20} color={C.soft} />
        </Press>
      </View>
      <View style={styles.stats}>
        <View>
          <Text style={T.number}>{rider.speed != null && rider.speed >= 0 ? Math.round(rider.speed * 3.6) : '–'}</Text>
          <Text style={T.small}>km/h</Text>
        </View>
        {!!where && (
          <View style={{ flex: 1 }}>
            <Text style={T.number} numberOfLines={1}>
              {where.split(' ').slice(0, 2).join(' ')}
            </Text>
            <Text style={T.small}>{where.split(' ').slice(2).join(' ')}</Text>
          </View>
        )}
      </View>
      <Button title={following ? 'Stop following' : `Follow ${rider.isMe ? 'me' : rider.name}`} icon="locate" kind={following ? 'plain' : 'main'} onPress={onFollow} />
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { gap: 14 },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: C.line, marginTop: 10, marginBottom: 14 },
  summary: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  rider: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 9 },
  leader: { fontSize: 13, fontWeight: '700', color: C.ink, backgroundColor: C.yellow, borderRadius: 8, overflow: 'hidden', paddingHorizontal: 8, paddingVertical: 3 },
  live: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#23a26d' },
  invite: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.bg, borderRadius: R.control, paddingLeft: 16, paddingRight: 8, paddingVertical: 8 },
  code: { fontFamily: FONT.bold, fontSize: 26, lineHeight: 30, letterSpacing: 3, color: C.ink },
  close: { width: 36, height: 36, borderRadius: 18, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center' },
  stats: { flexDirection: 'row', gap: 32 },
});
