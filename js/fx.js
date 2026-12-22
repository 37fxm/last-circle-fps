import * as THREE from './vendor/three.module.js';
import { clamp, makeCanvas, canvasTexture, randRange, TAU } from './utils.js';

function softDot() {
  const c = makeCanvas(64, 64);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,.82)');
  g.addColorStop(0.75, 'rgba(255,255,255,.2)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return canvasTexture(c, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
}

/** Pooled tracers and impact particles. No per-shot geometry allocation. */
export class FX {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.name = 'FX';
    scene.add(this.group);
    this.dotTex = softDot();
    this.tracerGeo = new THREE.CylinderGeometry(1, 1, 1, 6, 1, false);
    this.tracers = [];
    const tracerPool = 36;
    for (let i = 0; i < tracerPool; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffd486, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
        depthWrite: false, toneMapped: false, fog: false,
      });
      const mesh = new THREE.Mesh(this.tracerGeo, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 4;
      this.group.add(mesh);
      this.tracers.push({ mesh, mat, life: 0, maxLife: 0.001, active: false });
    }
    this.particles = [];
    const particlePool = 120;
    for (let i = 0; i < particlePool; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.dotTex, color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, toneMapped: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      this.group.add(sprite);
      this.particles.push({
        sprite, mat, active: false, vel: new THREE.Vector3(), life: 0, maxLife: 1,
        startScale: 0.1, endScale: 0.3, gravity: 0, drag: 0, opacity: 1,
      });
    }
    this._tmpDir = new THREE.Vector3();
    this._tmpMid = new THREE.Vector3();
    this._tmpUp = new THREE.Vector3(0, 1, 0);
  }

  clear() {
    for (const t of this.tracers) { t.active = false; t.life = 0; t.mesh.visible = false; }
    for (const p of this.particles) { p.active = false; p.life = 0; p.sprite.visible = false; }
  }

  tracer(start, end, { color = 0xffd486, radius = 0.013, life = 0.085 } = {}) {
    let t = null;
    for (let i = 0; i < this.tracers.length; i++) {
      const c = this.tracers[(this._tracerCursor = (this._tracerCursor || 0) + 1) % this.tracers.length];
      if (!c.active) { t = c; break; }
    }
    if (!t) {
      for (const c of this.tracers) if (c.life < life) { t = c; break; }
    }
    if (!t) return;
    const dir = this._tmpDir.copy(end).sub(start);
    const len = dir.length();
    if (len < 0.05) return;
    dir.multiplyScalar(1 / len);
    t.mesh.position.copy(start).addScaledVector(dir, len * 0.5);
    t.mesh.quaternion.setFromUnitVectors(this._tmpUp, dir);
    t.mesh.scale.set(radius, len, radius);
    t.mesh.visible = true;
    t.mat.color.setHex(color);
    t.mat.opacity = 0.92;
    t.life = life;
    t.maxLife = life;
    t.active = true;
  }

  particle(pos, vel, { color = 0xc8b18a, startScale = 0.14, endScale = 0.48, life = 0.45, opacity = 0.65, gravity = -2.2, drag = 1.6, additive = false } = {}) {
    let p = null;
    for (const c of this.particles) if (!c.active) { p = c; break; }
    if (!p) return;
    p.active = true;
    p.sprite.visible = true;
    p.sprite.position.copy(pos);
    p.vel.copy(vel);
    p.life = life;
    p.maxLife = life;
    p.startScale = startScale;
    p.endScale = endScale;
    p.opacity = opacity;
    p.gravity = gravity;
    p.drag = drag;
    p.mat.color.setHex(color);
    p.mat.blending = additive ? THREE.AdditiveBlending : THREE.NormalBlending;
    p.mat.opacity = opacity;
    p.sprite.scale.setScalar(startScale);
  }

  impact(point, normal = null, kind = 'ground', scale = 1) {
    const n = normal || this._tmpUp;
    const rand = Math.random;
    const spawnPuff = (options, count, speedRange, colorOverride = null) => {
      for (let i = 0; i < count; i++) {
        const dir = new THREE.Vector3(
          n.x + (rand() - 0.5) * 1.2,
          n.y + rand() * 0.85,
          n.z + (rand() - 0.5) * 1.2,
        ).normalize();
        const speed = randRange(rand, speedRange[0], speedRange[1]);
        this.particle(
          point,
          dir.multiplyScalar(speed),
          { ...options, life: options.life * (0.7 + rand() * 0.6), color: colorOverride || options.color || options.colors?.[Math.floor(rand() * options.colors.length)] },
        );
      }
    };
    if (kind === 'metal') {
      spawnPuff({ colors: [0xffd27c, 0xffa34a, 0xffebbc], startScale: 0.045 * scale, endScale: 0.02, life: 0.32, opacity: 1, gravity: -7.5, drag: 0.7, additive: true }, 7, [1.5, 5.5]);
      spawnPuff({ color: 0xa9aaa1, startScale: 0.09 * scale, endScale: 0.34 * scale, life: 0.46, opacity: 0.35, gravity: 0.3, drag: 2.0 }, 3, [0.25, 0.8]);
    } else if (kind === 'bot') {
      spawnPuff({ colors: [0xff6a43, 0xd74734, 0xffad5e], startScale: 0.075 * scale, endScale: 0.035, life: 0.3, opacity: 0.95, gravity: -4.5, drag: 1.0, additive: true }, 6, [0.8, 3.0]);
      spawnPuff({ colors: [0x7a3029, 0x5b2a27], startScale: 0.08 * scale, endScale: 0.27 * scale, life: 0.38, opacity: 0.45, gravity: -1.3, drag: 2.0 }, 3, [0.25, 0.75]);
    } else if (kind === 'wood' || kind === 'hay') {
      spawnPuff({ colors: kind === 'hay' ? [0xd9bd73, 0xbca15f, 0xe8d08c] : [0xb39566, 0x8f744d, 0xc7a777], startScale: 0.075 * scale, endScale: 0.3 * scale, life: 0.48, opacity: 0.72, gravity: -2.0, drag: 2.1 }, 6, [0.6, 2.2]);
    } else if (kind === 'water') {
      spawnPuff({ colors: [0xd9f2f2, 0x9bced1, 0xffffff], startScale: 0.1 * scale, endScale: 0.42 * scale, life: 0.55, opacity: 0.6, gravity: -4.0, drag: 1.4 }, 6, [0.9, 2.6]);
    } else if (kind === 'ground') {
      spawnPuff({ colors: [0x9a8d6e, 0x857c65, 0xb5a482], startScale: 0.085 * scale, endScale: 0.38 * scale, life: 0.5, opacity: 0.52, gravity: -1.8, drag: 2.2 }, 5, [0.3, 1.25]);
    } else {
      spawnPuff({ colors: [0xb4b1a4, 0x8f9189, 0xd0c9b8], startScale: 0.085 * scale, endScale: 0.37 * scale, life: 0.48, opacity: 0.58, gravity: -1.8, drag: 2.2 }, 5, [0.3, 1.4]);
    }
  }

  update(dt) {
    for (const t of this.tracers) {
      if (!t.active) continue;
      t.life -= dt;
      if (t.life <= 0) {
        t.active = false;
        t.mesh.visible = false;
        continue;
      }
      const k = t.life / t.maxLife;
      t.mat.opacity = Math.pow(k, 1.35) * 0.92;
      // Slightly thicken near fade so the tracer remains visible for a frame or two.
      t.mesh.scale.x = Math.max(0.007, t.mesh.scale.x * 0.985);
      t.mesh.scale.z = t.mesh.scale.x;
    }
    for (const p of this.particles) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        p.sprite.visible = false;
        continue;
      }
      const k = 1 - p.life / p.maxLife;
      p.vel.y += p.gravity * dt;
      const drag = Math.exp(-p.drag * dt);
      p.vel.x *= drag;
      p.vel.z *= drag;
      if (p.gravity < 0 && p.drag < 1.2) p.vel.y *= drag;
      p.sprite.position.addScaledVector(p.vel, dt);
      const sc = p.startScale + (p.endScale - p.startScale) * Math.sqrt(k);
      p.sprite.scale.setScalar(sc);
      p.mat.opacity = p.opacity * Math.pow(1 - k, 1.25) * Math.min(1, k * 22 + 0.35);
    }
  }
}
