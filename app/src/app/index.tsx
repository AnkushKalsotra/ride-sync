import { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Redirect, router, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Avatar, AvatarStack, Button, Notice, Press, Skeleton } from '@/components/ui';
import { getMyTrips, type TripSummary, type User } from '@/lib/api';
import { formatDuration, rideDate } from '@/lib/format';
import { takeInvite } from '@/lib/links';
import { MY_COLOR } from '@/lib/riders';
import { useSession } from '@/lib/session';
import { C, R, T } from '@/lib/theme';

// Home: your rides, and the two ways to start one.
export default function Home() {
  const { user } = useSession();
  return user ? <Rides user={user} /> : <Redirect href="/welcome" />;
}

function Rides({ user }: { user: User }) {
  const insets = useSafeAreaInsets();
  const [trips, setTrips] = useState<TripSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      setTrips(await getMyTrips());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load your rides.');
    }
  }, []);

  // Refresh whenever we come back here (after creating or joining a ride).
  useFocusEffect(useCallback(() => void load(), [load]));

  // Opened an invite before signing in: join it now.
  useEffect(() => {
    const code = takeInvite();
    if (code) router.push({ pathname: '/join/[code]', params: { code } });
  }, []);

  const [latest, ...older] = trips ?? [];
  const open = (id: string) => router.push({ pathname: '/map', params: { id } });

  return (
    <ScrollView
      style={{ backgroundColor: C.bg }}
      contentContainerStyle={[styles.page, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 32 }]}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          tintColor={C.green}
          progressViewOffset={insets.top}
          onRefresh={async () => {
            setRefreshing(true);
            await load();
            setRefreshing(false);
          }}
        />
      }
    >
      <View style={styles.header}>
        <Text style={[T.title, { flex: 1 }]} numberOfLines={1} accessibilityRole="header">
          Hi, {user.name.split(' ')[0]}
        </Text>
        <Press onPress={() => router.push('/profile')} label="Your profile" hitSlop={8}>
          <Avatar id={user.id} name={user.name} url={user.avatar_url} color={MY_COLOR} size={44} />
        </Press>
      </View>

      {error && <Notice text={error} action="Retry" onAction={load} />}

      {!trips && !error && (
        <>
          <Skeleton style={{ height: 218 }} />
          <Skeleton style={{ height: 76 }} />
        </>
      )}

      {latest && <RideSign trip={latest} onPress={() => open(latest.id)} />}

      {trips?.length === 0 && (
        <View style={styles.empty}>
          <Text style={T.heading}>No rides yet</Text>
          <Text style={T.body}>Plan a route and share its code with your group, or enter a code a friend sent you.</Text>
        </View>
      )}

      <View style={styles.actions}>
        <View style={{ flex: 1 }}>
          <Button title="Plan a ride" icon="add" kind={latest ? 'plain' : 'main'} onPress={() => router.push('/create')} />
        </View>
        <View style={{ flex: 1 }}>
          <Button title="Join" icon="keypad-outline" kind="plain" onPress={() => router.push('/join')} />
        </View>
      </View>

      {older.length > 0 && (
        <View style={{ gap: 12, marginTop: 12 }}>
          <Text style={T.heading}>Earlier rides</Text>
          <View style={styles.list}>
            {older.map((t, i) => (
              <Press key={t.id} onPress={() => open(t.id)} style={[styles.item, i > 0 && styles.divider]}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={T.strong} numberOfLines={1}>
                    {t.name}
                  </Text>
                  <Text style={T.small} numberOfLines={1}>
                    {rideDate(t.created_at)}, {t.members.length} {t.members.length === 1 ? 'rider' : 'riders'}
                  </Text>
                </View>
                <Text style={[T.number, { fontSize: 20 }]}>{Math.round(t.distance_m / 1000)} km</Text>
                <Ionicons name="chevron-forward" size={18} color={C.faint} />
              </Press>
            ))}
          </View>
        </View>
      )}
    </ScrollView>
  );
}

// The latest ride, drawn like a highway sign: green panel, white inner border.
function RideSign({ trip, onPress }: { trip: TripSummary; onPress: () => void }) {
  return (
    <Press onPress={onPress} style={styles.sign}>
      <View style={styles.signBorder}>
        <Text style={[T.small, { color: C.onSignSoft, fontWeight: '600' }]} numberOfLines={1}>
          {trip.name}
        </Text>
        <View style={styles.signLine}>
          <Text style={[T.title, { color: C.onSign, flex: 1 }]} numberOfLines={2}>
            {trip.destination.name}
          </Text>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={[T.title, { color: C.onSign }]}>{Math.round(trip.distance_m / 1000)}</Text>
            <Text style={[T.small, { color: C.onSignSoft }]}>km</Text>
          </View>
        </View>
        <Text style={[T.small, { color: C.onSignSoft }]} numberOfLines={1}>
          From {trip.source.name}, about {formatDuration(trip.duration_s)}
        </Text>
        <View style={styles.signFoot}>
          <AvatarStack people={trip.members} ring={C.sign} />
          <View style={styles.signOpen}>
            <Text style={[T.strong, { fontWeight: '700' }]}>Open ride</Text>
            <Ionicons name="arrow-forward" size={18} color={C.ink} />
          </View>
        </View>
      </View>
    </Press>
  );
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: 20, gap: 16 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 4 },
  empty: { gap: 8, paddingVertical: 20 },
  actions: { flexDirection: 'row', gap: 12 },
  list: { backgroundColor: C.card, borderRadius: R.card, paddingHorizontal: 16 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 14 },
  divider: { borderTopWidth: 1, borderTopColor: C.line },
  sign: { backgroundColor: C.sign, borderRadius: 24, padding: 7 },
  signBorder: { borderWidth: 2, borderColor: '#fff', borderRadius: 18, padding: 18, gap: 8 },
  signLine: { flexDirection: 'row', gap: 16 },
  signFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10 },
  signOpen: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: C.yellow, borderRadius: R.pill, paddingHorizontal: 16, paddingVertical: 10 },
});
