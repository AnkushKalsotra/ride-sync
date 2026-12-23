import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, useWindowDimensions, View } from 'react-native';
import { C } from '@/lib/theme';

export const NIGHT = '#061b18';

// Helmet positions in the 1122 × 1402 illustration, from the closest rider to the farthest.
const RIDERS = [
  { x: 692, y: 551, delay: 0 },
  { x: 323, y: 778, delay: 0.18 },
  { x: 214, y: 794, delay: 0.36 },
];

type SceneProps = { reduced: boolean | null; guest: boolean };

export function RoadScene({ reduced, guest }: SceneProps) {
  const { width, height } = useWindowDimensions();
  const [pulse] = useState(() => new Animated.Value(0));
  const [approach] = useState(() => new Animated.Value(0));
  const artWidth = Math.max(width, Math.min(height * 0.5, width * 1.12));
  const artHeight = (artWidth * 1402) / 1122;

  useEffect(() => {
    if (reduced !== false || guest) return;
    const camera = Animated.timing(approach, {
      toValue: 1,
      duration: 2400,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
      isInteraction: false,
    });
    const signals = Animated.loop(
      Animated.timing(pulse, {
        toValue: 1,
        duration: 3800,
        easing: Easing.linear,
        useNativeDriver: true,
        isInteraction: false,
      }),
    );
    camera.start();
    signals.start();
    return () => {
      camera.stop();
      signals.stop();
      pulse.setValue(0);
    };
  }, [approach, guest, reduced, pulse]);

  const scale = approach.interpolate({ inputRange: [0, 1], outputRange: [1, 1.045] });
  return (
    <View style={styles.scene} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {/* Crop around the group on short screens. Keep the sky behind Back when the keyboard opens. */}
      <View style={{ height: '100%', maxHeight: artHeight, justifyContent: guest ? 'flex-start' : 'center' }}>
        <Animated.View style={{ width: artWidth, height: artHeight, transform: [{ scale }] }}>
          <Image source={require('../../assets/hero/sunrise.webp')} style={StyleSheet.absoluteFill} />
          {!guest && reduced !== null && RIDERS.map(({ x, y, delay }) => (
            <Signal
              key={x}
              left={(x / 1122) * artWidth}
              top={(y / 1402) * artHeight}
              delay={delay}
              entrance={reduced ? null : approach}
              pulse={pulse}
            />
          ))}
        </Animated.View>
      </View>
      <LinearGradient
        style={StyleSheet.absoluteFill}
        colors={['rgba(2,30,27,0.8)', 'rgba(2,30,27,0.5)', 'rgba(2,30,27,0)', 'rgba(6,27,24,0)', 'rgba(6,27,24,0.8)', NIGHT]}
        locations={[0, height < 720 ? 0.23 : 0.17, 0.34, guest ? 0.54 : 0.67, guest ? 0.82 : 0.89, 1]}
      />
    </View>
  );
}

type SignalProps = {
  left: number;
  top: number;
  delay: number;
  entrance: Animated.Value | null;
  pulse: Animated.Value;
};

// The camera and one shared loop drive all three markers on the native UI thread.
function Signal({ left, top, delay, entrance, pulse }: SignalProps) {
  const drop = entrance?.interpolate({ inputRange: [delay + 0.1, delay + 0.47], outputRange: [0, 1], extrapolate: 'clamp' });
  const progress = pulse.interpolate({ inputRange: [delay, delay + 0.52], outputRange: [0, 1], extrapolate: 'clamp' });
  const translateY = drop?.interpolate({ inputRange: [0, 0.8, 1], outputRange: [-14, 2, 0] }) ?? 0;
  const opacity = progress.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0, 0.9, 0] });
  const scale = progress.interpolate({ inputRange: [0, 1], outputRange: [0.5, 2.5] });
  return (
    <Animated.View style={[styles.marker, { left, top, opacity: drop ?? 1, transform: [{ translateY }] }]}>
      <Animated.View style={[styles.ring, { opacity, transform: [{ scale }] }]} />
      <View style={styles.dot} />
      <View style={styles.stem} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  scene: { ...StyleSheet.absoluteFill, overflow: 'hidden', backgroundColor: '#0b4845', justifyContent: 'flex-end', alignItems: 'center' },
  marker: { position: 'absolute', alignItems: 'center', width: 20, marginLeft: -10, marginTop: -29 },
  ring: { position: 'absolute', top: -2, width: 16, height: 16, borderRadius: 8, borderColor: C.yellow, borderWidth: 1.5 },
  dot: { width: 12, height: 12, borderRadius: 6, borderColor: '#fff', borderWidth: 2, backgroundColor: C.yellow },
  stem: { width: 1.5, height: 14, backgroundColor: 'rgba(255,255,255,0.85)' },
});
