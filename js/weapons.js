import * as THREE from './vendor/three.module.js';
import { clamp, lerp, damp, makeCanvas, canvasTexture, TAU } from './utils.js';

export const WEAPON_ORDER = ['ar', 'sniper'];

export const WEAPONS = {
  ar: {
    id: 'ar', slot: 1, name: 'R-7 突击步枪', en: 'R-7 CARBINE', cls: '突击步枪', ammoLabel: '5.56 MM',
    magSize: 30, initialReserve: 120, maxReserve: 180,
    damage: 32, headMult: 1.9, limbMult: 0.76, rpm: 620, auto: true,
    reloadTime: 2.05, reloadEmptyTime: 2.5,
    hipSpread: 1.05, adsSpread: 0.15, moveSpread: 0.85, airSpread: 1.8,
    adsFov: 47, hipFov: 74, recoilPitch: 0.0047, recoilYaw: 0.0042, kickAmount: 0.5,
    falloffStart: 48, falloffEnd: 115, falloffMin: 0.68, scope: false, sound: 'rifle',
    hipPos: { x: 0.214, y: -0.208, z: -0.41 },
    adsPos: { x: 0.0, y: -0.11524, z: -0.23206 },
    hipRot: { x: 0.012, y: -0.052, z: 0.0 },
    adsRot: { x: 0.0, y: 0.0, z: 0.0 },
    recoilAds: 0.72, sightLabel: '全息红点',
  },
  sniper: {
    id: 'sniper', slot: 2, name: 'K-98 射手步枪', en: 'K-98 MARKSMAN', cls: '栓动狙击', ammoLabel: '7.62 MM',
    magSize: 5, initialReserve: 25, maxReserve: 45,
    damage: 82, headMult: 2.1, limbMult: 0.72, rpm: 48, auto: false,
    reloadTime: 2.55, reloadEmptyTime: 2.95,
    hipSpread: 2.6, adsSpread: 0.018, moveSpread: 1.4, airSpread: 2.4,
    adsFov: 19, hipFov: 74, recoilPitch: 0.051, recoilYaw: 0.014, kickAmount: 0.95,
    falloffStart: 150, falloffEnd: 230, falloffMin: 0.9, scope: true, sound: 'sniper',
    hipPos: { x: 0.228, y: -0.22, z: -0.45 },
    adsPos: { x: 0.0, y: -0.126, z: -0.235 },
    hipRot: { x: 0.015, y: -0.05, z: 0.0 },
    adsRot: { x: 0.0, y: 0.0, z: 0.0 },
    recoilAds: 0.82, sightLabel: '4× 光学瞄具',
  },
};

function flashTexture() {
  const c = makeCanvas(256, 256);
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 256, 256);
  ctx.translate(128, 128);
  const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 122);
  glow.addColorStop(0, 'rgba(255,248,214,1)');
  glow.addColorStop(0.12, 'rgba(255,214,126,.96)');
  glow.addColorStop(0.35, 'rgba(255,134,51,.55)');
  glow.addColorStop(0.68, 'rgba(255,95,30,.12)');
  glow.addColorStop(1, 'rgba(255,95,30,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(-128, -128, 256, 256);
  // Irregular muzzle star spikes.
  for (let i = 0; i < 11; i++) {
    const a = (i / 11) * TAU + (i % 3) * 0.13;
    const len = 58 + (i % 4) * 19;
    ctx.save();
    ctx.rotate(a);
    const g = ctx.createLinearGradient(0, 0, 0, -len);
    g.addColorStop(0, 'rgba(255,245,206,.96)');
    g.addColorStop(0.5, 'rgba(255,173,76,.72)');
    g.addColorStop(1, 'rgba(255,110,38,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-6, 0);
    ctx.lineTo(0, -len);
    ctx.lineTo(6, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  return canvasTexture(c, { anisotropy: 1 });
}

function makeMats() {
  const S = (color, roughness, metalness, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
  return {
    metal: S(0x2b3339, 0.4, 0.72),
    metalLight: S(0x4b555b, 0.36, 0.7),
    dark: S(0x101418, 0.52, 0.45),
    rubber: S(0x151819, 0.94, 0.02),
    polymer: S(0x23292a, 0.82, 0.06),
    tan: S(0x8a7858, 0.72, 0.12),
    tanLight: S(0xa18d6a, 0.72, 0.1),
    accent: S(0xe38235, 0.48, 0.28, { emissive: 0x7a2d08, emissiveIntensity: 0.38 }),
    wood: S(0x6d4a2f, 0.55, 0.08),
    woodLight: S(0x8e6744, 0.56, 0.06),
    cloth: S(0x4d5e49, 0.98, 0.0),
    clothDark: S(0x343f35, 0.98, 0.0),
    glove: S(0x222723, 0.9, 0.03),
    glovePad: S(0x4c5148, 0.8, 0.05),
    lens: new THREE.MeshBasicMaterial({ color: 0x6ad5e6, transparent: true, opacity: 0.11, side: THREE.DoubleSide, depthWrite: false }),
    reticle: new THREE.MeshBasicMaterial({ color: 0xff6a2f, toneMapped: false }),
    scopeGlass: new THREE.MeshStandardMaterial({ color: 0x1c3e56, roughness: 0.08, metalness: 0.82, emissive: 0x0c2030, emissiveIntensity: 0.8 }),
    brass: S(0xa58449, 0.38, 0.72),
    bolt: S(0x535c5f, 0.34, 0.82),
  };
}

function box(parent, w, h, d, mat, x, y, z, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  parent.add(m);
  return m;
}

function cyl(parent, rTop, rBot, len, mat, x, y, z, rx = 0, ry = 0, rz = 0, seg = 14) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, len, seg), mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  parent.add(m);
  return m;
}

function limb(parent, a, b, r, mat) {
  const va = new THREE.Vector3(...a);
  const vb = new THREE.Vector3(...b);
  const dir = vb.clone().sub(va);
  const len = dir.length();
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, Math.max(0.01, len - r * 1.4), 4, 10), mat);
  m.position.copy(va).addScaledVector(dir, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  parent.add(m);
  return m;
}

export class WeaponView {
  constructor(renderer) {
    this.renderer = renderer;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.01, 12);
    this.scene.add(this.camera);
    this.scene.add(new THREE.AmbientLight(0xe9eff4, 0.72));
    const hemi = new THREE.HemisphereLight(0xd9e8ff, 0x5a533d, 1.25);
    this.scene.add(hemi);
    const key = new THREE.DirectionalLight(0xffe0b5, 2.8);
    key.position.set(-1.8, 2.4, 1.2);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x9bcaf4, 1.35);
    rim.position.set(2.0, 0.3, -0.5);
    this.scene.add(rim);
    this.mats = makeMats();
    this.flashTex = flashTexture();
    this.root = new THREE.Group();
    this.scene.add(this.root);
    this.groups = {};
    this.flashes = {};
    this.makers = { ar: () => this._buildAR(), sniper: () => this._buildSniper() };
    this.groups.ar = this._buildAR();
    this.groups.sniper = this._buildSniper();
    this.root.add(this.groups.ar, this.groups.sniper);
    this.current = 'ar';
    this.groups.sniper.visible = false;
    this.ads = 0;
    this.sprint = 0;
    this.bobBlend = 0;
    this.lower = 0;
    this.drawTime = 1;
    this.kickValue = 0;
    this.kickSide = 0;
    this.swayX = 0;
    this.swayY = 0;
    this.lookVelX = 0;
    this.lookVelY = 0;
    this.flashTime = 0;
    this.boltTime = 0;
    this.visible = true;
  }

  setAspect(aspect) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  setWeapon(id, animate = true) {
    if (!this.groups[id]) return;
    this.current = id;
    this.groups.ar.visible = id === 'ar';
    this.groups.sniper.visible = id === 'sniper';
    this.drawTime = animate ? 0 : 1;
    this.ads = animate ? Math.min(this.ads, 0.25) : 0;
    this.releaseMagnitude();
  }

  releaseMagnitude() {
    for (const g of Object.values(this.groups)) {
      const mag = g.userData.mag;
      if (mag) { mag.position.set(0, 0, 0); mag.rotation.x = 0; }
    }
  }

  addLook(dx, dy) {
    this.lookVelX += dx;
    this.lookVelY += dy;
  }

  kick(amount, side = 0) {
    this.kickValue = Math.min(1.6, this.kickValue + amount);
    this.kickSide = side;
  }

  flash() {
    this.flashTime = 0.055;
  }

  bolt() {
    this.boltTime = 0.64;
  }

  update(dt, opts = {}) {
    const cfg = WEAPONS[this.current];
    const g = this.groups[this.current];
    this.ads = damp(this.ads, opts.aiming ? 1 : 0, cfg.scope ? 17 : 15, dt);
    this.sprint = damp(this.sprint, opts.sprinting ? 1 : 0, 10, dt);
    this.bobBlend = damp(this.bobBlend, opts.moving && opts.grounded ? 1 : 0, 8, dt);
    this.lower = damp(this.lower, opts.lowering || 0, 11, dt);
    this.drawTime = Math.min(1, this.drawTime + dt);
    const drawT = 1 - Math.pow(1 - clamp(this.drawTime / 0.34, 0, 1), 3);
    const drawAmt = 1 - drawT;
    this.kickValue = damp(this.kickValue, 0, 15, dt);
    this.lookVelX = damp(this.lookVelX, 0, 10, dt);
    this.lookVelY = damp(this.lookVelY, 0, 10, dt);
    this.swayX = damp(this.swayX, clamp(-this.lookVelX * 0.000055, -0.022, 0.022), 12, dt);
    this.swayY = damp(this.swayY, clamp(-this.lookVelY * 0.00005, -0.016, 0.016), 12, dt);
    const a = this.ads;
    const pos = {
      x: lerp(cfg.hipPos.x, cfg.adsPos.x, a),
      y: lerp(cfg.hipPos.y, cfg.adsPos.y, a),
      z: lerp(cfg.hipPos.z, cfg.adsPos.z, a),
    };
    let rx = lerp(cfg.hipRot.x, cfg.adsRot.x, a);
    let ry = lerp(cfg.hipRot.y, cfg.adsRot.y, a);
    let rz = lerp(cfg.hipRot.z, cfg.adsRot.z, a);
    // Look inertia.
    pos.x += this.swayX * (1 - a * 0.55);
    pos.y += this.swayY * (1 - a * 0.55);
    ry += this.swayX * 2.1;
    rx += this.swayY * 1.8;
    // Weapon bob while moving.
    const bob = this.bobBlend * (1 - a * 0.8) * (1 - this.sprint * 0.45);
    const phase = opts.bobPhase || 0;
    pos.x += Math.sin(phase) * 0.0078 * bob;
    pos.y += Math.abs(Math.cos(phase)) * 0.0065 * bob - 0.004 * bob;
    rz += Math.sin(phase) * 0.012 * bob;
    rx += Math.abs(Math.cos(phase)) * 0.012 * bob;
    // Idle breathing.
    const tm = opts.time || 0;
    const idle = (1 - a * 0.6) * (1 - opts.moving ? 1 : 0.55);
    pos.y += Math.sin(tm * 1.7) * 0.0026 * idle;
    rx += Math.sin(tm * 1.3) * 0.004 * idle;
    // Sprint pose: gun dips diagonally across the chest.
    const s = this.sprint * (1 - a);
    pos.x -= 0.055 * s;
    pos.y -= 0.052 * s;
    pos.z += 0.012 * s;
    ry += 0.32 * s;
    rz += 0.2 * s;
    rx -= 0.11 * s;
    pos.x += Math.sin(phase) * 0.012 * s;
    pos.y += Math.abs(Math.cos(phase)) * 0.009 * s;
    // Crouch stabilizes the weapon slightly.
    if (opts.crouching) pos.y -= 0.007 * (1 - a * 0.6);
    // Reload choreography.
    let reloadOut = 0;
    if (opts.reloading) {
      const p = clamp(opts.reloadProgress || 0, 0, 1);
      reloadOut = Math.sin(Math.PI * p);
      const ease = clamp(p / 0.16, 0, 1) * clamp((1 - p) / 0.18, 0, 1);
      const tilt = Math.sin(clamp(p, 0, 1) * Math.PI);
      pos.y -= 0.155 * tilt * (cfg.scope ? 0.86 : 1);
      pos.x -= 0.028 * tilt;
      pos.z += 0.035 * tilt;
      rz += 0.42 * tilt * (cfg.scope ? 0.78 : 1);
      rx -= 0.25 * tilt;
      ry += 0.13 * tilt;
      const mag = g.userData.mag;
      if (mag) {
        const magOut = Math.sin(Math.PI * clamp((p - 0.1) / 0.62, 0, 1));
        mag.position.y = -0.21 * magOut;
        mag.position.z = 0.03 * magOut;
        mag.position.x = 0.012 * magOut;
        mag.rotation.x = -0.42 * magOut;
      }
      this._reloadEase = ease;
    } else {
      const mag = g.userData.mag;
      if (mag) { mag.position.set(0, 0, 0); mag.rotation.x = 0; }
    }
    // Holstering while healing or interacting.
    const low = this.lower;
    pos.y -= 0.2 * low;
    pos.x += 0.03 * low;
    rx -= 0.26 * low;
    rz -= 0.15 * low;
    // Draw animation after switch.
    pos.y -= 0.3 * drawAmt;
    pos.x += 0.035 * drawAmt;
    rx -= 0.35 * drawAmt;
    rz += 0.32 * drawAmt;
    // Recoil impulse.
    const kv = this.kickValue;
    pos.z += 0.07 * kv;
    pos.y += 0.012 * kv;
    rx += 0.2 * kv;
    ry += this.kickSide * 0.07 * kv;
    rz += this.kickSide * 0.035 * kv;
    this.root.position.set(pos.x, pos.y, pos.z);
    this.root.rotation.set(rx, ry, rz);
    // Sniper bolt cycle.
    if (g.userData.bolt) {
      let bz = 0;
      if (this.boltTime > 0) {
        this.boltTime = Math.max(0, this.boltTime - dt);
        const bp = 1 - this.boltTime / 0.64;
        const stroke = Math.sin(Math.PI * clamp(bp, 0, 1));
        bz = -0.95 * stroke;
        g.userData.bolt.position.z = 0.035 + 0.08 * stroke;
      } else {
        g.userData.bolt.position.z = 0.035;
      }
      g.userData.bolt.rotation.z = bz;
    }
    // Muzzle flash.
    this.flashTime = Math.max(0, this.flashTime - dt);
    for (const [id, fl] of Object.entries(this.flashes)) {
      fl.visible = id === this.current && this.flashTime > 0;
      if (fl.visible) {
        const k = 0.72 + (1 - this.flashTime / 0.055) * 0.65;
        fl.scale.setScalar((cfg.scope ? 0.3 : 0.19) * k);
      }
    }
    // Hide the rifle model at full sniper ADS; the DOM scope takes over.
    this.root.visible = this.visible && !(cfg.scope && this.ads > 0.84);
    void reloadOut;
  }

  /* ----------------------------- R-7 carbine ----------------------------- */

  _buildAR() {
    const M = this.mats;
    const g = new THREE.Group();
    g.name = 'R7_Carbine';
    g.scale.setScalar(0.86);
    // Receiver group.
    box(g, 0.085, 0.092, 0.34, M.metal, 0, 0, -0.015);
    box(g, 0.073, 0.036, 0.305, M.dark, 0, 0.058, -0.036);
    box(g, 0.067, 0.052, 0.098, M.metal, 0, -0.058, -0.068);
    box(g, 0.088, 0.015, 0.092, M.accent, 0, -0.007, 0.055); // orange selector band
    box(g, 0.02, 0.018, 0.045, M.dark, 0.051, 0.03, 0.02);
    box(g, 0.022, 0.03, 0.032, M.metalLight, -0.05, 0.012, -0.035); // bolt catch
    for (let i = 0; i < 10; i++) {
      box(g, 0.046, 0.011, 0.017, M.dark, 0, 0.080, -0.168 - i * 0.028);
    }
    // Barrel, gas block and muzzle.
    cyl(g, 0.014, 0.014, 0.35, M.dark, 0, 0.013, -0.505, Math.PI / 2);
    box(g, 0.038, 0.042, 0.05, M.metal, 0, 0.045, -0.45);
    cyl(g, 0.024, 0.022, 0.085, M.metal, 0, 0.013, -0.655, Math.PI / 2);
    cyl(g, 0.028, 0.028, 0.018, M.accent, 0, 0.013, -0.642, Math.PI / 2);
    for (let i = 0; i < 3; i++) {
      box(g, 0.052, 0.009, 0.012, M.dark, 0, 0.013, -0.665 - i * 0.019);
    }
    // Handguard with M-LOK style slots and vertical grip.
    box(g, 0.079, 0.082, 0.3, M.tan, 0, 0.006, -0.295);
    box(g, 0.082, 0.024, 0.28, M.dark, 0, 0.046, -0.295);
    for (let i = 0; i < 4; i++) {
      box(g, 0.084, 0.028, 0.052, M.dark, 0, 0.005, -0.185 - i * 0.068);
    }
    box(g, 0.049, 0.094, 0.064, M.polymer, 0, -0.066, -0.302, 0.14);
    for (let i = 0; i < 4; i++) box(g, 0.052, 0.009, 0.066, M.rubber, 0, -0.045 - i * 0.016, -0.302 - i * 0.0023);
    box(g, 0.083, 0.03, 0.04, M.tan, 0, 0.006, -0.17);
    box(g, 0.048, 0.05, 0.054, M.dark, 0, 0.046, -0.427, 0.1);
    // Stock.
    cyl(g, 0.025, 0.025, 0.235, M.dark, 0, 0.007, 0.268, Math.PI / 2);
    box(g, 0.062, 0.106, 0.205, M.tan, 0, -0.012, 0.36);
    box(g, 0.052, 0.038, 0.175, M.tanLight, 0, 0.04, 0.325);
    box(g, 0.074, 0.14, 0.036, M.rubber, 0, -0.022, 0.472);
    box(g, 0.067, 0.012, 0.04, M.accent, 0, -0.057, 0.402);
    box(g, 0.016, 0.018, 0.042, M.metalLight, 0.037, 0.038, 0.26);
    // Grip and trigger guard.
    box(g, 0.049, 0.126, 0.062, M.polymer, 0, -0.1, 0.083, -0.24);
    for (let i = 0; i < 4; i++) box(g, 0.051, 0.009, 0.066, M.dark, 0, -0.072 - i * 0.019, 0.086 - i * 0.0046);
    box(g, 0.018, 0.012, 0.085, M.dark, 0, -0.069, 0.032);
    box(g, 0.016, 0.04, 0.013, M.dark, 0, -0.051, -0.008);
    box(g, 0.011, 0.03, 0.012, M.metalLight, 0, -0.047, 0.025, 0.25);
    // Curved magazine.
    const mag = new THREE.Group();
    mag.position.set(0, -0.06, -0.065);
    box(mag, 0.053, 0.195, 0.081, M.dark, 0, -0.085, 0.0, -0.15);
    box(mag, 0.057, 0.02, 0.087, M.tan, 0, -0.185, -0.012, -0.15);
    box(mag, 0.056, 0.019, 0.084, M.accent, 0, -0.123, -0.007, -0.15);
    for (let i = 0; i < 3; i++) box(mag, 0.058, 0.022, 0.088, M.rubber, 0, -0.054 - i * 0.02, 0.0 - i * 0.003, -0.15);
    g.add(mag);
    g.userData.mag = mag;
    // Holographic/red-dot sight.
    const sight = new THREE.Group();
    sight.position.set(0, 0.079, -0.052);
    box(sight, 0.066, 0.024, 0.118, M.dark, 0, 0.012, 0);
    box(sight, 0.012, 0.07, 0.055, M.metal, -0.033, 0.056, -0.005);
    box(sight, 0.012, 0.07, 0.055, M.metal, 0.033, 0.056, -0.005);
    box(sight, 0.078, 0.012, 0.058, M.metal, 0, 0.095, -0.005);
    box(sight, 0.05, 0.01, 0.05, M.dark, 0, 0.078, -0.004);
    const lens = new THREE.Mesh(new THREE.PlaneGeometry(0.053, 0.062), M.lens);
    lens.position.set(0, 0.055, -0.018);
    sight.add(lens);
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.0034, 10), M.reticle);
    dot.position.set(0, 0.055, -0.027);
    sight.add(dot);
    box(sight, 0.034, 0.018, 0.036, M.accent, 0, 0.011, 0.052);
    box(sight, 0.018, 0.03, 0.024, M.dark, 0.046, 0.026, -0.015);
    g.add(sight);
    g.userData.sightCenter = new THREE.Vector3(0, 0.134, -0.079);
    // Sling loop + small hardware details.
    cyl(g, 0.013, 0.013, 0.017, M.rubber, -0.045, 0.005, -0.17, 0, 0, Math.PI / 2);
    box(g, 0.018, 0.021, 0.19, M.metal, 0.047, -0.002, 0.18, -0.035);
    this._addArms(g, {
      rightHand: [0.012, -0.105, 0.085],
      leftHand: [-0.004, -0.048, -0.305],
      rightElbow: [0.145, -0.33, 0.34],
      leftElbow: [-0.255, -0.31, 0.06],
      rightWrist: [0.045, -0.17, 0.20],
      leftWrist: [-0.075, -0.10, -0.21],
      grip: true,
    });
    // Flash sprite.
    const fl = new THREE.Sprite(new THREE.SpriteMaterial({
      map: this.flashTex, color: 0xffd08a, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, transparent: true, toneMapped: false,
    }));
    fl.position.set(0, 0.014, -0.733);
    fl.visible = false;
    fl.renderOrder = 20;
    g.add(fl);
    this.flashes.ar = fl;
    return g;
  }

  _addArms(g, spec) {
    const M = this.mats;
    // Right hand wrapped around the pistol grip.
    box(g, 0.082, 0.106, 0.092, M.glove, spec.rightHand[0], spec.rightHand[1], spec.rightHand[2], -0.2);
    box(g, 0.078, 0.046, 0.095, M.glovePad, spec.rightHand[0] + 0.006, spec.rightHand[1] + 0.004, spec.rightHand[2] + 0.012, -0.2);
    box(g, 0.064, 0.03, 0.027, M.glove, spec.rightHand[0] - 0.02, spec.rightHand[1] + 0.032, spec.rightHand[2] - 0.048, -0.1);
    // Right sleeve.
    limb(g, spec.rightWrist, spec.rightElbow, 0.044, M.cloth);
    limb(g, [spec.rightWrist[0] + 0.016, spec.rightWrist[1] - 0.072, spec.rightWrist[2] + 0.17], spec.rightElbow, 0.05, M.clothDark);
    cyl(g, 0.047, 0.049, 0.036, M.clothDark, spec.rightWrist[0] + 0.018, spec.rightWrist[1] - 0.025, spec.rightWrist[2] + 0.03, 0.55, 0.1, 0.2);
    // Left hand supporting the fore-end from below.
    box(g, 0.08, 0.079, 0.128, M.glove, spec.leftHand[0], spec.leftHand[1], spec.leftHand[2], 0.04, 0.08, 0.02);
    box(g, 0.09, 0.034, 0.074, M.glovePad, spec.leftHand[0] - 0.006, spec.leftHand[1] + 0.005, spec.leftHand[2] - 0.006, 0.04, 0.08, 0.02);
    for (let i = 0; i < 3; i++) {
      box(g, 0.025, 0.056, 0.036, M.glove, spec.leftHand[0] + 0.032, spec.leftHand[1] + 0.028, spec.leftHand[2] - 0.035 + i * 0.033, 0.0, 0.08);
    }
    // Left sleeve and glove cuff.
    limb(g, spec.leftWrist, spec.leftElbow, 0.045, M.cloth);
    limb(g, [spec.leftWrist[0] - 0.025, spec.leftWrist[1] - 0.075, spec.leftWrist[2] + 0.055], spec.leftElbow, 0.052, M.clothDark);
    cyl(g, 0.049, 0.051, 0.038, M.clothDark, spec.leftWrist[0] - 0.006, spec.leftWrist[1] - 0.015, spec.leftWrist[2] + 0.012, 0.82, -0.2, 0.5);
    // Knuckle plate highlights.
    box(g, 0.057, 0.018, 0.079, M.glovePad, spec.rightHand[0] + 0.031, spec.rightHand[1] + 0.016, spec.rightHand[2] + 0.006, -0.2, 0, 0.15);
  }

  /* ----------------------------- K-98 marksman rifle ----------------------------- */

  _buildSniper() {
    const M = this.mats;
    const g = new THREE.Group();
    g.name = 'K98_Marksman';
    g.scale.setScalar(0.88);
    // Receiver.
    box(g, 0.074, 0.085, 0.35, M.metal, 0, 0.006, -0.015);
    box(g, 0.062, 0.03, 0.27, M.metalLight, 0, 0.053, -0.055);
    box(g, 0.064, 0.052, 0.12, M.metal, 0, -0.058, -0.05);
    // Long rifled barrel and muzzle brake.
    cyl(g, 0.014, 0.019, 0.8, M.dark, 0, 0.012, -0.64, Math.PI / 2, 0, 0, 12);
    cyl(g, 0.022, 0.025, 0.115, M.metal, 0, 0.012, -1.025, Math.PI / 2, 0, 0, 12);
    cyl(g, 0.028, 0.028, 0.02, M.accent, 0, 0.012, -1.006, Math.PI / 2, 0, 0, 12);
    for (let i = 0; i < 4; i++) {
      box(g, 0.049, 0.009, 0.015, M.dark, 0, 0.012, -1.048 - i * 0.015);
    }
    // Wood fore-end + rail.
    box(g, 0.071, 0.076, 0.33, M.woodLight, 0, 0.0, -0.318);
    box(g, 0.076, 0.024, 0.23, M.wood, 0, 0.041, -0.29);
    box(g, 0.048, 0.019, 0.3, M.dark, 0, 0.062, -0.295);
    for (let i = 0; i < 9; i++) box(g, 0.04, 0.008, 0.017, M.metal, 0, 0.077, -0.17 - i * 0.03);
    box(g, 0.078, 0.026, 0.034, M.dark, 0, -0.004, -0.476);
    // Folded bipod under the barrel.
    for (const sx of [-1, 1]) {
      cyl(g, 0.011, 0.013, 0.34, M.metal, sx * 0.038, -0.053, -0.44, Math.PI / 2, 0, 0, 8);
      box(g, 0.024, 0.032, 0.035, M.rubber, sx * 0.038, -0.053, -0.618);
      box(g, 0.033, 0.03, 0.045, M.dark, sx * 0.038, -0.045, -0.28);
    }
    // Traditional wooden stock, cheek rest and recoil pad.
    box(g, 0.066, 0.09, 0.37, M.wood, 0, -0.03, 0.255);
    box(g, 0.082, 0.072, 0.28, M.wood, 0, -0.052, 0.31, 0.075);
    box(g, 0.063, 0.048, 0.24, M.woodLight, 0, 0.03, 0.318, -0.055);
    box(g, 0.076, 0.175, 0.04, M.rubber, 0, -0.07, 0.486, 0.045);
    // Cloth wrap and accent near wrist of the stock.
    box(g, 0.079, 0.058, 0.075, M.cloth, 0, -0.002, 0.357, 0.02);
    box(g, 0.081, 0.02, 0.08, M.clothDark, 0, -0.024, 0.355, 0.04);
    box(g, 0.069, 0.014, 0.08, M.accent, 0, -0.055, 0.372);
    for (let i = 0; i < 3; i++) {
      box(g, 0.07, 0.05, 0.008, M.clothDark, 0, -0.004, 0.331 + i * 0.025, 0.02);
    }
    // Grip and trigger guard.
    box(g, 0.047, 0.115, 0.062, M.wood, 0, -0.095, 0.084, -0.28);
    for (let i = 0; i < 4; i++) box(g, 0.05, 0.009, 0.066, M.woodLight, 0, -0.068 - i * 0.018, 0.086 - i * 0.0053);
    box(g, 0.018, 0.012, 0.09, M.dark, 0, -0.065, 0.035);
    box(g, 0.016, 0.037, 0.014, M.dark, 0, -0.049, -0.012);
    box(g, 0.011, 0.032, 0.013, M.metalLight, 0, -0.048, 0.025, 0.22);
    // Detachable box magazine.
    const mag = new THREE.Group();
    mag.position.set(0, -0.062, -0.035);
    box(mag, 0.054, 0.094, 0.105, M.dark, 0, -0.048, 0);
    box(mag, 0.057, 0.018, 0.11, M.metal, 0, -0.097, 0);
    box(mag, 0.059, 0.012, 0.071, M.accent, 0, -0.062, -0.005);
    g.add(mag);
    g.userData.mag = mag;
    // Bolt assembly.
    const bolt = new THREE.Group();
    bolt.position.set(0, 0.033, 0.035);
    cyl(bolt, 0.012, 0.012, 0.076, M.bolt, 0.038, 0, 0, 0, 0, Math.PI / 2, 8);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.023, 12, 8), M.bolt);
    knob.position.set(0.084, 0, 0);
    bolt.add(knob);
    g.add(bolt);
    g.userData.bolt = bolt;
    // Long range optical sight.
    const scope = new THREE.Group();
    scope.position.set(0, 0.136, -0.085);
    cyl(scope, 0.036, 0.036, 0.31, M.metal, 0, 0, -0.02, Math.PI / 2, 0, 0, 18);
    cyl(scope, 0.041, 0.056, 0.128, M.dark, 0, 0, -0.234, Math.PI / 2, 0, 0, 18);
    cyl(scope, 0.052, 0.052, 0.018, M.metalLight, 0, 0, -0.297, Math.PI / 2, 0, 0, 18);
    cyl(scope, 0.048, 0.037, 0.094, M.dark, 0, 0, 0.166, Math.PI / 2, 0, 0, 18);
    cyl(scope, 0.05, 0.05, 0.02, M.metal, 0, 0, 0.208, Math.PI / 2, 0, 0, 18);
    // Lenses.
    cyl(scope, 0.045, 0.045, 0.008, M.scopeGlass, 0, 0, -0.308, Math.PI / 2, 0, 0, 18);
    cyl(scope, 0.038, 0.039, 0.008, M.scopeGlass, 0, 0, 0.218, Math.PI / 2, 0, 0, 18);
    // Turrets.
    cyl(scope, 0.026, 0.026, 0.038, M.metal, 0, 0.052, -0.035, 0, 0, 0, 16);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      box(scope, 0.008, 0.042, 0.012, M.dark, Math.cos(a) * 0.027, 0.052, -0.035 + Math.sin(a) * 0.027, 0, -a, 0);
    }
    cyl(scope, 0.023, 0.023, 0.036, M.metal, 0.056, 0.004, -0.035, 0, 0, Math.PI / 2, 14);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      box(scope, 0.011, 0.011, 0.04, M.dark, 0.057, 0.004 + Math.cos(a) * 0.023, -0.035 + Math.sin(a) * 0.023);
    }
    cyl(scope, 0.018, 0.018, 0.03, M.metal, -0.05, 0.0, -0.035, 0, 0, Math.PI / 2, 12);
    // Mount rings and base.
    for (const zz of [-0.155, 0.052]) {
      box(scope, 0.078, 0.075, 0.038, M.metal, 0, -0.002, zz);
      box(scope, 0.092, 0.095, 0.027, M.dark, 0, 0, zz);
      cyl(scope, 0.044, 0.044, 0.032, M.dark, 0, 0.0, zz, Math.PI / 2, 0, 0, 16);
    }
    box(scope, 0.07, 0.024, 0.27, M.dark, 0, -0.06, -0.045);
    g.add(scope);
    // Small iron front sight.
    box(g, 0.028, 0.036, 0.04, M.dark, 0, 0.07, -0.485);
    // A folded leather sling loop near the stock.
    box(g, 0.014, 0.074, 0.04, M.clothDark, -0.052, 0.002, 0.185);
    this._addArms(g, {
      rightHand: [0.01, -0.105, 0.086],
      leftHand: [-0.004, -0.061, -0.315],
      rightElbow: [0.15, -0.33, 0.335],
      leftElbow: [-0.26, -0.31, 0.045],
      rightWrist: [0.047, -0.173, 0.205],
      leftWrist: [-0.08, -0.114, -0.22],
    });
    // Sparse details: sling swivel at the stock toe.
    cyl(g, 0.016, 0.016, 0.018, M.metal, 0, -0.135, 0.44, 0, 0, Math.PI / 2, 10);
    const fl = new THREE.Sprite(new THREE.SpriteMaterial({
      map: this.flashTex, color: 0xffcf86, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, transparent: true, toneMapped: false,
    }));
    fl.position.set(0, 0.013, -1.095);
    fl.visible = false;
    fl.renderOrder = 20;
    g.add(fl);
    this.flashes.sniper = fl;
    return g;
  }
}
