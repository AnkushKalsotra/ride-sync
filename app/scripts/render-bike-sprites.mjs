// Renders the 3D bike models (scripts/models/*.glb) into PNG sprites, from 16
// directions, so the map can show 3D-looking bikes in Expo Go (no 3D engine).
//
//   node scripts/generate-bike-models.mjs   # (re)build the .glb models
//   node scripts/render-bike-sprites.mjs    # render them to assets/bikes/*.png
//
// Sprite NN shows the bike turned NN × 22.5° clockwise relative to the camera:
// 00 = riding away from you (seen from behind), 04 = riding to the right, 08 = towards you.
// Also writes src/lib/bikeSprites.ts (static requires, which the bundler needs).

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const MODELS = join(ROOT, 'scripts', 'models');
const OUT = join(ROOT, 'assets', 'bikes');
const INDEX = join(ROOT, 'src', 'lib', 'bikeSprites.ts');

const DIRECTIONS = 16;
const SIZE = 168; // px; shown at 56 pt (3x for sharp retina screens)
const SS = 3; // supersampling for smooth edges
const ELEVATION = (38 * Math.PI) / 180; // camera looks down at the bike from 38° above
const SCALE = 52; // px per metre at final size

function readGlb(file) {
  const buf = readFileSync(file);
  const jsonLen = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString());
  const bin = buf.subarray(20 + jsonLen + 8);
  const acc = (i, C) => {
    const a = gltf.accessors[i];
    const v = gltf.bufferViews[a.bufferView];
    return new C(bin.buffer, bin.byteOffset + v.byteOffset, a.count * (a.type === 'VEC3' ? 3 : 1));
  };
  return gltf.meshes[0].primitives.map((p) => {
    const m = gltf.materials[p.material];
    const srgb = m.pbrMetallicRoughness.baseColorFactor
      .slice(0, 3)
      .map((v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));
    return {
      pos: acc(p.attributes.POSITION, Float32Array),
      idx: acc(p.indices, Uint16Array),
      color: srgb,
      emissive: Boolean(m.emissiveFactor),
      metallic: m.pbrMetallicRoughness.metallicFactor ?? 0,
    };
  });
}

function render(prims, relHeadingDeg, size = SIZE) {
  const W = size * SS;
  const rgba = new Float32Array(W * W * 4);
  const depth = new Float32Array(W * W).fill(Infinity);
  // Turn the bike clockwise (seen from above) by relHeading. Looking along +Z with
  // +Y up, +X points to the screen's left, so "clockwise" means towards -X.
  const t = (-relHeadingDeg * Math.PI) / 180;
  const ce = Math.cos(ELEVATION);
  const se = Math.sin(ELEVATION);
  const s = SCALE * SS * (size / SIZE);
  const cx = W / 2;
  const cy = W * 0.62;
  const project = ([x, y, z]) => {
    const xr = x * Math.cos(t) + z * Math.sin(t);
    const zr = -x * Math.sin(t) + z * Math.cos(t);
    return [cx - xr * s, cy - (y * ce + zr * se) * s, zr * ce - y * se];
  };
  const light = [-0.45, 0.8, -0.4];
  const ll = Math.hypot(...light);

  // soft shadow on the road under the bike, stretched along its direction
  for (let py = 0; py < W; py++) {
    for (let px = 0; px < W; px++) {
      // undo the projection of the ground plane (y = 0)
      const sx = (cx - px) / s;
      const sz = (cy - py) / s / se;
      const gx = sx * Math.cos(t) - sz * Math.sin(t);
      const gz = sx * Math.sin(t) + sz * Math.cos(t);
      const d = (gx / 0.55) ** 2 + (gz / 1.25) ** 2;
      if (d < 1) {
        const a = 0.35 * (1 - d) ** 1.5;
        const o = (py * W + px) * 4;
        rgba[o + 3] = Math.max(rgba[o + 3], a);
      }
    }
  }

  for (const p of prims) {
    for (let i = 0; i < p.idx.length; i += 3) {
      const v = [0, 1, 2].map((k) => [p.pos[p.idx[i + k] * 3], p.pos[p.idx[i + k] * 3 + 1], p.pos[p.idx[i + k] * 3 + 2]]);
      const e1 = v[1].map((c, j) => c - v[0][j]);
      const e2 = v[2].map((c, j) => c - v[0][j]);
      let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      const nl = Math.hypot(...n) || 1;
      n = n.map((c) => c / nl);
      // rotate the normal with the bike, then light it (two-sided)
      const nr = [n[0] * Math.cos(t) + n[2] * Math.sin(t), n[1], -n[0] * Math.sin(t) + n[2] * Math.cos(t)];
      const diffuse = Math.abs((nr[0] * light[0] + nr[1] * light[1] + nr[2] * light[2]) / ll);
      const shade = p.emissive ? 1.15 : 0.42 + 0.58 * diffuse + p.metallic * 0.12 * diffuse ** 8;
      const col = p.color.map((c) => Math.min(1, c * shade));

      const sp = v.map(project);
      const area = (sp[1][0] - sp[0][0]) * (sp[2][1] - sp[0][1]) - (sp[2][0] - sp[0][0]) * (sp[1][1] - sp[0][1]);
      if (Math.abs(area) < 1e-9) continue;
      const minX = Math.max(0, Math.floor(Math.min(sp[0][0], sp[1][0], sp[2][0])));
      const maxX = Math.min(W - 1, Math.ceil(Math.max(sp[0][0], sp[1][0], sp[2][0])));
      const minY = Math.max(0, Math.floor(Math.min(sp[0][1], sp[1][1], sp[2][1])));
      const maxY = Math.min(W - 1, Math.ceil(Math.max(sp[0][1], sp[1][1], sp[2][1])));
      for (let py = minY; py <= maxY; py++) {
        for (let px = minX; px <= maxX; px++) {
          const x = px + 0.5;
          const y = py + 0.5;
          const w0 = ((sp[1][0] - x) * (sp[2][1] - y) - (sp[2][0] - x) * (sp[1][1] - y)) / area;
          const w1 = ((sp[2][0] - x) * (sp[0][1] - y) - (sp[0][0] - x) * (sp[2][1] - y)) / area;
          const w2 = 1 - w0 - w1;
          if (w0 < 0 || w1 < 0 || w2 < 0) continue;
          const z = w0 * sp[0][2] + w1 * sp[1][2] + w2 * sp[2][2];
          const k = py * W + px;
          if (z >= depth[k]) continue;
          depth[k] = z;
          rgba.set([col[0], col[1], col[2], 1], k * 4);
        }
      }
    }
  }

  // downsample SS×SS → 1 pixel (premultiplied average), to 8-bit RGBA
  const out = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let dy = 0; dy < SS; dy++) {
        for (let dx = 0; dx < SS; dx++) {
          const o = ((y * SS + dy) * W + (x * SS + dx)) * 4;
          const al = rgba[o + 3];
          r += rgba[o] * al;
          g += rgba[o + 1] * al;
          b += rgba[o + 2] * al;
          a += al;
        }
      }
      const o = (y * size + x) * 4;
      if (a > 0) {
        out[o] = Math.round((r / a) * 255);
        out[o + 1] = Math.round((g / a) * 255);
        out[o + 2] = Math.round((b / a) * 255);
      }
      out[o + 3] = Math.round((a / (SS * SS)) * 255);
    }
  }
  return out;
}

function png(rgba, w, h) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  const table = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (b) => {
    let c = ~0;
    for (const x of b) c = table[(c ^ x) & 255] ^ (c >>> 8);
    return ~c >>> 0;
  };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync(OUT, { recursive: true });
const keys = readdirSync(MODELS)
  .filter((f) => /^bike-.+\.glb$/.test(f))
  .map((f) => f.slice(5, -4))
  .sort();
let total = 0;
for (const key of keys) {
  const prims = readGlb(join(MODELS, `bike-${key}.glb`));
  for (let d = 0; d < DIRECTIONS; d++) {
    const file = png(render(prims, (d * 360) / DIRECTIONS), SIZE, SIZE);
    writeFileSync(join(OUT, `${key}-${String(d).padStart(2, '0')}.png`), file);
    total += file.length;
  }
}

// Large ones for the Welcome screen: riding away to the upper right.
const HERO = join(ROOT, 'assets', 'hero');
mkdirSync(HERO, { recursive: true });
for (const key of ['me', 'p1', 'p3', 'p6']) {
  writeFileSync(join(HERO, `${key}.png`), png(render(readGlb(join(MODELS, `bike-${key}.glb`)), 45, 480), 480, 480));
}

const lines = keys.map(
  (key) =>
    `  '${key}': [\n${Array.from({ length: DIRECTIONS }, (_, d) => `    require('../../assets/bikes/${key}-${String(d).padStart(2, '0')}.png'),`).join('\n')}\n  ],`,
);
writeFileSync(
  INDEX,
  `// Generated by scripts/render-bike-sprites.mjs - do not edit by hand.
import type { ImageSourcePropType } from 'react-native';

export const BIKE_DIRECTIONS = ${DIRECTIONS};

// key → sprites for each direction (index 0 = riding away from the viewer, clockwise).
export const BIKE_SPRITES: Record<string, ImageSourcePropType[]> = {
${lines.join('\n')}
};
`,
);
console.log(`${keys.length} bikes × ${DIRECTIONS} directions → ${OUT} (${(total / 1024).toFixed(0)} KB)`);
