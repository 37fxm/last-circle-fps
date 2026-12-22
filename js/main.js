import * as THREE from './vendor/three.module.js';
import { World } from './world.js';
import { WeaponView } from './weapons.js';
import { FX } from './fx.js';
import { AudioManager } from './audio.js';
import { UI } from './ui.js';
import { Game } from './game.js';

const SETTINGS_KEY = 'last-circle-settings-v1';

class App {
  constructor() {
    this.canvas = document.getElementById('game-canvas');
    this.keys = new Set();
    this.settings = { sens: 1.0, volume: 68, muted: false };
    this._afterLock = null;
    this._frames = 0;
    this._perfTime = 0;
    this._perfAdjusted = false;
    this._frame = this._frame.bind(this);
    this._onPointerLockChange = this._onPointerLockChange.bind(this);
    this._onPointerLockError = this._onPointerLockError.bind(this);
  }

  async init() {
    try {
      this.renderer = new THREE.WebGLRenderer({
        canvas: this.canvas, antialias: true, alpha: false, stencil: false, depth: true, powerPreference: 'high-performance',
      });
    } catch (err) {
      this._fatal('你的浏览器似乎未能启动 WebGL。请使用最新版 Chrome / Edge / Firefox，确认已开启硬件加速后重试。');
      console.error(err);
      return;
    }
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.07;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.autoClear = false;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.clearColor = new THREE.Color(0x10201d);
    this.renderer.setClearColor(0x10201d, 1);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(52, window.innerWidth / window.innerHeight, 0.06, 1500);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);
    this.view = new WeaponView(this.renderer);
    this.view.setAspect(window.innerWidth / window.innerHeight);
    this.audio = new AudioManager();
    this.fx = new FX(this.scene);
    this.world = new World(this.scene, this.renderer);
    this.ui = new UI(this.world);
    this._loadSettings();
    this.game = new Game({
      renderer: this.renderer, scene: this.scene, camera: this.camera, world: this.world,
      view: this.view, fx: this.fx, audio: this.audio, ui: this.ui,
    });
    this._applySettings();
    this._bindUI();
    this._bindInput();
    window.addEventListener('resize', () => this._resize());
    document.addEventListener('pointerlockchange', this._onPointerLockChange);
    document.addEventListener('pointerlockerror', this._onPointerLockError);
    this.ui.setState('menu');
    this.lastNow = performance.now();
    this.raf = requestAnimationFrame(this._frame);
    // Reveal the lobby once the first frames are painted and local fonts are ready.
    const reveal = () => {
      const fonts = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
      fonts.then(() => {
        setTimeout(() => {
          this.ui.hideLoader();
          this.canvas.focus({ preventScroll: true });
        }, 320);
      }).catch(() => this.ui.hideLoader());
    };
    requestAnimationFrame(() => requestAnimationFrame(reveal));
    // Expose a read-only-friendly reference for automated tests and curious tinkerers.
    window.__lastCircle = { app: this, game: this.game, world: this.world, renderer: this.renderer, ui: this.ui };
  }

  _fatal(message) {
    const fatal = document.getElementById('fatal');
    const loader = document.getElementById('loader');
    const text = document.getElementById('fatal-message');
    if (text) text.textContent = message;
    if (fatal) fatal.classList.add('is-visible');
    if (loader) loader.classList.add('is-done');
  }

  _loadSettings() {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (!raw) return;
      const s = JSON.parse(raw);
      if (typeof s.sens === 'number') this.settings.sens = Math.max(0.4, Math.min(2.2, s.sens));
      if (typeof s.volume === 'number') this.settings.volume = Math.max(0, Math.min(100, s.volume));
      this.settings.muted = !!s.muted;
    } catch (err) {
      console.warn('Could not read saved settings', err);
    }
  }

  _saveSettings() {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings)); } catch (err) { /* private mode */ }
  }

  _applySettings() {
    if (!this.game) return;
    this.game.sensitivity = this.settings.sens;
    this.audio.setVolume(this.settings.volume / 100);
    this.audio.setMuted(this.settings.muted);
    this.ui.setSensUI(this.settings.sens);
    this.ui.setSoundUI(this.settings.muted, this.settings.volume);
  }

  _resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.view.setAspect(w / h);
  }

  /* --------------------------- UI event wiring --------------------------- */

  _bindUI() {
    const $ = (id) => document.getElementById(id);
    const clickSound = () => this.audio.uiClick();
    $('btn-start').addEventListener('click', () => this.startNewMatch());
    $('btn-guide').addEventListener('click', () => {
      this.audio.init();
      clickSound();
      this.ui.openModal('briefing');
    });
    document.querySelectorAll('[data-close]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.close;
        this.ui.closeModal(id);
        clickSound();
        if (id === 'briefing') $('btn-start')?.focus({ preventScroll: true });
      });
    });
    $('btn-briefing-close').addEventListener('click', () => {
      this.ui.closeModal('briefing');
      clickSound();
      $('btn-start')?.focus({ preventScroll: true });
    });
    $('btn-resume').addEventListener('click', () => {
      this.audio.init();
      this.audio.resume();
      clickSound();
      this.keys.clear();
      this._requestLock(() => {
        this.game.resume();
        this.keys.clear();
        this.game.setKeys(this.keys);
        this.canvas.focus({ preventScroll: true });
      });
    });
    $('btn-restart-pause').addEventListener('click', () => this.startNewMatch());
    $('btn-lobby-pause').addEventListener('click', () => this.returnToLobby());
    $('btn-again').addEventListener('click', () => this.startNewMatch());
    $('btn-lobby-result').addEventListener('click', () => this.returnToLobby());
    $('btn-sound-menu').addEventListener('click', () => {
      this.audio.init();
      this.settings.muted = !this.settings.muted;
      this._applySettings();
      this._saveSettings();
      if (!this.settings.muted) clickSound();
    });
    $('btn-sound-pause').addEventListener('click', () => {
      this.audio.init();
      this.settings.muted = !this.settings.muted;
      this._applySettings();
      this._saveSettings();
      if (!this.settings.muted) clickSound();
    });
    $('set-sens').addEventListener('input', (e) => {
      this.settings.sens = parseFloat(e.target.value);
      this._applySettings();
      this._saveSettings();
    });
    $('set-volume').addEventListener('input', (e) => {
      this.settings.volume = parseInt(e.target.value, 10);
      if (this.settings.volume > 0 && this.settings.muted) this.settings.muted = false;
      this._applySettings();
      this._saveSettings();
    });
  }

  startNewMatch() {
    if (this.game.state === 'playing' || this.game.state === 'drop') return;
    this.audio.init();
    this.audio.resume();
    this.audio.uiClick();
    this.keys.clear();
    this.game.setKeys(this.keys);
    this._afterLock = null;
    this.game.startDrop();
    this._requestLock();
    this.canvas.focus({ preventScroll: true });
  }

  returnToLobby() {
    this.audio.uiClick();
    this.keys.clear();
    this._afterLock = null;
    this.game.enterMenu();
    if (document.pointerLockElement) document.exitPointerLock?.();
    setTimeout(() => document.getElementById('btn-start')?.focus({ preventScroll: true }), 120);
  }

  /* --------------------------- pointer lock & input --------------------------- */

  _requestLock(onSuccess = null) {
    this._afterLock = onSuccess;
    if (document.pointerLockElement === this.canvas) {
      this._afterLock = null;
      if (onSuccess) onSuccess();
      return;
    }
    try {
      const maybe = this.canvas.requestPointerLock();
      if (maybe && typeof maybe.catch === 'function') {
        maybe.catch((err) => {
          console.warn('Pointer lock request was declined', err);
          this._onPointerLockError();
        });
      }
    } catch (err) {
      console.warn('Pointer lock unavailable', err);
      this._onPointerLockError();
    }
  }

  _onPointerLockChange() {
    const locked = document.pointerLockElement === this.canvas;
    if (locked) {
      const cb = this._afterLock;
      this._afterLock = null;
      if (cb) cb();
      return;
    }
    this._afterLock = null;
    this.keys.clear();
    if (!this.game) return;
    this.game.player.releaseInputs();
    if (this.game.state === 'playing' || this.game.state === 'drop') this.game.pause();
  }

  _onPointerLockError() {
    this._afterLock = null;
    this.keys.clear();
    if (!this.game) return;
    if (this.game.state === 'playing' || this.game.state === 'drop') {
      this.game.pause();
    }
    const tip = document.querySelector('.pause-tip');
    if (tip && this.game.state === 'paused') {
      tip.innerHTML = '<b>鼠标未锁定</b> 浏览器暂时拒绝了鼠标锁定，请等待一秒后再次点击“继续行动”。';
    }
  }

  _bindInput() {
    const HANDLED = new Set([
      'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyR', 'KeyH', 'KeyF', 'KeyM', 'KeyC',
      'Digit1', 'Digit2', 'Space', 'ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight',
    ]);
    document.addEventListener('keydown', (e) => {
      const briefingOpen = this.ui && this.ui.isModalOpen('briefing');
      if (briefingOpen) {
        if (e.code === 'Escape') {
          this.ui.closeModal('briefing');
          document.getElementById('btn-start')?.focus({ preventScroll: true });
        }
        return;
      }
      if (!this.game || this.game.state !== 'playing') return;
      if (HANDLED.has(e.code)) e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code);
      this.game.setKeys(this.keys);
      this.game.onKeyDown(e.code, e);
    });
    document.addEventListener('keyup', (e) => {
      if (this.keys.has(e.code)) {
        this.keys.delete(e.code);
        if (this.game) this.game.setKeys(this.keys);
      }
    });
    document.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement !== this.canvas || !this.game || this.game.state !== 'playing') return;
      const dx = Number.isFinite(e.movementX) ? e.movementX : 0;
      const dy = Number.isFinite(e.movementY) ? e.movementY : 0;
      if (dx !== 0 || dy !== 0) this.game.look(dx, dy);
    });
    document.addEventListener('mousedown', (e) => {
      if (document.pointerLockElement !== this.canvas || !this.game || this.game.state !== 'playing') return;
      if (e.button === 0 || e.button === 2) {
        e.preventDefault();
        this.game.triggerDown(e.button);
      }
    });
    document.addEventListener('mouseup', (e) => {
      if (!this.game) return;
      if (e.button === 0 || e.button === 2) this.game.triggerUp(e.button);
    });
    document.addEventListener('wheel', (e) => {
      if (document.pointerLockElement !== this.canvas || !this.game || this.game.state !== 'playing') return;
      e.preventDefault();
      this.game.wheel(e.deltaY);
    }, { passive: false });
    document.addEventListener('contextmenu', (e) => {
      if (document.getElementById('app')?.contains(e.target)) e.preventDefault();
    });
    window.addEventListener('blur', () => {
      this.keys.clear();
      if (this.game) {
        this.game.setKeys(this.keys);
        this.game.player.releaseInputs();
      }
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.keys.clear();
        if (this.game && (this.game.state === 'playing' || this.game.state === 'drop')) {
          if (document.pointerLockElement) document.exitPointerLock?.();
          else this.game.pause();
        }
      }
    });
  }

  /* --------------------------- main loop --------------------------- */

  _frame(now) {
    this.raf = requestAnimationFrame(this._frame);
    let rawDt = (now - this.lastNow) / 1000;
    this.lastNow = now;
    if (!Number.isFinite(rawDt) || rawDt < 0) rawDt = 0;
    if (rawDt > 0.12) rawDt = 0.12;
    this.game.update(rawDt);
    this.renderer.clear(true, true, true);
    this.renderer.render(this.scene, this.camera);
    this._mainStats = {
      calls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      points: this.renderer.info.render.points,
      lines: this.renderer.info.render.lines,
    };
    const s = this.game.state;
    if (this.game.view.visible && (s === 'playing' || s === 'paused')) {
      this.renderer.clearDepth();
      this.renderer.render(this.game.view.scene, this.game.view.camera);
    }
    // Gentle adaptive resolution on slow GPUs while playing.
    if (s === 'playing' && !this._perfAdjusted) {
      this._frames++;
      if (this._frames > 45) this._perfTime += rawDt;
      if (this._frames >= 210) {
        const avg = this._perfTime / (this._frames - 45);
        if (avg > 0.033 && this.renderer.getPixelRatio() > 1.01) {
          this.renderer.setPixelRatio(1.0);
          this.renderer.setSize(window.innerWidth, window.innerHeight, false);
        }
        this._perfAdjusted = true;
      }
    }
    this.appFpsSmooth = this.appFpsSmooth === undefined ? 60 : this.appFpsSmooth * 0.95 + (1 / Math.max(rawDt, 0.0001)) * 0.05;
  }
}

const boot = () => {
  if (window.__lastCircleBooted) return;
  window.__lastCircleBooted = true;
  const app = new App();
  app.init().catch((err) => {
    console.error(err);
    app._fatal(`初始化战场时出现意外：${err && err.message ? err.message : '未知错误'}`);
  });
};

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  setTimeout(boot, 20);
}
