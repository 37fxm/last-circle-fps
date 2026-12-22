import * as THREE from './vendor/three.module.js';
import { Player } from './player.js';
import { BotManager } from './bots.js';
import { WEAPONS } from './weapons.js';
import {
  TAU, clamp, lerp, damp, smoothstep, randRange, randInt, pick, wrapAngle, normalRandom,
  makeCanvas, canvasTexture, mulberry32, formatTime, mergeGeoms,
} from './utils.js';

export const TOTAL_PARTICIPANTS = 48;

const ZONE_PHASES = [
  { wait: 20, shrink: 18, radius: 112, dps: 1.5 },
  { wait: 17, shrink: 16, radius: 78, dps: 3.0 },
  { wait: 15, shrink: 14, radius: 48, dps: 5.5 },
  { wait: 13, shrink: 12, radius: 26, dps: 8.5 },
  { wait: 12, shrink: 10, radius: 12, dps: 12.0 },
  { wait: 10, shrink: 10, radius: 5, dps: 18.0 },
  { wait: 8, shrink: 8, radius: 3, dps: 28.0 },
];
const PHASE_VIRTUAL_KILLS = [4, 6, 7, 6, 4, 2, 2];

const VIRTUAL_NAMES = [
  '青鸟_04', '旅人_17', '长夜_09', '白桦_22', '流火_13', '远帆_06', '孤星_31', '松针_08',
  '惊蛰_15', '海盐_27', '山雀_02', '余烬_19', '旧梦_11', '流沙_24', '萤火_07', '拂晓_33',
  '雾中客_05', '夜航_28', '荆棘_16', '折光_21', '橘子汽水_10', '铁锈_30', '白昼_01', '风信_23',
  '野火_14', '深蓝_18', '半山_12', '迟暮_26', '云雀_03', '潮汐_29', '拾光_20', '无名_35',
];

function supplyGlowTexture() {
  const c = makeCanvas(128, 128);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,243,202,.95)');
  g.addColorStop(0.22, 'rgba(255,194,94,.62)');
  g.addColorStop(0.55, 'rgba(255,157,60,.18)');
  g.addColorStop(1, 'rgba(255,150,48,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return canvasTexture(c, { anisotropy: 1 });
}

export class Game {
  constructor({ renderer, scene, camera, world, view, fx, audio, ui }) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.world = world;
    this.view = view;
    this.fx = fx;
    this.audio = audio;
    this.ui = ui;
    this.sensitivity = 1.0;
    this.state = 'menu';
    this._preResumeState = 'playing';
    this.time = 0;
    this.elapsed = 0;
    this.envTime = 0;
    this.kills = 0;
    this.virtualAlive = 31;
    this.virtualKillsQueued = 0;
    this.nextVirtualKillAt = Infinity;
    this._nextBotSkirmishAt = Infinity;
    this._virtualSpacing = 5;
    this._virtualCursor = 0;
    this.totalParticipants = TOTAL_PARTICIPANTS;
    this.outsideZone = false;
    this.invulnerableUntil = 0;
    this.lastKillTime = -99;
    this.pings = [];
    this.supplies = [];
    this.zone = null;
    this.drop = null;
    this.resultData = null;
    this.nearSupply = null;
    this._nextStormSound = 0;
    this._nextBotSkirmishAt = Infinity;
    this._rng = Math.random;
    this._focus = new THREE.Vector3(0, 4, -14);
    this._menuLook = new THREE.Vector3(-4, 5.8, -14);
    this._keys = new Set();
    this._buildSupplyAssets();
    this._callbacks = {
      onEnemyShot: (bot, hit, end, dist, muzzle) => this.onEnemyShot(bot, hit, end, dist, muzzle),
      onPlayerHit: (amount, bot) => this.onPlayerHit(amount, bot),
      onBotKilled: (bot, cause) => this.onBotKilled(bot, cause),
    };
    this.bots = new BotManager(scene, world, audio, this._callbacks);
    this.player = new Player(this);
    this.sensitivity = 1.0;
    this.enterMenu(true);
  }

  getAliveTotal() {
    const includePlayer = this.player && this.player.alive && ['drop', 'playing', 'paused'].includes(this.state) ? 1 : 0;
    return includePlayer + this.virtualAlive + (this.bots ? this.bots.getAliveCount() : 0);
  }

  /* --------------------------- supply props --------------------------- */

  _buildSupplyAssets() {
    this._supplyGlowTex = supplyGlowTexture();
    this._supplyBodyMat = new THREE.MeshStandardMaterial({ vertexColors: true, color: 0xffffff, roughness: 0.57, metalness: 0.3 });
    this._supplyBeltMats = {
      supply: new THREE.MeshBasicMaterial({ color: 0xffb648, toneMapped: false }),
      death: new THREE.MeshBasicMaterial({ color: 0xff8d5c, toneMapped: false }),
    };
    const makeColored = (parts) => {
      const pos = []; const nor = []; const uv = []; const col = [];
      for (const p of parts) {
        const g = new THREE.BoxGeometry(p.w, p.h, p.d);
        g.translate(p.x, p.y, p.z);
        const ng = g.toNonIndexed();
        const pa = ng.attributes.position.array;
        const na = ng.attributes.normal.array;
        const ua = ng.attributes.uv.array;
        pos.push(...pa); nor.push(...na); uv.push(...ua);
        const c = new THREE.Color(p.color);
        const n = ng.attributes.position.count;
        for (let i = 0; i < n; i++) col.push(c.r, c.g, c.b);
        g.dispose(); ng.dispose();
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      geo.computeBoundingSphere();
      return geo;
    };
    const buildGeos = (bodyColor, lidColor) => {
      const bodyParts = [];
      const beltParts = [];
      const addBody = (w, h, d, color, x, y, z) => bodyParts.push({ w, h, d, color, x, y, z });
      const addBelt = (w, h, d, x, y, z) => beltParts.push({ w, h, d, x, y, z });
      addBody(0.88, 0.48, 0.66, bodyColor, 0, 0.28, 0);
      addBody(0.95, 0.105, 0.73, lidColor, 0, 0.565, 0);
      addBody(0.99, 0.026, 0.77, 0x1b2524, 0, 0.512, 0);
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          addBody(0.066, 0.53, 0.066, 0x1b2524, sx * 0.42, 0.29, sz * 0.305);
          addBody(0.09, 0.065, 0.09, 0x1b2524, sx * 0.42, 0.565, sz * 0.32);
        }
      }
      addBody(0.31, 0.2, 0.03, 0x1b2524, 0, 0.24, 0.342);
      addBody(0.24, 0.028, 0.055, 0x1b2524, 0, 0.635, 0.22);
      addBody(0.24, 0.028, 0.055, 0x1b2524, 0, 0.635, -0.22);
      addBelt(0.895, 0.055, 0.675, 0, 0.405, 0);
      addBelt(0.184, 0.184, 0.026, 0, 0.24, 0.362);
      beltParts[beltParts.length - 1].rz = Math.PI / 4;
      const beltGeos = beltParts.map((p) => {
        const g = new THREE.BoxGeometry(p.w, p.h, p.d);
        if (p.rz) g.rotateZ(p.rz);
        g.translate(p.x, p.y, p.z);
        return g;
      });
      return { body: makeColored(bodyParts), belt: mergeGeoms(beltGeos) };
    };
    this._supplyGeos = {
      supply: buildGeos(0x385244, 0x49685a),
      death: buildGeos(0x4e3c33, 0x684b3c),
    };
    this.supplyRoot = new THREE.Group();
    this.supplyRoot.name = 'Supplies';
    this.scene.add(this.supplyRoot);
  }

  _makeSupplyVisual(kind) {
    const g = new THREE.Group();
    const death = kind === 'death';
    const geos = death ? this._supplyGeos.death : this._supplyGeos.supply;
    const body = new THREE.Mesh(geos.body, this._supplyBodyMat);
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);
    const beltMesh = new THREE.Mesh(geos.belt, death ? this._supplyBeltMats.death : this._supplyBeltMats.supply);
    g.add(beltMesh);
    // Soft beacon glow makes unopened supplies readable in tall grass and interiors.
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: this._supplyGlowTex, color: death ? 0xffa178 : 0xffd28c, transparent: true, opacity: 0.58,
      depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    }));
    glow.position.y = 0.72;
    glow.scale.setScalar(1.45);
    g.add(glow);
    g.userData.glow = glow;
    return g;
  }

  _clearSupplies() {
    while (this.supplyRoot.children.length) this.supplyRoot.remove(this.supplyRoot.children[0]);
    this.supplies = [];
    this.nearSupply = null;
  }

  _addSupply(x, z, y, kind = 'supply') {
    const visual = this._makeSupplyVisual(kind);
    const group = new THREE.Group();
    group.add(visual);
    group.position.set(x, y, z);
    this.supplyRoot.add(group);
    const entry = {
      id: this.supplies.length,
      x, z, y, kind, opened: false, group, visual,
      phase: Math.random() * TAU,
    };
    this.supplies.push(entry);
    return entry;
  }

  _populateSupplies() {
    this._clearSupplies();
    for (const spot of this.world.lootSpots) {
      const gy = this.world.groundHeight(spot.x, spot.z, spot.y + 0.06, 0.62);
      const kind = spot.type?.kind === 'death' ? 'death' : 'supply';
      const e = this._addSupply(spot.x, spot.z, Math.max(gy, spot.y) + 0.012, kind);
      e.sourceKind = spot.type?.kind || 'yard';
      e.zone = spot.type?.zone || '';
    }
  }

  /* --------------------------- lifecycle --------------------------- */

  enterMenu(initial = false) {
    this.state = 'menu';
    this.player.releaseInputs();
    this._keys.clear();
    this.view.visible = false;
    this.world.hideZoneVisual();
    this.fx.clear();
    this._clearSupplies();
    if (this.bots) this.bots.clear();
    this.zone = null;
    this.outsideZone = false;
    this.pings = [];
    this.nearSupply = null;
    this.ui.setScope(false);
    this.ui.setMapOpen(false);
    this.ui.closeModal('pause');
    this.ui.closeModal('briefing');
    this.ui.setState('menu');
    this.ui.openScreen('menu');
    if (!initial && document.pointerLockElement) document.exitPointerLock?.();
    if (initial) {
      this.ui.el.result.classList.remove('is-active', 'is-win', 'is-lose');
    }
  }

  startDrop() {
    this.ui.closeScreen('result');
    this.ui.closeScreen('menu');
    this.ui.closeModal('pause');
    this.ui.closeModal('briefing');
    this.fx.clear();
    this.pings = [];
    this.kills = 0;
    this.time = 0;
    this.elapsed = 0;
    this.outsideZone = false;
    this.lastKillTime = -99;
    this.resultData = null;
    this.virtualAlive = 31;
    this.virtualKillsQueued = 0;
    this.nextVirtualKillAt = Infinity;
    this._virtualSpacing = 5;
    this._virtualCursor = 0;
    this._nextStormSound = 0;
    this.nearSupply = null;
    this.invulnerableUntil = 0;
    this._rng = mulberry32(((Date.now() ^ (Math.random() * 0xffffffff)) >>> 0) || 1);
    this.player.reset();
    this.view.visible = false;
    this.view.setWeapon('ar', false);
    this.ui.resetMatchUI();
    this._populateSupplies();
    this.bots.reset(0, this.player);
    this._initZone();
    const duration = 3.5;
    const s = this.world.start;
    this.drop = {
      elapsed: 0,
      duration,
      startAlt: 48,
      startX: s.x,
      startZ: s.z,
      targetY: this.player.pos.y,
      yaw: s.yaw,
      zoneName: '松林营地',
      landed: false,
    };
    this.state = 'drop';
    this.ui.setState('drop');
    this.ui.updateEffects(0, false);
    this.ui.updateHUD(this);
    this.audio.drop(duration);
  }

  _initZone() {
    const rng = this._rng;
    this.zone = {
      phaseIndex: 0,
      stage: 'wait',
      timer: ZONE_PHASES[0].wait,
      center: { x: 0, z: 1 },
      radius: 158,
      dps: ZONE_PHASES[0].dps,
      nextCenter: null,
      nextRadius: null,
    };
    this._pickNextCircle();
    this.world.setZoneVisual(this.zone.center, this.zone.radius);
  }

  _pickNextCircle() {
    const z = this.zone;
    const target = ZONE_PHASES[z.phaseIndex]?.radius;
    if (target === undefined) return;
    const maxDist = Math.max(0, (z.radius - target) * 0.82);
    const angle = this._rng() * TAU;
    const dist = Math.sqrt(this._rng()) * maxDist;
    z.nextCenter = { x: z.center.x + Math.cos(angle) * dist, z: z.center.z + Math.sin(angle) * dist };
    z.nextRadius = target;
  }

  _queueVirtualKills(phaseIndex) {
    const k = PHASE_VIRTUAL_KILLS[phaseIndex] || 0;
    if (k <= 0) return;
    const wasEmpty = this.virtualKillsQueued <= 0;
    this.virtualKillsQueued += k;
    const totalDur = ZONE_PHASES[phaseIndex].wait + ZONE_PHASES[phaseIndex].shrink;
    this._virtualSpacing = clamp((totalDur / (k + 0.8)) * 0.8, 2.6, 6.8);
    if (wasEmpty) this.nextVirtualKillAt = this.time + Math.min(3.3, this._virtualSpacing * 0.6);
  }

  _finishDrop() {
    const d = this.drop;
    const p = this.player;
    const gy = this.world.groundHeight(d.startX, d.startZ, d.targetY + 0.25, 0.5);
    p.pos.set(d.startX, gy, d.startZ);
    p.yaw = d.yaw;
    p.pitch = -0.035;
    p.velX = p.velZ = p.velY = 0;
    p.grounded = true;
    p.alive = true;
    p.eyeHeight = p.eyeStand;
    p.crouching = false;
    p.crouchToggled = false;
    p.aimHeld = false;
    p.aimActive = false;
    p.sprinting = false;
    this.view.visible = true;
    this.view.setWeapon('ar', false);
    this.camera.fov = WEAPONS.ar.hipFov;
    this.camera.updateProjectionMatrix();
    this.state = 'playing';
    this.time = 0;
    this.elapsed = 0;
    this.invulnerableUntil = 2.0;
    this.outsideZone = false;
    this._queueVirtualKills(0);
    this._nextBotSkirmishAt = this.time + randRange(this._rng, 14.5, 18.5);
    this.ui.setState('playing');
    this.ui.showBanner('DEPLOYMENT COMPLETE // 空降完成', '松林营地', '搜集补给，留意白圈 · 孤狼_01 已进入战场', 3400);
    this.ui.toast('已抵达松林营地', '靠近发光的补给箱，按 F 搜索物资', 'info');
    this.audio.land();
    this.fx.impact(new THREE.Vector3(p.pos.x, p.pos.y + 0.08, p.pos.z), new THREE.Vector3(0, 1, 0), 'ground', 2.1);
    this.ui.updateHUD(this);
  }

  pause() {
    if (this.state !== 'playing' && this.state !== 'drop') return;
    this._preResumeState = this.state;
    this.state = 'paused';
    this.player.releaseInputs();
    this._keys.clear();
    this.nearSupply = null;
    this.ui.setInteraction(null);
    this.ui.setScope(false);
    this.ui.setMapOpen(false);
    this.ui.updatePauseStats(this);
    this.ui.openModal('pause');
    this.ui.setState('paused');
  }

  resume() {
    if (this.state !== 'paused') return;
    this.state = this._preResumeState || 'playing';
    this.audio.resume();
    this.ui.closeModal('pause');
    this.ui.setState(this.state);
    if (this.state === 'playing') this.invulnerableUntil = Math.max(this.invulnerableUntil, this.time + 0.9);
  }

  /* --------------------------- input bridge --------------------------- */

  setKeys(keys) {
    this._keys = keys;
  }

  onKeyDown(code, event) {
    if (this.state !== 'playing') return;
    const p = this.player;
    if (code === 'KeyR') { p.startReload(); return; }
    if (code === 'KeyH') {
      if (p.startHeal()) this.ui.healPulse();
      return;
    }
    if (code === 'KeyF') { this.interact(); return; }
    if (code === 'KeyM') {
      this.ui.setMapOpen(!this.ui.mapOpen);
      if (this.ui.mapOpen) this.ui.updateMaps(this, true);
      return;
    }
    if (code === 'Digit1') { p.requestSwitch('ar', this.time); return; }
    if (code === 'Digit2') { p.requestSwitch('sniper', this.time); return; }
    if (code === 'KeyC') { p.toggleCrouch(); return; }
    if (code === 'Space') { p.tryJump(); return; }
    void event;
  }

  triggerDown(button) {
    if (this.state !== 'playing') return;
    if (button === 0) this.player.triggerDown(this.time);
    else if (button === 2) this.player.setAim(true);
  }

  triggerUp(button) {
    if (button === 0) this.player.triggerUp();
    else if (button === 2) this.player.setAim(false);
  }

  look(dx, dy) {
    if (this.state !== 'playing' || this.ui.mapOpen) return;
    this.player.addLook(dx, dy);
  }

  wheel(deltaY) {
    if (this.state !== 'playing' || this.ui.mapOpen) return;
    this.player.requestNextWeapon(deltaY > 0 ? 1 : -1, this.time);
  }

  /* --------------------------- supplies & feedback --------------------------- */

  interact() {
    if (this.state !== 'playing' || !this.nearSupply || !this.player.alive) return;
    this.openSupply(this.nearSupply);
  }

  openSupply(s) {
    if (!s || s.opened) return;
    s.opened = true;
    this.supplyRoot.remove(s.group);
    this.nearSupply = null;
    this.ui.setInteraction(null);
    const p = this.player;
    const rewards = [];
    const addAmmo = (id, amount) => {
      const w = WEAPONS[id];
      const a = p.weapons[id];
      const take = Math.min(amount, w.maxReserve - a.reserve);
      if (take > 0) {
        a.reserve += take;
        rewards.push(`${w.ammoLabel.replace(' MM', '')}mm 弹药 ×${take}`);
      }
    };
    const addMed = (count) => {
      if (p.medkits >= 5) return;
      const take = Math.min(count, 5 - p.medkits);
      p.medkits += take;
      rewards.push(`急救包 ×${take}`);
    };
    if (s.kind === 'death') {
      addAmmo('ar', randInt(this._rng, 24, 36));
      addAmmo('sniper', randInt(this._rng, 5, 8));
      addMed(1);
    } else if (s.sourceKind === 'starter') {
      addAmmo('ar', 30);
      addAmmo('sniper', 6);
      addMed(1);
    } else {
      addAmmo('ar', randInt(this._rng, 24, 36));
      addAmmo('sniper', randInt(this._rng, 4, 8));
      if (this._rng() < (s.sourceKind === 'house' ? 0.68 : 0.52)) addMed(1);
      if (rewards.length === 0) addMed(1);
    }
    if (rewards.length === 0) {
      this.ui.toast('补给箱已搜空', '弹药与急救包都已达到携带上限', 'info');
    } else {
      this.ui.toast('获得补给', rewards.join(' · '), 'loot');
    }
    this.audio.pickup();
    const gp = new THREE.Vector3(s.x, s.y + 0.52, s.z);
    this.fx.impact(gp, new THREE.Vector3(0, 1, 0), 'metal', 1.1);
    this.ui.updateHUD(this);
  }

  onEnemyShot(bot, hit, end, dist, muzzle) {
    if (this.state !== 'playing') return;
    this.fx.tracer(muzzle, end, { color: 0xffb162, radius: dist > 45 ? 0.017 : 0.012, life: 0.105 });
    this.pings.push({ x: bot.pos.x, z: bot.pos.z, life: 2.6, maxLife: 2.6, alpha: 1 });
    if (this.pings.length > 24) this.pings.shift();
  }

  onPlayerHit(amount, bot) {
    if (this.state !== 'playing' || !this.player.alive) return;
    const applied = this.player.applyDamage(amount, 'bot', bot);
    if (applied <= 0) return;
    this.audio.hurt();
    this.player.shake(0.032, 0.26);
    // Direction indicator: CSS rotation clockwise from "up" to the attacker.
    const dx = bot.pos.x - this.player.pos.x;
    const dz = bot.pos.z - this.player.pos.z;
    const targetYaw = Math.atan2(-dx, -dz);
    const rel = wrapAngle(this.player.yaw - targetYaw);
    this.ui.flashDamage(rel);
    if (this.state === 'playing') this.ui.setLowHealthFlag(this.player.health / this.player.maxHealth < 0.3);
  }

  onBotKilled(bot, cause) {
    if (cause === 'player') {
      this.kills++;
      this.lastKillTime = this.time;
      this.ui.addKillFeed({ killer: '孤狼_01', victim: bot.name, weapon: this.player.cfg.name.split(' ')[0], you: true });
    } else if (cause === 'zone') {
      this.ui.addKillFeed({ victim: bot.name, zone: true });
    } else if (cause === 'raider') {
      this.ui.addKillFeed({
        killer: bot.killerName || '掠夺者', victim: bot.name,
        weapon: bot.killerWeapon || 'R-7', you: false, virtual: false,
      });
    }
    const gy = this.world.groundHeight(bot.pos.x, bot.pos.z, bot.pos.y + 0.08, 0.62);
    this._addSupply(bot.pos.x, bot.pos.z, gy + 0.012, 'death');
  }

  onPlayerHitBot(bot, result, hitInfo, damage) {
    const kind = result.killed ? 'kill' : hitInfo.part === 'head' ? 'head' : 'body';
    this.audio.hit(kind);
    this.ui.showHitmarker(kind);
    this.ui.addDamageNumber(hitInfo.point.clone(), result.dealt, hitInfo.part, result.killed, this.camera);
    this.fx.impact(hitInfo.point, null, 'bot', hitInfo.part === 'head' ? 1.25 : 0.9);
  }

  onPlayerDeath(kind, source) {
    if (this.state === 'result') return;
    this.finishMatch(false, { kind, bot: source });
  }

  onWeaponSwitched(id) {
    // UI refreshes automatically on the next frame; hook kept for future weapon charms / haptics.
    void id;
  }

  _eliminateVirtual() {
    if (this.virtualAlive <= 0) return;
    this.virtualAlive--;
    const victim = VIRTUAL_NAMES[this._virtualCursor % VIRTUAL_NAMES.length];
    this._virtualCursor++;
    const zoneDeath = this._rng() < 0.42 || this.zone.stage === 'final' || this.zone.stage === 'shrink';
    const killer = VIRTUAL_NAMES[(this._virtualCursor + 7 + Math.floor(this._rng() * 9)) % VIRTUAL_NAMES.length];
    this.ui.addKillFeed({
      killer, victim, zone: zoneDeath, virtual: true,
      weapon: pick(this._rng, ['R-7', 'K-98', 'V-9', 'M-17']),
    });
  }

  _updateVirtuals(dt) {
    if (this.virtualAlive <= 0 || this.virtualKillsQueued <= 0) return;
    if (this.time >= this.nextVirtualKillAt) {
      const spacing = this.zone.stage === 'final' ? 0.85 : this._virtualSpacing;
      this._eliminateVirtual();
      this.virtualKillsQueued--;
      this.nextVirtualKillAt = this.time + spacing * (0.82 + this._rng() * 0.36);
    }
    void dt;
  }

  /**
   * Off-screen raider skirmishes keep the battle royale population believable:
   * distant AI opponents trade fire while the player is busy elsewhere, tapering
   * the live bots down to a tense, readable final circle (at most four survivors).
   */
  _updateBotAttrition() {
    if (this.time < this._nextBotSkirmishAt) return;
    const alive = this.bots.aliveBots();
    if (alive.length <= 4) {
      this._nextBotSkirmishAt = Infinity;
      return;
    }
    const p = this.player;
    const fx = -Math.sin(p.yaw);
    const fz = -Math.cos(p.yaw);
    let victim = null;
    let bestScore = -Infinity;
    let victimDist = 0;
    let victimDot = 0;
    for (const b of alive) {
      const dx = b.pos.x - p.pos.x;
      const dz = b.pos.z - p.pos.z;
      const dist = Math.hypot(dx, dz);
      const dot = dist > 0.1 ? (dx * fx + dz * fz) / dist : 1;
      const visibleClose = dist < 95 && dot > 0.25;
      const score = dist + (visibleClose ? -120 : 0) + (b.hp < 60 ? -12 : 0);
      if (score > bestScore) {
        bestScore = score;
        victim = b;
        victimDist = dist;
        victimDot = dot;
      }
    }
    // Do not make an opponent drop dead right in front of the player's eyes.
    if (!victim || (victimDist < 26 && victimDot > 0.25 && this.zone.stage !== 'final')) {
      this._nextBotSkirmishAt = this.time + 1.4;
      return;
    }
    if (victimDist < 16 && victimDot > 0.5) {
      this._nextBotSkirmishAt = this.time + 1.0;
      return;
    }
    const others = alive.filter((b) => b !== victim);
    const rng = this._rng;
    const killer = others[Math.floor(rng() * others.length)];
    victim.killerName = killer ? killer.name : '掠夺者';
    victim.killerWeapon = pick(rng, ['R-7', 'K-98', 'V-9', 'M-17']);
    this.bots._kill(victim, 'raider', this.time);
    const z = this.zone;
    const interval = Math.max(4.6, 15.0 - z.phaseIndex * 1.3) * randRange(rng, 0.86, 1.14);
    this._nextBotSkirmishAt = this.time + interval;
  }

  /* --------------------------- simulation --------------------------- */

  _updateZone(dt) {
    const z = this.zone;
    if (!z) return;
    if (z.stage === 'wait') {
      z.timer -= dt;
      if (z.timer <= 0) {
        const cfg = ZONE_PHASES[z.phaseIndex];
        z.stage = 'shrink';
        z.timer = cfg.shrink;
        z.shrinkDuration = cfg.shrink;
        z.from = { x: z.center.x, z: z.center.z, radius: z.radius };
        this.audio.zoneAlert();
        this.ui.showBanner(`PHASE ${String(z.phaseIndex + 1).padStart(2, '0')} // 缩圈警告`, '安全区正在缩小', '远离蓝色边界，向白色安全区转移', 3200, true);
      }
    } else if (z.stage === 'shrink') {
      z.timer -= dt;
      const p = clamp(1 - z.timer / z.shrinkDuration, 0, 1);
      z.center.x = lerp(z.from.x, z.nextCenter.x, p);
      z.center.z = lerp(z.from.z, z.nextCenter.z, p);
      z.radius = lerp(z.from.radius, z.nextRadius, p);
      if (z.timer <= 0) {
        z.center = { x: z.nextCenter.x, z: z.nextCenter.z };
        z.radius = z.nextRadius;
        z.phaseIndex++;
        if (z.phaseIndex >= ZONE_PHASES.length) {
          z.stage = 'final';
          z.timer = 0;
          z.nextCenter = null;
          z.nextRadius = null;
          z.dps = 32;
          this.audio.zoneAlert();
          this.ui.showBanner('FINAL CIRCLE // 最终决战', '最后的安全区', '毒圈伤害大幅提升，活到最后的人就是你', 3600, true);
        } else {
          const cfg = ZONE_PHASES[z.phaseIndex];
          z.stage = 'wait';
          z.timer = cfg.wait;
          z.dps = cfg.dps;
          this._pickNextCircle();
          this._queueVirtualKills(z.phaseIndex);
          this.audio.zoneAlert();
          this.ui.showBanner(`PHASE ${String(z.phaseIndex + 1).padStart(2, '0')} // 新安全区`, '新的安全区已刷新', '查看小地图，向白色圆圈内转移', 3200, false);
        }
      }
    }
    this.world.setZoneVisual(z.center, z.radius);
  }

  _updatePlaying(dt) {
    this.time += dt;
    this.elapsed += dt;
    const p = this.player;
    p.update(dt, this.time, this._keys);
    if (this.state !== 'playing') return;
    this._updateZone(dt);
    const z = this.zone;
    const dist = Math.hypot(p.pos.x - z.center.x, p.pos.z - z.center.z);
    this.outsideZone = dist > z.radius;
    if (this.outsideZone && p.alive) {
      const applied = p.applyDamage(z.dps * dt, 'zone', null);
      if (applied > 0 && this.state === 'playing' && this.time >= this._nextStormSound) {
        this.audio.stormTick();
        this._nextStormSound = this.time + 0.95;
      }
      if (this.state !== 'playing') return;
    }
    this.bots.update(dt, this.time, p, z);
    if (this.state !== 'playing') return;
    this._updateVirtuals(dt);
    this._updateBotAttrition();
    this._updateSuppliesAndPings(dt);
    // Victory check.
    if (p.alive && this.virtualAlive <= 0 && this.bots.getAliveCount() <= 0) {
      this.finishMatch(true, { kind: 'victory' });
      return;
    }
    this.ui.setLowHealthFlag(p.alive && p.health / p.maxHealth < 0.3);
    this.ui.updateEffects(dt, this.outsideZone);
    this.ui.updateHUD(this);
  }

  _updateSuppliesAndPings(dt) {
    for (const ping of this.pings) {
      ping.life -= dt;
      ping.alpha = clamp(ping.life / 1.25, 0, 1);
    }
    if (this.pings.some((x) => x.life <= 0)) this.pings = this.pings.filter((x) => x.life > 0);
    const p = this.player;
    if (!p.alive) {
      this.nearSupply = null;
      this.ui.setInteraction(null);
      return;
    }
    let best = null;
    let bestD = 2.55 * 2.55;
    for (const s of this.supplies) {
      if (s.opened) continue;
      const dx = s.x - p.pos.x;
      const dz = s.z - p.pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD && Math.abs((s.y + 0.4) - (p.pos.y + 0.9)) < 2.3) {
        // Do not show a prompt for a crate on the opposite side of a wall.
        if (d2 > 0.8) {
          const eye = new THREE.Vector3(p.pos.x, p.pos.y + 1.15, p.pos.z);
          const target = new THREE.Vector3(s.x, s.y + 0.45, s.z);
          if (this.world.isLineBlocked(eye, target)) continue;
        }
        bestD = d2;
        best = s;
      }
    }
    this.nearSupply = best;
    if (best) {
      this.ui.setInteraction({
        title: best.kind === 'death' ? '搜索掠夺者补给' : '打开补给箱',
        sub: best.kind === 'death' ? 'RAIDER CACHE · PRESS F' : 'SUPPLY CACHE · PRESS F',
        locked: false,
      });
    } else {
      this.ui.setInteraction(null);
    }
  }

  finishMatch(win, info = {}) {
    if (this.state === 'result') return;
    const p = this.player;
    const aliveEnemies = this.virtualAlive + this.bots.getAliveCount();
    const placement = win ? 1 : clamp(aliveEnemies + 1, 2, TOTAL_PARTICIPANTS);
    const shots = p.stats.shots;
    const accuracy = shots > 0 ? Math.round((p.stats.hits / shots) * 100) : 0;
    const kills = this.kills;
    const time = this.elapsed;
    let grade = 'C';
    if (win) grade = 'S';
    else if (kills >= 6 || placement <= 3) grade = 'A';
    else if (kills >= 2 || placement <= 12) grade = 'B';
    let tag, title, sub;
    if (win) {
      tag = 'WINNER · 最后的幸存者';
      title = '孤岛之王';
      sub = '今夜，最后圈只属于你。';
    } else if (info.kind === 'zone') {
      tag = placement <= 8 ? '距离登顶只差一步' : '毒圈无情';
      title = '被毒圈吞噬';
      sub = '留意白圈与倒计时，提前转移才能活到最后。';
    } else if (placement <= 3) {
      tag = '虽败犹荣';
      title = '与胜利擦肩而过';
      sub = '下一次，把最后的圈留给自己。';
    } else {
      tag = kills >= 3 ? '战至最后' : '奋战到底';
      title = '止步于此';
      sub = '调整呼吸，下一局从空降开始。';
    }
    const data = {
      win, placement, total: TOTAL_PARTICIPANTS, kills, damage: p.stats.damageDealt,
      accuracy, time, grade, tag, title, sub, shots, hits: p.stats.hits, kind: info.kind || 'victory',
    };
    this.resultData = data;
    this.state = 'result';
    this.outsideZone = false;
    p.releaseInputs();
    this._keys.clear();
    this.view.visible = false;
    this.ui.setScope(false);
    this.ui.setMapOpen(false);
    this.ui.setInteraction(null);
    this.ui.setLowHealthFlag(false);
    this.ui.updateEffects(0.5, false);
    this.ui.showResult(data);
    this.ui.setState('result');
    if (win) this.audio.victory(); else this.audio.defeat();
    if (document.pointerLockElement) document.exitPointerLock?.();
    this.onResult?.(data);
  }

  /* --------------------------- camera & per-frame update --------------------------- */

  _updateMenuCamera() {
    const t = this.envTime;
    const a = 0.82 + Math.sin(t * 0.045) * 0.2;
    const r = 121 + Math.sin(t * 0.065) * 3.2;
    this.camera.position.set(Math.sin(a) * r, 33.5 + Math.sin(t * 0.12) * 1.2, Math.cos(a) * r);
    this._menuLook.set(-4 + Math.sin(t * 0.032) * 2.2, 5.8, -15 + Math.sin(t * 0.04) * 2);
    this.camera.lookAt(this._menuLook);
    if (Math.abs(this.camera.fov - 52) > 0.01) {
      this.camera.fov = 52;
      this.camera.updateProjectionMatrix();
    }
    this._focus.set(0, 4, -16);
  }

  _updateDrop(rawDt) {
    const d = this.drop;
    const dt = Math.min(rawDt, 0.06);
    d.elapsed += dt;
    const t = clamp(d.elapsed / d.duration, 0, 1);
    const remain = Math.pow(1 - t, 1.58);
    const altitude = d.startAlt * remain;
    const sway = Math.sin(t * Math.PI * 2.0) * 0.8 * (1 - t);
    const yaw = d.yaw - Math.sin(t * Math.PI) * 0.13;
    const pitch = lerp(-0.3, -0.035, smoothstep(0, 1, t));
    this.camera.position.set(d.startX + sway, d.targetY + this.player.eyeStand + altitude, d.startZ + Math.cos(t * Math.PI) * 0.45 * (1 - t));
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.set(pitch, yaw, Math.sin(t * Math.PI * 3) * 0.006 * (1 - t), 'YXZ');
    const fov = lerp(81, 74, t);
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    this.player.yaw = yaw;
    this.ui.setDrop(t, altitude, d.zoneName, remain > 0.58 ? '自由落体' : '开伞减速 · 准备着陆');
    this.ui.updateEffects(dt, false);
    this.ui.updateHUD(this);
    if (t >= 1) this._finishDrop();
  }

  update(rawDt) {
    this.envTime += rawDt;
    switch (this.state) {
      case 'menu':
        this._updateMenuCamera();
        break;
      case 'drop':
        this._updateDrop(rawDt);
        break;
      case 'playing':
        this._updatePlaying(Math.min(rawDt, 0.05));
        break;
      case 'paused':
        break;
      case 'result':
        this.fx.update(Math.min(rawDt, 0.05));
        break;
      default:
        break;
    }
    // Supply beacon breathing in every gameplay state.
    if (this.state === 'playing' || this.state === 'drop' || this.state === 'paused') {
      for (const s of this.supplies) {
        if (s.opened || !s.visual.userData.glow) continue;
        const g = s.visual.userData.glow;
        const pulse = 0.5 + 0.5 * Math.sin(this.envTime * 2.1 + s.phase);
        g.material.opacity = 0.38 + pulse * 0.32;
        const sc = 1.3 + pulse * 0.3;
        g.scale.setScalar(sc);
        s.visual.rotation.y = Math.sin(this.envTime * 0.55 + s.phase) * 0.035;
      }
    }
    // Focus the shadow cascade on the area the player is looking at.
    if (this.state === 'menu') {
      this._focus.set(0, 4, -16);
    } else if (this.state === 'drop') {
      const d = this.drop;
      this._focus.set(d.startX + 4, d.targetY + 2, d.startZ - 12);
    } else if (this.state === 'playing' || (this.state === 'paused' && this._preResumeState === 'playing')) {
      const p = this.player;
      this._focus.set(p.pos.x - Math.sin(p.yaw) * 11, p.pos.y + 1.5, p.pos.z - Math.cos(p.yaw) * 11);
    }
    this.world.update(rawDt, this.envTime, this.camera, this._focus);
    if (this.zone && this.world.zoneWall.visible) {
      if (this.outsideZone && this.state === 'playing') this.world.setZoneIntensity(1.12);
      else this.world.setZoneIntensity(lerp(0.24, 0.8, clamp((this.zone.radius - 1.5) / 36, 0, 1)));
    }
    if (this.state === 'playing' || this.state === 'drop') this.fx.update(rawDt);
  }
}
