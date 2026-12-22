import * as THREE from './vendor/three.module.js';
import { WEAPONS, WEAPON_ORDER } from './weapons.js';
import {
  clamp, lerp, damp, wrapAngle, randRange, normalRandom,
} from './utils.js';
import { PLAY_RADIUS } from './world.js';

const DEG = Math.PI / 180;
const UP = new THREE.Vector3(0, 1, 0);

export class Player {
  constructor(game) {
    this.game = game;
    this.world = game.world;
    this.camera = game.camera;
    this.view = game.view;
    this.audio = game.audio;
    this.pos = new THREE.Vector3(this.world.start.x, this.world.start.y, this.world.start.z);
    this.yaw = this.world.start.yaw;
    this.pitch = -0.02;
    this.roll = 0;
    this.radius = 0.36;
    this.standHeight = 1.82;
    this.crouchHeight = 1.2;
    this.eyeStand = 1.68;
    this.eyeCrouch = 1.05;
    this.eyeHeight = this.eyeStand;
    this.velX = 0; this.velZ = 0; this.velY = 0;
    this.grounded = true;
    this.crouchToggled = false;
    this.crouching = false;
    this.sprinting = false;
    this.moving = false;
    this.moveSpeed = 0;
    this.localForward = 0;
    this.localStrafe = 0;
    this.bobPhase = 0;
    this.landOffset = 0;
    this.stepDist = 0;
    this.stepSide = 0;
    this.alive = true;
    this.maxHealth = 100;
    this.health = 100;
    this.armorReduction = 0.25;
    this.medkits = 2;
    this.weapons = {};
    for (const id of WEAPON_ORDER) {
      this.weapons[id] = { mag: WEAPONS[id].magSize, reserve: WEAPONS[id].initialReserve };
    }
    this.current = 'ar';
    this.nextFire = 0;
    this.triggerHeld = false;
    this.triggerPressed = false;
    this.aimHeld = false;
    this.aimActive = false;
    this.scoped = false;
    this.reloading = null;
    this.healing = null;
    this.switching = null;
    this.bloom = 0;
    this.spreadDeg = 1;
    this.forceNoSprintUntil = 0;
    this.shakeTime = 0;
    this.shakeMag = 0;
    this.shakePhase = 0;
    this.lastShotAt = -99;
    this.stats = { shots: 0, hits: 0, headshots: 0, damageDealt: 0, damageTaken: 0 };
    this._prevFireHeld = false;
    this._rng = Math.random;
  }

  reset() {
    const s = this.world.start;
    this.pos.set(s.x, this.world.groundHeight(s.x, s.z, s.y + 0.1, 0.5), s.z);
    this.yaw = s.yaw;
    this.pitch = -0.02;
    this.roll = 0;
    this.velX = this.velZ = this.velY = 0;
    this.grounded = true;
    this.crouchToggled = false;
    this.crouching = false;
    this.sprinting = false;
    this.moving = false;
    this.moveSpeed = 0;
    this.bobPhase = 0;
    this.landOffset = 0;
    this.eyeHeight = this.eyeStand;
    this.alive = true;
    this.health = this.maxHealth;
    this.medkits = 2;
    this.armorReduction = 0.25;
    for (const id of WEAPON_ORDER) {
      this.weapons[id] = { mag: WEAPONS[id].magSize, reserve: WEAPONS[id].initialReserve };
    }
    this.current = 'ar';
    this.nextFire = 0;
    this.triggerHeld = false;
    this.triggerPressed = false;
    this.aimHeld = false;
    this.aimActive = false;
    this.scoped = false;
    this.reloading = null;
    this.healing = null;
    this.switching = null;
    this.bloom = 0;
    this.spreadDeg = 1;
    this.forceNoSprintUntil = 0;
    this.shakeTime = 0;
    this.landOffset = 0;
    this.stepDist = 0;
    this.lastShotAt = -99;
    this.stats = { shots: 0, hits: 0, headshots: 0, damageDealt: 0, damageTaken: 0 };
    this.view.setWeapon('ar', false);
    this.camera.fov = WEAPONS.ar.hipFov;
    this.camera.updateProjectionMatrix();
  }

  get cfg() {
    return WEAPONS[this.current];
  }

  get ammo() {
    return this.weapons[this.current];
  }

  get reloadProgress() {
    return this.reloading ? clamp(this.reloading.elapsed / this.reloading.duration, 0, 1) : 0;
  }

  get healProgress() {
    return this.healing ? clamp(this.healing.elapsed / this.healing.duration, 0, 1) : 0;
  }

  releaseInputs() {
    this.triggerHeld = false;
    this.triggerPressed = false;
    this.aimHeld = false;
    this.velX = 0;
    this.velZ = 0;
  }

  addLook(dx, dy) {
    if (!this.alive) return;
    let sens = 0.00185 * this.game.sensitivity;
    if (this.aimActive) sens *= this.cfg.scope ? 0.36 : 0.76;
    this.yaw -= dx * sens;
    this.pitch -= dy * sens;
    this.pitch = clamp(this.pitch, -1.36, 1.36);
    this.view.addLook(dx * sens * 45, dy * sens * 45);
  }

  triggerDown(now = null) {
    if (!this.alive) return;
    this.triggerHeld = true;
    this.triggerPressed = true;
    if (this.healing) this.cancelHeal('射击中断了治疗');
  }

  triggerUp() {
    this.triggerHeld = false;
  }

  setAim(held) {
    this.aimHeld = held;
  }

  toggleCrouch() {
    this.crouchToggled = !this.crouchToggled;
  }

  tryJump() {
    if (!this.alive) return;
    if (this.crouchToggled) this.crouchToggled = false;
    if (this.crouching) return;
    if (this.grounded) {
      this.velY = 5.95;
      this.grounded = false;
      this.landOffset = 0.02;
      this.audio.jump();
    }
  }

  requestSwitch(id, now) {
    if (!this.alive || !WEAPON_ORDER.includes(id)) return;
    if (this.switching) return;
    if (id === this.current) return;
    if (this.reloading) this.cancelReload();
    if (this.healing) this.cancelHeal('切换武器中断了治疗');
    this.current = id;
    this.switching = { elapsed: 0, duration: 0.37, id };
    this.triggerHeld = false;
    this.triggerPressed = false;
    this.bloom = 0;
    this.nextFire = now + 0.2;
    this.view.setWeapon(id, true);
    this.audio.weaponSwitch();
    this.game.onWeaponSwitched(id);
  }

  requestNextWeapon(dir, now) {
    const i = WEAPON_ORDER.indexOf(this.current);
    const n = (i + dir + WEAPON_ORDER.length) % WEAPON_ORDER.length;
    this.requestSwitch(WEAPON_ORDER[n], now);
  }

  cancelReload() {
    if (!this.reloading) return;
    this.reloading = null;
    this.view.releaseMagnitude();
  }

  startReload() {
    if (!this.alive || this.reloading || this.switching || this.healing) return false;
    const a = this.ammo;
    const cfg = this.cfg;
    if (a.mag >= cfg.magSize) return false;
    if (a.reserve <= 0) {
      this.game.ui.toast('弹药耗尽', '按 1 / 2 切换武器，或打开补给箱补充', 'warn');
      return false;
    }
    const empty = a.mag === 0;
    this.reloading = {
      elapsed: 0,
      duration: empty ? cfg.reloadEmptyTime : cfg.reloadTime,
      empty,
      weapon: this.current,
    };
    this.triggerHeld = false;
    this.audio.reloadStart(this.reloading.duration, empty);
    return true;
  }

  finishReload() {
    const r = this.reloading;
    if (!r) return;
    this.reloading = null;
    const cfg = WEAPONS[r.weapon];
    const a = this.weapons[r.weapon];
    const take = Math.min(cfg.magSize - a.mag, a.reserve);
    a.mag += take;
    a.reserve -= take;
    this.game.onReloadFinished?.(take);
  }

  startHeal() {
    if (!this.alive || this.healing || this.switching) return false;
    if (this.health >= this.maxHealth) {
      this.game.ui.toast('生命值已满', '无需使用急救包', 'info');
      return false;
    }
    if (this.medkits <= 0) {
      this.game.ui.toast('没有急救包', '打开补给箱有机会获得急救包', 'warn');
      return false;
    }
    if (this.reloading) this.cancelReload();
    this.healing = { elapsed: 0, duration: 1.65 };
    this.triggerHeld = false;
    this.audio.heal();
    this.game.ui.healPulse?.();
    return true;
  }

  cancelHeal(message = null) {
    if (!this.healing) return;
    this.healing = null;
    if (message) this.game.ui.toast('治疗已中断', message, 'info');
  }

  finishHeal() {
    if (!this.healing) return;
    this.healing = null;
    if (this.medkits > 0) {
      this.medkits--;
      const before = this.health;
      this.health = Math.min(this.maxHealth, this.health + 60);
      this.game.ui.toast('已使用急救包', `生命值 +${Math.round(this.health - before)}`, 'heal');
      this.game.onHealFinished?.();
    }
  }

  shake(mag, time = 0.24) {
    this.shakeMag = Math.max(this.shakeMag, mag);
    this.shakeTime = Math.max(this.shakeTime, time);
  }

  applyDamage(amount, kind = 'bot', source = null) {
    if (!this.alive || this.game.state !== 'playing') return 0;
    if (this.game.invulnerableUntil && this.game.time < this.game.invulnerableUntil) return 0;
    let dmg = amount;
    if (kind === 'bot') dmg *= (1 - this.armorReduction);
    dmg = Math.max(0, dmg);
    this.health = Math.max(0, this.health - dmg);
    this.stats.damageTaken += dmg;
    if (this.health <= 0) {
      this.alive = false;
      this.game.onPlayerDeath(kind, source);
    }
    return dmg;
  }

  _surfaceUnderfoot() {
    const terrain = this.world.heightAt(this.pos.x, this.pos.z);
    return this.pos.y > terrain + 0.07 ? 'concrete' : 'ground';
  }

  update(dt, now, keys) {
    if (!this.alive) return;
    const cfg = this.cfg;
    const a = this.ammo;
    // --- timers / channeled actions ---
    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
      this.shakePhase += dt * 74;
    } else {
      this.shakeMag = damp(this.shakeMag, 0, 9, dt);
    }
    if (this.reloading) {
      this.reloading.elapsed += dt;
      if (this.reloading.elapsed >= this.reloading.duration) this.finishReload();
      // A reload is cancelled if the player switches weapons; movement is allowed.
    }
    if (this.switching) {
      this.switching.elapsed += dt;
      if (this.switching.elapsed >= this.switching.duration) this.switching = null;
    }
    // --- stance & movement intent ---
    const ctrlHeld = keys.has('ControlLeft') || keys.has('ControlRight');
    this.crouching = ctrlHeld || this.crouchToggled;
    this.eyeHeight = damp(this.eyeHeight, this.crouching ? this.eyeCrouch : this.eyeStand, 12, dt);
    const fwd = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
    const str = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
    this.localForward = fwd;
    this.localStrafe = str;
    const wantsMove = fwd !== 0 || str !== 0;
    const shiftHeld = keys.has('ShiftLeft') || keys.has('ShiftRight');
    this.aimActive = this.aimHeld && !this.switching && !this.healing && !this.reloading;
    this.sprinting = shiftHeld && fwd > 0 && !this.crouching && !this.aimActive && !this.healing
      && !this.switching && now >= this.forceNoSprintUntil;
    let speed = 4.9;
    if (this.aimActive) speed = 3.05;
    else if (this.crouching) speed = 2.55;
    else if (this.sprinting) speed = 7.6;
    if (this.healing) speed = Math.min(speed, 1.6);
    const fx = -Math.sin(this.yaw);
    const fz = -Math.cos(this.yaw);
    const rx = Math.cos(this.yaw);
    const rz = -Math.sin(this.yaw);
    let mx = fx * fwd + rx * str;
    let mz = fz * fwd + rz * str;
    const ml = Math.hypot(mx, mz);
    if (ml > 1e-5) { mx /= ml; mz /= ml; }
    const accel = this.grounded ? 13 : 3.2;
    this.velX = damp(this.velX, mx * speed, accel, dt);
    this.velZ = damp(this.velZ, mz * speed, accel, dt);
    if (this.grounded && wantsMove && this.healing) {
      // Moving cancels channeled healing.
      if (this.healing.elapsed > 0.18) this.cancelHeal('进行移动会中断治疗，请保持静止');
    }
    // --- horizontal collision ---
    const collHeight = this.crouching ? this.crouchHeight : this.standHeight;
    const oldX = this.pos.x;
    const oldZ = this.pos.z;
    const dx = this.velX * dt;
    const dz = this.velZ * dt;
    let moved = 0;
    if (Math.abs(dx) + Math.abs(dz) > 1e-6) {
      moved = this.world.resolveMovement(this.pos, dx, dz, this.radius, collHeight);
    }
    // Soft world boundary: stay on the island and out of deep water.
    const rad = Math.hypot(this.pos.x, this.pos.z);
    if (rad > PLAY_RADIUS) {
      const k = PLAY_RADIUS / rad;
      this.pos.x *= k;
      this.pos.z *= k;
    }
    if (this.world.heightAt(this.pos.x, this.pos.z) < -0.42) {
      this.pos.x = oldX;
      this.pos.z = oldZ;
      this.velX = 0;
      this.velZ = 0;
      moved = 0;
    }
    // If fully blocked, bleed off velocity so we don't stick to walls.
    const intended = Math.hypot(dx, dz);
    if (intended > 0.001 && moved < intended * 0.15) {
      this.velX *= 0.2;
      this.velZ *= 0.2;
    }
    // --- vertical motion ---
    let landedHard = 0;
    if (this.grounded) {
      const ground = this.world.groundHeight(this.pos.x, this.pos.z, this.pos.y + 0.02, 0.5);
      if (this.pos.y - ground > 0.52) {
        this.grounded = false;
        this.velY = 0;
      } else {
        // Smoothly ride small terrain elevation changes; snap for steps.
        const diff = ground - this.pos.y;
        if (diff > 0.001) this.pos.y = ground;
        else if (diff < -0.001) this.pos.y = damp(this.pos.y, ground, 22, dt);
        if (Math.abs(this.pos.y - ground) < 0.004) this.pos.y = ground;
        this.velY = 0;
      }
    } else {
      this.velY -= 18.2 * dt;
      const prevY = this.pos.y;
      this.pos.y += this.velY * dt;
      const ground = this.world.groundHeight(this.pos.x, this.pos.z, Math.max(prevY, this.pos.y) + 0.06, 0.1);
      if (this.pos.y <= ground) {
        landedHard = -this.velY;
        this.pos.y = ground;
        this.velY = 0;
        this.grounded = true;
        if (landedHard > 3.2) {
          this.landOffset -= Math.min(0.16, landedHard * 0.02);
          this.audio.land();
          if (landedHard > 6) this.shake(.012, .16);
        }
      }
    }
    this.landOffset = damp(this.landOffset, 0, 11, dt);
    this.moveSpeed = Math.hypot(this.velX, this.velZ);
    this.moving = this.moveSpeed > 0.35;
    // Bob, footsteps.
    this.sprinting = this.sprinting && this.moveSpeed > 3.5;
    if (this.grounded && this.moving) {
      const cycleRate = this.sprinting ? 11.3 : this.aimActive ? 7.0 : this.crouching ? 6.0 : 8.8;
      const oldPhase = this.bobPhase;
      this.bobPhase += dt * cycleRate;
      if (this.moveSpeed > 1.4) {
        this.stepDist += this.moveSpeed * dt;
        const stride = this.sprinting ? 2.7 : this.crouching ? 1.55 : 2.2;
        if (this.stepDist >= stride) {
          this.stepDist = 0;
          this.stepSide = -this.stepSide;
          this.audio.step(this._surfaceUnderfoot(), this.stepSide);
        }
      }
      void oldPhase;
    } else {
      this.stepDist = Math.min(this.stepDist, 1.0);
    }
    // --- weapon actions ---
    this.bloom = Math.max(0, this.bloom - dt * (cfg.auto ? 3.4 : 5.5));
    const ads = this.view.ads;
    let spread = lerp(cfg.hipSpread, cfg.adsSpread, ads);
    spread += cfg.moveSpread * clamp(this.moveSpeed / 5.2, 0, 1) * (1 - ads * 0.62);
    if (!this.grounded) spread += cfg.airSpread;
    if (this.crouching) spread *= 0.8;
    spread += this.bloom * (1 - ads * 0.55);
    this.spreadDeg = spread;
    const canShootBase = this.alive && !this.switching && !this.reloading && !this.healing && this.view.drawTime >= 0.22;
    if (canShootBase && now >= this.nextFire) {
      const freshPress = this.triggerPressed;
      const wantsShot = cfg.auto ? this.triggerHeld : freshPress;
      if (wantsShot) {
        if (a.mag <= 0) {
          if (freshPress) {
            this.audio.empty();
            this.nextFire = now + 0.22;
            this.game.ui.toast(a.reserve > 0 ? '弹匣已空' : '弹药耗尽', a.reserve > 0 ? '按 R 换弹' : '按 1 / 2 切换武器，或寻找补给', 'warn');
          }
        } else {
          this._fire(now, spread, ads);
        }
      }
    }
    if (this.healing) {
      this.healing.elapsed += dt;
      if (this.healing.elapsed >= this.healing.duration) this.finishHeal();
    }
    // --- camera & view model ---
    const bobAmp = Math.min(1, this.moveSpeed / 4.9) * (this.sprinting ? 1.38 : 1) * (1 - ads * 0.72);
    const bobY = this.grounded ? Math.sin(this.bobPhase * 2) * 0.015 * bobAmp : 0;
    const bobX = this.grounded ? Math.cos(this.bobPhase) * 0.008 * bobAmp : 0;
    this.camera.position.set(this.pos.x + rx * bobX, this.pos.y + this.eyeHeight + bobY + this.landOffset, this.pos.z + rz * bobX);
    this.roll = damp(this.roll, -str * 0.011 * clamp(this.moveSpeed / 4.5, 0, 1) * (1 - ads * 0.8), 8, dt);
    let sPitch = 0;
    let sYaw = 0;
    if (this.shakeTime > 0) {
      sPitch = Math.sin(this.shakePhase * 1.13) * this.shakeMag * (this.shakeTime / 0.24);
      sYaw = Math.sin(this.shakePhase * 0.87 + 1.3) * this.shakeMag * (this.shakeTime / 0.24);
    }
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.set(
      clamp(this.pitch + sPitch + Math.sin(this.bobPhase) * 0.002 * bobAmp, -1.47, 1.47),
      this.yaw + sYaw,
      this.roll,
      'YXZ',
    );
    this.view.update(dt, {
      aiming: this.aimActive,
      sprinting: this.sprinting,
      moving: this.moving,
      grounded: this.grounded,
      crouching: this.crouching,
      bobPhase: this.bobPhase,
      reloading: !!this.reloading,
      reloadProgress: this.reloadProgress,
      lowering: this.healing ? clamp(this.healProgress * 4, 0, 1) * 0.72 : 0,
      time: now,
    });
    this.scoped = this.aimActive && cfg.scope && this.view.ads > 0.78;
    const targetFov = lerp(cfg.hipFov, cfg.adsFov, this.view.ads) + (this.sprinting ? 1.6 : 0);
    if (Math.abs(this.camera.fov - targetFov) > 0.01) {
      this.camera.fov = damp(this.camera.fov, targetFov, 18, dt);
      this.camera.updateProjectionMatrix();
    }
    this.triggerPressed = false;
  }

  _fire(now, spreadDeg, ads) {
    const cfg = this.cfg;
    const a = this.ammo;
    this.nextFire = now + 60 / cfg.rpm;
    a.mag--;
    this.stats.shots++;
    this.lastShotAt = now;
    this.forceNoSprintUntil = now + (cfg.auto ? 0.36 : 0.55);
    this.triggerPressed = false;
    const rng = this._rng;
    const sigma = spreadDeg * DEG * 0.5;
    const angleX = clamp(normalRandom(rng) * sigma, -sigma * 2.1, sigma * 2.1);
    const angleY = clamp(normalRandom(rng) * sigma, -sigma * 2.1, sigma * 2.1);
    const cp = Math.cos(this.pitch);
    const forward = new THREE.Vector3(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const up = new THREE.Vector3().crossVectors(right, forward).normalize();
    const dir = forward.clone().addScaledVector(right, Math.tan(angleX)).addScaledVector(up, Math.tan(angleY)).normalize();
    const origin = this.camera.position.clone();
    const maxDist = 250;
    const worldHit = this.world.raycastWorld(origin, dir, maxDist);
    const botHit = this.game.bots.hitTest(origin, dir, worldHit.hit ? worldHit.dist : maxDist);
    let endPoint;
    if (botHit) {
      const bot = botHit.bot;
      let mult = 1;
      if (botHit.part === 'head') mult = cfg.headMult;
      else if (botHit.part === 'limb') mult = cfg.limbMult;
      let falloff = 1;
      if (botHit.dist > cfg.falloffStart) {
        falloff = lerp(1, cfg.falloffMin, clamp((botHit.dist - cfg.falloffStart) / (cfg.falloffEnd - cfg.falloffStart), 0, 1));
      }
      const damage = Math.max(1, Math.round(cfg.damage * mult * falloff));
      const result = this.game.bots.damageBot(bot, damage, botHit.part, now, this.pos);
      this.stats.hits++;
      if (botHit.part === 'head') this.stats.headshots++;
      this.stats.damageDealt += result.dealt;
      this.game.onPlayerHitBot(bot, result, botHit, damage);
      endPoint = botHit.point;
    } else if (worldHit.hit) {
      this.game.fx.impact(worldHit.point, worldHit.normal, worldHit.kind, 0.92);
      endPoint = worldHit.point;
    } else {
      endPoint = origin.clone().addScaledVector(dir, maxDist);
    }
    // Tracer leaves from the weapon's general muzzle position in world space.
    const endDist = endPoint.distanceTo(origin);
    const start = origin.clone().addScaledVector(dir, Math.min(0.95, endDist * 0.34))
      .addScaledVector(right, 0.16).addScaledVector(up, -0.12);
    this.game.fx.tracer(start, endPoint, {
      color: 0xffd386, radius: cfg.scope ? 0.017 : 0.012, life: cfg.scope ? 0.13 : 0.075,
    });
    // Recoil, bloom, muzzle flash & audio.
    const rf = (ads > 0.5 ? cfg.recoilAds : 1) * (this.crouching ? 0.82 : 1);
    this.pitch = clamp(this.pitch + cfg.recoilPitch * rf * randRange(rng, 0.86, 1.14), -1.36, 1.36);
    this.yaw += randRange(rng, -1, 1) * cfg.recoilYaw * rf;
    this.bloom = Math.min(cfg.scope ? 2.4 : 1.35, this.bloom + (cfg.scope ? 0.8 : 0.15));
    this.view.kick(cfg.kickAmount * (ads > 0.5 ? 0.58 : 1), randRange(rng, -1, 1));
    this.view.flash();
    this.audio.shot(cfg.sound, 0, 1);
    this.game.ui.muzzlePulse(cfg.scope ? 1.4 : 1);
    if (cfg.scope) this.view.bolt();
    this.game.bots.alertNearby(this.pos.x, this.pos.z, cfg.scope ? 85 : 62, now);
  }
}
