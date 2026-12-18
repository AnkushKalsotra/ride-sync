import { useEffect, useState } from 'react';
import * as Location from 'expo-location';

export type Coords = { latitude: number; longitude: number };

// One rough position fix (not a live stream), for "near me" search results and
// "use my location". Returns null until it has one, or if permission is refused.
export function useCurrentPosition(): Coords | null {
  const [coords, setCoords] = useState<Coords | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== 'granted' || cancelled) return;
        // A recent cached fix is instant; fall back to asking the GPS.
        const pos =
          (await Location.getLastKnownPositionAsync({ maxAge: 5 * 60_000 })) ??
          (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
        if (!cancelled && pos) setCoords({ latitude: pos.coords.latitude, longitude: pos.coords.longitude });
      } catch {
        // No position: search still works, just without "near me" ordering.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return coords;
}
