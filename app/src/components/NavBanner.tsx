import { StyleSheet, Text, View } from 'react-native';
import type { RouteStep } from '@/lib/api';
import { formatDistance, maneuverAngle, type NavState } from '@/lib/navigation';

// Navigation-app style instruction banner: the next turn's arrow, how far
// away it is, and the road it leads onto. Plus a smaller "Then …" line.

export function TurnArrow({ step, size = 44, color = '#fff' }: { step: RouteStep; size?: number; color?: string }) {
  const angle = maneuverAngle(step);
  if (angle === 'arrive') return <Text style={{ fontSize: size * 0.8 }}>🏁</Text>;
  if (angle === 'roundabout') return <Text style={{ fontSize: size, color, fontWeight: '800' }}>⟳</Text>;
  if (angle === 'uturn') return <Text style={{ fontSize: size, color, fontWeight: '800' }}>↶</Text>;
  return (
    <Text style={{ fontSize: size, color, fontWeight: '800', transform: [{ rotate: `${angle}deg` }] }}>↑</Text>
  );
}

export function NavBanner({ nav, offRoute }: { nav: NavState; offRoute: boolean }) {
  if (offRoute) {
    return (
      <View style={[styles.banner, styles.warn]}>
        <Text style={styles.warnIcon}>⚠︎</Text>
        <View style={styles.flex}>
          <Text style={styles.big}>Off route</Text>
          <Text style={styles.small}>{formatDistance(nav.offRouteM)} from the planned road. Head back to the blue line.</Text>
        </View>
      </View>
    );
  }
  if (!nav.next) return null;
  const road = nav.next.street || nav.next.instruction;
  return (
    <View style={styles.wrap}>
      <View style={styles.banner}>
        <TurnArrow step={nav.next} />
        <View style={styles.flex}>
          <Text style={styles.big}>{nav.next.type === 'arrive' ? 'Arriving' : formatDistance(nav.nextInM ?? 0)}</Text>
          <Text style={styles.road} numberOfLines={2}>
            {nav.next.type === 'arrive' ? nav.next.instruction : road}
          </Text>
        </View>
      </View>
      {nav.then && nav.next.type !== 'arrive' && (
        <View style={styles.then}>
          <Text style={styles.thenText}>Then</Text>
          <TurnArrow step={nav.then} size={18} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'flex-start', gap: 6 },
  flex: { flex: 1 },
  banner: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: '#0b6e75',
    borderRadius: 18,
    paddingHorizontal: 18,
    paddingVertical: 12,
    shadowColor: '#000',
    shadowOpacity: 0.3,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  warn: { backgroundColor: '#9a3412' },
  warnIcon: { fontSize: 34, color: '#fff' },
  big: { color: '#fff', fontSize: 26, fontWeight: '800', fontVariant: ['tabular-nums'] },
  road: { color: '#e6fbfc', fontSize: 16, fontWeight: '600' },
  small: { color: '#ffedd5', fontSize: 14 },
  then: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#084c51',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  thenText: { color: '#e6fbfc', fontSize: 14, fontWeight: '600' },
});
