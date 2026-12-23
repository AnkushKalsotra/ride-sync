import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Image, StyleSheet, View, type ImageSourcePropType } from 'react-native';
import { C } from '@/lib/theme';

// The Welcome picture: four of the app's 3D bikes riding in staggered formation.
// The road is a long tilted strip; its centre line slides past, so the group seems to move.

const ANGLE = -31.6; // the road's slope on screen, matching the camera angle the bikes were rendered at
const DASH = 78; // one dash plus one gap

const GROUP: { source: ImageSourcePropType; along: number; side: number }[] = [
  { source: require('../../assets/hero/p1.png'), along: 118, side: -26 },
  { source: require('../../assets/hero/me.png'), along: 38, side: 30 },
  { source: require('../../assets/hero/p3.png'), along: -52, side: -26 },
  { source: require('../../assets/hero/p6.png'), along: -132, side: 30 },
];

export function RoadScene({ scale = 1 }: { scale?: number }) {
  const [line] = useState(() => new Animated.Value(0));
  const [arrive] = useState(() => new Animated.Value(0));

  useEffect(() => {
    let loop: Animated.CompositeAnimation | null = null;
    let gone = false;
    AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (gone) return;
      if (reduce) return arrive.setValue(1);
      Animated.timing(arrive, { toValue: 1, duration: 1400, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
      loop = Animated.loop(Animated.timing(line, { toValue: 1, duration: 620, easing: Easing.linear, useNativeDriver: true }));
      loop.start();
    });
    return () => {
      gone = true;
      loop?.stop();
    };
  }, [line, arrive]);

  const rad = (ANGLE * Math.PI) / 180;
  return (
    <View style={styles.scene} pointerEvents="none" accessible={false}>
      <View style={{ transform: [{ scale }] }}>
        <View style={styles.road}>
          <View style={[styles.edge, { top: 8 }]} />
          <View style={[styles.edge, { bottom: 8 }]} />
          <Animated.View style={[styles.dashes, { transform: [{ translateX: line.interpolate({ inputRange: [0, 1], outputRange: [0, -DASH] }) }] }]}>
            {Array.from({ length: 18 }, (_, i) => (
              <View key={i} style={styles.dash} />
            ))}
          </Animated.View>
        </View>
        {GROUP.map(({ source, along, side }, i) => {
          // From "along the road" and "across it" to a place on screen.
          const x = along * Math.cos(rad) - side * Math.sin(rad);
          const y = along * Math.sin(rad) + side * Math.cos(rad);
          const from = -(420 + i * 90);
          const slide = arrive.interpolate({ inputRange: [0, 1], outputRange: [from, 0] });
          return (
            <Animated.View
              key={i}
              style={[
                styles.bike,
                { left: x - 88, top: y - 104 },
                { transform: [{ translateX: Animated.multiply(slide, Math.cos(rad)) }, { translateY: Animated.multiply(slide, Math.sin(rad)) }] },
              ]}
            >
              <Image source={source} style={styles.bikeImage} />
            </Animated.View>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  scene: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  road: { position: 'absolute', width: 1100, height: 158, left: -550, top: -79, backgroundColor: '#4b5d55', transform: [{ rotate: `${ANGLE}deg` }], justifyContent: 'center', overflow: 'hidden' },
  edge: { position: 'absolute', left: 0, right: 0, height: 3, backgroundColor: 'rgba(255,255,255,0.75)' },
  dashes: { flexDirection: 'row' },
  dash: { width: 42, height: 5, marginRight: DASH - 42, backgroundColor: C.yellow },
  bike: { position: 'absolute', width: 176, height: 176 },
  bikeImage: { width: 176, height: 176 },
});
