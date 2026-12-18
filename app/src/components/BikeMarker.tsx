import { memo } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { Marker } from 'react-native-maps';
import { bikeSprite, MY_COLOR } from '@/lib/riders';

// One rider on the map: a pre-rendered 3D bike turned to match their direction
// relative to the camera, with a name tag. `size` grows in ride view.

export type BikeOnMap = {
  id: string;
  latitude: number;
  longitude: number;
  heading: number; // degrees, 0 = north
  color: string;
  label: string | null; // name tag (only the first bike of a group has one)
  faded: boolean; // offline / stale
  isMe: boolean;
};

type Props = { bike: BikeOnMap; cameraHeading: number; size: number; onPress: (id: string) => void };

export const BikeMarker = memo(function BikeMarker({ bike, cameraHeading, size, onPress }: Props) {
  return (
    <Marker
      coordinate={{ latitude: bike.latitude, longitude: bike.longitude }}
      anchor={{ x: 0.5, y: 0.6 }} // the bike's wheels, not the middle of the picture, sit on the spot
      zIndex={bike.isMe ? 100 : 50}
      tracksViewChanges // needed on Android so the sprite updates as the bike turns
      onPress={(e) => {
        e.stopPropagation();
        onPress(bike.id);
      }}
    >
      <View style={styles.wrap}>
        {bike.label != null && (
          <View style={[styles.tag, { backgroundColor: bike.isMe ? MY_COLOR : bike.color }]}>
            <Text style={styles.tagText} numberOfLines={1}>
              {bike.label}
            </Text>
          </View>
        )}
        <Image
          source={bikeSprite(bike.id, bike.isMe, bike.heading - cameraHeading)}
          style={{ width: size, height: size, opacity: bike.faded ? 0.45 : 1 }}
        />
      </View>
    </Marker>
  );
});

const styles = StyleSheet.create({
  wrap: { alignItems: 'center' },
  tag: {
    borderRadius: 9,
    paddingHorizontal: 7,
    paddingVertical: 2,
    marginBottom: -6,
    maxWidth: 130,
    borderWidth: 1.5,
    borderColor: '#fff',
  },
  tagText: { color: '#fff', fontSize: 11, fontWeight: '700' },
});
