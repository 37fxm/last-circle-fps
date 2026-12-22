import * as THREE from './vendor/three.module.js';
import {
  TAU, clamp, lerp, smoothstep, damp, randRange, randInt, pick, mulberry32,
  fbm, valueNoise, hash2, makeCanvas, canvasTexture, mergeGeoms, xform,
  hexToRgb,
} from './utils.js';

export const WORLD_HALF = 190;
export const WORLD_SIZE = WORLD_HALF * 2;
export const ISLAND_RADIUS = 158;
export const PLAY_RADIUS = 165;

/** The island's six named drop zones. All names, geography and factions are original. */
export const ZONE_INFO = [
  { id: 'camp', name: '松林营地', en: 'PINE CAMP', x: -8, z: 22, r: 17, level: 3.0, label: true },
  { id: 'town', name: '旧城', en: 'OLD TOWN', x: 15, z: -22, r: 31, level: 4.6, label: true },
  { id: 'farm', name: '金穗农场', en: 'GOLDEN FARM', x: 60, z: 42, r: 25, level: 4.0, label: true },
  { id: 'ridge', name: '风蚀高地', en: 'WIND RIDGE', x: -26, z: -78, r: 28, level: 12.4, label: true },
  { id: 'bay', name: '白帆湾', en: 'SAIL BAY', x: 82, z: -34, r: 23, level: 2.8, label: true },
  { id: 'port', name: '雾港货场', en: 'MISTPORT YARD', x: -104, z: 70, r: 27, level: 1.9, label: true },
];

const ROADS = [
  [[-5, 45], [-3, 37], [0, 28], [5, 19], [8, 9], [11, -2], [15, -10]],
  [[27, -8], [32, 1], [36, 10], [40, 20], [43, 30], [45, 39], [48, 46], [53, 46]],
  [[10, -34], [5, -43], [-2, -52], [-9, -61], [-15, -68]],
  [[-96, 55], [-85, 46], [-71, 37], [-57, 29], [-43, 20], [-29, 12], [-16, 5], [-7, -2], [3, -8]],
  [[32, -17], [40, -12], [49, -12], [60, -18], [69, -25], [78, -28]],
];

function distPointSegment(px, pz, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz;
  let t = l2 > 0 ? ((px - ax) * dx + (pz - az) * dz) / l2 : 0;
  t = clamp(t, 0, 1);
  const qx = ax + dx * t;
  const qz = az + dz * t;
  return Math.hypot(px - qx, pz - qz);
}
function distToRoads(x, z) {
  let best = Infinity;
  for (const road of ROADS) {
    for (let i = 0; i < road.length - 1; i++) {
      const d = distPointSegment(x, z, road[i][0], road[i][1], road[i + 1][0], road[i + 1][1]);
      if (d < best) best = d;
    }
  }
  return best;
}

/* ------------------------------------------------------------------ */
/* Procedural textures                                                 */
/* ------------------------------------------------------------------ */

function grainCanvas(size, rgb, variance, extra) {
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n = (hash2(x * 3 + 17, y * 5 + 31) - 0.5) * 2;
      const n2 = (valueNoise(x * 0.055 + 90, y * 0.055 + 30) - 0.5) * 1.7;
      const v = (n * variance + n2 * variance * 1.9);
      const i = (y * size + x) * 4;
      img.data[i] = clamp(rgb[0] + v, 0, 255);
      img.data[i + 1] = clamp(rgb[1] + v, 0, 255);
      img.data[i + 2] = clamp(rgb[2] + v * 0.9, 0, 255);
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  if (extra) extra(ctx, size);
  return c;
}

function concreteCanvas(hex, seed = 1) {
  const rgb = hexToRgb(hex);
  return grainCanvas(256, rgb, 11 + seed * 1.5, (ctx, s) => {
    const rng = mulberry32(100 + seed);
    // Rain streaks and plaster stains.
    for (let i = 0; i < 14; i++) {
      const x = rng() * s;
      const w = 2 + rng() * 16;
      const h = 30 + rng() * 180;
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, `rgba(25,30,26,${0.06 + rng() * 0.11})`);
      g.addColorStop(1, 'rgba(25,30,26,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x, 0, w, h);
      ctx.fillStyle = 'rgba(20,24,22,0.08)';
      ctx.fillRect(x, 0, w, h);
    }
    ctx.strokeStyle = 'rgba(35,34,28,0.25)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 3; i++) {
      let x = rng() * s;
      let y = rng() * s;
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let k = 0; k < 5; k++) {
        x += (rng() - 0.5) * 34;
        y += 12 + rng() * 24;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    // Weathered base line.
    const g = ctx.createLinearGradient(0, s - 46, 0, s);
    g.addColorStop(0, 'rgba(30,34,24,0)');
    g.addColorStop(1, 'rgba(30,34,24,0.28)');
    ctx.fillStyle = g;
    ctx.fillRect(0, s - 46, s, 46);
  });
}

function plankCanvas(hex, seed = 1, plankWidth = 24) {
  const rgb = hexToRgb(hex);
  return grainCanvas(256, rgb, 13, (ctx, s) => {
    const rng = mulberry32(200 + seed);
    for (let x = 0; x < s; x += plankWidth) {
      ctx.fillStyle = `rgba(15,12,10,${0.24 + rng() * 0.12})`;
      ctx.fillRect(x, 0, 2, s);
      ctx.fillStyle = `rgba(255,235,200,${0.035 + rng() * 0.05})`;
      ctx.fillRect(x + 2, 0, 2, s);
      // Wood grain lines.
      ctx.strokeStyle = 'rgba(20,14,10,0.12)';
      ctx.lineWidth = 1;
      for (let k = 0; k < 4; k++) {
        const gx = x + 4 + rng() * (plankWidth - 8);
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.bezierCurveTo(gx + rng() * 8 - 4, s * 0.3, gx + rng() * 8 - 4, s * 0.6, gx, s);
        ctx.stroke();
      }
    }
    for (let i = 0; i < 6; i++) {
      const x = rng() * s;
      const y = rng() * s;
      const r = 8 + rng() * 18;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(24,18,12,0.18)');
      g.addColorStop(1, 'rgba(24,18,12,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
  });
}

function corrugatedCanvas(hex, seed = 1) {
  const rgb = hexToRgb(hex);
  const s = 256;
  const c = makeCanvas(s, s);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(s, s);
  const rng = mulberry32(300 + seed);
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const wave = Math.sin((x / s) * TAU * 16);
      const shade = 0.83 + wave * 0.14 + (hash2(x, y) - 0.5) * 0.07;
      const streak = (valueNoise(x * 0.045 + seed * 4, y * 0.012) - 0.5) * 0.22;
      // Rust eats upward from the lower edge and in sparse patches.
      const rustN = fbm(x * 0.028 + seed * 7, y * 0.036 + seed, 3);
      const rust = smoothstep(0.58, 0.78, rustN + (y / s) * 0.16);
      const i = (y * s + x) * 4;
      img.data[i] = clamp(rgb[0] * (shade + streak) * (1 - rust * 0.25) + rust * 46, 0, 255);
      img.data[i + 1] = clamp(rgb[1] * (shade + streak) * (1 - rust * 0.45) + rust * 8, 0, 255);
      img.data[i + 2] = clamp(rgb[2] * (shade + streak) * (1 - rust * 0.52) + rust * 2, 0, 255);
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  // A few drip / dent marks.
  for (let i = 0; i < 16; i++) {
    ctx.fillStyle = `rgba(22,26,24,${0.05 + rng() * 0.1})`;
    ctx.fillRect(rng() * s, rng() * s, 2 + rng() * 5, 20 + rng() * 70);
  }
  return c;
}

function crateCanvas() {
  const s = 256;
  const c = makeCanvas(s, s);
  const ctx = c.getContext('2d');
  const rng = mulberry32(990);
  ctx.fillStyle = '#947b52';
  ctx.fillRect(0, 0, s, s);
  for (let i = 0; i < 5; i++) {
    const y = i * 51.2;
    ctx.fillStyle = ['#9f865d', '#927850', '#a48a60', '#8c724c', '#9b8058'][i];
    ctx.fillRect(0, y, s, 50);
    ctx.fillStyle = 'rgba(35,25,14,.55)';
    ctx.fillRect(0, y + 50, s, 2);
    ctx.fillStyle = 'rgba(255,235,185,.06)';
    ctx.fillRect(0, y + 1, s, 2);
  }
  ctx.strokeStyle = 'rgba(45,32,18,.35)';
  for (let i = 0; i < 30; i++) {
    const y = rng() * s;
    const x = rng() * s;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 20 + rng() * 70, y + (rng() - 0.5) * 4);
    ctx.stroke();
  }
  // Heavy outer frame.
  ctx.strokeStyle = '#6f5b3b';
  ctx.lineWidth = 22;
  ctx.strokeRect(0, 0, s, s);
  ctx.strokeStyle = 'rgba(25,18,10,.6)';
  ctx.lineWidth = 3;
  ctx.strokeRect(13, 13, s - 26, s - 26);
  // Diagonal brace.
  ctx.strokeStyle = '#7e6743';
  ctx.lineWidth = 20;
  ctx.beginPath();
  ctx.moveTo(20, 22);
  ctx.lineTo(s - 20, s - 22);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(25,18,10,.45)';
  ctx.lineWidth = 2;
  for (const [x, y] of [[22, 22], [s - 22, 22], [22, s - 22], [s - 22, s - 22], [s / 2, 22], [s - 22, s / 2], [22, s / 2]]) {
    ctx.beginPath();
    ctx.arc(x, y, 4, 0, TAU);
    ctx.stroke();
  }
  return c;
}

function hayCanvas() {
  const c = makeCanvas(256, 256);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#b69a55';
  ctx.fillRect(0, 0, 256, 256);
  const rng = mulberry32(712);
  for (let i = 0; i < 900; i++) {
    const x = rng() * 256;
    const y = rng() * 256;
    const len = 8 + rng() * 32;
    ctx.strokeStyle = rng() > 0.5 ? `rgba(235,209,128,${0.16 + rng() * 0.25})` : `rgba(75,57,24,${0.12 + rng() * 0.23})`;
    ctx.lineWidth = 1 + rng();
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (rng() - 0.5) * 9, y + len);
    ctx.stroke();
  }
  // Baling twine.
  ctx.strokeStyle = 'rgba(75,52,26,.6)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(58, 0);
  ctx.lineTo(58, 256);
  ctx.moveTo(198, 0);
  ctx.lineTo(198, 256);
  ctx.stroke();
  return c;
}

function grassCanvas() {
  const c = makeCanvas(128, 128);
  const ctx = c.getContext('2d');
  const rng = mulberry32(551);
  ctx.clearRect(0, 0, 128, 128);
  for (let i = 0; i < 34; i++) {
    const baseX = 12 + (i / 34) * 104 + (rng() - 0.5) * 10;
    const height = 46 + rng() * 74;
    const bend = (rng() - 0.5) * 38;
    const width = 2.2 + rng() * 3.3;
    const g = ctx.createLinearGradient(0, 128, 0, 128 - height);
    const lightness = 28 + rng() * 22;
    g.addColorStop(0, `hsl(${76 + rng() * 24}, ${28 + rng() * 16}%, ${lightness * 0.62}%)`);
    g.addColorStop(1, `hsl(${66 + rng() * 28}, ${34 + rng() * 18}%, ${lightness}%)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(baseX - width / 2, 128);
    ctx.quadraticCurveTo(baseX - width * 0.2 + bend * 0.45, 128 - height * 0.55, baseX + bend, 128 - height);
    ctx.quadraticCurveTo(baseX + width * 0.5 + bend * 0.5, 128 - height * 0.55, baseX + width / 2, 128);
    ctx.closePath();
    ctx.fill();
  }
  return c;
}

function glowCanvas(size = 128) {
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.18, 'rgba(255,255,255,.9)');
  g.addColorStop(0.45, 'rgba(255,255,255,.28)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return c;
}

function cloudCanvas(seed = 1) {
  const w = 512;
  const h = 256;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  const rng = mulberry32(40 + seed * 11);
  ctx.clearRect(0, 0, w, h);
  const blobs = 22 + Math.floor(rng() * 10);
  for (let i = 0; i < blobs; i++) {
    const x = w * (0.12 + rng() * 0.76);
    const y = h * (0.44 + rng() * 0.25 - Math.abs(x - w / 2) / w * 0.25);
    const rx = 28 + rng() * 60;
    const ry = rx * (0.34 + rng() * 0.24);
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1, ry / rx);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
    g.addColorStop(0, `rgba(255,246,229,${0.3 + rng() * 0.2})`);
    g.addColorStop(0.5, `rgba(255,239,218,${0.14 + rng() * 0.12})`);
    g.addColorStop(1, 'rgba(255,240,225,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
  // Warm underside.
  const g = ctx.createLinearGradient(0, h * 0.35, 0, h * 0.86);
  g.addColorStop(0, 'rgba(255,226,194,0)');
  g.addColorStop(0.7, 'rgba(255,205,170,.12)');
  g.addColorStop(1, 'rgba(255,210,180,0)');
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'source-over';
  return c;
}

/* ------------------------------------------------------------------ */
/* World                                                              */
/* ------------------------------------------------------------------ */

export class World {
  constructor(scene, renderer) {
    this.scene = scene;
    this.renderer = renderer;
    this.aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    this.root = new THREE.Group();
    this.root.name = 'Island';
    scene.add(this.root);
    this.colliders = [];
    this.circles = [];
    this.platforms = [];
    this.lootSpots = [];
    this.mapRects = [];
    this.clearRects = [];
    this.clearCircles = [];
    this.trees = [];
    this.rng = mulberry32(20261222);
    this.time = 0;
    this._boxBatches = new Map();

    this._buildTerrain();
    this._buildMaterials();
    this._buildSkyAndLights();
    this._buildTerrainMesh();
    this._buildOcean();
    this._buildZoneWall();
    this._buildStructures();
    this._finalizeBoxBatches();
    this._buildWindmill();
    this._buildVegetation();
    this._buildGrassAndRocks();
    this._buildClouds();
    this._collectSpawnPoints();
  }

  /* --------------------------- terrain --------------------------- */

  _rawHeight(x, z) {
    const d = Math.hypot(x, z);
    const a = Math.atan2(z, x);
    const edge = 160 + Math.sin(a * 3 + 0.7) * 7 + Math.sin(a * 7 - 0.4) * 3.5 + Math.sin(a * 11 + 1.7) * 1.8;
    const island = 1 - smoothstep(edge - 35, edge, d);
    let h = 0.8 + (fbm(x * 0.014 + 11.2, z * 0.014 + 7.4, 4) - 0.28) * 14.5
      + (fbm(x * 0.045 + 3.1, z * 0.045 - 8.7, 2) - 0.4) * 2.6;
    h += 18 * Math.exp(-((x + 28) ** 2 + (z + 77) ** 2) / (2 * 31 * 31));
    h += 4.5 * Math.exp(-((x - 62) ** 2 + (z - 43) ** 2) / (2 * 32 * 32));
    h = Math.max(h, -0.4);
    let val = lerp(-8.5, h, island);
    const zones = ZONE_INFO;
    let flat = 0;
    let level = 0;
    for (const zone of zones) {
      const dz = Math.hypot(x - zone.x, z - zone.z);
      const w = 1 - smoothstep(zone.r, zone.r + 15, dz);
      if (w > flat) {
        // Blend two nearest pads for smooth overlap.
        if (flat === 0) { flat = w; level = zone.level; }
        else { level = lerp(level, zone.level, w / (flat + w)); flat = Math.max(flat, w); }
      }
    }
    if (flat > 0) val = lerp(val, level, flat);
    return val;
  }

  _buildTerrain() {
    const N = 224;
    this.gridN = N;
    this.step = WORLD_SIZE / N;
    const heights = new Float32Array((N + 1) * (N + 1));
    for (let gz = 0; gz <= N; gz++) {
      for (let gx = 0; gx <= N; gx++) {
        const x = -WORLD_HALF + gx * this.step;
        const z = -WORLD_HALF + gz * this.step;
        heights[gz * (N + 1) + gx] = this._rawHeight(x, z);
      }
    }
    this.heights = heights;
    this._buildTerrainTexture();
    this._buildMinimapBase();
  }

  heightAt(x, z) {
    const N = this.gridN;
    let fx = (x + WORLD_HALF) / this.step;
    let fz = (z + WORLD_HALF) / this.step;
    fx = clamp(fx, 0, N - 0.0001);
    fz = clamp(fz, 0, N - 0.0001);
    const ix = Math.floor(fx);
    const iz = Math.floor(fz);
    const tx = fx - ix;
    const tz = fz - iz;
    const row = N + 1;
    const a = this.heights[iz * row + ix];
    const b = this.heights[iz * row + ix + 1];
    const c = this.heights[(iz + 1) * row + ix];
    const d = this.heights[(iz + 1) * row + ix + 1];
    return lerp(lerp(a, b, tx), lerp(c, d, tx), tz);
  }

  _buildTerrainTexture() {
    const S = 1024;
    const canvas = makeCanvas(S, S);
    const ctx = canvas.getContext('2d');
    const img = ctx.createImageData(S, S);
    const rgb = [0, 0, 0];
    const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
    const C = {
      sand1: [207, 190, 144], sand2: [225, 209, 165], wetSand: [159, 146, 108],
      grassDark: [57, 82, 45], grassMid: [94, 114, 56], grassLight: [126, 132, 66],
      olive: [146, 138, 80], gold: [171, 147, 86], rock: [132, 126, 110], rockHigh: [157, 151, 137],
      dirt: [146, 125, 88],
    };
    for (let py = 0; py < S; py++) {
      const z = -WORLD_HALF + ((py + 0.5) / S) * WORLD_SIZE;
      for (let px = 0; px < S; px++) {
        const x = -WORLD_HALF + ((px + 0.5) / S) * WORLD_SIZE;
        const h = this.heightAt(x, z);
        let col;
        if (h < 0.6) {
          const t = clamp(h / 0.6, 0, 1);
          col = mix(C.wetSand, C.sand1, t);
          if (h < -0.1) col = mix([118, 124, 108], C.sand1, clamp((h + 1.2) / 1.1, 0, 1));
        } else {
          const n1 = fbm(x * 0.024 + 5.2, z * 0.024 + 9.8, 3);
          const n2 = fbm(x * 0.045 + 20, z * 0.045 - 8, 3);
          const n3 = fbm(x * 0.18 + 1.7, z * 0.18 + 3.4, 2);
          const fine = fbm(x * 0.55, z * 0.55, 2);
          const dry = smoothstep(0.38, 0.68, n2);
          const lush = smoothstep(0.56, 0.78, n1);
          col = mix(C.grassDark, C.grassMid, clamp(n1 * 0.9 + n3 * 0.4, 0, 1));
          col = mix(col, C.grassLight, dry * 0.36);
          col = mix(col, C.grassDark, lush * 0.38);
          const golden = smoothstep(0.55, 0.78, n2 * 0.65 + n3 * 0.4);
          col = mix(col, C.gold, golden * 0.22);
          // Higher ground gets rockier and drier.
          const rockT = smoothstep(11.5, 21, h) * (0.42 + n3 * 0.55);
          col = mix(col, mix(C.rock, C.rockHigh, n3), clamp(rockT, 0, 0.82));
          // Sandy fringe between beach and grass.
          const beach = 1 - smoothstep(0.6, 1.55, h);
          col = mix(col, C.sand1, beach * 0.82);
          const grain = (fine - 0.5) * 28 + (n3 - 0.5) * 18;
          col = [col[0] + grain, col[1] + grain, col[2] + grain * 0.8];
        }
        const i = (py * S + px) * 4;
        img.data[i] = clamp(col[0], 0, 255);
        img.data[i + 1] = clamp(col[1], 0, 255);
        img.data[i + 2] = clamp(col[2], 0, 255);
        img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    const k = S / WORLD_SIZE;
    const wx = (x) => (x + WORLD_HALF) * k;
    const wz = (z) => (z + WORLD_HALF) * k;
    // Dirt / concrete aprons under the settlements.
    const aprons = [
      [-8, 22, 17, 'rgba(144,124,86,.42)'],
      [15, -22, 31, 'rgba(131,119,99,.5)'],
      [60, 42, 25, 'rgba(156,131,87,.46)'],
      [-26, -78, 27, 'rgba(132,126,112,.46)'],
      [82, -34, 22, 'rgba(197,184,148,.5)'],
      [-104, 70, 28, 'rgba(117,116,108,.56)'],
    ];
    for (const [x, z, r, color] of aprons) {
      const g = ctx.createRadialGradient(wx(x), wz(z), 0, wx(x), wz(z), r * k);
      g.addColorStop(0, color);
      g.addColorStop(0.62, color);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(wx(x - r), wz(z - r), r * 2 * k, r * 2 * k);
    }
    // Wheat fields near the farm.
    const fields = [
      { x: 42, z: 54, w: 11, h: 7, rot: 0.1, a: '#b8a057', b: '#8f8646' },
      { x: 62, z: 57.7, w: 11, h: 5.5, rot: -0.12, a: '#bda35a', b: '#958a4a' },
    ];
    for (const f of fields) {
      ctx.save();
      ctx.translate(wx(f.x), wz(f.z));
      ctx.rotate(f.rot);
      const fw = f.w * k;
      const fh = f.h * k;
      ctx.fillStyle = f.a;
      ctx.fillRect(-fw / 2, -fh / 2, fw, fh);
      const stripes = 14;
      for (let i = 0; i < stripes; i++) {
        if (i % 2 === 0) continue;
        ctx.fillStyle = 'rgba(90,97,48,.32)';
        ctx.fillRect(-fw / 2, -fh / 2 + (i / stripes) * fh, fw, (fh / stripes) * 0.5);
      }
      for (let i = 0; i < 260; i++) {
        ctx.fillStyle = i % 2 ? 'rgba(232,207,128,.3)' : 'rgba(85,76,35,.24)';
        ctx.fillRect((Math.random() - 0.5) * fw, (Math.random() - 0.5) * fh, 1.5, 3 + Math.random() * 4);
      }
      ctx.strokeStyle = 'rgba(76,74,42,.5)';
      ctx.lineWidth = 3;
      ctx.strokeRect(-fw / 2, -fh / 2, fw, fh);
      ctx.restore();
    }
    // Winding dirt roads painted into the terrain map.
    const drawRoad = (pts) => {
      ctx.save();
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      const trace = () => {
        ctx.beginPath();
        const p = pts.map(([x, z]) => [wx(x), wz(z)]);
        ctx.moveTo(p[0][0], p[0][1]);
        for (let i = 1; i < p.length - 1; i++) {
          const mx = (p[i][0] + p[i + 1][0]) / 2;
          const my = (p[i][1] + p[i + 1][1]) / 2;
          ctx.quadraticCurveTo(p[i][0], p[i][1], mx, my);
        }
        ctx.lineTo(p[p.length - 1][0], p[p.length - 1][1]);
      };
      trace();
      ctx.strokeStyle = 'rgba(69,64,47,.6)';
      ctx.lineWidth = 9 * k * 0.8;
      ctx.stroke();
      trace();
      ctx.strokeStyle = 'rgba(165,144,103,.92)';
      ctx.lineWidth = 5.4 * k * 0.8;
      ctx.stroke();
      trace();
      ctx.strokeStyle = 'rgba(196,173,128,.36)';
      ctx.lineWidth = 1.5 * k * 0.8;
      ctx.stroke();
      ctx.restore();
    };
    ROADS.forEach(drawRoad);
    // Scattered darker organic patches for close-range visual texture.
    const rng = mulberry32(771);
    for (let i = 0; i < 320; i++) {
      const x = rng() * S;
      const y = rng() * S;
      const r = 4 + rng() * 18;
      ctx.fillStyle = rng() > 0.5 ? `rgba(25,42,25,${0.03 + rng() * 0.06})` : `rgba(201,185,112,${0.025 + rng() * 0.05})`;
      ctx.beginPath();
      ctx.ellipse(x, y, r, r * (0.35 + rng() * 0.4), rng() * Math.PI, 0, TAU);
      ctx.fill();
    }
    this.terrainCanvas = canvas;
    this.terrainTexture = canvasTexture(canvas, { anisotropy: this.aniso });
    this.terrainTexture.wrapS = this.terrainTexture.wrapT = THREE.ClampToEdgeWrapping;
  }

  _buildMinimapBase() {
    const S = 960;
    const base = makeCanvas(S, S);
    const ctx = base.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(this.terrainCanvas, 0, 0, S, S);
    const img = ctx.getImageData(0, 0, S, S);
    const data = img.data;
    const deep = [14, 47, 61];
    const mid = [21, 78, 93];
    const shallow = [70, 143, 147];
    for (let py = 0; py < S; py++) {
      const z = -WORLD_HALF + ((py + 0.5) / S) * WORLD_SIZE;
      for (let px = 0; px < S; px++) {
        const x = -WORLD_HALF + ((px + 0.5) / S) * WORLD_SIZE;
        const h = this.heightAt(x, z);
        if (h >= 0.34) continue;
        const i = (py * S + px) * 4;
        let r, g, b;
        if (h < 0.08) {
          const t = clamp((h + 3.4) / 3.4, 0, 1);
          const a = t < 0.55 ? t / 0.55 : (t - 0.55) / 0.45;
          const a0 = t < 0.55 ? deep : mid;
          const a1 = t < 0.55 ? mid : shallow;
          r = lerp(a0[0], a1[0], a);
          g = lerp(a0[1], a1[1], a);
          b = lerp(a0[2], a1[2], a);
          const ripple = (valueNoise(x * 0.11 + 3.1, z * 0.11 - 2.2) - 0.5) * 8;
          r += ripple * 0.4; g += ripple; b += ripple;
        } else {
          // Foamy, pale shoreline blended over the beach.
          const foam = 1 - smoothstep(0.08, 0.34, h);
          r = lerp(data[i], 204, foam * 0.72);
          g = lerp(data[i + 1], 216, foam * 0.72);
          b = lerp(data[i + 2], 197, foam * 0.72);
        }
        data[i] = clamp(r, 0, 255);
        data[i + 1] = clamp(g, 0, 255);
        data[i + 2] = clamp(b, 0, 255);
        data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    this.minimapBaseCanvas = base;
  }

  _buildTerrainMesh() {
    const N = this.gridN;
    const row = N + 1;
    const positions = new Float32Array(row * row * 3);
    const uvs = new Float32Array(row * row * 2);
    const indices = new Uint32Array(N * N * 6);
    let pi = 0;
    let ui = 0;
    for (let gz = 0; gz <= N; gz++) {
      for (let gx = 0; gx <= N; gx++) {
        const x = -WORLD_HALF + gx * this.step;
        const z = -WORLD_HALF + gz * this.step;
        positions[pi++] = x;
        positions[pi++] = this.heights[gz * row + gx];
        positions[pi++] = z;
        uvs[ui++] = (x + WORLD_HALF) / WORLD_SIZE;
        uvs[ui++] = (WORLD_HALF - z) / WORLD_SIZE;
      }
    }
    let ii = 0;
    for (let gz = 0; gz < N; gz++) {
      for (let gx = 0; gx < N; gx++) {
        const a = gz * row + gx;
        const b = a + 1;
        const c = a + row;
        const d = c + 1;
        indices[ii++] = a; indices[ii++] = c; indices[ii++] = b;
        indices[ii++] = b; indices[ii++] = c; indices[ii++] = d;
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(new THREE.BufferAttribute(indices, 1));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    const mat = new THREE.MeshStandardMaterial({
      map: this.terrainTexture, roughness: 0.98, metalness: 0.0,
      color: 0xffffff,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.name = 'Terrain';
    this.root.add(mesh);
    this.terrainMesh = mesh;
  }

  /* --------------------------- materials --------------------------- */

  _buildMaterials() {
    const std = (opts) => new THREE.MeshStandardMaterial(opts);
    const wallTex = (canvas, rx = 2, ry = 1.4) => {
      const tex = canvasTexture(canvas, { repeat: [rx, ry], anisotropy: this.aniso });
      return tex;
    };
    const corrTex = (hex, key, rx = 3, ry = 1.6, seed = 1) => {
      return canvasTexture(corrugatedCanvas(hex, seed), { repeat: [rx, ry], anisotropy: this.aniso });
    };
    const M = {};
    M.plasterWarm = std({ map: wallTex(concreteCanvas('#c4b596', 1), 2, 1.3), roughness: 0.94, side: THREE.DoubleSide });
    M.plasterCream = std({ map: wallTex(concreteCanvas('#d0c2a2', 2), 2, 1.3), roughness: 0.94, side: THREE.DoubleSide });
    M.plasterOchre = std({ map: wallTex(concreteCanvas('#bf9a62', 3), 2, 1.3), roughness: 0.94, side: THREE.DoubleSide });
    M.plasterBlue = std({ map: wallTex(concreteCanvas('#9eb2ad', 4), 2, 1.3), roughness: 0.94, side: THREE.DoubleSide });
    M.stone = std({ map: wallTex(concreteCanvas('#8c8b80', 5), 2, 1.3), roughness: 0.97, side: THREE.DoubleSide });
    M.concrete = std({ map: wallTex(concreteCanvas('#939285', 6), 2, 1.3), roughness: 0.96, side: THREE.DoubleSide });
    M.woodRed = std({ map: wallTex(plankCanvas('#813c31', 7, 22), 3, 1.25), roughness: 0.9, side: THREE.DoubleSide });
    M.woodBrown = std({ map: wallTex(plankCanvas('#6e5540', 8, 28), 2.5, 1.3), roughness: 0.9, side: THREE.DoubleSide });
    M.woodDark = std({ color: 0x3d2f25, roughness: 0.88 });
    M.trimWood = std({ color: 0x4e3a2b, roughness: 0.86 });
    M.trimCream = std({ color: 0xcbbd9f, roughness: 0.85 });
    M.trimDark = std({ color: 0x2b3130, roughness: 0.6, metalness: 0.35 });
    M.metalPale = std({ color: 0x9ca6a1, roughness: 0.54, metalness: 0.45 });
    M.metalGreen = std({ color: 0x4d5f56, roughness: 0.64, metalness: 0.3 });
    M.roofRust = std({ map: corrTex('#9e5b43', 'roofRust', 5, 3, 11), roughness: 0.78, metalness: 0.2 });
    M.roofGray = std({ map: corrTex('#667476', 'roofGray', 5, 3, 12), roughness: 0.76, metalness: 0.25 });
    M.roofBlue = std({ map: corrTex('#456b78', 'roofBlue', 5, 3, 13), roughness: 0.74, metalness: 0.22 });
    M.roofRed = std({ map: corrTex('#8f4f38', 'roofRed', 5, 2.6, 14), roughness: 0.8, metalness: 0.18 });
    M.whTeal = std({ map: corrTex('#527778', 'whTeal', 5, 2.4, 21), roughness: 0.68, metalness: 0.28, side: THREE.DoubleSide });
    M.whRust = std({ map: corrTex('#80584a', 'whRust', 5, 2.3, 22), roughness: 0.72, metalness: 0.25, side: THREE.DoubleSide });
    M.whOlive = std({ map: corrTex('#666c54', 'whOlive', 5, 2.3, 23), roughness: 0.7, metalness: 0.24, side: THREE.DoubleSide });
    M.whSlate = std({ map: corrTex('#53616b', 'whSlate', 5, 2.3, 24), roughness: 0.7, metalness: 0.26, side: THREE.DoubleSide });
    M.containerOrange = std({ map: corrTex('#c46836', 'cOrange', 4, 1.2, 31), roughness: 0.66, metalness: 0.26 });
    M.containerTeal = std({ map: corrTex('#286c70', 'cTeal', 4, 1.2, 32), roughness: 0.66, metalness: 0.26 });
    M.containerRed = std({ map: corrTex('#924436', 'cRed', 4, 1.2, 33), roughness: 0.68, metalness: 0.24 });
    M.containerOchre = std({ map: corrTex('#bd9141', 'cOchre', 4, 1.2, 34), roughness: 0.68, metalness: 0.2 });
    M.containerNavy = std({ map: corrTex('#385161', 'cNavy', 4, 1.2, 35), roughness: 0.66, metalness: 0.26 });
    M.crate = std({ map: canvasTexture(crateCanvas(), { anisotropy: this.aniso }), roughness: 0.86 });
    M.hay = std({ map: canvasTexture(hayCanvas(), { repeat: [1.5, 1], anisotropy: this.aniso }), roughness: 0.95 });
    M.glassDark = std({ color: 0x1b3036, roughness: 0.18, metalness: 0.55, emissive: 0x0a1a20, emissiveIntensity: 0.7 });
    M.glassWarm = std({ color: 0xffd79a, roughness: 0.3, metalness: 0.1, emissive: 0xe99b4c, emissiveIntensity: 1.25 });
    M.glassOcean = std({ color: 0x8bc5cc, roughness: 0.12, metalness: 0.4, emissive: 0x274349, emissiveIntensity: 0.5 });
    M.signDark = std({ color: 0x202827, roughness: 0.62, metalness: 0.25 });
    M.redPaint = std({ color: 0xa64135, roughness: 0.72 });
    M.whitePaint = std({ color: 0xd9d5c6, roughness: 0.78 });
    M.lampWarm = new THREE.MeshBasicMaterial({ color: 0xffd18b });
    M.beaconRed = new THREE.MeshBasicMaterial({ color: 0xff4d3a, toneMapped: false });
    M.windowFrame = M.trimWood;
    M.doorOlive = std({ color: 0x3f4b3d, roughness: 0.8 });
    M.leaf = std({ color: 0x385333, roughness: 0.92 });
    this.mats = M;
  }

  /* --------------------------- sky, lights --------------------------- */

  _buildSkyAndLights() {
    this.sunDir = new THREE.Vector3(-0.46, 0.27, -0.56).normalize();
    const skyGeo = new THREE.SphereGeometry(780, 40, 22);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      toneMapped: false,
      uniforms: { uSunDir: { value: this.sunDir.clone() } },
      vertexShader: [
        'varying vec3 vDir;',
        'void main() {',
        '  vDir = normalize(position);',
        '  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);',
        '}',
      ].join('\n'),
      fragmentShader: [
        'uniform vec3 uSunDir;',
        'varying vec3 vDir;',
        'void main() {',
        '  vec3 d = normalize(vDir);',
        '  float h = clamp(d.y, 0.0, 1.0);',
        '  float toward = max(dot(normalize(vec3(d.x, 0.0, d.z)), normalize(vec3(uSunDir.x, 0.0, uSunDir.z))), 0.0);',
        '  vec3 horizonCool = vec3(0.67, 0.80, 0.85);',
        '  vec3 horizonWarm = vec3(0.99, 0.78, 0.59);',
        '  vec3 horizon = mix(horizonCool, horizonWarm, smoothstep(0.25, 1.0, toward));',
        '  vec3 mid = mix(vec3(0.30, 0.58, 0.79), vec3(0.62, 0.58, 0.63), smoothstep(0.55, 1.0, toward) * 0.42);',
        '  vec3 zenith = vec3(0.075, 0.235, 0.43);',
        '  vec3 col = mix(horizon, mid, smoothstep(0.0, 0.26, h));',
        '  col = mix(col, zenith, smoothstep(0.24, 0.9, h));',
        '  float sd = max(dot(d, normalize(uSunDir)), 0.0);',
        '  col += vec3(1.0, 0.62, 0.34) * pow(sd, 6.0) * 0.28;',
        '  col += vec3(1.0, 0.82, 0.58) * pow(sd, 56.0) * 0.36;',
        '  col = mix(col, vec3(1.0, 0.965, 0.87), smoothstep(0.99935, 0.99982, sd));',
        '  if (d.y < 0.0) col = mix(col, vec3(0.45, 0.55, 0.56), smoothstep(0.0, -0.2, d.y));',
        '  gl_FragColor = vec4(col, 1.0);',
        '}',
      ].join('\n'),
    });
    this.sky = new THREE.Mesh(skyGeo, skyMat);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    this.scene.add(this.sky);

    this.hemi = new THREE.HemisphereLight(0xc8e2ff, 0x7b765e, 1.62);
    this.scene.add(this.hemi);
    this.ambient = new THREE.AmbientLight(0x9fb4b5, 0.42);
    this.scene.add(this.ambient);
    this.sun = new THREE.DirectionalLight(0xffe2bb, 2.85);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.left = -56;
    this.sun.shadow.camera.right = 56;
    this.sun.shadow.camera.top = 56;
    this.sun.shadow.camera.bottom = -56;
    this.sun.shadow.camera.near = 10;
    this.sun.shadow.camera.far = 240;
    this.sun.shadow.bias = -0.00045;
    this.sun.shadow.normalBias = 0.045;
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);
    // Cool studio-style fill from the south-east keeps building façades readable in first person.
    this.fill = new THREE.DirectionalLight(0xc7dcff, 1.0);
    this.fill.position.set(46, 58, 74);
    this.scene.add(this.fill);
    this.scene.fog = new THREE.FogExp2(0xc4d0c5, 0.00145);
    this.scene.background = new THREE.Color(0xa9c6d2);
    this.shadowFocus = new THREE.Vector3();
  }

  _buildOcean() {
    const s = 256;
    const c = makeCanvas(s, s);
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(s, s);
    // Periodic sum of angled swell trains: seamless when tiled, without a lattice look.
    const swell = [
      [1, 2, 0.38, 0.3], [-2, 1, 0.3, 1.8], [3, 1, 0.2, 4.2], [1, -3, 0.16, 0.9],
      [-3, 2, 0.12, 2.7], [4, 3, 0.075, 5.1], [-5, 1, 0.055, 3.4], [2, -4, 0.08, 0.2],
    ];
    const hgt = (u, v) => {
      let sum = 0;
      for (const [fx, fy, amp, ph] of swell) sum += Math.sin(TAU * (u * fx + v * fy) + ph) * amp;
      return sum;
    };
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const u = x / s;
        const v = y / s;
        const e = 1 / s;
        const dx = (hgt(u + e, v) - hgt(u - e, v)) * 0.5;
        const dy = (hgt(u, v + e) - hgt(u, v - e)) * 0.5;
        const nx = -dx * 1.9;
        const ny = -dy * 1.9;
        const nz = 1;
        const l = Math.hypot(nx, ny, nz);
        const i = (y * s + x) * 4;
        img.data[i] = ((nx / l) * 0.5 + 0.5) * 255;
        img.data[i + 1] = ((ny / l) * 0.5 + 0.5) * 255;
        img.data[i + 2] = ((nz / l) * 0.5 + 0.5) * 255;
        img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    const normalTex = canvasTexture(c, { repeat: [46, 46], colorSpace: THREE.NoColorSpace, anisotropy: this.aniso });
    const geo = new THREE.PlaneGeometry(1800, 1800, 1, 1);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({
      color: 0x1b7783, roughness: 0.19, metalness: 0.28,
      normalMap: normalTex, normalScale: new THREE.Vector2(0.52, 0.52),
      transparent: true, opacity: 0.94,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = 0.02;
    mesh.name = 'Ocean';
    mesh.renderOrder = 0;
    this.root.add(mesh);
    this.ocean = mesh;
    this.oceanNormal = normalTex;
    // A large, dark depth plane under the shader-free surface keeps the horizon solid.
    const base = new THREE.Mesh(
      new THREE.PlaneGeometry(2400, 2400),
      new THREE.MeshBasicMaterial({ color: 0x175462, fog: true }),
    );
    base.rotation.x = -Math.PI / 2;
    base.position.y = -0.12;
    this.root.add(base);
  }

  _buildZoneWall() {
    const geo = new THREE.CylinderGeometry(1, 1, 1, 128, 1, true);
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
      blending: THREE.NormalBlending,
      uniforms: { uTime: { value: 0 }, uIntensity: { value: 1 } },
      vertexShader: [
        'varying vec2 vUv;',
        'void main() {',
        '  vUv = uv;',
        '  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);',
        '}',
      ].join('\n'),
      fragmentShader: [
        'uniform float uTime;',
        'uniform float uIntensity;',
        'varying vec2 vUv;',
        'float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
        'float noise(vec2 p){',
        '  vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);',
        '  return mix(mix(hash(i),hash(i+vec2(1.0,0.0)),f.x),mix(hash(i+vec2(0.0,1.0)),hash(i+vec2(1.0,1.0)),f.x),f.y);',
        '}',
        'void main() {',
        '  float x = vUv.x;',
        '  float y = vUv.y;',
        '  float t = uTime;',
        '  float shimmer = sin(y * 26.0 + sin(x * 135.0 + t) * 2.0 - t * 1.1);',
        '  float curtain = 0.5 + 0.5 * sin(x * 340.0 + shimmer * 1.1 + t * 0.35);',
        '  float streak = pow(curtain, 7.0);',
        '  float fine = pow(max(0.5 + 0.5 * sin(x * 760.0 + y * 9.0 - t * 1.5), 0.0), 10.0);',
        '  float cloud = noise(vec2(x * 130.0 + t * 0.42, y * 15.0 - t * 0.45));',
        '  float vertical = smoothstep(0.0, 0.08, y) * (1.0 - smoothstep(0.5, 1.0, y));',
        '  float pulse = 0.78 + 0.22 * sin(t * 1.5 + x * 44.0);',
        '  vec3 deep = vec3(0.035, 0.27, 0.72);',
        '  vec3 bright = vec3(0.28, 0.72, 1.0);',
        '  vec3 col = mix(deep, bright, clamp(streak * 0.55 + fine * 0.42 + cloud * 0.28, 0.0, 1.0));',
        '  float alpha = (0.035 + streak * 0.12 + fine * 0.20 + cloud * 0.075) * vertical * pulse;',
        '  gl_FragColor = vec4(col, alpha * uIntensity);',
        '}',
      ].join('\n'),
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.visible = false;
    mesh.frustumCulled = false;
    mesh.renderOrder = 5;
    this.scene.add(mesh);
    this.zoneWall = mesh;
    this.zoneUniforms = mat.uniforms;
  }

  setZoneVisual(center, radius) {
    this.zoneWall.visible = true;
    this.zoneWall.position.set(center.x, 29, center.z);
    this.zoneWall.scale.set(radius, 72, radius);
    this.zoneUniforms.uIntensity.value = 0.78;
  }

  setZoneIntensity(value) {
    this.zoneUniforms.uIntensity.value = value;
  }

  hideZoneVisual() {
    this.zoneWall.visible = false;
  }

  /* --------------------------- building helpers --------------------------- */

  addCollider(minX, maxX, minY, maxY, minZ, maxZ, kind = 'concrete') {
    this.colliders.push({ minX, maxX, minY, maxY, minZ, maxZ, kind });
  }

  addCircleCollider(x, z, r, minY, maxY, kind = 'wood') {
    this.circles.push({ x, z, r, minY, maxY, kind });
  }

  addBox(opts) {
    const {
      x, y, z, w, h, d, mat, rx = 0, ry = 0, rz = 0, cast = true, receive = true,
      collider = false, kind = 'concrete', parent = this.root, record = false,
      mapColor = '#8f8e80',
    } = opts;
    let mesh = null;
    if (parent === this.root && this._boxBatches) {
      // Static architecture is accumulated into per-material instanced batches.
      // This turns thousands of small trim pieces into a handful of draw calls.
      const key = `${mat.uuid}|${cast ? 1 : 0}|${receive ? 1 : 0}`;
      let batch = this._boxBatches.get(key);
      if (!batch) {
        batch = { mat, cast, receive, matrices: [] };
        this._boxBatches.set(key, batch);
      }
      const m = new THREE.Matrix4().compose(
        new THREE.Vector3(x, y, z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
        new THREE.Vector3(w, h, d),
      );
      batch.matrices.push(m);
    } else {
      mesh = new THREE.Mesh(this.unitBox || (this.unitBox = new THREE.BoxGeometry(1, 1, 1)), mat);
      mesh.position.set(x, y, z);
      mesh.rotation.set(rx, ry, rz);
      mesh.scale.set(w, h, d);
      mesh.castShadow = cast;
      mesh.receiveShadow = receive;
      parent.add(mesh);
    }
    if (collider) {
      let ex = w;
      let ez = d;
      const c = Math.abs(Math.cos(ry));
      const s = Math.abs(Math.sin(ry));
      if (s > 0.5) { ex = w * s + d * c; ez = w * c + d * s; }
      else if (s > 0.01) { ex = w * c + d * s; ez = w * s + d * c; }
      this.addCollider(x - ex / 2, x + ex / 2, y - h / 2, y + h / 2, z - ez / 2, z + ez / 2, kind);
    }
    if (record) {
      this.mapRects.push({ x, z, w, d, ry, color: mapColor });
    }
    return mesh;
  }

  _finalizeBoxBatches() {
    if (!this.unitBox) this.unitBox = new THREE.BoxGeometry(1, 1, 1);
    for (const batch of this._boxBatches.values()) {
      const inst = new THREE.InstancedMesh(this.unitBox, batch.mat, batch.matrices.length);
      for (let i = 0; i < batch.matrices.length; i++) inst.setMatrixAt(i, batch.matrices[i]);
      inst.instanceMatrix.needsUpdate = true;
      inst.castShadow = batch.cast;
      inst.receiveShadow = batch.receive;
      inst.frustumCulled = false;
      inst.name = 'ArchitectureBatch';
      this.root.add(inst);
    }
    this._boxBatches.clear();
    this._boxBatches = null;
    this.architectureBatches = this.root.children.filter((c) => c.name === 'ArchitectureBatch').length;
  }

  addClearingRect(x, z, w, d) {
    this.clearRects.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2 });
  }

  addClearingCircle(x, z, r) {
    this.clearCircles.push({ x, z, r });
  }

  isClear(x, z, extra = 0) {
    for (const r of this.clearRects) {
      if (x > r.minX - extra && x < r.maxX + extra && z > r.minZ - extra && z < r.maxZ + extra) return false;
    }
    for (const c of this.clearCircles) {
      if (Math.hypot(x - c.x, z - c.z) < c.r + extra) return false;
    }
    return true;
  }

  addGableEnds(bx, bz, topY, w, d, rise, mat) {
    const positions = [];
    const nx = bx + w / 2;
    const xx = bx - w / 2;
    const a = bz + d / 2;
    const b = bz - d / 2;
    const peakY = topY + rise;
    const top = topY;
    positions.push(nx, top, a, nx, top, b, nx, peakY, bz);
    positions.push(xx, top, b, xx, top, a, xx, peakY, bz);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 0.5, 1, 0, 0, 1, 0, 0.5, 1]), 2));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.root.add(mesh);
    return mesh;
  }

  addRoof(bx, bz, topY, w, d, rise, mat, overhang = 0.5, ridgeMat = this.mats.trimDark) {
    const half = d / 2 + overhang;
    const slope = Math.hypot(half, rise);
    const angle = Math.atan2(rise, half);
    const rw = w + overhang * 2;
    const yMid = topY + rise / 2;
    const zFront = bz + half / 2;
    const zBack = bz - half / 2;
    this.addBox({ x: bx, y: yMid, z: zFront, w: rw, h: 0.16, d: slope, mat, rx: angle });
    this.addBox({ x: bx, y: yMid, z: zBack, w: rw, h: 0.16, d: slope, mat, rx: -angle });
    this.addBox({ x: bx, y: topY + rise + 0.08, z: bz, w: rw + 0.08, h: 0.12, d: 0.22, mat: ridgeMat });
    // Exposed rafter tails along both sides.
    const n = Math.max(2, Math.floor(w / 4));
    for (let i = 0; i <= n; i++) {
      const x = bx - w / 2 + (i / n) * w;
      this.addBox({ x, y: topY + rise / 2 - 0.1, z: zFront, w: 0.13, h: 0.12, d: slope, mat: ridgeMat, cast: false });
      this.addBox({ x, y: topY + rise / 2 - 0.1, z: zBack, w: 0.13, h: 0.12, d: slope, mat: ridgeMat, cast: false });
    }
  }

  addWindow({ bx, bz, w, d, t, floorTop, face, along, y = 1.65, ww = 1.15, wh = 1.05, frameMat = this.mats.trimWood, lit = false, bars = true }) {
    const glassMat = lit ? this.mats.glassWarm : this.mats.glassDark;
    const outward = t / 2 + 0.022;
    const frameDepth = 0.075;
    const cy = floorTop + y;
    const fb = 0.075;
    if (face === 'front' || face === 'back') {
      const sign = face === 'front' ? 1 : -1;
      const zz = bz + sign * (d / 2 + outward + 0.012);
      const xx = bx + along;
      this.addBox({ x: xx, y: cy, z: zz, w: ww, h: wh, d: 0.035, mat: glassMat, cast: false });
      const fz = zz + sign * 0.035;
      this.addBox({ x: xx, y: cy + wh / 2 + fb / 2, z: fz, w: ww + fb * 2, h: fb, d: frameDepth, mat: frameMat, cast: false });
      this.addBox({ x: xx, y: cy - wh / 2 - fb / 2, z: fz, w: ww + fb * 2, h: fb, d: frameDepth + 0.05, mat: frameMat, cast: false });
      this.addBox({ x: xx - ww / 2 - fb / 2, y: cy, z: fz, w: fb, h: wh, d: frameDepth, mat: frameMat, cast: false });
      this.addBox({ x: xx + ww / 2 + fb / 2, y: cy, z: fz, w: fb, h: wh, d: frameDepth, mat: frameMat, cast: false });
      this.addBox({ x: xx, y: cy, z: fz + sign * 0.008, w: 0.045, h: wh, d: 0.05, mat: frameMat, cast: false });
      if (bars) this.addBox({ x: xx, y: cy + wh * 0.1, z: fz + sign * 0.006, w: ww, h: 0.04, d: 0.055, mat: frameMat, cast: false });
    } else {
      const sign = face === 'right' ? 1 : -1;
      const xx = bx + sign * (w / 2 + outward + 0.012);
      const zz = bz + along;
      this.addBox({ x: xx, y: cy, z: zz, w: 0.035, h: wh, d: ww, mat: glassMat, cast: false });
      const fx = xx + sign * 0.035;
      this.addBox({ x: fx, y: cy + wh / 2 + fb / 2, z: zz, w: frameDepth, h: fb, d: ww + fb * 2, mat: frameMat, cast: false });
      this.addBox({ x: fx, y: cy - wh / 2 - fb / 2, z: zz, w: frameDepth + 0.05, h: fb, d: ww + fb * 2, mat: frameMat, cast: false });
      this.addBox({ x: fx, y: cy, z: zz - ww / 2 - fb / 2, w: frameDepth, h: wh, d: fb, mat: frameMat, cast: false });
      this.addBox({ x: fx, y: cy, z: zz + ww / 2 + fb / 2, w: frameDepth, h: wh, d: fb, mat: frameMat, cast: false });
      this.addBox({ x: fx + sign * 0.008, y: cy, z: zz, w: 0.05, h: wh, d: 0.045, mat: frameMat, cast: false });
      if (bars) this.addBox({ x: fx + sign * 0.006, y: cy + wh * 0.1, z: zz, w: 0.055, h: 0.04, d: ww, mat: frameMat, cast: false });
    }
  }

  addLootSpot(x, z, y, type = 'supply') {
    this.lootSpots.push({ x, z, y, type });
  }

  _addLootSpot(x, z, y, type = 'supply') {
    this.addLootSpot(x, z, y, type);
  }

  makeFloorPad(bx, bz, w, d, floorTop, padMat, extend = 0.7) {
    const pw = w + extend * 2;
    const pd = d + extend * 2;
    const baseY = floorTop - 0.12;
    // Foundation slab, extending a little below ground so slopes never expose gaps.
    this.addBox({ x: bx, y: floorTop - 0.75, z: bz, w: pw, h: 1.5, d: pd, mat: padMat, cast: false, kind: 'concrete' });
    this.platforms.push({ minX: bx - pw / 2, maxX: bx + pw / 2, minZ: bz - pd / 2, maxZ: bz + pd / 2, y: floorTop });
    this.addClearingRect(bx, bz, pw + 1.2, pd + 1.2);
  }

  /* --------------------------- generic buildings --------------------------- */

  _createDwelling(spec) {
    const {
      x: bx, z: bz, w, d, h, rise = 1.15, style = 'plaster', roofMat = this.mats.roofRust,
      frameMat = this.mats.trimWood, doorOffset = 0, doorW = 1.6, doorH = 2.3,
      frontWindows = [], backWindows = [], sideWindows = [], doorLeaf = true, loot = true,
      yardLoot = false, chimney = true, interiorCover = true, darkFrame = false, sign = null,
    } = spec;
    const t = 0.3;
    const baseY = this.heightAt(bx, bz);
    const floorTop = baseY + 0.12;
    const wallMat = { plaster: this.mats.plasterWarm, cream: this.mats.plasterCream, ochre: this.mats.plasterOchre, blue: this.mats.plasterBlue, stone: this.mats.stone, woodRed: this.mats.woodRed, woodBrown: this.mats.woodBrown, concrete: this.mats.concrete }[style];
    this.makeFloorPad(bx, bz, w, d, floorTop, this.mats.concrete);
    const fy = floorTop + h / 2;
    const wallZFront = bz + d / 2;
    const wallZBack = bz - d / 2;
    const wallXLeft = bx - w / 2;
    const wallXRight = bx + w / 2;

    // Front wall: left of door, right of door, lintel.
    const dl = bx + doorOffset - doorW / 2;
    const dr = bx + doorOffset + doorW / 2;
    const leftW = dl - (bx - w / 2);
    const rightW = (bx + w / 2) - dr;
    if (leftW > 0.02) this.addBox({ x: (bx - w / 2) + leftW / 2, y: fy, z: wallZFront, w: leftW, h, d: t, mat: wallMat, collider: true, kind: 'concrete' });
    if (rightW > 0.02) this.addBox({ x: dr + rightW / 2, y: fy, z: wallZFront, w: rightW, h, d: t, mat: wallMat, collider: true, kind: 'concrete' });
    const lintelH = h - doorH;
    if (lintelH > 0) this.addBox({ x: bx + doorOffset, y: floorTop + doorH + lintelH / 2, z: wallZFront, w: doorW, h: lintelH, d: t, mat: wallMat, collider: true, kind: 'concrete' });
    // Back, left and right walls.
    this.addBox({ x: bx, y: fy, z: wallZBack, w, h, d: t, mat: wallMat, collider: true, kind: 'concrete' });
    this.addBox({ x: wallXLeft, y: fy, z: bz, w: t, h, d: d - t, mat: wallMat, collider: true, kind: 'concrete' });
    this.addBox({ x: wallXRight, y: fy, z: bz, w: t, h, d: d - t, mat: wallMat, collider: true, kind: 'concrete' });

    // Heavy corner posts.
    const postMat = frameMat;
    for (const px of [wallXLeft - 0.02, wallXRight + 0.02]) {
      for (const pz of [wallZFront + 0.02, wallZBack - 0.02]) {
        this.addBox({ x: px, y: floorTop + h / 2, z: pz, w: 0.22, h: h + 0.05, d: 0.22, mat: postMat, cast: false });
      }
    }
    // Base skirt.
    this.addBox({ x: bx, y: floorTop + 0.2, z: wallZFront + t / 2 + 0.014, w: w + 0.04, h: 0.34, d: 0.05, mat: this.mats.concrete, cast: false });
    this.addBox({ x: wallXLeft - t / 2 - 0.014, y: floorTop + 0.2, z: bz, w: 0.05, h: 0.34, d: d + 0.04, mat: this.mats.concrete, cast: false });
    this.addBox({ x: wallXRight + t / 2 + 0.014, y: floorTop + 0.2, z: bz, w: 0.05, h: 0.34, d: d + 0.04, mat: this.mats.concrete, cast: false });

    // Door frame + open leaf folded outward.
    const dz = wallZFront + t / 2;
    this.addBox({ x: dl - 0.075, y: floorTop + doorH / 2, z: dz + 0.04, w: 0.17, h: doorH + 0.1, d: t + 0.14, mat: frameMat });
    this.addBox({ x: dr + 0.075, y: floorTop + doorH / 2, z: dz + 0.04, w: 0.17, h: doorH + 0.1, d: t + 0.14, mat: frameMat });
    this.addBox({ x: bx + doorOffset, y: floorTop + doorH + 0.09, z: dz + 0.055, w: doorW + 0.3, h: 0.18, d: t + 0.16, mat: frameMat });
    if (doorLeaf) {
      const leafX = dl - 0.1;
      const leafZ = dz + 0.16 + doorW * 0.42;
      this.addBox({ x: leafX, y: floorTop + (doorH - 0.12) / 2, z: leafZ, w: 0.075, h: doorH - 0.14, d: doorW * 0.84, mat: darkFrame ? this.mats.doorOlive : this.mats.woodDark, kind: 'wood', collider: true });
      // Cross braces on the leaf.
      this.addBox({ x: leafX + 0.055, y: floorTop + doorH * 0.68, z: leafZ, w: 0.055, h: 0.12, d: doorW * 0.78, mat: frameMat, cast: false });
      this.addBox({ x: leafX + 0.055, y: floorTop + doorH * 0.28, z: leafZ, w: 0.055, h: 0.12, d: doorW * 0.78, mat: frameMat, cast: false });
      this.addBox({ x: leafX + 0.06, y: floorTop + doorH * 0.48, z: leafZ + doorW * 0.34, w: 0.075, h: 0.12, d: 0.16, mat: this.mats.metalPale, cast: false });
    }

    // Windows.
    for (const wd of frontWindows) this.addWindow({ bx, bz, w, d, t, floorTop, face: 'front', along: wd.x, y: wd.y || 1.68, ww: wd.w || 1.05, wh: wd.h || 1.05, frameMat, lit: wd.lit, bars: wd.bars !== false });
    for (const wd of backWindows) this.addWindow({ bx, bz, w, d, t, floorTop, face: 'back', along: wd.x, y: wd.y || 1.68, ww: wd.w || 1.05, wh: wd.h || 1.05, frameMat, lit: wd.lit, bars: wd.bars !== false });
    for (const wd of sideWindows) this.addWindow({ bx, bz, w, d, t, floorTop, face: wd.face, along: wd.z, y: wd.y || 1.68, ww: wd.w || 1.05, wh: wd.h || 1.05, frameMat, lit: wd.lit, bars: wd.bars !== false });

    // Gable ends + pitched roof.
    const top = floorTop + h;
    this.addGableEnds(bx, bz, top, w, d, rise, wallMat);
    this.addRoof(bx, bz, top, w, d, rise, roofMat, 0.5, frameMat === this.mats.trimWood ? this.mats.trimWood : this.mats.trimDark);

    // Eaves fascia along gable ends for depth.
    this.addBox({ x: wallXLeft - 0.52, y: top + rise * 0.5, z: bz, w: 0.15, h: 0.2, d: d + 1.25, mat: frameMat, cast: false });
    this.addBox({ x: wallXRight + 0.52, y: top + rise * 0.5, z: bz, w: 0.15, h: 0.2, d: d + 1.25, mat: frameMat, cast: false });

    if (chimney) {
      const cx = bx + w * 0.26;
      const cz = bz - d * 0.16;
      this.addBox({ x: cx, y: top + rise * 0.72, z: cz, w: 0.62, h: 1.8, d: 0.62, mat: this.mats.stone });
      this.addBox({ x: cx, y: top + rise * 0.72 + 0.95, z: cz, w: 0.78, h: 0.14, d: 0.78, mat: this.mats.trimDark });
    }

    if (sign) {
      const tex = this._signTexture(sign);
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(w * 0.48, 5.6), 0.82), new THREE.MeshBasicMaterial({ map: tex, transparent: true }));
      panel.position.set(bx + sign.offsetX || bx, floorTop + Math.min(h - 0.38, sign.y || h - 0.38), dz + 0.085);
      this.root.add(panel);
    }

    // Furniture / cover inside.
    if (interiorCover) {
      const cw = 1.05;
      const cxp = bx - w * 0.25;
      const czp = bz - d * 0.22;
      this.addBox({ x: cxp, y: floorTop + cw / 2, z: czp, w: cw, h: cw, d: cw, mat: this.mats.crate, collider: true, kind: 'wood' });
      // A low bench/table near the side wall.
      this.addBox({ x: bx + w * 0.27, y: floorTop + 0.48, z: bz - d * 0.3, w: 1.7, h: 0.14, d: 0.75, mat: this.mats.trimWood, collider: true, kind: 'wood' });
      for (const lx of [-0.68, 0.68]) {
        for (const lz of [-0.24, 0.24]) {
          this.addBox({ x: bx + w * 0.27 + lx, y: floorTop + 0.2, z: bz - d * 0.3 + lz, w: 0.11, h: 0.42, d: 0.11, mat: this.mats.trimWood, cast: false });
        }
      }
      // Small warm lamp glow near door inside.
      this.addBox({ x: bx - doorOffset + doorW * 0.34, y: floorTop + 2.25, z: bz + d * 0.26, w: 0.18, h: 0.24, d: 0.14, mat: this.mats.lampWarm, cast: false });
    }
    if (loot) {
      this.addLootSpot(bx + w * 0.2, bz + d * 0.12, floorTop, { kind: 'house', zone: spec.zone || '' });
    }
    if (yardLoot) {
      const lx = bx + w * 0.66;
      const lz = bz + d * 0.86;
      this.addLootSpot(lx, lz, this.heightAt(lx, lz) + 0.02, { kind: 'yard', zone: spec.zone || '' });
    }
    // A couple of exterior details: wall lantern.
    this.addBox({ x: dr + 0.32, y: floorTop + 2.05, z: dz + 0.13, w: 0.17, h: 0.24, d: 0.15, mat: this.mats.lampWarm, cast: false });
    this.addBox({ x: dr + 0.32, y: floorTop + 2.19, z: dz + 0.1, w: 0.24, h: 0.06, d: 0.24, mat: this.mats.trimDark, cast: false });
    this.mapRects.push({ x: bx, z: bz, w, d, ry: 0, color: '#c4b99f' });
    this.clearRects.push({ minX: bx - w / 2 - 0.9, maxX: bx + w / 2 + 0.9, minZ: bz - d / 2 - 0.9, maxZ: bz + d / 2 + 4.0 });
    return { bx, bz, w, d, h, floorTop, baseY };
  }

  _signTexture(sign) {
    const key = typeof sign === 'string' ? sign : sign.text;
    if (this._signCache && this._signCache[key]) return this._signCache[key];
    this._signCache ||= {};
    const c = makeCanvas(768, 128);
    const ctx = c.getContext('2d');
    ctx.fillStyle = 'rgba(21,29,28,.94)';
    ctx.fillRect(0, 0, 768, 128);
    ctx.strokeStyle = 'rgba(255,182,72,.8)';
    ctx.lineWidth = 5;
    ctx.strokeRect(5, 5, 758, 118);
    ctx.fillStyle = '#ffb648';
    ctx.fillRect(24, 28, 8, 72);
    ctx.fillStyle = '#f1ead7';
    ctx.font = '700 58px "Arial Narrow", "Bahnschrift", sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillText(key, 52, 58);
    if (typeof sign === 'object' && sign.sub) {
      ctx.fillStyle = 'rgba(232,224,205,.66)';
      ctx.font = '500 23px "Microsoft YaHei", sans-serif';
      ctx.fillText(sign.sub, 54, 99);
    }
    ctx.fillStyle = '#ffb648';
    ctx.font = '700 24px "Arial Narrow", sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(sign.code || 'NORTHSTAR LOGISTICS', 738, 44);
    ctx.fillStyle = 'rgba(241,234,215,.55)';
    ctx.font = '500 18px "Arial Narrow", sans-serif';
    ctx.fillText('孤岛货运 · 第 07 号作业区', 738, 82);
    const tex = canvasTexture(c, { anisotropy: this.aniso });
    this._signCache[key] = tex;
    return tex;
  }

  _createWarehouse(spec) {
    const {
      x: bx, z: bz, w, d, h = 4.7, rise = 1.15, wallMat = this.mats.whTeal, roofMat = this.mats.roofGray,
      gateW = 3.8, gateH = 3.65, backGate = true, sign = null, loot = true, frameMat = this.mats.trimDark, zone = '', interior = 'crates',
    } = spec;
    const t = 0.4;
    const baseY = this.heightAt(bx, bz);
    const floorTop = baseY + 0.12;
    this.makeFloorPad(bx, bz, w, d, floorTop, this.mats.concrete, 1.0);
    const fy = floorTop + h / 2;
    const zf = bz + d / 2;
    const zb = bz - d / 2;
    const xl = bx - w / 2;
    const xr = bx + w / 2;
    const buildWallWithGap = (zPos, gapW, gapH, hasGap) => {
      if (!hasGap) {
        this.addBox({ x: bx, y: fy, z: zPos, w, h, d: t, mat: wallMat, collider: true, kind: 'metal' });
        return;
      }
      const lw = w / 2 - gapW / 2;
      this.addBox({ x: xl + lw / 2, y: fy, z: zPos, w: lw, h, d: t, mat: wallMat, collider: true, kind: 'metal' });
      this.addBox({ x: xr - lw / 2, y: fy, z: zPos, w: lw, h, d: t, mat: wallMat, collider: true, kind: 'metal' });
      const lh = h - gapH;
      if (lh > 0) this.addBox({ x: bx, y: floorTop + gapH + lh / 2, z: zPos, w: gapW, h: lh, d: t, mat: wallMat, collider: true, kind: 'metal' });
    };
    buildWallWithGap(zf, gateW, gateH, true);
    buildWallWithGap(zb, gateW, gateH, backGate);
    this.addBox({ x: xl, y: fy, z: bz, w: t, h, d: d - t, mat: wallMat, collider: true, kind: 'metal' });
    this.addBox({ x: xr, y: fy, z: bz, w: t, h, d: d - t, mat: wallMat, collider: true, kind: 'metal' });
    // Structural steel portal frames.
    const fzF = zf + t / 2 + 0.035;
    for (const sx of [-1, 1]) {
      const px = bx + sx * (gateW / 2 + 0.12);
      this.addBox({ x: px, y: floorTop + gateH / 2, z: fzF, w: 0.24, h: gateH + 0.15, d: t + 0.16, mat: frameMat, kind: 'metal' });
      if (backGate) this.addBox({ x: px, y: floorTop + gateH / 2, z: zb - t / 2 - 0.035, w: 0.24, h: gateH + 0.15, d: t + 0.16, mat: frameMat, kind: 'metal' });
    }
    this.addBox({ x: bx, y: floorTop + gateH + 0.13, z: fzF, w: gateW + 0.55, h: 0.28, d: t + 0.18, mat: frameMat, kind: 'metal' });
    if (backGate) this.addBox({ x: bx, y: floorTop + gateH + 0.13, z: zb - t / 2 - 0.035, w: gateW + 0.55, h: 0.28, d: t + 0.18, mat: frameMat });
    // Corner columns and roof-edge bands.
    for (const px of [xl - 0.02, xr + 0.02]) {
      for (const pz of [zf + 0.03, zb - 0.03]) {
        this.addBox({ x: px, y: fy, z: pz, w: 0.26, h: h + 0.08, d: 0.26, mat: frameMat });
      }
    }
    for (const pz of [zf + t / 2 + 0.045, zb - t / 2 - 0.045]) {
      this.addBox({ x: bx, y: floorTop + h - 0.15, z: pz, w: w + 0.12, h: 0.3, d: 0.12, mat: frameMat });
    }
    for (const px of [xl - t / 2 - 0.045, xr + t / 2 + 0.045]) {
      this.addBox({ x: px, y: floorTop + h - 0.15, z: bz, w: 0.12, h: 0.3, d: d + 0.12, mat: frameMat });
    }
    // Hazard chevrons on gate lintel.
    const stripeMat = new THREE.MeshStandardMaterial({ color: 0xe6a63a, roughness: 0.65, metalness: 0.15 });
    for (let i = -4; i <= 4; i++) {
      this.addBox({ x: bx + i * 0.42, y: floorTop + gateH + 0.41, z: fzF + 0.08, w: 0.16, h: 0.24, d: 0.04, mat: stripeMat, rz: -0.45, cast: false });
    }
    // Side windows high up.
    for (const sx of [-1, 1]) {
      const sideAlong = Math.min(w * 0.27, d * 0.25);
      for (const along of [-sideAlong, sideAlong]) {
        this.addWindow({ bx, bz, w, d, t, floorTop, face: sx > 0 ? 'right' : 'left', along, y: h * 0.66, ww: 1.65, wh: 0.95, frameMat, lit: true, bars: false });
      }
    }
    // Roof.
    const top = floorTop + h;
    this.addGableEnds(bx, bz, top, w, d, rise, wallMat);
    this.addRoof(bx, bz, top, w, d, rise, roofMat, 0.65, frameMat);
    // Interior strip lights.
    for (const lx of [-w * 0.26, 0, w * 0.26]) {
      this.addBox({ x: bx + lx, y: top - 0.12, z: bz + 0.5, w: 1.4, h: 0.06, d: 0.22, mat: this.mats.lampWarm, cast: false });
      this.addBox({ x: bx + lx, y: top - 0.07, z: bz + 0.5, w: 1.7, h: 0.08, d: 0.42, mat: this.mats.trimDark, cast: false });
    }
    // Interior cover stacks.
    if (interior === 'crates') {
      const stacks = [
        { ox: -w * 0.29, oz: -d * 0.22, s: 1.25, n: 2 },
        { ox: w * 0.33, oz: -d * 0.15, s: 1.1, n: 1 },
        { ox: -w * 0.31, oz: d * 0.19, s: 1.0, n: 1 },
      ];
      for (const st of stacks) {
        for (let k = 0; k < st.n; k++) {
          const size = st.s * (1 - k * 0.08);
          this.addBox({ x: bx + st.ox + k * 0.12, y: floorTop + st.s * 0.5 + k * st.s, z: bz + st.oz, w: size, h: st.s, d: size, mat: this.mats.crate, collider: k === 0, kind: 'wood' });
        }
      }
      // Low loading ramp at gate.
      this.addBox({ x: bx, y: floorTop - 0.035, z: zf + 0.6, w: gateW + 0.3, h: 0.07, d: 1.1, mat: this.mats.trimDark, cast: false });
    } else if (interior === 'barn') {
      this.addBox({ x: bx - w * 0.28, y: floorTop + 0.5, z: bz - d * 0.24, w: 1.6, h: 1.0, d: 1.0, mat: this.mats.hay, collider: true, kind: 'hay' });
      this.addBox({ x: bx - w * 0.28, y: floorTop + 1.42, z: bz - d * 0.24, w: 1.4, h: 0.85, d: 0.95, mat: this.mats.hay, collider: false });
      this.addBox({ x: bx + w * 0.31, y: floorTop + 0.48, z: bz - d * 0.22, w: 1.05, h: 0.95, d: 1.05, mat: this.mats.crate, collider: true, kind: 'wood' });
    }
    if (sign) {
      const panelW = Math.min(gateW + 2.4, 6.4);
      const tex = this._signTexture(sign);
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(panelW, panelW * 128 / 768), new THREE.MeshBasicMaterial({ map: tex, transparent: true }));
      panel.position.set(bx + (sign.offsetX || 0), floorTop + gateH + (h - gateH) * 0.57, zf + t / 2 + 0.135);
      this.root.add(panel);
    }
    if (loot) {
      this.addLootSpot(bx + w * 0.18, bz + d * 0.22, floorTop, { kind: 'warehouse', zone });
      this.addLootSpot(bx - w * 0.12, bz - d * 0.03, floorTop, { kind: 'warehouse', zone });
      if (w > 15) this.addLootSpot(bx + w * 0.06, bz - d * 0.28, floorTop, { kind: 'warehouse', zone });
    }
    this.mapRects.push({ x: bx, z: bz, w, d, ry: 0, color: '#839491' });
    this.clearRects.push({ minX: bx - w / 2 - 1.3, maxX: bx + w / 2 + 1.3, minZ: bz - d / 2 - 1.3, maxZ: bz + d / 2 + 1.3 });
    return { bx, bz, w, d, h, floorTop, baseY };
  }

  _addCrateProp(x, z, size = 1.05, ry = 0, yBase = null, mat = this.mats.crate) {
    const base = yBase ?? this.heightAt(x, z);
    this.addBox({ x, y: base + size / 2, z, w: size, h: size, d: size, mat, ry, collider: true, kind: 'wood' });
    this.addClearingRect(x, z, size + 1.0, size + 1.0);
    return base + size;
  }

  _addHayProp(x, z, w = 1.55, h = 0.95, d = 1.0, ry = 0, yBase = null) {
    const base = yBase ?? this.heightAt(x, z);
    this.addBox({ x, y: base + h / 2, z, w, h, d, mat: this.mats.hay, ry, collider: true, kind: 'hay' });
    this.addClearingRect(x, z, Math.max(w, d) + 0.8, Math.max(w, d) + 0.8);
    return base + h;
  }

  _addContainer({ x, z, w = 6.2, d = 2.6, color = 'orange', ry = 0, yBase = null, map = true, overlapClear = true }) {
    const base = yBase ?? this.heightAt(x, z);
    const h = 2.6;
    const mat = this.mats[`container${color[0].toUpperCase()}${color.slice(1)}`] || this.mats.containerTeal;
    this.addBox({ x, y: base + h / 2, z, w, h, d, mat, ry, collider: true, kind: 'metal', record: map, mapColor: '#7d7a6d' });
    // Dark top/bottom frame rails make the containers read clearly at a distance.
    const cs = Math.cos(ry);
    const sn = Math.sin(ry);
    for (const ly of [-h / 2 + 0.08, h / 2 - 0.08]) {
      for (const sz of [-d / 2 + 0.04, d / 2 - 0.04]) {
        const lx = sz * sn;
        const lz = sz * cs;
        this.addBox({ x: x + lx, y: base + h / 2 + ly, z: z + lz, w: w + 0.035, h: 0.11, d: 0.1, mat: this.mats.trimDark, ry, cast: false });
      }
    }
    if (overlapClear && ry === 0) this.addClearingRect(x, z, w + 1.1, d + 1.1);
    else if (overlapClear) this.addClearingRect(x, z, d + 1.1, w + 1.1);
    return base + h;
  }

  _buildStructures() {
    /* ---------------- Pine Camp (player drop zone) ---------------- */
    this._createDwelling({
      zone: 'camp', x: -15, z: 17, w: 8.6, d: 6.2, h: 2.95, rise: 1.05, style: 'woodBrown', roofMat: this.mats.roofRust,
      frameMat: this.mats.trimWood, doorW: 1.6, doorH: 2.25, doorOffset: 0,
      frontWindows: [{ x: -2.75, lit: true, w: 0.9, h: 0.95 }, { x: 2.7, w: 0.9, h: 0.95 }],
      backWindows: [{ x: -2.1 }, { x: 2.1 }],
      sideWindows: [{ face: 'left', z: 0.2, w: 0.9, h: 0.95 }, { face: 'right', z: -0.2, w: 0.9, h: 0.95 }],
      loot: true, yardLoot: true,
    });
    this._createDwelling({
      zone: 'camp', x: -2.5, z: 15.5, w: 6.8, d: 5.2, h: 2.8, rise: 0.95, style: 'woodRed', roofMat: this.mats.roofGray,
      frameMat: this.mats.trimCream, doorW: 1.65, doorH: 2.22, doorOffset: 0.35, doorLeaf: true,
      frontWindows: [{ x: -2.05, w: 0.84, h: 0.92, lit: true }], backWindows: [],
      sideWindows: [{ face: 'right', z: -0.2, w: 0.86, h: 0.92, lit: true }],
      loot: true, yardLoot: false,
    });
    this._addCrateProp(-9.5, 24.4, 1.05, 0.12);
    this._addCrateProp(-9.52, 24.4, 0.88, -0.16, this.heightAt(-9.5, 24.4) + 1.05);
    this._addCrateProp(-9.0, 25.55, 0.9, 0.3);
    this._addCrateProp(-4.0, 11.2, 1.1, 0.2);
    this._addLootSpot(-4.3, 29.3, this.heightAt(-4.3, 29.3) + 0.02, { kind: 'starter', zone: 'camp' });
    this.addClearingCircle(-5.0, 32.8, 4.4);
    this._addCrateProp(0.8, 23.5, 0.95, -0.25);

    /* ---------------- Old Town ---------------- */
    this._createDwelling({
      zone: 'town', x: 3, z: -17, w: 9.2, d: 6.6, h: 3.15, rise: 1.1, style: 'cream', roofMat: this.mats.roofRust,
      frameMat: this.mats.trimWood, doorOffset: 0.15, doorW: 1.6, doorH: 2.32,
      frontWindows: [{ x: -2.85, w: 1.02, h: 1.06, lit: true }, { x: 2.95, w: 1.02, h: 1.06 }],
      backWindows: [{ x: -2.4 }, { x: 2.4 }],
      sideWindows: [{ face: 'left', z: 0.1 }, { face: 'right', z: -0.2, lit: true }],
      loot: true, yardLoot: false,
    });
    this._createDwelling({
      zone: 'town', x: 17, z: -15, w: 10.2, d: 7.2, h: 3.55, rise: 1.25, style: 'plaster', roofMat: this.mats.roofGray,
      frameMat: this.mats.trimWood, doorOffset: -0.3, doorW: 1.72, doorH: 2.36,
      frontWindows: [{ x: -3.1, w: 1.05, h: 1.08 }, { x: 2.8, w: 1.05, h: 1.08, lit: true }, { x: 3.8, w: 0.66, h: 1.08 }],
      backWindows: [{ x: -2.6 }, { x: 2.6 }],
      sideWindows: [{ face: 'left', z: -0.2 }, { face: 'right', z: 0.15, lit: true }, { face: 'right', z: -1.8 }],
      loot: true, yardLoot: true,
    });
    this._createDwelling({
      zone: 'town', x: 29, z: -23, w: 8.2, d: 6.0, h: 3.0, rise: 1.02, style: 'ochre', roofMat: this.mats.roofRed,
      frameMat: this.mats.trimWood, doorOffset: 0, doorW: 1.58, doorH: 2.28,
      frontWindows: [{ x: -2.5, w: 0.96, h: 1.0 }, { x: 2.5, w: 0.96, h: 1.0, lit: true }],
      backWindows: [{ x: -2.2 }, { x: 2.2 }],
      sideWindows: [{ face: 'left', z: -0.3 }, { face: 'right', z: 0.2 }],
      loot: true,
    });
    this._createDwelling({
      zone: 'town', x: 4, z: -28, w: 10.3, d: 7.0, h: 3.2, rise: 1.15, style: 'blue', roofMat: this.mats.roofGray,
      frameMat: this.mats.trimCream, doorOffset: 0.35, doorW: 1.68, doorH: 2.34,
      frontWindows: [{ x: -3.2, w: 1.04, h: 1.06 }, { x: 2.7, w: 1.04, h: 1.06, lit: true }, { x: 3.7, w: 0.64, h: 1.06 }],
      backWindows: [{ x: -2.8 }, { x: 2.3 }],
      sideWindows: [{ face: 'left', z: -0.2 }, { face: 'right', z: 0.25, lit: true }],
      loot: true, yardLoot: true,
    });
    this._createDwelling({
      zone: 'town', x: 20, z: -29, w: 9.4, d: 7.2, h: 3.45, rise: 1.2, style: 'cream', roofMat: this.mats.roofRust,
      frameMat: this.mats.trimWood, doorOffset: -0.2, doorW: 1.64, doorH: 2.34,
      frontWindows: [{ x: -2.7, w: 1.02, h: 1.08, lit: true }, { x: 2.9, w: 1.02, h: 1.08 }],
      backWindows: [{ x: -2.3 }, { x: 2.2 }],
      sideWindows: [{ face: 'left', z: 0.25 }, { face: 'right', z: -0.15, lit: true }, { face: 'right', z: 1.9 }],
      loot: true,
    });
    this._createWarehouse({
      zone: 'town', x: 23, z: -41, w: 14, d: 8, h: 4.1, rise: 1.0, wallMat: this.mats.whOlive, roofMat: this.mats.roofGray,
      gateW: 3.2, gateH: 3.3, backGate: true,
      sign: { text: 'OLD TOWN GARAGE', sub: '旧城车库 · 维修与存放', code: 'BLOCK 04', offsetX: 0 },
      loot: true, interior: 'crates',
    });
    // Market clutter in the southern mouth of the town.
    const tBase = this.heightAt(9.2, -12.0);
    this._addCrateProp(9.2, -12.0, 1.05, 0.15, tBase);
    this._addCrateProp(9.35, -12.0, 0.85, -0.12, tBase + 1.05);
    this._addCrateProp(10.25, -11.45, 0.85, 0.32, this.heightAt(10.25, -11.45));
    this._addCrateProp(28.0, -31.7, 1.05, -0.15);
    this._addCrateProp(31.0, -14.7, 0.95, 0.4);
    this._addLootSpot(8.1, -10.0, this.heightAt(8.1, -10.0) + 0.02, { kind: 'yard', zone: 'town' });

    /* ---------------- Golden Farm ---------------- */
    this._createDwelling({
      zone: 'farm', x: 54, z: 40, w: 13, d: 8.5, h: 4.0, rise: 1.95, style: 'woodRed', roofMat: this.mats.roofGray,
      frameMat: this.mats.trimWood, doorW: 3.0, doorH: 3.2, doorOffset: 0, doorLeaf: false,
      frontWindows: [{ x: -4.8, y: 2.1, w: 0.8, h: 1.0 }, { x: 4.8, y: 2.1, w: 0.8, h: 1.0 }],
      backWindows: [{ x: -4.0, y: 2.1, w: 0.8, h: 1.0 }, { x: 4.0, y: 2.1, w: 0.8, h: 1.0 }],
      sideWindows: [{ face: 'left', z: 0, y: 2.1, w: 0.9, h: 1.0, lit: true }, { face: 'right', z: 0, y: 2.1, w: 0.9, h: 1.0 }],
      interiorCover: false, chimney: false, loot: true, yardLoot: true,
    });
    // Hay and timber storage inside the barn.
    const barnFloor = this.heightAt(54, 40) + 0.12;
    this.addBox({ x: 54 - 4.4, y: barnFloor + 0.5, z: 40 - 1.9, w: 1.7, h: 1.0, d: 1.1, mat: this.mats.hay, collider: true, kind: 'hay' });
    this.addBox({ x: 54 - 4.3, y: barnFloor + 1.42, z: 40 - 1.9, w: 1.45, h: 0.85, d: 1.0, mat: this.mats.hay });
    this.addBox({ x: 54 + 4.45, y: barnFloor + 0.52, z: 40 - 2.1, w: 1.1, h: 1.04, d: 1.1, mat: this.mats.crate, collider: true, kind: 'wood' });
    // Large X brace across the barn façade above the opening.
    this.addBox({ x: 54, y: barnFloor + 3.86, z: 44.25 + 0.24, w: 12.6, h: 0.22, d: 0.16, mat: this.mats.trimWood });
    for (const sx of [-1, 1]) {
      this.addBox({ x: 54 + sx * 4.2, y: barnFloor + 3.9, z: 44.34, w: 6.4, h: 0.15, d: 0.12, mat: this.mats.trimCream, rz: sx * 0.15, cast: false });
    }
    this._createDwelling({
      zone: 'farm', x: 69, z: 39, w: 9.5, d: 7.0, h: 3.22, rise: 1.2, style: 'cream', roofMat: this.mats.roofRust,
      frameMat: this.mats.trimWood, doorOffset: 0.2, doorW: 1.62, doorH: 2.3,
      frontWindows: [{ x: -2.8, w: 1.04, h: 1.05, lit: true }, { x: 2.9, w: 1.04, h: 1.05 }],
      backWindows: [{ x: -2.2 }, { x: 2.2 }],
      sideWindows: [{ face: 'left', z: 0.1, lit: true }, { face: 'right', z: -0.2 }],
      loot: true, yardLoot: false,
    });
    this._createDwelling({
      zone: 'farm', x: 57, z: 50.5, w: 6, d: 4.4, h: 2.8, rise: 0.95, style: 'woodBrown', roofMat: this.mats.roofGray,
      frameMat: this.mats.trimWood, doorW: 1.55, doorH: 2.25, doorOffset: 0,
      frontWindows: [], backWindows: [], sideWindows: [{ face: 'left', z: 0, w: 0.8, h: 0.86, lit: true }],
      interiorCover: false, chimney: false, loot: true,
    });
    // Small hay cover and crates around the farmyard.
    this._addHayProp(48.9, 45.5, 1.65, 0.95, 1.05, 0.15);
    this._addHayProp(50.1, 44.3, 1.5, 0.9, 1.0, -0.2);
    this._addHayProp(62.35, 34.2, 1.7, 0.95, 1.05, 0.1);
    this._addHayProp(58.5, 46.8, 1.45, 0.9, 1.0, -0.1);
    this._addCrateProp(45.4, 48.0, 1.05, 0.25);
    this._addCrateProp(64.0, 50.6, 0.95, -0.3);
    this.addClearingRect(42, 54, 12.2, 8.2);
    this.addClearingRect(62, 57.7, 12.2, 6.6);

    /* ---------------- Wind Ridge ---------------- */
    this.radioTower = this._buildRadioTower(-27, -80, 30);
    this._createWarehouse({
      zone: 'ridge', x: -35, z: -73, w: 11.5, d: 7.2, h: 3.9, rise: 0.95, wallMat: this.mats.whSlate, roofMat: this.mats.roofGray,
      gateW: 3.0, gateH: 3.3, backGate: true,
      sign: { text: 'WIND RIDGE RELAY', sub: '风蚀高地 · 信号中继站', code: 'STATION 02', offsetX: 0 },
      loot: true, interior: 'crates',
    });
    this._createDwelling({
      zone: 'ridge', x: -19, z: -69.5, w: 7.6, d: 5.8, h: 2.95, rise: 1.05, style: 'stone', roofMat: this.mats.roofRust,
      frameMat: this.mats.trimWood, doorOffset: 0, doorW: 1.56, doorH: 2.26,
      frontWindows: [{ x: -2.25, w: 0.9, h: 0.96, lit: true }, { x: 2.25, w: 0.9, h: 0.96 }],
      backWindows: [{ x: -1.9 }, { x: 1.9 }],
      sideWindows: [{ face: 'left', z: 0.2 }, { face: 'right', z: -0.1, lit: true }],
      loot: true, yardLoot: true,
    });
    this._createDwelling({
      zone: 'ridge', x: -36, z: -84, w: 6.2, d: 4.5, h: 2.75, rise: 0.88, style: 'concrete', roofMat: this.mats.roofGray,
      frameMat: this.mats.trimDark, doorOffset: 0, doorW: 1.52, doorH: 2.2,
      frontWindows: [{ x: 1.8, w: 0.76, h: 0.82, y: 1.72, lit: true }], backWindows: [], sideWindows: [],
      interiorCover: false, chimney: false, doorLeaf: false, loot: true,
    });
    this._addCrateProp(-39.7, -78.2, 1.05, 0.2);
    this._addCrateProp(-30.5, -68.1, 0.95, -0.1);
    this._addLootSpot(-23.1, -77.0, this.heightAt(-23.1, -77.0) + 0.02, { kind: 'yard', zone: 'ridge' });

    /* ---------------- Sail Bay ---------------- */
    this._createDwelling({
      zone: 'bay', x: 75, z: -33, w: 9.2, d: 6.8, h: 3.1, rise: 1.1, style: 'blue', roofMat: this.mats.roofBlue,
      frameMat: this.mats.trimCream, doorOffset: 0, doorW: 1.62, doorH: 2.3,
      frontWindows: [{ x: -2.75, w: 1.0, h: 1.04, lit: true }, { x: 2.75, w: 1.0, h: 1.04 }],
      backWindows: [{ x: -2.3 }, { x: 2.3 }],
      sideWindows: [{ face: 'left', z: 0.15 }, { face: 'right', z: -0.15, lit: true }],
      loot: true, yardLoot: true,
    });
    this._createDwelling({
      zone: 'bay', x: 89, z: -28, w: 8.4, d: 6.2, h: 3.0, rise: 1.06, style: 'cream', roofMat: this.mats.roofBlue,
      frameMat: this.mats.trimCream, doorOffset: 0.2, doorW: 1.58, doorH: 2.26,
      frontWindows: [{ x: -2.5, w: 0.94, h: 1.0, lit: true }, { x: 2.45, w: 0.94, h: 1.0 }],
      backWindows: [{ x: -2.1 }, { x: 2.1 }],
      sideWindows: [{ face: 'left', z: 0.1 }, { face: 'right', z: -0.1 }],
      loot: true,
    });
    this._createDwelling({
      zone: 'bay', x: 90, z: -41.5, w: 8.0, d: 6.0, h: 3.15, rise: 1.12, style: 'plaster', roofMat: this.mats.roofRed,
      frameMat: this.mats.trimWood, doorOffset: -0.2, doorW: 1.56, doorH: 2.28,
      frontWindows: [{ x: -2.45, w: 0.94, h: 1.0 }, { x: 2.4, w: 0.94, h: 1.0, lit: true }],
      backWindows: [{ x: -2.0 }, { x: 2.0 }],
      sideWindows: [{ face: 'left', z: 0.15, lit: true }, { face: 'right', z: -0.15 }],
      loot: true, yardLoot: true,
    });
    this._buildLighthouse(100, -37);
    this._addCrateProp(79.8, -26.7, 0.95, 0.25);
    this._addCrateProp(84.0, -36.9, 1.0, -0.18);
    this._addLootSpot(82.0, -24.3, this.heightAt(82.0, -24.3) + 0.02, { kind: 'yard', zone: 'bay' });

    /* ---------------- Mistport Yard ---------------- */
    const portA = this._createWarehouse({
      zone: 'port', x: -113, z: 64, w: 18, d: 11, h: 4.9, rise: 1.2, wallMat: this.mats.whTeal, roofMat: this.mats.roofGray,
      gateW: 4.0, gateH: 3.72, backGate: true,
      sign: { text: 'NORTHSTAR  /  07', sub: '晨雾港 · 七号货运仓', code: 'MISTPORT LOGISTICS', offsetX: 0 },
      loot: true, interior: 'crates',
    });
    this._createWarehouse({
      zone: 'port', x: -95, z: 77, w: 13, d: 9, h: 4.25, rise: 1.05, wallMat: this.mats.whRust, roofMat: this.mats.roofGray,
      gateW: 3.4, gateH: 3.45, backGate: true,
      sign: { text: 'KAIROS  /  03', sub: '凯洛斯物流 · 三号仓', code: 'HEAVY FREIGHT', offsetX: 0 },
      loot: true, interior: 'crates',
    });
    const pBase = this.heightAt(-104, 70) + 0.12;
    // Containers are arranged as a small yard with cover lanes.
    const cBase = this.heightAt(-99.5, 58) + 0.12;
    const c2top = this._addContainer({ x: -99.5, z: 58, w: 6.2, d: 2.6, color: 'orange', yBase: cBase, map: true });
    this._addContainer({ x: -99.7, z: 58.1, w: 2.6, d: 6.2, color: 'navy', yBase: c2top, map: false, overlapClear: false });
    const c3Base = this.heightAt(-101.1, 63.1) + 0.12;
    this._addContainer({ x: -101.1, z: 63.1, w: 2.6, d: 6.2, color: 'teal', yBase: c3Base, ry: 0 });
    this._addContainer({ x: -110.9, z: 77, w: 6.2, d: 2.6, color: 'red', yBase: this.heightAt(-110.9, 77) + 0.12 });
    this._addContainer({ x: -90.3, z: 69.2, w: 2.6, d: 6.2, color: 'ochre', yBase: this.heightAt(-90.3, 69.2) + 0.12 });
    const c7Base = this.heightAt(-108.0, 79.3) + 0.12;
    this._addContainer({ x: -108.0, z: 79.3, w: 6.2, d: 2.6, color: 'navy', yBase: c7Base });
    // Water tower silhouette.
    this._buildWaterTower(-119.5, 75.5);
    // More freight clutter and loot lanes.
    this._addCrateProp(-105.8, 72.0, 1.15, 0.1);
    this._addCrateProp(-105.7, 72.0, 0.9, -0.25, this.heightAt(-105.8, 72.0) + 1.15);
    this._addCrateProp(-105.0, 73.2, 1.0, 0.35);
    this._addCrateProp(-97.0, 69.2, 1.05, -0.1);
    this._addLootSpot(-98.9, 70.9, this.heightAt(-98.9, 70.9) + 0.02, { kind: 'yard', zone: 'port' });
    this._addLootSpot(-105.2, 75.8, this.heightAt(-105.2, 75.8) + 0.02, { kind: 'yard', zone: 'port' });
    this._addLootSpot(-116.2, 59.1, this.heightAt(-116.2, 59.1) + 0.02, { kind: 'yard', zone: 'port' });
    // Keep references for map / debugging.
    this.portWarehouses = [portA];
    this.start = { x: -5.0, z: 32.8, yaw: 0.27 };
    this.start.y = this.heightAt(this.start.x, this.start.z);
  }

  _buildWindmill() {
    const x = 73.5;
    const z = 49.5;
    const base = this.heightAt(x, z);
    const g = new THREE.Group();
    g.position.set(x, base, z);
    g.rotation.y = 0.18;
    this.root.add(g);
    const towerMat = new THREE.MeshStandardMaterial({ color: 0xc9c0aa, roughness: 0.85 });
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.92, 9.4, 12), towerMat);
    tower.position.y = 4.7;
    tower.castShadow = true;
    tower.receiveShadow = true;
    g.add(tower);
    const skirt = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.2, 0.8, 12), this.mats.concrete);
    skirt.position.y = 0.4;
    skirt.castShadow = true;
    g.add(skirt);
    // Metal bands.
    for (const yy of [2.6, 5.4, 8.1]) {
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.88 - yy * 0.035, 0.94 - yy * 0.035, 0.13, 12), this.mats.trimDark);
      band.position.y = yy;
      g.add(band);
    }
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.66, 1.25), this.mats.metalGreen);
    head.position.set(0, 9.62, 0.12);
    head.castShadow = true;
    g.add(head);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.68, 0.42, 4), this.mats.roofRust);
    cap.position.set(0, 10.14, 0.12);
    cap.rotation.y = Math.PI / 4;
    cap.castShadow = true;
    g.add(cap);
    // Tail vane.
    const tailRod = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 2.0), this.mats.trimDark);
    tailRod.position.set(0, 9.64, -1.3);
    g.add(tailRod);
    const vane = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.72, 1.15), this.mats.roofRust);
    vane.position.set(0, 9.62, -2.15);
    vane.castShadow = true;
    g.add(vane);
    // Rotor with eight weathered blades.
    const rotor = new THREE.Group();
    rotor.position.set(0, 9.6, 0.82);
    g.add(rotor);
    const bladeMat = new THREE.MeshStandardMaterial({ color: 0x9a7151, roughness: 0.78, metalness: 0.25 });
    const bladeMat2 = new THREE.MeshStandardMaterial({ color: 0x6e6a60, roughness: 0.7, metalness: 0.35 });
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.26, 10), this.mats.trimDark);
    hub.rotation.x = Math.PI / 2;
    rotor.add(hub);
    for (let i = 0; i < 8; i++) {
      const blade = new THREE.Group();
      blade.rotation.z = (i / 8) * TAU;
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.26, 2.55, 0.045), i % 2 ? bladeMat : bladeMat2);
      slat.position.set(0, 1.55, 0);
      slat.rotation.y = i % 2 ? 0.22 : -0.18;
      slat.castShadow = true;
      blade.add(slat);
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.055, 1.25, 0.06), this.mats.trimDark);
      spoke.position.set(0, 0.62, 0);
      blade.add(spoke);
      rotor.add(blade);
    }
    // A circular outer rim gives the rotor a recognizable silhouette.
    const rim = new THREE.Mesh(new THREE.TorusGeometry(2.86, 0.035, 5, 40), this.mats.trimDark);
    rim.position.z = 0;
    rotor.add(rim);
    this.windRotor = rotor;
    this.mapRects.push({ x, z, w: 2.0, d: 2.0, ry: 0, color: '#b8a58a' });
    this.addCircleCollider(x, z, 1.12, base, base + 9.6, 'metal');
    this.addClearingCircle(x, z, 3.3);
    this.addLootSpot(x + 2.2, z + 1.6, this.heightAt(x + 2.2, z + 1.6) + 0.02, { kind: 'yard', zone: 'farm' });
  }

  _buildRadioTower(x, z, height = 30) {
    const base = this.heightAt(x, z);
    const g = new THREE.Group();
    g.position.set(x, base, z);
    this.root.add(g);
    const redGeoms = [];
    const whiteGeoms = [];
    const beam = (a, b, thick) => {
      const dir = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      const len = dir.length();
      const geo = new THREE.BoxGeometry(thick, len, thick);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
      const m = new THREE.Matrix4().compose(
        new THREE.Vector3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2),
        q, new THREE.Vector3(1, 1, 1),
      );
      geo.applyMatrix4(m);
      return geo;
    };
    const levels = 5;
    const seg = height / levels;
    const hwAt = (yy) => lerp(1.3, 0.34, yy / height);
    for (let k = 0; k < levels; k++) {
      const y0 = k * seg;
      const y1 = (k + 1) * seg;
      const w0 = hwAt(y0);
      const w1 = hwAt(y1);
      const arr = k % 2 === 0 ? redGeoms : whiteGeoms;
      const corners0 = [[-w0, -w0], [w0, -w0], [w0, w0], [-w0, w0]];
      const corners1 = [[-w1, -w1], [w1, -w1], [w1, w1], [-w1, w1]];
      for (let c = 0; c < 4; c++) {
        arr.push(beam([corners0[c][0], y0, corners0[c][1]], [corners1[c][0], y1, corners1[c][1]], 0.12));
      }
      for (let c = 0; c < 4; c++) {
        const n = (c + 1) % 4;
        arr.push(beam([corners1[c][0], y1, corners1[c][1]], [corners1[n][0], y1, corners1[n][1]], 0.07));
        arr.push(beam([corners0[c][0], y0, corners0[c][1]], [corners1[n][0], y1, corners1[n][1]], 0.055));
        arr.push(beam([corners0[n][0], y0, corners0[n][1]], [corners1[c][0], y1, corners1[c][1]], 0.055));
      }
      // Horizontal platform ring at the top of each level.
      const rr = [[-w1, -w1], [w1, -w1], [w1, w1], [-w1, w1]];
      for (let c = 0; c < 4; c++) {
        const n = (c + 1) % 4;
        arr.push(beam([rr[c][0], y1, rr[c][1]], [rr[n][0], y1, rr[n][1]], 0.085));
      }
    }
    // Top mast.
    redGeoms.push(beam([0, height, 0], [0, height + 2.2, 0], 0.13));
    whiteGeoms.push(beam([0, height + 2.2, 0], [0, height + 4.2, 0], 0.09));
    const red = new THREE.Mesh(mergeGeoms(redGeoms), this.mats.redPaint);
    const white = new THREE.Mesh(mergeGeoms(whiteGeoms), this.mats.whitePaint);
    red.castShadow = white.castShadow = true;
    g.add(red, white);
    // Small antenna dishes / boxes at the top.
    for (const [dx, dy, dz] of [[0.45, height - 3.2, 0.1], [-0.42, height - 5.4, -0.2], [0.08, height - 1.8, -0.44]]) {
      const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.12, 10), this.mats.metalPale);
      dish.position.set(dx, dy, dz);
      dish.rotation.x = 0.6;
      dish.rotation.z = dx > 0 ? -0.5 : 0.5;
      dish.castShadow = true;
      g.add(dish);
    }
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), this.mats.beaconRed);
    beacon.position.y = height + 4.32;
    g.add(beacon);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: canvasTexture(glowCanvas(64), { anisotropy: this.aniso }),
      color: 0xff5a43, transparent: true, opacity: 0.85, depthWrite: false,
      blending: THREE.AdditiveBlending, toneMapped: false,
    }));
    glow.position.y = height + 4.32;
    glow.scale.set(3.4, 3.4, 1);
    g.add(glow);
    this.radioBeacon = { mesh: beacon, glow, base };
    // Warm warning light at the base of the mast (one of only a few dynamic lights).
    const light = new THREE.PointLight(0xff5e43, 9, 22, 2);
    light.position.set(0, height + 3.6, 0);
    g.add(light);
    this.radioLight = light;
    this.addCircleCollider(x, z, 1.05, base, base + height, 'metal');
    this.addClearingCircle(x, z, 3.5);
    this.mapRects.push({ x, z, w: 2.6, d: 2.6, ry: 0, color: '#a64b3b' });
    this.addLootSpot(x + 3.1, z + 1.4, this.heightAt(x + 3.1, z + 1.4) + 0.02, { kind: 'yard', zone: 'ridge' });
    return g;
  }

  _buildLighthouse(x, z) {
    const base = this.heightAt(x, z);
    const g = new THREE.Group();
    g.position.set(x, base, z);
    this.root.add(g);
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(2.45, 2.65, 0.85, 16), this.mats.stone);
    plinth.position.y = 0.42;
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    g.add(plinth);
    const H = 14.4;
    const segs = 6;
    const r0 = 2.0;
    const r1 = 1.28;
    for (let i = 0; i < segs; i++) {
      const ya = i * (H / segs);
      const yb = (i + 1) * (H / segs);
      const ra = lerp(r0, r1, i / segs);
      const rb = lerp(r0, r1, (i + 1) / segs);
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rb, ra, H / segs, 20), i % 2 === 0 ? this.mats.whitePaint : this.mats.redPaint);
      mesh.position.y = (ya + yb) / 2;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      g.add(mesh);
    }
    const galleryMat = this.mats.trimDark;
    const gallery = new THREE.Mesh(new THREE.CylinderGeometry(1.78, 1.45, 0.3, 18), galleryMat);
    gallery.position.y = H + 0.15;
    gallery.castShadow = true;
    g.add(gallery);
    // Gallery railing.
    const railTop = new THREE.Mesh(new THREE.TorusGeometry(1.68, 0.045, 5, 24), galleryMat);
    railTop.rotation.x = Math.PI / 2;
    railTop.position.y = H + 0.9;
    g.add(railTop);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU;
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.66, 0.055), galleryMat);
      post.position.set(Math.cos(a) * 1.68, H + 0.6, Math.sin(a) * 1.68);
      g.add(post);
    }
    const lanternMat = new THREE.MeshStandardMaterial({ color: 0xffecb8, emissive: 0xffc768, emissiveIntensity: 2.2, roughness: 0.25 });
    const lantern = new THREE.Mesh(new THREE.CylinderGeometry(0.98, 0.98, 1.55, 14), lanternMat);
    lantern.position.y = H + 1.06;
    g.add(lantern);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.65, 0.08), galleryMat);
      bar.position.set(Math.cos(a) * 1.04, H + 1.06, Math.sin(a) * 1.04);
      g.add(bar);
    }
    const roof = new THREE.Mesh(new THREE.ConeGeometry(1.43, 1.15, 16), this.mats.roofRed);
    roof.position.y = H + 2.4;
    roof.castShadow = true;
    g.add(roof);
    const finial = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 8), galleryMat);
    finial.position.y = H + 3.04;
    g.add(finial);
    const light = new THREE.PointLight(0xffcc7a, 26, 36, 2);
    light.position.set(0, H + 1.1, 0);
    g.add(light);
    this.addCircleCollider(x, z, 2.35, base, base + H + 2, 'concrete');
    this.addClearingCircle(x, z, 3.8);
    this.mapRects.push({ x, z, w: 4.6, d: 4.6, ry: 0, color: '#c7bfb0' });
    this.addLootSpot(x - 1.1, z + 4.0, this.heightAt(x - 1.1, z + 4.0) + 0.02, { kind: 'yard', zone: 'bay' });
  }

  _buildWaterTower(x, z) {
    const base = this.heightAt(x, z);
    const g = new THREE.Group();
    g.position.set(x, base, z);
    this.root.add(g);
    const legMat = this.mats.metalGreen;
    const legH = 8.4;
    const spreadA = 2.05;
    const spreadB = 1.42;
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + Math.PI / 4;
      const a0 = new THREE.Vector3(Math.cos(a) * spreadA, 0, Math.sin(a) * spreadA);
      const a1 = new THREE.Vector3(Math.cos(a) * spreadB, legH, Math.sin(a) * spreadB);
      const dir = a1.clone().sub(a0);
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.19, dir.length(), 0.19), legMat);
      leg.position.copy(a0).addScaledVector(dir, 0.5);
      leg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
      leg.castShadow = true;
      g.add(leg);
    }
    // Cross braces.
    for (const yy of [2.6, 5.2]) {
      const rr = lerp(spreadA, spreadB, yy / legH);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * TAU + Math.PI / 4;
        const next = a + Math.PI / 2;
        const pa = new THREE.Vector3(Math.cos(a) * rr, yy, Math.sin(a) * rr);
        const pb = new THREE.Vector3(Math.cos(next) * rr, yy, Math.sin(next) * rr);
        const len = pa.distanceTo(pb);
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.1, len, 0.1), legMat);
        bar.position.copy(pa).add(pb).multiplyScalar(0.5);
        bar.rotation.y = -a - Math.PI / 2;
        bar.rotation.z = Math.PI / 2;
        bar.castShadow = true;
        g.add(bar);
      }
    }
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(2.35, 2.35, 3.1, 18), this.mats.whTeal);
    tank.position.y = legH + 1.55;
    tank.castShadow = true;
    tank.receiveShadow = true;
    g.add(tank);
    const top = new THREE.Mesh(new THREE.ConeGeometry(2.5, 0.95, 18), this.mats.roofGray);
    top.position.y = legH + 3.1 + 0.475;
    top.castShadow = true;
    g.add(top);
    for (const yy of [legH + 0.12, legH + 1.55, legH + 2.98]) {
      const band = new THREE.Mesh(new THREE.CylinderGeometry(2.39, 2.39, 0.09, 18), this.mats.trimDark);
      band.position.y = yy;
      g.add(band);
    }
    // Vertical ladder and pipe for scale.
    for (const dx of [-0.19, 0.19]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.055, legH + 2.2, 0.055), this.mats.trimDark);
      rail.position.set(dx, (legH + 2.2) / 2, 2.38);
      g.add(rail);
    }
    for (let yy = 0.5; yy < legH + 2.1; yy += 0.55) {
      const rung = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.045, 0.045), this.mats.trimDark);
      rung.position.set(0, yy, 2.38);
      g.add(rung);
    }
    // Painted sign panel on the tank.
    const c = makeCanvas(512, 128);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#e6dcc3';
    ctx.fillRect(0, 0, 512, 128);
    ctx.fillStyle = '#263f43';
    ctx.font = '900 64px "Arial Narrow", "Bahnschrift", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('MISTPORT', 256, 48);
    ctx.font = '600 27px "Microsoft YaHei", sans-serif';
    ctx.fillText('晨 雾 港 · 供 水 站', 256, 98);
    const tex = canvasTexture(c, { anisotropy: this.aniso });
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(3.1, 0.78), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8 }));
    panel.position.set(0, legH + 1.6, 2.37);
    g.add(panel);
    this.addCircleCollider(x, z, 2.35, base, base + legH + 3.2, 'metal');
    this.addClearingCircle(x, z, 4.0);
    this.mapRects.push({ x, z, w: 4.7, d: 4.7, ry: 0, color: '#7d9694' });
  }

  /* --------------------------- vegetation --------------------------- */

  _buildVegetation() {
    const rng = this.rng;
    const pines = [];
    const broad = [];
    const palms = [];
    const all = [];
    const tooClose = (x, z, d) => {
      const d2 = d * d;
      for (const t of all) {
        const dx = t.x - x;
        const dz = t.z - z;
        if (dx * dx + dz * dz < d2) return true;
      }
      return false;
    };
    const register = (type, x, z, s, rot) => {
      const t = { type, x, z, s, rot, base: this.heightAt(x, z), colorIdx: Math.floor(rng() * 4) };
      all.push(t);
      if (type === 'pine') pines.push(t);
      else if (type === 'broad') broad.push(t);
      else palms.push(t);
      const cr = type === 'pine' ? 0.48 * s : type === 'broad' ? 0.52 * s : 0.34 * s;
      const top = type === 'pine' ? 6.2 * s : type === 'broad' ? 4.3 * s : 6.8 * s;
      this.addCircleCollider(x, z, cr, t.base - 0.3, t.base + top, 'wood');
      this.trees.push(t);
    };
    // Tall pines: dense groves around Pine Camp and Wind Ridge.
    let guard = 0;
    while (pines.length < 174 && guard++ < 60000) {
      const a = rng() * TAU;
      const rr = Math.sqrt(rng()) * 143;
      const x = Math.cos(a) * rr;
      const z = Math.sin(a) * rr;
      const h = this.heightAt(x, z);
      if (h < 1.5) continue;
      if (!this.isClear(x, z, 1.7) || distToRoads(x, z) < 2.7) continue;
      if (tooClose(x, z, 2.15)) continue;
      const dens = fbm(x * 0.034 + 5.2, z * 0.036 + 7.9, 2);
      const boost = Math.exp(-(((x + 10) ** 2 + (z - 16) ** 2) / (2 * 27 * 27)))
        + Math.exp(-(((x + 27) ** 2 + (z + 78) ** 2) / (2 * 34 * 34)));
      const p = smoothstep(0.39, 0.66, dens) * 0.68 + boost * 0.34;
      if (rng() > p + 0.035) continue;
      register('pine', x, z, 0.76 + rng() * 0.52, rng() * TAU);
    }
    // Broadleaf trees prefer the warmer lowlands.
    guard = 0;
    while (broad.length < 132 && guard++ < 60000) {
      const a = rng() * TAU;
      const rr = Math.sqrt(rng()) * 141;
      const x = Math.cos(a) * rr;
      const z = Math.sin(a) * rr;
      const h = this.heightAt(x, z);
      if (h < 1.1 || h > 13.0) continue;
      if (!this.isClear(x, z, 1.9) || distToRoads(x, z) < 2.8) continue;
      if (tooClose(x, z, 2.35)) continue;
      const dens = fbm(x * 0.029 - 4.1, z * 0.03 + 2.7, 2);
      const p = smoothstep(0.39, 0.66, dens) * 0.62 + (1 - smoothstep(4, 12, h)) * 0.2;
      if (rng() > p + 0.02) continue;
      register('broad', x, z, 0.72 + rng() * 0.5, rng() * TAU);
    }
    // Palms fringe the sandy coast.
    guard = 0;
    while (palms.length < 48 && guard++ < 30000) {
      const a = rng() * TAU;
      const rr = 111 + rng() * 41;
      const x = Math.cos(a) * rr;
      const z = Math.sin(a) * rr;
      const h = this.heightAt(x, z);
      if (h < 0.3 || h > 3.5) continue;
      if (!this.isClear(x, z, 1.4) || distToRoads(x, z) < 3.0) continue;
      if (tooClose(x, z, 2.8)) continue;
      register('palm', x, z, 0.75 + rng() * 0.5, rng() * TAU);
    }

    // ---- geometries ----
    const pineTrunk = new THREE.CylinderGeometry(0.2, 0.4, 5.3, 6, 1);
    pineTrunk.translate(0, 2.65, 0);
    const pineFoliage = mergeGeoms([
      xform(new THREE.ConeGeometry(2.2, 3.55, 7, 1), { y: 5.18 }),
      xform(new THREE.ConeGeometry(1.72, 3.05, 7, 1), { y: 6.98, ry: 0.4 }),
      xform(new THREE.ConeGeometry(1.12, 2.5, 6, 1), { y: 8.72, ry: 0.15 }),
    ]);
    const broadTrunk = new THREE.CylinderGeometry(0.28, 0.5, 4.5, 6, 1);
    broadTrunk.translate(0, 2.25, 0);
    const broadFoliage = mergeGeoms([
      xform(new THREE.IcosahedronGeometry(1, 1), { x: 0.1, y: 6.2, z: -0.15, sx: 2.65, sy: 2.2, sz: 2.55, ry: 0.3 }),
      xform(new THREE.IcosahedronGeometry(1, 1), { x: -1.72, y: 5.35, z: 0.3, sx: 1.85, sy: 1.6, sz: 1.8, ry: 0.9 }),
      xform(new THREE.IcosahedronGeometry(1, 1), { x: 1.74, y: 5.55, z: -0.32, sx: 1.83, sy: 1.62, sz: 1.78, ry: 1.6 }),
      xform(new THREE.IcosahedronGeometry(1, 1), { x: 0.2, y: 7.65, z: 0.12, sx: 1.9, sy: 1.62, sz: 1.85, ry: 2.1 }),
      xform(new THREE.IcosahedronGeometry(1, 1), { x: -0.25, y: 4.88, z: 1.42, sx: 1.6, sy: 1.32, sz: 1.5, ry: 0.5 }),
    ]);
    const palmTrunk = new THREE.CylinderGeometry(0.16, 0.35, 7.25, 6, 1);
    palmTrunk.translate(0, 3.625, 0);
    const leafGeos = [];
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * TAU + (i % 2) * 0.09;
      const drop = 0.22 + (i % 3) * 0.12;
      const len = 2.65 + (i % 3) * 0.28;
      const leaf = new THREE.SphereGeometry(1, 6, 4);
      leaf.scale(0.56, 0.105, len);
      leaf.rotateX(drop);
      leaf.rotateY(a);
      leaf.translate(Math.sin(a) * 0.75, 7.1 - (i % 3) * 0.11, Math.cos(a) * 0.75);
      leafGeos.push(leaf);
    }
    leafGeos.push(xform(new THREE.SphereGeometry(0.32, 6, 4), { y: 7.08, sy: 0.8 }));
    const palmFoliage = mergeGeoms(leafGeos);

    const makeInstanced = (geo, mat, entries, geometryPalette, trunk = false) => {
      const mesh = new THREE.InstancedMesh(geo, mat, entries.length);
      mesh.castShadow = true;
      mesh.receiveShadow = !trunk;
      mesh.frustumCulled = false;
      const dummy = new THREE.Object3D();
      const color = new THREE.Color();
      for (let i = 0; i < entries.length; i++) {
        const t = entries[i];
        dummy.position.set(t.x, t.base, t.z);
        dummy.rotation.set(0, t.rot, 0);
        const sxz = t.s * (0.94 + ((i * 37) % 9) * 0.015);
        const sy = t.s * (0.92 + ((i * 53) % 11) * 0.022);
        dummy.scale.set(sxz, sy, sxz);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        const hex = geometryPalette[(t.colorIdx + (trunk ? 0 : 1)) % geometryPalette.length];
        color.setHex(hex);
        color.offsetHSL((((i * 17) % 13) - 6) * 0.002, 0.025 * Math.sin(i * 1.7), (((i * 13) % 9) - 4) * 0.012);
        mesh.setColorAt(i, color);
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      this.root.add(mesh);
      return mesh;
    };
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.96, metalness: 0.0 });
    const foliageMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.93, metalness: 0.0, flatShading: true });
    const trunkPalette = [0x604b38, 0x6c5440, 0x564433, 0x705942];
    const pinePalette = [0x35583e, 0x42674a, 0x4b7250, 0x3c6045];
    const broadPalette = [0x4e733e, 0x5d8246, 0x466a39, 0x66864a];
    const palmPalette = [0x5e8547, 0x6e904d, 0x537841, 0x779853];
    makeInstanced(pineTrunk, trunkMat, pines, trunkPalette, true);
    makeInstanced(pineFoliage, foliageMat, pines, pinePalette);
    makeInstanced(broadTrunk, trunkMat, broad, trunkPalette, true);
    makeInstanced(broadFoliage, foliageMat, broad, broadPalette);
    makeInstanced(palmTrunk, trunkMat, palms, trunkPalette, true);
    makeInstanced(palmFoliage, foliageMat, palms, palmPalette);
    this.treeCounts = { pines: pines.length, broad: broad.length, palms: palms.length };
  }

  _buildGrassAndRocks() {
    const rng = mulberry32(885123);
    // ---- Crossed alpha-tested grass tufts ----
    const gw = 0.66;
    const gh = 0.62;
    const gp = [];
    const guv = [];
    const gn = [];
    const addQuad = (ax, az, bx, bz, nx, nz) => {
      const p = [
        [ax, 0, az, 0, 0], [bx, 0, bz, 1, 0], [ax, gh, az, 0, 1],
        [bx, 0, bz, 1, 0], [bx, gh, bz, 1, 1], [ax, gh, az, 0, 1],
      ];
      for (const v of p) {
        gp.push(v[0], v[1], v[2]);
        guv.push(v[3], v[4]);
        gn.push(nx, 0.3, nz);
      }
    };
    addQuad(-gw / 2, 0, gw / 2, 0, 0, 1);
    addQuad(0, -gw / 2, 0, gw / 2, 1, 0);
    const grassGeo = new THREE.BufferGeometry();
    grassGeo.setAttribute('position', new THREE.Float32BufferAttribute(gp, 3));
    grassGeo.setAttribute('uv', new THREE.Float32BufferAttribute(guv, 2));
    grassGeo.setAttribute('normal', new THREE.Float32BufferAttribute(gn, 3));
    const grassTex = canvasTexture(grassCanvas(), { anisotropy: this.aniso });
    const grassMat = new THREE.MeshLambertMaterial({
      map: grassTex, alphaTest: 0.36, side: THREE.DoubleSide, transparent: false,
    });
    const COUNT = 6400;
    const grass = new THREE.InstancedMesh(grassGeo, grassMat, COUNT);
    grass.receiveShadow = false;
    grass.castShadow = false;
    grass.frustumCulled = false;
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    let placed = 0;
    let guard = 0;
    while (placed < COUNT && guard++ < 60000) {
      const a = rng() * TAU;
      const rr = Math.sqrt(rng()) * 147;
      const x = Math.cos(a) * rr;
      const z = Math.sin(a) * rr;
      const h = this.heightAt(x, z);
      if (h < 0.7 || h > 22) continue;
      if (!this.isClear(x, z, 0.1) || distToRoads(x, z) < 0.8) continue;
      if (fbm(x * 0.06 + 3, z * 0.06 + 8, 2) < 0.34) continue;
      const s = 0.8 + rng() * 0.8;
      const sy = (0.72 + rng() * 0.8) * (h > 10 ? 0.78 : 1);
      dummy.position.set(x, h + 0.015, z);
      dummy.rotation.set(0, rng() * TAU, 0);
      dummy.scale.set(s, sy, s);
      dummy.updateMatrix();
      grass.setMatrixAt(placed, dummy.matrix);
      const moisture = fbm(x * 0.024 + 5.2, z * 0.024 + 9.8, 2);
      if (rng() < 0.14) col.setHex(0xd6bd79);
      else if (moisture > 0.58) col.setHex(0xa6c476);
      else col.setHex(rng() < 0.5 ? 0xb4c87c : 0x93b66d);
      col.multiplyScalar(0.83 + rng() * 0.32);
      grass.setColorAt(placed, col);
      placed++;
    }
    grass.count = placed;
    grass.instanceMatrix.needsUpdate = true;
    if (grass.instanceColor) grass.instanceColor.needsUpdate = true;
    this.root.add(grass);
    this.grass = grass;

    // ---- Low shrubs ----
    const shrubGeo = new THREE.IcosahedronGeometry(0.62, 1);
    const shrubMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true });
    const SHRUBS = 135;
    const shrubs = new THREE.InstancedMesh(shrubGeo, shrubMat, SHRUBS);
    shrubs.castShadow = true;
    shrubs.receiveShadow = true;
    shrubs.frustumCulled = false;
    const shrubCols = [0x446a3e, 0x557746, 0x3e6040, 0x687f48];
    placed = 0;
    guard = 0;
    while (placed < SHRUBS && guard++ < 10000) {
      const a = rng() * TAU;
      const rr = Math.sqrt(rng()) * 140;
      const x = Math.cos(a) * rr;
      const z = Math.sin(a) * rr;
      const h = this.heightAt(x, z);
      if (h < 1.1) continue;
      if (!this.isClear(x, z, 0.7) || distToRoads(x, z) < 1.9) continue;
      const s = 0.7 + rng() * 0.95;
      dummy.position.set(x, h + 0.24 * s, z);
      dummy.rotation.set(0, rng() * TAU, 0);
      dummy.scale.set(s * (0.85 + rng() * 0.3), s * (0.58 + rng() * 0.28), s * (0.85 + rng() * 0.3));
      dummy.updateMatrix();
      shrubs.setMatrixAt(placed, dummy.matrix);
      col.setHex(shrubCols[placed % shrubCols.length]);
      col.offsetHSL(0, 0, (rng() - 0.5) * 0.07);
      shrubs.setColorAt(placed, col);
      placed++;
    }
    shrubs.count = placed;
    shrubs.instanceMatrix.needsUpdate = true;
    if (shrubs.instanceColor) shrubs.instanceColor.needsUpdate = true;
    this.root.add(shrubs);

    // ---- Weathered boulders ----
    const rockGeo = new THREE.DodecahedronGeometry(1, 0);
    const rockMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0.02, flatShading: true });
    const ROCKS = 86;
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, ROCKS);
    rocks.castShadow = true;
    rocks.receiveShadow = true;
    rocks.frustumCulled = false;
    const rockCols = [0x8d8a7e, 0x9d988a, 0x7d8079, 0xa59e8c, 0x939080];
    placed = 0;
    guard = 0;
    while (placed < ROCKS && guard++ < 12000) {
      let x, z;
      if (placed < 32) {
        const a = rng() * TAU;
        const rr = 11 + rng() * 35;
        x = -26 + Math.cos(a) * rr;
        z = -78 + Math.sin(a) * rr;
      } else {
        const a = rng() * TAU;
        const rr = Math.sqrt(rng()) * 143;
        x = Math.cos(a) * rr;
        z = Math.sin(a) * rr;
      }
      const h = this.heightAt(x, z);
      if (h < 0.7) continue;
      if (!this.isClear(x, z, 1.3) || distToRoads(x, z) < 2.1) continue;
      const big = placed < 32 && rng() < 0.52;
      const s = big ? 1.2 + rng() * 1.15 : 0.42 + rng() * 0.78;
      const sy = s * (0.62 + rng() * 0.22);
      const sx = s * (0.82 + rng() * 0.38);
      const sz = s * (0.8 + rng() * 0.36);
      dummy.position.set(x, h + sy * 0.42, z);
      dummy.rotation.set((rng() - 0.5) * 0.45, rng() * TAU, (rng() - 0.5) * 0.45);
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      rocks.setMatrixAt(placed, dummy.matrix);
      col.setHex(rockCols[placed % rockCols.length]);
      col.offsetHSL(0, 0, (rng() - 0.5) * 0.08);
      rocks.setColorAt(placed, col);
      this.addCircleCollider(x, z, s * 0.66, h - 0.4, h + sy * 1.35, 'rock');
      placed++;
    }
    rocks.count = placed;
    rocks.instanceMatrix.needsUpdate = true;
    if (rocks.instanceColor) rocks.instanceColor.needsUpdate = true;
    this.root.add(rocks);
  }

  _buildClouds() {
    const rng = mulberry32(77341);
    const group = new THREE.Group();
    const textures = [1, 2, 3].map((i) => canvasTexture(cloudCanvas(i), { anisotropy: 1 }));
    for (let i = 0; i < 17; i++) {
      const a = (i / 17) * TAU + (rng() - 0.5) * 0.22;
      const rr = 250 + rng() * 260;
      const mat = new THREE.SpriteMaterial({
        map: textures[i % 3], transparent: true, opacity: 0.42 + rng() * 0.3,
        depthWrite: false, fog: false, color: 0xfff1dc, toneMapped: false,
      });
      const sp = new THREE.Sprite(mat);
      sp.position.set(Math.cos(a) * rr, 88 + rng() * 92, Math.sin(a) * rr);
      const w = 120 + rng() * 160;
      sp.scale.set(w, w * (0.3 + rng() * 0.16), 1);
      sp.renderOrder = -5;
      group.add(sp);
    }
    this.scene.add(group);
    this.cloudGroup = group;
  }

  /* --------------------------- navigation helpers --------------------------- */

  _collectSpawnPoints() {
    const zones = {
      town: [[2, -5.5], [9.2, -7.4], [-1.5, -11.2], [11.9, -22.2], [25.4, -16.6], [26.3, -34.2], [10.2, -34.3], [34.0, -32.0]],
      farm: [[44.5, 40.5], [65.2, 46.8], [67.2, 47.0], [49.5, 38.0], [63.1, 51.0]],
      ridge: [[-27.0, -65.0], [-11.5, -74.5], [-43.5, -77.0], [-25.2, -88.3], [-17.0, -64.5]],
      bay: [[82.0, -35.2], [81.6, -45.0], [95.3, -34.8], [95.0, -47.8], [84.0, -23.0]],
      port: [[-104.0, 74.8], [-98.2, 70.9], [-107.0, 54.8], [-123.0, 56.4], [-92.4, 83.2], [-99.7, 84.2]],
      camp: [[-4.0, 27.0], [-20.4, 25.0], [2.5, 26.5], [-9.5, 10.0]],
    };
    const lists = {};
    for (const [name, arr] of Object.entries(zones)) {
      lists[name] = [];
      for (const [tx, tz] of arr) {
        const p = this._findFreeGround(tx, tz, 0.58);
        if (p) lists[name].push(p);
      }
    }
    this.botSpawnZones = lists;
    this.botSpawnPoints = Object.values(lists).flat();
  }

  _findFreeGround(x, z, r = 0.5) {
    const isFree = (px, pz) => {
      const gy = this.heightAt(px, pz);
      if (gy < 0.9) return false;
      if (this._blockedAt(px, pz, gy + 0.03, r, 1.8)) return false;
      for (const c of this.circles) {
        if (gy + 1.8 > c.minY && gy < c.maxY && Math.hypot(px - c.x, pz - c.z) < c.r + r + 0.1) return false;
      }
      return true;
    };
    if (isFree(x, z)) return { x, z };
    for (let ring = 1; ring <= 8; ring++) {
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * TAU + ring * 0.31;
        const px = x + Math.cos(a) * ring * 0.9;
        const pz = z + Math.sin(a) * ring * 0.9;
        if (isFree(px, pz)) return { x: px, z: pz };
      }
    }
    return null;
  }

  /* --------------------------- physics queries --------------------------- */

  groundHeight(x, z, feetY, step = 0.48) {
    let g = this.heightAt(x, z);
    for (let i = 0; i < this.platforms.length; i++) {
      const p = this.platforms[i];
      if (x >= p.minX && x <= p.maxX && z >= p.minZ && z <= p.maxZ) {
        if (p.y > g && p.y <= feetY + step + 0.02) g = p.y;
      }
    }
    for (let i = 0; i < this.colliders.length; i++) {
      const c = this.colliders[i];
      if (c.maxY > g && c.maxY <= feetY + step + 0.02 && x > c.minX + 0.02 && x < c.maxX - 0.02 && z > c.minZ + 0.02 && z < c.maxZ - 0.02) {
        g = c.maxY;
      }
    }
    return g;
  }

  _blockedAt(x, z, feetY, radius, height) {
    for (let i = 0; i < this.colliders.length; i++) {
      const c = this.colliders[i];
      if (feetY + height <= c.minY + 0.035 || feetY >= c.maxY - 0.035) continue;
      if (x > c.minX - radius && x < c.maxX + radius && z > c.minZ - radius && z < c.maxZ + radius) return true;
    }
    return false;
  }

  resolveMovement(pos, dx, dz, radius, height) {
    const total = Math.hypot(dx, dz);
    if (total < 1e-6) return 0;
    const steps = Math.max(1, Math.ceil(total / 0.16));
    const sx = dx / steps;
    const sz = dz / steps;
    const startX = pos.x;
    const startZ = pos.z;
    for (let s = 0; s < steps; s++) {
      const nx = pos.x + sx;
      if (!this._blockedAt(nx, pos.z, pos.y, radius, height)) pos.x = nx;
      const nz = pos.z + sz;
      if (!this._blockedAt(pos.x, nz, pos.y, radius, height)) pos.z = nz;
      // Round obstacles: push the capsule out along the radial normal.
      for (let i = 0; i < this.circles.length; i++) {
        const c = this.circles[i];
        if (pos.y + height <= c.minY || pos.y >= c.maxY) continue;
        const ox = pos.x - c.x;
        const oz = pos.z - c.z;
        const d = Math.hypot(ox, oz);
        const minD = c.r + radius;
        if (d < minD) {
          if (d < 1e-5) { pos.x += minD; }
          else {
            const push = minD - d;
            pos.x += (ox / d) * push;
            pos.z += (oz / d) * push;
          }
        }
      }
    }
    return Math.hypot(pos.x - startX, pos.z - startZ);
  }

  raycastWorld(origin, dir, maxDist = 240) {
    let best = maxDist;
    let kind = null;
    // Axis-aligned boxes (walls, crates, containers, lintels).
    for (let i = 0; i < this.colliders.length; i++) {
      const c = this.colliders[i];
      let tmin = 0;
      let tmax = best;
      let ok = true;
      for (let axis = 0; axis < 3; axis++) {
        const o = axis === 0 ? origin.x : axis === 1 ? origin.y : origin.z;
        const d = axis === 0 ? dir.x : axis === 1 ? dir.y : dir.z;
        const mn = axis === 0 ? c.minX : axis === 1 ? c.minY : c.minZ;
        const mx = axis === 0 ? c.maxX : axis === 1 ? c.maxY : c.maxZ;
        if (Math.abs(d) < 1e-8) {
          if (o < mn || o > mx) { ok = false; break; }
        } else {
          let t1 = (mn - o) / d;
          let t2 = (mx - o) / d;
          if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; }
          if (t1 > tmin) tmin = t1;
          if (t2 < tmax) tmax = t2;
          if (tmin > tmax) { ok = false; break; }
        }
      }
      if (ok && tmin > 0.04 && tmin < best) {
        best = tmin;
        kind = c.kind;
      }
    }
    // Vertical cylinders (tree trunks, rocks, towers).
    const ox = origin.x;
    const oz = origin.z;
    const dx = dir.x;
    const dz = dir.z;
    const a = dx * dx + dz * dz;
    if (a > 1e-8) {
      for (let i = 0; i < this.circles.length; i++) {
        const c = this.circles[i];
        // Cheap reject using closest approach along the ray.
        const ocx = ox - c.x;
        const ocz = oz - c.z;
        const proj = -(ocx * dx + ocz * dz) / a;
        if (proj < 0 || proj > best + c.r) continue;
        const cc = ocx * ocx + ocz * ocz - c.r * c.r;
        const disc = (ocx * dx + ocz * dz) ** 2 - a * cc;
        if (disc < 0) continue;
        const t = (-(ocx * dx + ocz * dz) - Math.sqrt(disc)) / a;
        if (t < 0.04 || t >= best) continue;
        const yy = origin.y + dir.y * t;
        if (yy >= c.minY && yy <= c.maxY) {
          best = t;
          kind = c.kind;
        }
      }
    }
    // Terrain: coarse ray march, then a few bisection steps.
    let prevT = 0.2;
    let t = 0.5;
    let hitTerrain = false;
    while (t < best) {
      const px = origin.x + dir.x * t;
      const py = origin.y + dir.y * t;
      const pz = origin.z + dir.z * t;
      if (py < this.heightAt(px, pz)) {
        let lo = prevT;
        let hi = t;
        for (let k = 0; k < 6; k++) {
          const mid = (lo + hi) / 2;
          const my = origin.y + dir.y * mid;
          const mxp = origin.x + dir.x * mid;
          const mzp = origin.z + dir.z * mid;
          if (my < this.heightAt(mxp, mzp)) hi = mid; else lo = mid;
        }
        best = (lo + hi) / 2;
        kind = 'ground';
        hitTerrain = true;
        break;
      }
      prevT = t;
      t += 0.62 + t * 0.0025;
    }
    // Ocean / water surface.
    if (!hitTerrain && dir.y < -1e-4) {
      const tw = -origin.y / dir.y;
      if (tw > 0.05 && tw < best) {
        best = tw;
        kind = 'water';
      }
    }
    if (kind === null) return { hit: false, dist: maxDist, kind: null, point: null, normal: null };
    const point = new THREE.Vector3().copy(origin).addScaledVector(dir, best);
    let normal = null;
    if (kind === 'ground') {
      const eps = 0.35;
      const nx = this.heightAt(point.x - eps, point.z) - this.heightAt(point.x + eps, point.z);
      const nz = this.heightAt(point.x, point.z - eps) - this.heightAt(point.x, point.z + eps);
      normal = new THREE.Vector3(nx, eps * 2, nz).normalize();
    } else if (kind === 'water') {
      normal = new THREE.Vector3(0, 1, 0);
    } else {
      normal = new THREE.Vector3(-dir.x, 0.25, -dir.z).normalize();
    }
    return { hit: true, dist: best, kind, point, normal };
  }

  isLineBlocked(from, to) {
    const delta = to.clone().sub(from);
    const dist = delta.length();
    if (dist < 0.01) return false;
    const dir = delta.multiplyScalar(1 / dist);
    const hit = this.raycastWorld(from, dir, dist);
    return hit.hit && hit.dist < dist - 0.45;
  }

  nearestZoneName(x, z) {
    let best = null;
    let bd = Infinity;
    for (const zone of ZONE_INFO) {
      const d = Math.hypot(x - zone.x, z - zone.z);
      if (d < bd) { bd = d; best = zone; }
    }
    return best;
  }

  /* --------------------------- per-frame animation --------------------------- */

  update(dt, time, camera, shadowFocus) {
    this.time = time;
    if (this.oceanNormal) {
      this.oceanNormal.offset.x = (time * 0.0042) % 1;
      this.oceanNormal.offset.y = (time * 0.0026) % 1;
    }
    if (this.cloudGroup) this.cloudGroup.rotation.y += dt * 0.0014;
    if (this.windRotor) this.windRotor.rotation.z -= dt * 0.62;
    this.zoneUniforms.uTime.value = time;
    if (this.radioBeacon) {
      const pulse = 0.5 + 0.5 * Math.sin(time * 3.1);
      this.radioBeacon.glow.material.opacity = 0.26 + pulse * 0.62;
      const sc = 2.5 + pulse * 2.0;
      this.radioBeacon.glow.scale.set(sc, sc, 1);
      if (this.radioLight) this.radioLight.intensity = 3 + pulse * 9;
    }
    this.sky.position.copy(camera.position);
    const f = shadowFocus || this.shadowFocus;
    this.sun.position.copy(f).addScaledVector(this.sunDir, 112);
    this.sun.target.position.copy(f);
    this.sun.target.updateMatrixWorld();
  }
}
