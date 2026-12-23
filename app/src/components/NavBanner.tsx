import { StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import type { RouteStep } from '@/lib/api';
import { formatDistance, maneuverAngle, type NavState } from '@/lib/navigation';
import { C, FONT, SHADOW } from '@/lib/theme';

// The next turn, drawn like the highway sign above the road: arrow, distance,
// and the road it leads onto. Plus a smaller "Then" line for the turn after it.

export function TurnArrow({ step, size = 48 }: { step: RouteStep; size?: number }) {
  const angle = maneuverAngle(step);
  if (angle === 'arrive') return <Ionicons name="flag" size={size * 0.85} color={C.yellow} />;
  if (angle === 'roundabout') return <Ionicons name="refresh" size={size} color={C.yellow} />;
  if (angle === 'uturn') return <Ionicons name="return-down-back" size={size} color={C.yellow} />;
  return <Ionicons name="arrow-up" size={size} color={C.yellow} style={{ transform: [{ rotate: `${angle}deg` }] }} />;
}

export function NavBanner({ nav, offRoute }: { nav: NavState; offRoute: boolean }) {
  if (offRoute) {
    return (
      <View style={[styles.sign, { backgroundColor: C.stop }]}>
        <View style={styles.border}>
          <Ionicons name="warning" size={40} color="#fff" />
          <View style={styles.flex}>
            <Text style={styles.big}>Off route</Text>
            <Text style={styles.road}>{formatDistance(nav.offRouteM)} from the planned road</Text>
          </View>
        </View>
      </View>
    );
  }
  if (!nav.next) return null;
  const arriving = nav.next.type === 'arrive';
  return (
    <View style={styles.wrap}>
      <View style={styles.sign}>
        <View style={styles.border}>
          <TurnArrow step={nav.next} />
          <View style={styles.flex}>
            <Text style={styles.big}>{formatDistance(nav.nextInM ?? 0)}</Text>
            <Text style={styles.road} numberOfLines={2}>
              {arriving ? nav.next.instruction : nav.next.street || nav.next.instruction}
            </Text>
          </View>
        </View>
      </View>
      {nav.then && !arriving && (
        <View style={styles.then}>
          <Text style={styles.thenText}>Then</Text>
          <TurnArrow step={nav.then} size={20} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'flex-start', gap: 8 },
  flex: { flex: 1 },
  sign: { alignSelf: 'stretch', backgroundColor: C.sign, borderRadius: 20, padding: 5, ...SHADOW },
  border: { flexDirection: 'row', alignItems: 'center', gap: 14, borderWidth: 2, borderColor: '#fff', borderRadius: 15, paddingHorizontal: 16, paddingVertical: 10 },
  big: { color: '#fff', fontFamily: FONT.bold, fontSize: 34, lineHeight: 37, fontVariant: ['tabular-nums'] },
  road: { color: '#fff', fontFamily: FONT.semi, fontSize: 19, lineHeight: 22 },
  then: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.night, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 6 },
  thenText: { color: '#fff', fontFamily: FONT.semi, fontSize: 16 },
});
