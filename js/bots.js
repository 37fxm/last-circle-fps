import * as THREE from './vendor/three.module.js';
import {
  TAU, clamp, lerp, damp, dampAngle, wrapAngle, randRange, randInt, pick, makeCanvas, canvasTexture, mulberry32,
} from './utils.js';
import { PLAY_RADIUS } from './world.js';

const BOT_NAMES = [
  '灰狐_07', '夜枭_12', '赤隼_03', '北风_21', '石匠_09', '游隼_16', '黑曜_04', '猎犬_18',
  '渡鸦_11', '山猫_25', '沙暴_06', '零点_14', '钢钉_08', '回声_19', '狼烟_23', '断刃_02',
  '霜刃_17', '北斗_05', '荒原_10', '铁砧_26',
];

function botFlashCanvas() {
  const c = makeCanvas(128, 128);
  const ctx = c.getContext('2d');
  ctx.translate(64, 64);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 62);
  g.addColorStop(0, 'rgba(255,247,211,1)');
  g.addColorStop(0.2, 'rgba(255,189,92,.94)');
  g.addColorStop(0.55, 'rgba(255,129,45,.3)');
  g.addColorStop(1, 'rgba(255,100,30,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, 62, 0, TAU);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,235,177,.92)';
  for (let i = 0; i < 4; i++) {
    ctx.rotate(Math.PI / 4 * (i % 2 ? 1 : 1.8));
    ctx.beginPath();
    ctx.moveTo(-4, 0);
    ctx.lineTo(0, -56);
    ctx.lineTo(4, 0);
    ctx.closePath();
    ctx.fill();
  }
  return canvasTexture(c);
}

function rayAABB(origin, dir, minX, minY, minZ, maxX, maxY, maxZ) {
  let tmin = 0;
  let tmax = Infinity;
  const os = [origin.x, origin.y, origin.z];
  const ds = [dir.x, dir.y, dir.z];
  const mins = [minX, minY, minZ];
  const maxs = [maxX, maxY, maxZ];
  for (let i = 0; i < 3; i++) {
    if (Math.abs(ds[i]) < 1e-8) {
      if (os[i] < mins[i] || os[i] > maxs[i]) return -1;
    } else {
      let a = (mins[i] - os[i]) / ds[i];
      let b = (maxs[i] - os[i]) / ds[i];
      if (a > b) { const t = a; a = b; b = t; }
      if (a > tmin) tmin = a;
      if (b < tmax) tmax = b;
      if (tmin > tmax) return -1;
    }
  }
  return tmin > 0.03 ? tmin : -1;
}

function raySphere(origin, dir, cx, cy, cz, r) {
  const ox = origin.x - cx;
  const oy = origin.y - cy;
  const oz = origin.z - cz;
  const b = ox * dir.x + oy * dir.y + oz * dir.z;
  const c = ox * ox + oy * oy + oz * oz - r * r;
  const disc = b * b - c;
  if (disc < 0) return -1;
  const t = -b - Math.sqrt(disc);
  return t > 0.03 ? t : -1;
}

export class BotManager {
  constructor(scene, world, audio, callbacks = {}) {
    this.scene = scene;
    this.world = world;
    this.audio = audio;
    this.callbacks = callbacks;
    this.bots = [];
    this.geo = {};
    this.mats = {};
    this._buildShared();
  }

  _buildShared() {
    const G = this.geo;
    G.box = new THREE.BoxGeometry(1, 1, 1);
    G.head = new THREE.SphereGeometry(0.16, 12, 9);
    G.helmet = new THREE.SphereGeometry(0.19, 12, 8, 0, TAU, 0, Math.PI * 0.62);
    G.leg = new THREE.CapsuleGeometry(0.098, 0.47, 3, 7);
    G.arm = new THREE.CapsuleGeometry(0.078, 0.34, 3, 6);
    G.hand = new THREE.SphereGeometry(0.072, 8, 6);
    G.barrel = new THREE.CylinderGeometry(0.02, 0.022, 0.36, 8);
    G.roll = new THREE.CylinderGeometry(0.075, 0.075, 0.37, 8);
    G.flashTex = botFlashCanvas();
    const S = (color, roughness, metalness = 0.05, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
    this.mats = {
      uniform: S(0x3d4c43, 0.9, 0.02),
      uniformDark: S(0x28332f, 0.92, 0.03),
      vest: S(0x1e2729, 0.78, 0.1),
      helmet: S(0x263033, 0.55, 0.25),
      mask: S(0x202725, 0.86, 0.03),
      boot: S(0x151a19, 0.82, 0.1),
      pack: S(0x46533f, 0.88, 0.03),
      accent: S(0xd77632, 0.62, 0.12, { emissive: 0x6a2b08, emissiveIntensity: 0.45 }),
      skin: S(0xa88369, 0.86, 0.02),
      gun: S(0x20272b, 0.42, 0.65),
      gunAccent: S(0x8b7654, 0.64, 0.14),
      visor: new THREE.MeshBasicMaterial({ color: 0xffa44c, toneMapped: false }),
    };
  }

  reset(now, player) {
    for (const bot of this.bots) this.scene.remove(bot.group);
    this.bots = [];
    const rng = mulberry32((Math.random() * 0xffffffff) >>> 0);
    const zones = this.world.botSpawnZones;
    // Spread 16 real opponents around the island, keeping the landing camp calm for the opening seconds.
    const picks = [
      ['town', 0], ['town', 2], ['town', 3], ['town', 5], ['town', 7],
      ['farm', 0], ['farm', 1], ['farm', 3],
      ['ridge', 0], ['ridge', 1], ['ridge', 3],
      ['bay', 0], ['bay', 2],
      ['port', 0], ['port', 1], ['port', 3],
    ];
    let idx = 0;
    for (const [zoneName, i] of picks) {
      const list = zones[zoneName] || [];
      const sp = list[i % Math.max(1, list.length)];
      if (!sp) continue;
      const bot = this._spawnBot(BOT_NAMES[idx % BOT_NAMES.length], sp.x, sp.z, now, rng, idx);
      idx++;
      this.bots.push(bot);
    }
    this.startCount = this.bots.length;
  }

  clear() {
    for (const bot of this.bots) this.scene.remove(bot.group);
    this.bots = [];
  }

  _spawnBot(name, x, z, now, rng, index) {
    const group = new THREE.Group();
    group.rotation.order = 'YXZ';
    const parts = {};
    const M = this.mats;
    const G = this.geo;
    const mkBox = (w, h, d, mat, px, py, pz, parent = group, opts = {}) => {
      const m = new THREE.Mesh(G.box, mat);
      m.scale.set(w, h, d);
      m.position.set(px, py, pz);
      m.castShadow = opts.cast !== false;
      m.receiveShadow = opts.receive === true;
      if (opts.rx) m.rotation.x = opts.rx;
      if (opts.rz) m.rotation.z = opts.rz;
      parent.add(m);
      return m;
    };
    // Legs are pivoted at the hip for a readable walk cycle.
    for (const side of [-1, 1]) {
      const legGroup = new THREE.Group();
      legGroup.position.set(side * 0.135, 0.86, 0);
      const leg = new THREE.Mesh(G.leg, M.uniformDark);
      leg.position.y = -0.39;
      leg.castShadow = true;
      legGroup.add(leg);
      const thighPad = mkBox(0.21, 0.19, 0.22, M.uniform, 0, -0.22, -0.036, legGroup, { receive: true });
      thighPad.castShadow = false;
      const boot = mkBox(0.205, 0.16, 0.34, M.boot, 0, -0.765, -0.075, legGroup, { receive: true });
      boot.castShadow = false;
      const knee = mkBox(0.2, 0.115, 0.095, M.vest, 0, -0.47, -0.105, legGroup);
      knee.castShadow = false;
      group.add(legGroup);
      parts[side < 0 ? 'legL' : 'legR'] = legGroup;
    }
    // Torso, ballistic vest and pack.
    mkBox(0.46, 0.61, 0.275, M.uniform, 0, 1.135, 0.0, group, { receive: true });
    mkBox(0.5, 0.435, 0.32, M.vest, 0, 1.17, -0.005, group, { receive: true });
    mkBox(0.39, 0.15, 0.065, M.uniformDark, 0, 1.02, -0.175, group);
    mkBox(0.12, 0.085, 0.07, M.accent, -0.135, 1.0, -0.195, group, { cast: false });
    mkBox(0.12, 0.085, 0.07, M.uniformDark, 0.01, 1.0, -0.195, group, { cast: false });
    mkBox(0.11, 0.085, 0.07, M.uniformDark, 0.14, 1.0, -0.195, group, { cast: false });
    mkBox(0.35, 0.44, 0.22, M.pack, 0, 1.17, 0.235, group, { receive: true });
    const roll = new THREE.Mesh(G.roll, M.uniformDark);
    roll.rotation.z = Math.PI / 2;
    roll.position.set(0, 1.455, 0.245);
    roll.castShadow = true;
    group.add(roll);
    // Shoulder pads & left armband in raider orange.
    mkBox(0.19, 0.15, 0.28, M.uniformDark, -0.305, 1.39, 0, group);
    mkBox(0.19, 0.15, 0.28, M.uniformDark, 0.305, 1.39, 0, group);
    mkBox(0.2, 0.07, 0.295, M.accent, -0.32, 1.385, -0.01, group, { cast: false });
    // Neck + head + helmet + visor.
    mkBox(0.175, 0.13, 0.17, M.mask, 0, 1.47, 0, group);
    const head = new THREE.Mesh(G.head, M.mask);
    head.position.set(0, 1.635, -0.005);
    head.castShadow = true;
    group.add(head);
    const helmet = new THREE.Mesh(G.helmet, M.helmet);
    helmet.position.set(0, 1.68, 0.004);
    helmet.rotation.x = -0.08;
    helmet.castShadow = true;
    group.add(helmet);
    mkBox(0.205, 0.06, 0.055, M.vest, 0, 1.665, -0.142, group, { cast: false });
    mkBox(0.168, 0.032, 0.022, M.visor, 0, 1.663, -0.176, group, { cast: false });
    mkBox(0.085, 0.09, 0.05, M.helmet, 0, 1.775, -0.162, group, { cast: false });
    // Arms in a shouldered-rifle stance.
    const addArm = (a, b, side) => {
      const va = new THREE.Vector3(...a);
      const vb = new THREE.Vector3(...b);
      const dir = vb.clone().sub(va);
      const len = dir.length();
      const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.078, Math.max(0.05, len - 0.15), 3, 7), M.uniform);
      arm.position.copy(va).addScaledVector(dir, 0.5);
      arm.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
      arm.castShadow = true;
      group.add(arm);
      const hand = new THREE.Mesh(G.hand, M.mask);
      hand.position.copy(vb);
      hand.castShadow = false;
      group.add(hand);
      // Orange armband.
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.084, 0.084, 0.085, 8), M.accent);
      band.position.copy(va).lerp(vb, side < 0 ? 0.29 : 0.23);
      band.quaternion.copy(arm.quaternion);
      band.castShadow = false;
      group.add(band);
      return arm;
    };
    parts.armR = addArm([0.35, 1.365, 0.02], [0.085, 1.14, -0.255], 1);
    parts.armL = addArm([-0.35, 1.365, 0.02], [-0.055, 1.155, -0.43], -1);
    // Compact raider carbine, pointing along local -Z.
    const gun = new THREE.Group();
    gun.position.set(0.105, 1.255, -0.29);
    mkBox(0.065, 0.085, 0.31, M.gun, 0, 0, 0, gun);
    mkBox(0.044, 0.068, 0.255, M.gun, 0, 0.004, 0.245, gun);
    mkBox(0.07, 0.1, 0.075, M.gunAccent, 0, -0.03, 0.385, gun);
    mkBox(0.051, 0.155, 0.08, M.gun, 0, -0.105, -0.035, gun, { rx: -0.15 });
    mkBox(0.054, 0.022, 0.084, M.accent, 0, -0.155, -0.052, gun, { rx: -0.15, cast: false });
    mkBox(0.048, 0.12, 0.06, M.gun, 0, -0.095, 0.106, gun, { rx: -0.25 });
    mkBox(0.05, 0.06, 0.2, M.gunAccent, 0, -0.004, -0.227, gun);
    const barrel = new THREE.Mesh(G.barrel, M.gun);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.014, -0.39);
    barrel.castShadow = true;
    gun.add(barrel);
    mkBox(0.027, 0.045, 0.045, M.gun, 0, 0.067, -0.2, gun, { cast: false });
    mkBox(0.037, 0.036, 0.11, M.gun, 0, 0.07, 0.02, gun, { cast: false });
    const flash = new THREE.Sprite(new THREE.SpriteMaterial({
      map: G.flashTex, color: 0xffd291, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false,
    }));
    flash.position.set(0, 0.014, -0.6);
    flash.scale.setScalar(0.62);
    flash.visible = false;
    gun.add(flash);
    group.add(gun);
    parts.gun = gun;
    parts.flash = flash;
    parts.group = group;
    const scale = 0.96 + rng() * 0.085;
    group.scale.setScalar(scale);
    this.scene.add(group);
    const baseY = this.world.heightAt(x, z);
    const bot = {
      id: index, name, group, parts, scale,
      pos: new THREE.Vector3(x, baseY, z), yaw: rng() * TAU,
      home: { x, z }, dest: { x, z }, state: 'patrol',
      alive: true, hp: 100, maxHp: 100,
      walkPhase: rng() * TAU, moveBlend: 0, actualSpeed: 0,
      thinkAt: now + randRange(rng, 0.4, 2.0), pauseUntil: now + randRange(rng, 0.2, 1.8),
      losAt: now + rng() * 0.2, seesPlayer: false, lastSeen: -999, lastKnown: new THREE.Vector3(),
      investigateUntil: 0, alertUntil: 0,
      nextBurst: now + randRange(rng, 2.2, 4.6), nextShot: now,
      burstLeft: 0, strafeDir: rng() < 0.5 ? -1 : 1, nextStrafe: now + randRange(rng, 1.2, 2.8),
      stuckTime: 0, rawSpeed: 1.55 + rng() * 0.35,
      flash: 0, deadAt: -1, deathDir: rng() < 0.5 ? -1 : 1, deathAnim: 0,
      reactUntil: now, shotsFired: 0, hitsOnPlayer: 0, engagedAt: -1,
      currentSpeed: 0, wantMoveX: 0, wantMoveZ: 0, desiredYaw: rng() * TAU,
      targetYaw: 0, lastLosCheck: -1, rng,
    };
    this._chooseDestination(bot, 'patrol');
    group.position.copy(bot.pos);
    group.rotation.y = bot.yaw;
    return bot;
  }

  _chooseDestination(bot, mode = 'patrol', around = null) {
    const rng = bot.rng;
    const center = around || bot.home;
    const rad = mode === 'patrol' ? 9 : 5;
    for (let i = 0; i < 14; i++) {
      const a = rng() * TAU;
      const d = 2.5 + rng() * rad;
      const x = center.x + Math.cos(a) * d;
      const z = center.z + Math.sin(a) * d;
      const h = this.world.heightAt(x, z);
      if (h < 1.0) continue;
      if (this.world._blockedAt(x, z, h + 0.05, 0.38, 1.7)) continue;
      let bad = false;
      for (const c of this.world.circles) {
        if (h + 1.7 > c.minY && h < c.maxY && Math.hypot(x - c.x, z - c.z) < c.r + 0.5) { bad = true; break; }
      }
      if (!bad) { bot.dest.x = x; bot.dest.z = z; return; }
    }
    bot.dest.x = center.x + randRange(rng, -2, 2);
    bot.dest.z = center.z + randRange(rng, -2, 2);
  }

  getAliveCount() {
    let n = 0;
    for (const b of this.bots) if (b.alive) n++;
    return n;
  }

  aliveBots() {
    return this.bots.filter((b) => b.alive);
  }

  alertNearby(x, z, radius, now) {
    for (const bot of this.bots) {
      if (!bot.alive || bot.state === 'combat') continue;
      const dx = bot.pos.x - x;
      const dz = bot.pos.z - z;
      const d = Math.hypot(dx, dz);
      if (d > radius) continue;
      // Bots behind thick walls may not hear the shot.
      if (d > 16 && this.world._blockedAt((bot.pos.x + x) / 2, (bot.pos.z + z) / 2, bot.pos.y + 1, 0.1, 0.6)) continue;
      bot.state = 'search';
      bot.alertUntil = now + 4;
      bot.investigateUntil = now + 10;
      bot.pauseUntil = 0;
      const rng = bot.rng;
      bot.lastKnown.set(x + randRange(rng, -3.5, 3.5), 0, z + randRange(rng, -3.5, 3.5));
      bot.dest.x = bot.lastKnown.x;
      bot.dest.z = bot.lastKnown.z;
      bot.thinkAt = now + randRange(rng, 4, 7);
    }
  }

  _enterCombat(bot, now, player, reaction = true) {
    if (bot.state !== 'combat') {
      bot.state = 'combat';
      bot.engagedAt = now;
      bot.reactUntil = now + (reaction ? randRange(bot.rng, 0.65, 1.15) : 0.18);
      bot.nextBurst = bot.reactUntil + randRange(bot.rng, 0.12, 0.4);
      bot.burstLeft = 0;
    }
    bot.lastSeen = now;
    bot.lastKnown.copy(player.pos);
  }

  _fireShot(bot, player, now, dist) {
    const rng = bot.rng;
    bot.flash = 0.06;
    bot.parts.flash.visible = true;
    bot.parts.flash.material.rotation = rng() * TAU;
    bot.parts.flash.scale.setScalar(0.5 + rng() * 0.3);
    bot.shotsFired++;
    // Hit probability falls with range and against moving / crouched targets.
    let chance = 0.385 - dist * 0.0034;
    if (player.crouching) chance -= 0.055;
    if (player.moveSpeed > 4.2) chance -= 0.095;
    else if (player.moveSpeed > 1.2) chance -= 0.035;
    if (player.grounded === false) chance -= 0.05;
    // Small grace period at the beginning of each engagement.
    if (now - bot.engagedAt < 1.2) chance *= 0.55;
    chance = clamp(chance, 0.055, 0.42);
    const hit = rng() < chance;
    const muzzle = new THREE.Vector3(0, 0.014, -0.61).applyMatrix4(bot.parts.gun.matrixWorld);
    // Recompute the target point in world space.
    const chest = new THREE.Vector3(player.pos.x, player.pos.y + (player.crouching ? 0.98 : 1.18), player.pos.z);
    let end;
    if (hit) {
      end = chest.clone().add(new THREE.Vector3(randRange(rng, -0.14, 0.14), randRange(rng, -0.2, 0.16), randRange(rng, -0.14, 0.14)));
    } else {
      const side = new THREE.Vector3(Math.cos(player.yaw), 0, -Math.sin(player.yaw));
      const off = (rng() < 0.5 ? -1 : 1) * randRange(rng, 0.55, 1.9);
      end = chest.clone().addScaledVector(side, off);
      end.y += randRange(rng, -0.75, 1.2);
      const dir = end.clone().sub(muzzle).normalize();
      end.addScaledVector(dir, randRange(rng, 5, 16));
    }
    // Stereo pan relative to the player's facing.
    let pan = 0;
    if (typeof player.yaw === 'number') {
      const dxp = bot.pos.x - player.pos.x;
      const dzp = bot.pos.z - player.pos.z;
      const len = Math.hypot(dxp, dzp) || 1;
      pan = clamp((dxp * Math.cos(player.yaw) - dzp * Math.sin(player.yaw)) / len, -1, 1) * 0.8;
    }
    this.audio?.enemyShot?.(dist, pan, false);
    this.callbacks.onEnemyShot?.(bot, hit, end, dist, muzzle);
    if (hit) {
      const raw = randRange(rng, 10, 14);
      const falloff = clamp(1 - Math.max(0, dist - 32) * 0.007, 0.62, 1);
      bot.hitsOnPlayer++;
      this.callbacks.onPlayerHit?.(raw * falloff, bot);
    }
  }

  _kill(bot, cause, now) {
    if (!bot.alive) return;
    bot.alive = false;
    bot.deadAt = now;
    bot.state = 'dead';
    bot.burstLeft = 0;
    bot.parts.flash.visible = false;
    bot.hp = 0;
    this.callbacks.onBotKilled?.(bot, cause);
  }

  /** Player-fired bullet hit. Returns null when nothing was struck. */
  hitTest(origin, dir, maxDist = 240) {
    let best = null;
    let bestT = maxDist;
    for (const bot of this.bots) {
      if (!bot.alive) continue;
      const x = bot.pos.x;
      const y = bot.pos.y;
      const z = bot.pos.z;
      const s = bot.scale;
      // Broad-phase distance reject.
      const toX = x - origin.x;
      const toY = y + 1.1 - origin.y;
      const toZ = z - origin.z;
      const along = toX * dir.x + toY * dir.y + toZ * dir.z;
      if (along < -2 || along > bestT + 2) continue;
      const perp2 = (toX * toX + toY * toY + toZ * toZ) - along * along;
      if (perp2 > 3.2 * 3.2) continue;
      let part = null;
      let tPart = Infinity;
      const th = raySphere(origin, dir, x, y + 1.635 * s, z, 0.205 * s);
      if (th > 0 && th < bestT) { part = 'head'; tPart = th; }
      const tc = rayAABB(origin, dir, x - 0.31 * s, y + 0.8 * s, z - 0.3 * s, x + 0.31 * s, y + 1.48 * s, z + 0.3 * s);
      if (tc > 0 && tc < tPart && tc < bestT) { part = 'body'; tPart = tc; }
      const tl = rayAABB(origin, dir, x - 0.255 * s, y, z - 0.27 * s, x + 0.255 * s, y + 0.82 * s, z + 0.27 * s);
      if (tl > 0 && tl < tPart && tl < bestT) { part = 'limb'; tPart = tl; }
      if (part && tPart < bestT) {
        bestT = tPart;
        best = { bot, part, dist: tPart, point: new THREE.Vector3().copy(origin).addScaledVector(dir, tPart) };
      }
    }
    return best;
  }

  damageBot(bot, amount, part, now, fromPos = null) {
    if (!bot.alive) return { killed: false, dealt: 0 };
    const dealt = Math.min(bot.hp, amount);
    bot.hp = Math.max(0, bot.hp - amount);
    bot.alertUntil = now + 8;
    bot.lastSeen = now;
    if (fromPos) bot.lastKnown.copy(fromPos);
    if (bot.state !== 'combat') {
      this._enterCombat(bot, now, { pos: bot.lastKnown }, false);
      bot.reactUntil = now + 0.55;
      bot.nextBurst = now + 0.7;
    }
    if (bot.hp <= 0) {
      this._kill(bot, 'player', now);
      return { killed: true, dealt };
    }
    return { killed: false, dealt };
  }

  update(dt, now, player, zone = null) {
    for (const bot of this.bots) {
      if (!bot.alive) {
        if (bot.deadAt >= 0 && bot.deathAnim < 1) {
          bot.deathAnim = Math.min(1, (now - bot.deadAt) / 0.5);
          const e = 1 - (1 - bot.deathAnim) ** 3;
          bot.group.rotation.z = bot.deathDir * e * Math.PI * 0.49;
          bot.group.rotation.x = e * 0.12;
          bot.group.position.y = bot.pos.y + 0.11 * e;
        }
        continue;
      }
      const rng = bot.rng;
      // Storm damage.
      if (zone) {
        const zd = Math.hypot(bot.pos.x - zone.center.x, bot.pos.z - zone.center.z);
        if (zd > zone.radius) {
          bot.hp -= zone.dps * dt;
          if (bot.hp <= 0) {
            this._kill(bot, 'zone', now);
            continue;
          }
        }
      }
      // Flash and muzzle cleanup.
      if (bot.flash > 0) {
        bot.flash -= dt;
        if (bot.flash <= 0) bot.parts.flash.visible = false;
      }
      // Line of sight to player, staggered so it's cheap.
      if (bot.losAt <= now) {
        bot.losAt = now + randRange(rng, 0.15, 0.28);
        let sees = false;
        if (player.alive) {
          const dx = player.pos.x - bot.pos.x;
          const dz = player.pos.z - bot.pos.z;
          const dist2 = dx * dx + dz * dz;
          if (dist2 < 74 * 74) {
            const eye = new THREE.Vector3(bot.pos.x, bot.pos.y + 1.55, bot.pos.z);
            const chest = new THREE.Vector3(player.pos.x, player.pos.y + (player.crouching ? 0.95 : 1.2), player.pos.z);
            sees = !this.world.isLineBlocked(eye, chest);
          }
        }
        bot.seesPlayer = sees;
        if (sees) {
          bot.lastSeen = now;
          bot.lastKnown.copy(player.pos);
        }
      }
      const pdx = player.pos.x - bot.pos.x;
      const pdz = player.pos.z - bot.pos.z;
      const pdist = Math.hypot(pdx, pdz);
      if (bot.state !== 'combat' && bot.seesPlayer && player.alive) {
        const fx = -Math.sin(bot.yaw);
        const fz = -Math.cos(bot.yaw);
        const facing = (pdx * fx + pdz * fz) / Math.max(pdist, 0.01);
        const alerted = bot.alertUntil > now;
        if (pdist < 68 && (facing > 0.05 || alerted || bot.state === 'search' || pdist < 9)) {
          this._enterCombat(bot, now, player, true);
        }
      }
      if (bot.state === 'combat') {
        if (!player.alive) {
          bot.state = 'patrol';
          bot.pauseUntil = now + randRange(rng, 1, 3);
        } else if (!bot.seesPlayer && now - bot.lastSeen > 6.5) {
          bot.state = 'search';
          bot.investigateUntil = now + 6;
          bot.dest.x = bot.lastKnown.x;
          bot.dest.z = bot.lastKnown.z;
          bot.thinkAt = now + 5;
        }
      }
      if (bot.state === 'search' && now > bot.investigateUntil) {
        bot.state = 'patrol';
        this._chooseDestination(bot, 'patrol');
        bot.pauseUntil = now + randRange(rng, 0.6, 2.0);
        bot.thinkAt = now + 3;
      }
      // Decide desired facing, movement direction and speed.
      let moveX = 0;
      let moveZ = 0;
      let speed = 0;
      let desiredYaw = bot.yaw;
      let inStorm = false;
      const zdist = zone ? Math.hypot(bot.pos.x - zone.center.x, bot.pos.z - zone.center.z) : 0;
      if (zone && zdist > zone.radius - 0.35) {
        inStorm = true;
        const toCx = zone.center.x - bot.pos.x;
        const toCz = zone.center.z - bot.pos.z;
        const l = Math.hypot(toCx, toCz) || 1;
        moveX = toCx / l;
        moveZ = toCz / l;
        speed = 3.35;
        desiredYaw = Math.atan2(-moveX, -moveZ);
        bot.pauseUntil = 0;
      } else if (bot.state === 'combat') {
        const tx = bot.seesPlayer ? player.pos.x : bot.lastKnown.x;
        const tz = bot.seesPlayer ? player.pos.z : bot.lastKnown.z;
        const dx = tx - bot.pos.x;
        const dz = tz - bot.pos.z;
        const d = Math.hypot(dx, dz) || 1;
        desiredYaw = Math.atan2(-dx, -dz);
        if (now > bot.nextStrafe) {
          bot.strafeDir *= -1;
          bot.nextStrafe = now + randRange(rng, 1.1, 2.6);
        }
        if (bot.seesPlayer) {
          const nx = dx / d;
          const nz = dz / d;
          const rx = -nz;
          const rz = nx;
          let toward = 0;
          if (d > 25) toward = 1;
          else if (d < 7.5) toward = -1;
          const strafe = bot.strafeDir * (0.55 + 0.25 * Math.sin(now * 0.9 + bot.id));
          moveX = nx * toward + rx * strafe;
          moveZ = nz * toward + rz * strafe;
          const ml = Math.hypot(moveX, moveZ) || 1;
          moveX /= ml; moveZ /= ml;
          speed = toward !== 0 ? 1.85 : 1.32;
        } else {
          moveX = dx / d;
          moveZ = dz / d;
          speed = 2.1;
        }
      } else {
        // Patrol / investigate a noise.
        if (now >= bot.pauseUntil) {
          let dx = bot.dest.x - bot.pos.x;
          let dz = bot.dest.z - bot.pos.z;
          let d = Math.hypot(dx, dz);
          if (d < 0.65 || bot.thinkAt <= now) {
            bot.pauseUntil = now + randRange(rng, 0.7, 2.8);
            bot.thinkAt = now + randRange(rng, 3.5, 6.5);
            if (bot.state === 'search' && now < bot.investigateUntil) {
              this._chooseDestination(bot, 'search', bot.lastKnown);
            } else {
              this._chooseDestination(bot, 'patrol');
            }
            dx = 0; dz = 0; d = 0;
          }
          if (d > 0.65) {
            moveX = dx / d;
            moveZ = dz / d;
            speed = bot.state === 'search' ? 2.35 : bot.rawSpeed;
            // Face the walking direction, with a smooth turn.
            desiredYaw = Math.atan2(-moveX, -moveZ);
          }
        }
      }
      // Keep bodies on the island and out of the sea.
      const rad = Math.hypot(bot.pos.x, bot.pos.z);
      if (rad > PLAY_RADIUS - 3) {
        const pullX = -bot.pos.x / rad;
        const pullZ = -bot.pos.z / rad;
        moveX = pullX; moveZ = pullZ; speed = Math.max(speed, 2);
        desiredYaw = Math.atan2(-moveX, -moveZ);
      }
      bot.desiredYaw = desiredYaw;
      const turnLambda = bot.state === 'combat' ? 9.5 : 5.8;
      bot.yaw = dampAngle(bot.yaw, desiredYaw, turnLambda, dt);
      // Movement with capsule collision and simple unstick logic.
      let moved = 0;
      const intended = speed * dt;
      if (speed > 0.01 && intended > 0.0001) {
        moved = this.world.resolveMovement(bot.pos, moveX * intended, moveZ * intended, 0.34, 1.72);
        if (moved < intended * 0.25) bot.stuckTime += dt;
        else bot.stuckTime = Math.max(0, bot.stuckTime - dt * 1.5);
        if (bot.stuckTime > 0.48) {
          bot.stuckTime = 0;
          if (bot.state === 'combat') {
            bot.strafeDir *= -1;
            bot.nextStrafe = now + randRange(rng, 0.8, 1.8);
          } else if (!inStorm) {
            this._chooseDestination(bot, bot.state === 'search' ? 'search' : 'patrol', bot.state === 'search' ? bot.lastKnown : null);
          }
        }
      }
      if (inStorm) {
        // If blocked by geometry while fleeing, slide around it toward the circle.
        bot.thinkAt = now + 2;
      }
      // Ground snap.
      const ground = this.world.groundHeight(bot.pos.x, bot.pos.z, bot.pos.y, 0.6);
      bot.pos.y = Math.abs(ground - bot.pos.y) > 3 ? ground : damp(bot.pos.y, ground, 22, dt);
      bot.actualSpeed = moved / Math.max(dt, 0.0001);
      bot.currentSpeed = speed;
      // Shooting.
      if (bot.state === 'combat' && bot.seesPlayer && player.alive && !inStorm) {
        const aimErr = Math.abs(wrapAngle(desiredYaw - bot.yaw));
        if (now >= bot.reactUntil && aimErr < 0.2) {
          if (bot.burstLeft <= 0 && now >= bot.nextBurst) {
            bot.burstLeft = randInt(rng, 2, 4);
            bot.nextShot = now;
          }
          if (bot.burstLeft > 0 && now >= bot.nextShot) {
            this._fireShot(bot, player, now, pdist);
            bot.burstLeft--;
            bot.nextShot = now + randRange(rng, 0.145, 0.215);
            if (bot.burstLeft === 0) bot.nextBurst = now + randRange(rng, 1.25, 2.35);
          }
        }
      } else if (bot.state === 'combat' && !bot.seesPlayer) {
        bot.burstLeft = 0;
        bot.nextBurst = Math.max(bot.nextBurst, now + 0.6);
      }
      // Visual animation.
      bot.moveBlend = damp(bot.moveBlend, clamp(bot.actualSpeed / 1.5, 0, 1), 10, dt);
      bot.walkPhase += dt * (3.3 + clamp(bot.actualSpeed, 0, 3.6) * 2.25);
      const swing = Math.sin(bot.walkPhase) * 0.58 * bot.moveBlend;
      bot.parts.legL.rotation.x = swing;
      bot.parts.legR.rotation.x = -swing;
      const bob = Math.abs(Math.sin(bot.walkPhase)) * 0.035 * bot.moveBlend;
      bot.group.position.set(bot.pos.x, bot.pos.y + bob, bot.pos.z);
      bot.group.rotation.y = bot.yaw;
      bot.group.rotation.z = 0;
      bot.group.rotation.x = 0;
      const aimingBack = bot.state === 'combat' && bot.seesPlayer ? 1 : 0;
      bot.parts.gun.position.y = 1.255 + bob * 0.45 + Math.sin(now * 1.8 + bot.id) * 0.004 * aimingBack;
      bot.parts.gun.position.x = 0.105 + Math.sin(bot.walkPhase * 0.5) * 0.012 * bot.moveBlend;
      const recoil = bot.flash > 0 ? 0.04 : 0;
      bot.parts.gun.position.z = -0.29 + recoil;
      bot.parts.gun.rotation.x = (bot.flash > 0 ? -0.05 : 0);
    }
  }
}
