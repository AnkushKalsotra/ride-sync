import { useEffect, useState } from 'react';
import * as Location from 'expo-location';
import { bearingBetween, metresBetween, type Coords } from '@/lib/geo';

export type LiveLocationStatus =
  | 'checking' // asking for permission / starting GPS
  | 'denied' // the user said no to location access
  | 'services-off' // location services are switched off on the phone
  | 'watching' // receiving updates
  | 'error';

export type LiveLocation = {
  status: LiveLocationStatus;
  coords: Location.LocationObjectCoords | null;
  updatedAt: number | null; // ms timestamp of the last fix
  course: number | null; // direction of travel in degrees (0 = north), null until known
  error: string | null;
};

// Phones often report no heading when slow (iOS sends -1). Then work it out from
// movement: the direction from the last point we were at, once we've moved 6 m.
const MIN_MOVE_FOR_COURSE_M = 6;

// Asks for foreground location permission, then streams position updates
// while the screen using this hook is open. Stops when the screen closes.
export function useLiveLocation(): LiveLocation {
  const [state, setState] = useState<LiveLocation>({
    status: 'checking',
    coords: null,
    updatedAt: null,
    course: null,
    error: null,
  });

  useEffect(() => {
    let subscription: Location.LocationSubscription | null = null;
    let cancelled = false; // the screen closed before setup finished
    let anchor: Coords | null = null; // where we were when the course was last worked out
    let course: number | null = null;

    async function start() {
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (cancelled) return;
        if (status !== 'granted') {
          setState((s) => ({ ...s, status: 'denied' }));
          return;
        }

        if (!(await Location.hasServicesEnabledAsync())) {
          if (!cancelled) setState((s) => ({ ...s, status: 'services-off' }));
          return;
        }

        const sub = await Location.watchPositionAsync(
          {
            accuracy: Location.Accuracy.BestForNavigation,
            timeInterval: 1000, // at most one update a second (Android)
            distanceInterval: 0, // report even tiny moves; tuned for battery in weeks 5–8
          },
          (loc) => {
            const { heading, speed } = loc.coords;
            if (heading != null && heading >= 0 && speed != null && speed > 1.5) {
              course = heading; // moving fast enough for the phone's own heading to be reliable
              anchor = loc.coords;
            } else if (!anchor) {
              anchor = loc.coords;
            } else if (metresBetween(anchor, loc.coords) >= MIN_MOVE_FOR_COURSE_M) {
              course = bearingBetween(anchor, loc.coords);
              anchor = loc.coords;
            }
            setState({ status: 'watching', coords: loc.coords, updatedAt: loc.timestamp, course, error: null });
          },
          (reason) => setState((s) => ({ ...s, status: 'error', error: reason })),
        );

        // If the screen closed while we were waiting, stop right away.
        if (cancelled) sub.remove();
        else subscription = sub;
      } catch (e) {
        if (!cancelled) {
          setState((s) => ({ ...s, status: 'error', error: e instanceof Error ? e.message : String(e) }));
        }
      }
    }

    start();

    // Cleanup runs when the screen unmounts: stop GPS to save battery.
    return () => {
      cancelled = true;
      subscription?.remove();
    };
  }, []);

  return state;
}
