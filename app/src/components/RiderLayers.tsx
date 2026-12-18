import { CircleLayer, ModelLayer, ShapeSource, SymbolLayer } from '@rnmapbox/maps';
import { memo } from 'react';
import { offsetMetres } from '@/lib/geo';

// Draws riders on the Mapbox map as 3D motorbikes.
//
// Each rider gets their own source + model layer with plain (non data-driven)
// style values. Data-driven model styles aren't supported everywhere with
// GeoJSON sources, and 10–12 riders is few enough for one layer each.

export type BikeOnMap = {
  id: string; // rider id
  latitude: number;
  longitude: number;
  heading: number; // degrees, 0 = north
  modelId: string; // see BIKE_MODELS
  color: string;
  faded: boolean; // offline / stale
  isMe: boolean;
};

export type BikeLabel = { key: string; latitude: number; longitude: number; text: string; color: string; isMe: boolean };

// The generated model faces +Z (glTF "forward"). If bikes point the wrong way on
// a real device, adjust this offset (degrees) - it's added to every heading.
export const MODEL_HEADING_OFFSET = 0;
// Real size would be ~2 m, too small to see from a riding camera; exaggerate.
const BIKE_SCALE = 3;
// Below this zoom 3D models are tiny: show coloured dots instead.
export const MODEL_MIN_ZOOM = 14;

export const RiderBike = memo(function RiderBike({ bike, onPress }: { bike: BikeOnMap; onPress: (id: string) => void }) {
  const shape: GeoJSON.Feature<GeoJSON.Point> = {
    type: 'Feature',
    id: bike.id,
    properties: { riderId: bike.id },
    geometry: { type: 'Point', coordinates: [bike.longitude, bike.latitude] },
  };
  return (
    <ShapeSource id={`rider-${bike.id}`} shape={shape} onPress={() => onPress(bike.id)} hitbox={{ width: 44, height: 44 }}>
      <ModelLayer
        id={`rider-model-${bike.id}`}
        minZoomLevel={MODEL_MIN_ZOOM}
        style={{
          modelId: bike.modelId,
          modelRotation: [0, 0, bike.heading + MODEL_HEADING_OFFSET],
          modelScale: [BIKE_SCALE, BIKE_SCALE, BIKE_SCALE],
          modelOpacity: bike.faded ? 0.45 : 1,
          modelType: 'common-3d',
          modelCastShadows: true,
          modelReceiveShadows: true,
          modelEmissiveStrength: 0.3, // readable at dusk/night presets
        }}
      />
      {/* Zoomed out: a coloured dot. Also a big, almost invisible tap target when zoomed in. */}
      <CircleLayer
        id={`rider-dot-${bike.id}`}
        maxZoomLevel={MODEL_MIN_ZOOM}
        style={{
          circleRadius: bike.isMe ? 8 : 7,
          circleColor: bike.color,
          circleStrokeColor: '#ffffff',
          circleStrokeWidth: 2,
          circleOpacity: bike.faded ? 0.5 : 1,
          circlePitchAlignment: 'map',
          circleEmissiveStrength: 1,
        }}
      />
      <CircleLayer
        id={`rider-hit-${bike.id}`}
        minZoomLevel={MODEL_MIN_ZOOM}
        style={{ circleRadius: 22, circleColor: '#000000', circleOpacity: 0.01 }}
      />
    </ShapeSource>
  );
});

// Name tags above the bikes (one per group of riders), always facing the screen.
export function RiderLabels({ labels }: { labels: BikeLabel[] }) {
  const shape: GeoJSON.FeatureCollection<GeoJSON.Point> = {
    type: 'FeatureCollection',
    features: labels.map((l) => ({
      type: 'Feature',
      id: l.key,
      properties: { text: l.text, color: l.color, isMe: l.isMe },
      geometry: { type: 'Point', coordinates: [l.longitude, l.latitude] },
    })),
  };
  return (
    <ShapeSource id="rider-labels" shape={shape}>
      <SymbolLayer
        id="rider-labels-text"
        style={{
          textField: ['get', 'text'],
          textSize: 13,
          textColor: '#ffffff',
          textHaloColor: ['get', 'color'],
          textHaloWidth: 2.5,
          textAnchor: 'bottom',
          textOffset: [0, -2.4],
          textAllowOverlap: true,
          textIgnorePlacement: true,
          textEmissiveStrength: 1,
          symbolZOrder: 'source',
        }}
      />
    </ShapeSource>
  );
}

// When riders are at the same spot, spread their bikes into a riding formation
// (staggered pairs behind the first bike) so every 3D bike is visible.
export function formationPositions(
  centre: { latitude: number; longitude: number },
  heading: number,
  count: number,
): { latitude: number; longitude: number }[] {
  const LATERAL_M = 1.4 * BIKE_SCALE;
  const BACK_M = 2.4 * BIKE_SCALE;
  return Array.from({ length: count }, (_, k) => {
    if (k === 0) return centre;
    const row = Math.ceil(k / 2);
    const side = k % 2 === 1 ? -1 : 1;
    // offset: `row` places back, to the left or right
    const back = offsetMetres(centre, heading + 180, row * BACK_M);
    return offsetMetres(back, heading + 90 * side, LATERAL_M);
  });
}
