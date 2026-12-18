// Generates low-poly 3D motorbike-with-rider models (.glb), one per rider colour.
//
//   node scripts/generate-bike-models.mjs
//
// Output: scripts/models/bike-<key>.glb (rendered to sprites by render-bike-sprites.mjs). Our own geometry, so no licence to worry about.
// Coordinates follow glTF: metres, +Y up, the bike's front faces +Z.
// To use a nicer model later, replace the files (keep the same names) and adjust
// MODEL_HEADING_OFFSET / BIKE_SCALE in src/components/RiderLayers.tsx if needed.

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), 'models');

// Keep in sync with PALETTE / MY_COLOR in src/components/Bike.tsx.
export const COLORS = {
  me: '#1f6feb',
  p0: '#e5534b',
  p1: '#f0883e',
  p2: '#c69026',
  p3: '#57ab5a',
  p4: '#39c5cf',
  p5: '#986ee2',
  p6: '#e275ad',
  p7: '#6cb6ff',
};

// glTF colours are linear, hex colours are sRGB.
function linear(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
}

// ---- geometry builders: each part is added to the bucket of its material ----

function box(bucket, [cx, cy, cz], [sx, sy, sz]) {
  const [hx, hy, hz] = [sx / 2, sy / 2, sz / 2];
  const faces = [
    { n: [1, 0, 0], v: [[hx, -hy, -hz], [hx, hy, -hz], [hx, hy, hz], [hx, -hy, hz]] },
    { n: [-1, 0, 0], v: [[-hx, -hy, hz], [-hx, hy, hz], [-hx, hy, -hz], [-hx, -hy, -hz]] },
    { n: [0, 1, 0], v: [[-hx, hy, -hz], [-hx, hy, hz], [hx, hy, hz], [hx, hy, -hz]] },
    { n: [0, -1, 0], v: [[-hx, -hy, hz], [-hx, -hy, -hz], [hx, -hy, -hz], [hx, -hy, hz]] },
    { n: [0, 0, 1], v: [[hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz], [-hx, -hy, hz]] },
    { n: [0, 0, -1], v: [[-hx, -hy, -hz], [-hx, hy, -hz], [hx, hy, -hz], [hx, -hy, -hz]] },
  ];
  for (const f of faces) {
    const base = bucket.pos.length / 3;
    for (const [x, y, z] of f.v) {
      bucket.pos.push(cx + x, cy + y, cz + z);
      bucket.nrm.push(...f.n);
    }
    bucket.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
}

// A cylinder lying along the X axis (a wheel seen from the side), flat-shaded.
function wheel(bucket, [cx, cy, cz], radius, width, segments = 16) {
  const hw = width / 2;
  const ring = (i) => {
    const a = (i / segments) * Math.PI * 2;
    return [Math.cos(a) * radius, Math.sin(a) * radius];
  };
  for (let i = 0; i < segments; i++) {
    const [y0, z0] = ring(i);
    const [y1, z1] = ring(i + 1);
    const am = ((i + 0.5) / segments) * Math.PI * 2;
    // tread
    let base = bucket.pos.length / 3;
    bucket.pos.push(cx - hw, cy + y0, cz + z0, cx + hw, cy + y0, cz + z0, cx + hw, cy + y1, cz + z1, cx - hw, cy + y1, cz + z1);
    for (let k = 0; k < 4; k++) bucket.nrm.push(0, Math.cos(am), Math.sin(am));
    bucket.idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
    // both sides
    for (const side of [-1, 1]) {
      base = bucket.pos.length / 3;
      const x = cx + side * hw;
      bucket.pos.push(x, cy, cz, x, cy + y0, cz + z0, x, cy + y1, cz + z1);
      for (let k = 0; k < 3; k++) bucket.nrm.push(side, 0, 0);
      if (side > 0) bucket.idx.push(base, base + 1, base + 2);
      else bucket.idx.push(base, base + 2, base + 1);
    }
  }
}

// A low-poly sphere (helmet).
function sphere(bucket, [cx, cy, cz], r, rings = 6, segs = 10) {
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < segs; j++) {
      const p = (a, b) => {
        const t = (a / rings) * Math.PI;
        const f = (b / segs) * Math.PI * 2;
        return [Math.sin(t) * Math.cos(f), Math.cos(t), Math.sin(t) * Math.sin(f)];
      };
      const quad = [p(i, j), p(i + 1, j), p(i + 1, j + 1), p(i, j + 1)];
      const n = p(i + 0.5, j + 0.5);
      const base = bucket.pos.length / 3;
      for (const [x, y, z] of quad) {
        bucket.pos.push(cx + x * r, cy + y * r, cz + z * r);
        bucket.nrm.push(...n);
      }
      bucket.idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
    }
  }
}

function buildBike(colorHex) {
  const materials = {
    paint: { color: linear(colorHex), metallic: 0.4, roughness: 0.35 },
    tyre: { color: linear('#16181b'), metallic: 0, roughness: 0.9 },
    metal: { color: linear('#9aa1a9'), metallic: 0.9, roughness: 0.3 },
    dark: { color: linear('#2d333b'), metallic: 0.1, roughness: 0.7 },
    rider: { color: linear('#22272e'), metallic: 0, roughness: 0.8 },
    light: { color: linear('#fff8c5'), metallic: 0, roughness: 0.2, emissive: [1, 0.95, 0.7] },
    tail: { color: linear('#ff3b30'), metallic: 0, roughness: 0.3, emissive: [1, 0.1, 0.05] },
  };
  const b = Object.fromEntries(Object.keys(materials).map((k) => [k, { pos: [], nrm: [], idx: [] }]));

  // wheels and rims
  wheel(b.tyre, [0, 0.33, -0.72], 0.33, 0.18);
  wheel(b.tyre, [0, 0.33, 0.74], 0.33, 0.16);
  wheel(b.metal, [0, 0.33, -0.72], 0.17, 0.2, 10);
  wheel(b.metal, [0, 0.33, 0.74], 0.17, 0.18, 10);
  // frame, tank, fairing, seat
  box(b.paint, [0, 0.6, 0.02], [0.3, 0.26, 1.0]);
  box(b.paint, [0, 0.84, 0.22], [0.4, 0.22, 0.5]);
  box(b.paint, [0, 0.92, 0.62], [0.42, 0.3, 0.18]);
  box(b.paint, [0, 0.62, -0.72], [0.22, 0.12, 0.5]); // rear mudguard
  box(b.dark, [0, 0.83, -0.34], [0.32, 0.1, 0.56]);
  // forks, engine, exhaust
  box(b.metal, [0.09, 0.62, 0.7], [0.05, 0.6, 0.06]);
  box(b.metal, [-0.09, 0.62, 0.7], [0.05, 0.6, 0.06]);
  box(b.dark, [0, 0.42, 0.05], [0.34, 0.26, 0.42]);
  box(b.metal, [0.2, 0.36, -0.42], [0.09, 0.09, 0.62]);
  // handlebar and mirrors
  box(b.dark, [0, 1.06, 0.5], [0.78, 0.05, 0.05]);
  box(b.metal, [0.36, 1.18, 0.52], [0.1, 0.06, 0.02]);
  box(b.metal, [-0.36, 1.18, 0.52], [0.1, 0.06, 0.02]);
  // lights
  box(b.light, [0, 0.92, 0.72], [0.2, 0.14, 0.04]);
  box(b.tail, [0, 0.74, -0.98], [0.18, 0.07, 0.04]);
  // rider: legs, torso leaning forward, arms to the bars, helmet with visor
  box(b.rider, [0.21, 0.78, -0.1], [0.14, 0.2, 0.55]);
  box(b.rider, [-0.21, 0.78, -0.1], [0.14, 0.2, 0.55]);
  box(b.rider, [0, 1.22, -0.18], [0.44, 0.56, 0.3]);
  box(b.rider, [0.27, 1.17, 0.18], [0.11, 0.11, 0.6]);
  box(b.rider, [-0.27, 1.17, 0.18], [0.11, 0.11, 0.6]);
  sphere(b.paint, [0, 1.66, -0.08], 0.18);
  box(b.tyre, [0, 1.67, 0.08], [0.24, 0.09, 0.04]);

  return { materials, buckets: b };
}

// ---- GLB writer ----

function toGlb({ materials, buckets }) {
  const keys = Object.keys(materials).filter((k) => buckets[k].idx.length);
  const chunks = [];
  let offset = 0;
  const bufferViews = [];
  const accessors = [];
  const add = (typed, target, accessor) => {
    const bytes = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength);
    const pad = (4 - (bytes.length % 4)) % 4;
    bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: bytes.length, target });
    chunks.push(bytes, Buffer.alloc(pad));
    offset += bytes.length + pad;
    accessors.push({ ...accessor, bufferView: bufferViews.length - 1 });
    return accessors.length - 1;
  };

  const primitives = keys.map((k, materialIndex) => {
    const { pos, nrm, idx } = buckets[k];
    const min = [0, 1, 2].map((a) => Math.min(...pos.filter((_, i) => i % 3 === a)));
    const max = [0, 1, 2].map((a) => Math.max(...pos.filter((_, i) => i % 3 === a)));
    const position = add(new Float32Array(pos), 34962, { componentType: 5126, count: pos.length / 3, type: 'VEC3', min, max });
    const normal = add(new Float32Array(nrm.map((v, i, arr) => {
      const base = i - (i % 3);
      const len = Math.hypot(arr[base], arr[base + 1], arr[base + 2]) || 1;
      return v / len;
    })), 34962, { componentType: 5126, count: nrm.length / 3, type: 'VEC3' });
    const indices = add(new Uint16Array(idx), 34963, { componentType: 5123, count: idx.length, type: 'SCALAR' });
    return { attributes: { POSITION: position, NORMAL: normal }, indices, material: materialIndex };
  });

  const json = {
    asset: { version: '2.0', generator: 'RideSync generate-bike-models' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name: 'motorbike' }],
    meshes: [{ name: 'motorbike', primitives }],
    materials: keys.map((k) => {
      const m = materials[k];
      return {
        name: k,
        pbrMetallicRoughness: { baseColorFactor: [...m.color, 1], metallicFactor: m.metallic, roughnessFactor: m.roughness },
        ...(m.emissive ? { emissiveFactor: m.emissive } : {}),
      };
    }),
    accessors,
    bufferViews,
    buffers: [{ byteLength: offset }],
  };

  let jsonBytes = Buffer.from(JSON.stringify(json));
  jsonBytes = Buffer.concat([jsonBytes, Buffer.alloc((4 - (jsonBytes.length % 4)) % 4, 0x20)]);
  const bin = Buffer.concat(chunks);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); // "glTF"
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + jsonBytes.length + 8 + bin.length, 8);
  const chunkHeader = (len, type) => {
    const h = Buffer.alloc(8);
    h.writeUInt32LE(len, 0);
    h.writeUInt32LE(type, 4);
    return h;
  };
  return Buffer.concat([header, chunkHeader(jsonBytes.length, 0x4e4f534a), jsonBytes, chunkHeader(bin.length, 0x004e4942), bin]);
}

mkdirSync(OUT_DIR, { recursive: true });
for (const [key, hex] of Object.entries(COLORS)) {
  const file = join(OUT_DIR, `bike-${key}.glb`);
  const glb = toGlb(buildBike(hex));
  writeFileSync(file, glb);
  console.log(`${file} (${(glb.length / 1024).toFixed(1)} KB)`);
}
