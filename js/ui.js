import { TAU, clamp, damp, formatTime, escapeHtml, setTextIfChanged } from './utils.js';
import { ZONE_INFO, WORLD_HALF, WORLD_SIZE } from './world.js';
import { WEAPONS } from './weapons.js';

const MAP_R = 172;
const COMPASS_PX = 3.4;
const DIRECTIONS = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };

export class UI {
  constructor(world) {
    this.world = world;
    this.el = {};
    const ids = [
      'app', 'hud', 'compass-track', 'compass-bearing', 'hud-alive', 'hud-kills', 'hud-phase-label',
      'hud-zone-timer', 'hud-zone-status', 'zone-status-dot', 'minimap', 'hitmarker', 'crosshair',
      'action-status', 'action-ring', 'action-title', 'action-sub', 'interaction-prompt', 'interaction-title',
      'interaction-sub', 'banner', 'banner-kicker', 'banner-title', 'banner-sub', 'toasts', 'damage-numbers',
      'damage-direction', 'fx-storm', 'fx-damage', 'fx-heal', 'fx-muzzle', 'health-fill', 'health-num',
      'health-bar', 'hud-medkits', 'weapon-panel', 'weapon-class', 'weapon-name', 'weapon-en', 'ammo-mag',
      'ammo-reserve', 'weapon-ammo-label', 'weapon-sight', 'killfeed', 'zone-warning', 'scope-overlay',
      'drop-alt', 'drop-progress-fill', 'drop-zone-name', 'drop-status', 'big-map', 'big-map-canvas',
      'pause-alive', 'pause-kills', 'pause-time', 'result', 'result-eyebrow', 'result-rank', 'result-total',
      'result-tag', 'result-title', 'result-sub', 'result-kills', 'result-damage', 'result-accuracy',
      'result-time', 'result-grade', 'result-footnote', 'confetti', 'loader', 'loader-text', 'loader-fill',
      'set-sens', 'sens-value', 'set-volume', 'volume-value', 'sound-state-label', 'btn-sound-menu',
      'btn-sound-pause', 'menu', 'result', 'briefing', 'pause', 'fatal', 'fatal-message',
    ];
    for (const id of ids) this.el[id] = document.getElementById(id);
    this.valEls = {
      alive: this.el['hud-alive'], kills: this.el['hud-kills'], healthNum: this.el['health-num'],
      medkits: this.el['hud-medkits'], ammoMag: this.el['ammo-mag'], ammoReserve: this.el['ammo-reserve'],
      weaponName: this.el['weapon-name'], weaponEn: this.el['weapon-en'], ammoLabel: this.el['weapon-ammo-label'],
      weaponSight: this.el['weapon-sight'], phaseLabel: this.el['hud-phase-label'], zoneTimer: this.el['hud-zone-timer'],
      zoneStatus: this.el['hud-zone-status'], dropAlt: this.el['drop-alt'], dropZone: this.el['drop-zone-name'],
      dropStatus: this.el['drop-status'],
    };
    this.miniCtx = this.el.minimap.getContext('2d');
    this.miniSize = this.el.minimap.width;
    this.bigCtx = this.el['big-map-canvas'].getContext('2d');
    this.bigSize = this.el['big-map-canvas'].width;
    this.last = {};
    this._lastMapDraw = 0;
    this.mapOpen = false;
    this.damageFlash = 0;
    this.healFlash = 0;
    this.muzzleFlash = 0;
    this.dirFlash = 0;
    this.dirAngle = 0;
    this.stormOpacity = 0;
    this.bannerTimer = 0;
    this.scoped = false;
    this._noticeCooldown = 0;
    this._tipsMode = '';
    this._buildCompass();
  }

  setState(name) {
    if (this.el.app.dataset.state === name) return;
    this.el.app.dataset.state = name;
  }

  hideLoader() {
    this.el.loader.classList.add('is-done');
  }

  fatal(message) {
    this.setState('fatal');
    this.el.loader.classList.add('is-done');
    this.el['fatal-message'].textContent = message;
    this.el.fatal.classList.add('is-visible');
  }

  setLoading(text) {
    if (text) setTextIfChanged(this.el['loader-text'], text);
  }

  openScreen(id) {
    if (id === 'menu') {
      this.el.menu.classList.add('is-active');
      this.el.result.classList.remove('is-active');
    } else if (id === 'result') {
      this.el.menu.classList.remove('is-active');
      this.el.result.classList.add('is-active');
    }
  }

  closeScreen(id) {
    this.el[id]?.classList.remove('is-active');
  }

  openModal(id) {
    const modal = this.el[id];
    if (!modal) return;
    modal.classList.add('is-open');
    modal.setAttribute('aria-hidden', 'false');
    const focusTarget = modal.querySelector('button:not([data-close])') || modal.querySelector('button');
    if (focusTarget) setTimeout(() => focusTarget.focus({ preventScroll: true }), 60);
  }

  closeModal(id) {
    const modal = this.el[id];
    if (!modal) return;
    modal.classList.remove('is-open');
    modal.setAttribute('aria-hidden', 'true');
  }

  isModalOpen(id) {
    return this.el[id]?.classList.contains('is-open') || false;
  }

  /* --------------------------- compass --------------------------- */

  _buildCompass() {
    const track = this.el['compass-track'];
    const frag = document.createDocumentFragment();
    for (let b = -720; b <= 1080; b += 5) {
      const tick = document.createElement('i');
      const bm = ((b % 360) + 360) % 360;
      tick.className = 'ct';
      if (bm % 15 === 0) tick.classList.add('major');
      if (bm % 90 === 0) tick.classList.add('cardinal');
      tick.style.left = `${b * COMPASS_PX}px`;
      frag.appendChild(tick);
      const labelled = bm % 45 === 0 || bm % 30 === 0;
      if (labelled) {
        const label = document.createElement('span');
        label.className = 'ct-label';
        if (bm % 90 === 0) label.classList.add('cardinal');
        if (bm === 0) label.classList.add('north');
        label.style.left = `${b * COMPASS_PX}px`;
        label.textContent = bm % 45 === 0 ? DIRECTIONS[bm] : String(bm);
        frag.appendChild(label);
      }
    }
    track.appendChild(frag);
  }

  updateCompass(yaw) {
    let degrees = ((-yaw * 180) / Math.PI) % 360;
    if (degrees < 0) degrees += 360;
    const heading = Math.round(degrees) % 360;
    this.el['compass-track'].style.transform = `translateX(${(-degrees * COMPASS_PX).toFixed(2)}px)`;
    setTextIfChanged(this.el['compass-bearing'], `${String(heading).padStart(3, '0')}°`);
  }

  /* --------------------------- HUD --------------------------- */

  resetMatchUI() {
    this.el.killfeed.innerHTML = '';
    this.el.toasts.innerHTML = '';
    this.el['damage-numbers'].innerHTML = '';
    this.el.banner.classList.remove('is-visible', 'is-alert');
    this.el.hitmarker.classList.remove('is-active', 'is-head', 'is-kill');
    this.el['interaction-prompt'].classList.remove('is-visible', 'is-locked');
    this.el['zone-warning'].classList.remove('is-visible');
    this.el['action-status'].classList.remove('is-visible', 'is-heal');
    this.el['hud'].classList.remove('is-ads', 'is-ar-ads', 'is-scoped');
    this.clearDamageNumbers?.();
    this.setScope(false);
    this.setMapOpen(false);
    this.damageFlash = 0;
    this.healFlash = 0;
    this.muzzleFlash = 0;
    this.dirFlash = 0;
    this.stormOpacity = 0;
    this.last = {};
    clearTimeout(this.bannerTimer);
    this._tipsMode = '';
  }

  clearDamageNumbers() {
    this.el['damage-numbers'].innerHTML = '';
  }

  _st(id, value) {
    if (this.last[id] !== value) {
      this.last[id] = value;
      this.valEls[id].textContent = value;
    }
  }

  _class(key, el, cls, on) {
    if (this.last[key] === on) return;
    this.last[key] = on;
    el.classList.toggle(cls, on);
  }

  updateHUD(game) {
    const p = game.player;
    const cfg = p.cfg;
    const a = p.ammo;
    const ui = this.el;
    this._st('alive', String(game.getAliveTotal()));
    this._st('kills', String(game.kills));
    // --- vitals ---
    const hp = clamp(p.health, 0, p.maxHealth);
    const hpRounded = Math.ceil(hp);
    this._st('healthNum', String(hpRounded));
    const pct = `${(hp / p.maxHealth * 100).toFixed(1)}%`;
    if (this.last.hpPct !== pct) {
      this.last.hpPct = pct;
      ui['health-bar'].style.setProperty('--health', pct);
    }
    this._class('hpLow', ui['health-bar'], 'is-low', hp <= 30);
    this._class('hpMid', ui['health-bar'], 'is-mid', hp > 30 && hp <= 55);
    this._st('medkits', `×${p.medkits}`);
    // --- weapon panel ---
    this._st('ammoMag', String(a.mag));
    this._st('ammoReserve', String(a.reserve));
    if (this.last.weaponId !== cfg.id) {
      this.last.weaponId = cfg.id;
      ui['weapon-panel'].dataset.weapon = cfg.id;
      ui['weapon-class'].innerHTML = `${cfg.cls} <i>/</i> ${cfg.auto ? '全自动' : '栓动单发'}`;
      this._st('weaponName', cfg.name);
      this._st('weaponEn', cfg.en);
      this._st('ammoLabel', cfg.ammoLabel);
      this._st('weaponSight', cfg.sightLabel);
      const slots = ui['weapon-panel'].querySelectorAll('.slot');
      slots.forEach((s) => s.classList.toggle('is-active', s.dataset.slot === cfg.id));
    }
    this._class('wpLow', ui['weapon-panel'], 'is-low', a.mag > 0 && a.mag <= Math.ceil(cfg.magSize * 0.25) && !p.reloading);
    this._class('wpEmpty', ui['weapon-panel'], 'is-empty', a.mag === 0);
    // --- zone pill ---
    const zone = game.zone;
    if (zone) {
      const final = zone.stage === 'final';
      const phaseText = final ? '最终决战' : `阶段 ${String(Math.min(zone.phaseIndex + 1, 7)).padStart(2, '0')}`;
      this._st('phaseLabel', phaseText);
      this._st('zoneTimer', formatTime(zone.timer));
      const shrinking = zone.stage === 'shrink';
      this._class('pillShrinking', ui['hud-phase-label'].parentElement, 'is-shrinking', shrinking);
      let status = '安全区等待收缩';
      if (final) status = '最终安全区';
      else if (shrinking) status = '安全区正在缩小';
      if (game.outsideZone) status = '正在承受毒圈伤害';
      this._st('zoneStatus', status);
      this._class('zoneDanger', ui['zone-status-dot'].parentElement, 'is-danger', game.outsideZone);
    }
    // --- crosshair / ADS ---
    const gap = Math.round(clamp(4 + p.spreadDeg * 5.4, 5, 30));
    if (this.last.gap !== gap) {
      this.last.gap = gap;
      ui.crosshair.style.setProperty('--gap', `${gap}px`);
    }
    this._class('hudAds', ui.hud, 'is-ads', p.aimActive);
    this._class('hudArAds', ui.hud, 'is-ar-ads', p.aimActive && !cfg.scope);
    this._class('hudScoped', ui.hud, 'is-scoped', !!p.scoped);
    this.setScope(p.scoped);
    // --- channel action indicator ---
    let actionKey = '';
    let title = '';
    let sub = '';
    let progress = 0;
    let isHeal = false;
    if (p.reloading) {
      actionKey = 'reload:' + cfg.id;
      title = `${cfg.name} · 换弹中`;
      sub = p.reloading.empty ? 'RELOADING · EMPTY MAG' : 'RELOADING · TACTICAL';
      progress = p.reloadProgress;
    } else if (p.healing) {
      actionKey = 'heal';
      title = '正在使用急救包';
      sub = '保持静止 · HOLD POSITION';
      progress = p.healProgress;
      isHeal = true;
    }
    const actionEl = ui['action-status'];
    this._class('actionVisible', actionEl, 'is-visible', !!actionKey);
    this._class('actionHeal', actionEl, 'is-heal', isHeal);
    if (actionKey) {
      if (this.last.actionKey !== actionKey) {
        this.last.actionKey = actionKey;
        setTextIfChanged(ui['action-title'], title);
        setTextIfChanged(ui['action-sub'], sub);
      }
      ui['action-ring'].style.setProperty('--p', progress.toFixed(3));
    } else {
      this.last.actionKey = '';
    }
    // --- zone warning & low health vignette handled in updateEffects ---
    this._class('zoneWarn', ui['zone-warning'], 'is-visible', game.outsideZone && game.state === 'playing');
    this.updateCompass(p.yaw);
    this._updateTips(game, p);
    this.updateMaps(game);
  }

  _updateTips(game, p) {
    let mode = 'default';
    if (game.outsideZone) mode = 'zone';
    else if (game.zone && game.zone.stage === 'shrink') mode = 'shrink';
    else if (game.kills >= 1 && game.time - game.lastKillTime < 7) mode = 'kill';
    if (this._tipsMode === mode) return;
    this._tipsMode = mode;
    const list = document.getElementById('tips-list');
    if (!list) return;
    if (mode === 'zone') {
      list.innerHTML = '<li><kbd>W</kbd><kbd>Shift</kbd> 立即向白圈内转移</li><li><kbd>右键</kbd> 瞄准 <i></i> <kbd>R</kbd> 换弹</li><li><b style="color:var(--blue)">毒圈伤害无视防弹衣</b></li>';
    } else if (mode === 'shrink') {
      list.innerHTML = '<li><kbd>M</kbd> 打开战术地图查看白圈</li><li>进入白圈后，留意剩余对手的位置</li><li><kbd>F</kbd> 路过补给箱时记得补充物资</li>';
    } else if (mode === 'kill') {
      list.innerHTML = '<li>漂亮！继续留意枪声与缩圈提示</li><li><kbd>H</kbd> 受伤后找掩体使用急救包</li><li><kbd>1</kbd><kbd>2</kbd> 灵活切换步枪与狙击枪</li>';
    } else {
      list.innerHTML = '<li><kbd>WASD</kbd> 移动 <i></i> <kbd>Shift</kbd> 冲刺</li><li><kbd>左键</kbd> 开火 <i></i> <kbd>右键</kbd> 瞄准</li><li><kbd>F</kbd> 打开补给 <i></i> <kbd>M</kbd> 战术地图</li>';
    }
  }

  setScope(on) {
    if (this.scoped === on) return;
    this.scoped = on;
    this.el['scope-overlay'].classList.toggle('is-active', on);
  }

  setInteraction(state) {
    const el = this.el['interaction-prompt'];
    if (!state) {
      if (this.last.interactKey !== '') {
        this.last.interactKey = '';
        el.classList.remove('is-visible');
      }
      return;
    }
    const key = `${state.title}|${state.sub}|${state.locked ? 1 : 0}`;
    if (this.last.interactKey !== key) {
      this.last.interactKey = key;
      setTextIfChanged(this.el['interaction-title'], state.title);
      setTextIfChanged(this.el['interaction-sub'], state.sub);
      el.classList.toggle('is-locked', !!state.locked);
    }
    el.classList.add('is-visible');
  }

  setDrop(progress, altitude, zoneName, status) {
    this.el['drop-progress-fill'].style.width = `${(clamp(progress, 0, 1) * 100).toFixed(1)}%`;
    this._st('dropAlt', String(Math.max(0, Math.round(altitude))).padStart(3, '0'));
    this._st('dropZone', zoneName);
    this._st('dropStatus', status);
  }

  showBanner(kicker, title, sub, duration = 2800, alert = false) {
    const b = this.el.banner;
    this.el['banner-kicker'].textContent = kicker;
    this.el['banner-title'].textContent = title;
    this.el['banner-sub'].textContent = sub;
    b.classList.toggle('is-alert', !!alert);
    b.classList.remove('is-visible');
    void b.offsetWidth;
    b.classList.add('is-visible');
    clearTimeout(this.bannerTimer);
    this.bannerTimer = setTimeout(() => b.classList.remove('is-visible'), duration);
  }

  showHitmarker(kind = 'body') {
    const h = this.el.hitmarker;
    h.classList.remove('is-active', 'is-head', 'is-kill');
    if (kind === 'head') h.classList.add('is-head');
    if (kind === 'kill') h.classList.add('is-kill');
    void h.offsetWidth;
    h.classList.add('is-active');
  }

  toast(title, sub = '', type = 'info') {
    const host = this.el.toasts;
    const el = document.createElement('div');
    el.className = `toast toast-${type}`;
    el.innerHTML = `<span class="toast-icon"></span><div><strong>${escapeHtml(title)}</strong>${sub ? `<small>${escapeHtml(sub)}</small>` : ''}</div>`;
    host.appendChild(el);
    while (host.children.length > 5) host.firstElementChild.remove();
    setTimeout(() => {
      el.classList.add('is-out');
      setTimeout(() => el.remove(), 380);
    }, 3300);
  }

  addKillFeed({ killer, victim, weapon = 'R-7', you = false, zone = false, virtual = false }) {
    const host = this.el.killfeed;
    const el = document.createElement('div');
    el.className = `kf-entry${you ? ' kf-you' : ''}${zone ? ' kf-zone' : ''}${virtual ? ' kf-virtual' : ''}`;
    if (zone) {
      el.innerHTML = `<span class="kf-icon">STORM</span><span>毒圈吞噬了</span><b>${escapeHtml(victim)}</b>`;
    } else {
      el.innerHTML = `<b>${escapeHtml(killer)}</b><span class="kf-icon">[ ${escapeHtml(weapon)} ]</span><span>淘汰了</span><b>${escapeHtml(victim)}</b>`;
    }
    host.appendChild(el);
    while (host.children.length > 5) host.firstElementChild.remove();
    setTimeout(() => {
      el.classList.add('is-out');
      setTimeout(() => el.remove(), 500);
    }, virtual ? 4400 : 5600);
  }

  addDamageNumber(worldPos, amount, part = 'body', killed = false, camera = null) {
    if (!camera) return;
    camera.updateMatrixWorld(true);
    const p = worldPos.clone().project(camera);
    if (p.z > 1 || p.z < -1 || Math.abs(p.x) > 1.1 || Math.abs(p.y) > 1.1) return;
    const host = this.el['damage-numbers'];
    const el = document.createElement('span');
    el.className = `dmg-num${part === 'head' ? ' is-head' : ''}${killed ? ' is-kill' : ''}`;
    el.textContent = killed ? `${Math.round(amount)} · 淘汰` : `${Math.round(amount)}`;
    const x = (p.x * 0.5 + 0.5) * window.innerWidth + (Math.random() - 0.5) * 16;
    const y = (-p.y * 0.5 + 0.5) * window.innerHeight + (Math.random() - 0.5) * 10;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    host.appendChild(el);
    while (host.children.length > 24) host.firstElementChild.remove();
    setTimeout(() => el.remove(), 940);
  }

  damageNumberFromEvent(worldPos, amount, part, killed, camera) {
    this.addDamageNumber(worldPos, amount, part, killed, camera);
  }

  muzzlePulse(strength = 1) {
    this.muzzleFlash = Math.min(1.1, this.muzzleFlash + 0.7 * strength);
  }

  flashDamage(angleRad) {
    this.damageFlash = Math.min(1, this.damageFlash + 0.82);
    this.dirFlash = 1;
    this.dirAngle = angleRad;
  }

  healPulse() {
    this.healFlash = 0.85;
  }

  updateEffects(dt, outside = false) {
    const low = this._lowHealth ? 0.25 : 0;
    this.damageFlash = Math.max(0, this.damageFlash - dt * 2.25);
    this.healFlash = Math.max(0, this.healFlash - dt * 1.0);
    this.muzzleFlash = Math.max(0, this.muzzleFlash - dt * 17);
    this.dirFlash = Math.max(0, this.dirFlash - dt * 1.25);
    const targetStorm = outside ? 1 : 0;
    this.stormOpacity = damp(this.stormOpacity, targetStorm, 5.5, dt);
    this.el['fx-damage'].style.opacity = Math.max(this.damageFlash, low).toFixed(3);
    this.el['fx-heal'].style.opacity = this.healFlash.toFixed(3);
    this.el['fx-muzzle'].style.opacity = this.muzzleFlash.toFixed(3);
    this.el['fx-storm'].style.opacity = this.stormOpacity.toFixed(3);
    this.el['damage-direction'].style.setProperty('--dmg-opacity', this.dirFlash.toFixed(3));
    this.el['damage-direction'].style.setProperty('--dmg-angle', `${(this.dirAngle * 180 / Math.PI).toFixed(1)}deg`);
  }

  setLowHealthFlag(low) {
    this._lowHealth = !!low;
  }

  /* --------------------------- tactical maps --------------------------- */

  setMapOpen(open) {
    this.mapOpen = !!open;
    this.el['big-map'].classList.toggle('is-open', this.mapOpen);
    this.el['big-map'].setAttribute('aria-hidden', this.mapOpen ? 'false' : 'true');
  }

  updateMaps(game, force = false) {
    const now = performance.now();
    if (!force && now - this._lastMapDraw < 90) return;
    this._lastMapDraw = now;
    this._drawMap(this.miniCtx, this.miniSize, game, false);
    if (this.mapOpen) this._drawMap(this.bigCtx, this.bigSize, game, true);
  }

  _drawMap(ctx, S, game, big) {
    const R = MAP_R;
    const W = R * 2;
    const toPx = (x, z) => [((x + R) / W) * S, ((z + R) / W) * S];
    ctx.save();
    ctx.clearRect(0, 0, S, S);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    // Crop the baked island map from its [-WORLD_HALF, +WORLD_HALF] canvas.
    const base = this.world.minimapBaseCanvas;
    const B = base.width;
    const sx = ((MAP_R === R) ? (WORLD_HALF - R) / WORLD_SIZE * B : 0);
    const sw = (W / WORLD_SIZE) * B;
    ctx.fillStyle = '#0d2d3a';
    ctx.fillRect(0, 0, S, S);
    ctx.drawImage(base, sx, sx, sw, sw, 0, 0, S, S);
    // Subtle tactical tint and grid.
    ctx.fillStyle = 'rgba(5, 21, 21, 0.19)';
    ctx.fillRect(0, 0, S, S);
    ctx.strokeStyle = 'rgba(236, 245, 232, 0.075)';
    ctx.lineWidth = Math.max(1, S * 0.0012);
    ctx.beginPath();
    for (let wx = -150; wx <= 150; wx += 50) {
      const [gx] = toPx(wx, 0);
      ctx.moveTo(gx, 0); ctx.lineTo(gx, S);
    }
    for (let wz = -150; wz <= 150; wz += 50) {
      const [, gz] = toPx(0, wz);
      ctx.moveTo(0, gz); ctx.lineTo(S, gz);
    }
    ctx.stroke();
    // Structures.
    for (const r of this.world.mapRects) {
      const [px, pz] = toPx(r.x, r.z);
      const w = (r.w / W) * S;
      const d = (r.d / W) * S;
      ctx.save();
      ctx.translate(px, pz);
      ctx.rotate(-(r.ry || 0));
      ctx.globalAlpha = 0.92;
      ctx.fillStyle = r.color;
      ctx.fillRect(-w / 2, -d / 2, w, d);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = 'rgba(13, 24, 21, 0.7)';
      ctx.lineWidth = Math.max(0.8, S * 0.0018);
      ctx.strokeRect(-w / 2, -d / 2, w, d);
      ctx.restore();
    }
    const zone = game.zone;
    // Supplies (unopened only).
    for (const s of game.supplies || []) {
      if (s.opened) continue;
      const [px, pz] = toPx(s.x, s.z);
      const r = big ? 6.5 : 3.4;
      ctx.save();
      ctx.translate(px, pz);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = s.kind === 'death' ? '#ff9161' : '#ffc25b';
      ctx.strokeStyle = 'rgba(6, 15, 13, 0.86)';
      ctx.lineWidth = big ? 2 : 1.2;
      ctx.fillRect(-r, -r, r * 2, r * 2);
      ctx.strokeRect(-r, -r, r * 2, r * 2);
      ctx.restore();
    }
    // Zone labels sit above the crates and building footprints for readability.
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const zLabel of ZONE_INFO) {
      const [px, pz] = toPx(zLabel.x, zLabel.z);
      const fs = big ? S * 0.023 : S * 0.025;
      ctx.font = `700 ${fs}px "Microsoft YaHei", "PingFang SC", sans-serif`;
      ctx.lineJoin = 'round';
      ctx.lineWidth = big ? 5 : 3.2;
      ctx.strokeStyle = 'rgba(5, 14, 13, 0.88)';
      const labelY = pz - (big ? S * 0.048 : S * 0.032);
      ctx.strokeText(zLabel.name, px, labelY);
      ctx.fillStyle = 'rgba(250, 244, 225, 0.95)';
      ctx.fillText(zLabel.name, px, labelY);
      if (big) {
        ctx.font = `600 ${S * 0.012}px "Barlow Condensed", sans-serif`;
        ctx.lineWidth = 3.5;
        ctx.strokeText(zLabel.en, px, labelY + fs * 0.88);
        ctx.fillStyle = 'rgba(246, 225, 183, 0.78)';
        ctx.fillText(zLabel.en, px, labelY + fs * 0.88);
      }
    }
    // Current danger boundary and next safe zone.
    if (zone) {
      const [cx, cy] = toPx(zone.center.x, zone.center.z);
      const cr = (zone.radius / W) * S;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, S, S);
      ctx.arc(cx, cy, Math.max(0.1, cr), 0, TAU, true);
      ctx.fillStyle = 'rgba(44, 131, 242, 0.2)';
      ctx.fill('evenodd');
      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(0.1, cr), 0, TAU);
      ctx.strokeStyle = '#6ac5ff';
      ctx.lineWidth = big ? 5 : 3;
      ctx.shadowColor = 'rgba(74, 171, 255, 0.9)';
      ctx.shadowBlur = big ? 12 : 7;
      ctx.stroke();
      ctx.restore();
      if (zone.nextCenter && zone.nextRadius !== undefined && zone.nextRadius !== null) {
        const [nx, ny] = toPx(zone.nextCenter.x, zone.nextCenter.z);
        const nr = (zone.nextRadius / W) * S;
        ctx.save();
        ctx.beginPath();
        ctx.arc(nx, ny, Math.max(0.1, nr), 0, TAU);
        ctx.fillStyle = 'rgba(251, 246, 228, 0.045)';
        ctx.fill();
        ctx.setLineDash(big ? [S * 0.024, S * 0.016] : [S * 0.036, S * 0.024]);
        ctx.lineDashOffset = -(performance.now() * 0.006) % 1000;
        ctx.lineCap = 'butt';
        ctx.strokeStyle = 'rgba(253, 248, 232, 0.96)';
        ctx.lineWidth = big ? 5 : 3;
        ctx.shadowColor = 'rgba(3, 10, 9, 0.85)';
        ctx.shadowBlur = 5;
        ctx.stroke();
        ctx.restore();
      }
    }
    // Gunfire pings from enemies that recently fired.
    for (const ping of game.pings || []) {
      const alpha = clamp(ping.alpha ?? 1, 0, 1);
      if (alpha <= 0) continue;
      const [px, pz] = toPx(ping.x, ping.z);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(px, pz, big ? 7 : 4.2, 0, TAU);
      ctx.fillStyle = '#ff6b52';
      ctx.shadowColor = '#ff563e';
      ctx.shadowBlur = big ? 10 : 6;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(px, pz, (big ? 15 : 9) + (1 - alpha) * (big ? 22 : 12), 0, TAU);
      ctx.strokeStyle = 'rgba(255, 108, 84, 0.75)';
      ctx.lineWidth = big ? 2 : 1.3;
      ctx.stroke();
      ctx.restore();
    }
    // Player marker and field of view wedge.
    if (game.player && game.player.alive) {
      const [px, pz] = toPx(game.player.pos.x, game.player.pos.z);
      const yaw = game.player.yaw;
      const heading = -Math.PI / 2 - yaw;
      const coneR = big ? S * 0.074 : S * 0.085;
      ctx.save();
      ctx.translate(px, pz);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, coneR, heading - 0.54, heading + 0.54);
      ctx.closePath();
      ctx.fillStyle = 'rgba(255, 190, 92, 0.13)';
      ctx.fill();
      ctx.rotate(-yaw);
      ctx.shadowColor = 'rgba(0, 0, 0, 0.8)';
      ctx.shadowBlur = 5;
      const k = big ? 1.65 : 1.0;
      ctx.beginPath();
      ctx.moveTo(0, -11 * k);
      ctx.lineTo(8 * k, 8.5 * k);
      ctx.lineTo(0, 4.5 * k);
      ctx.lineTo(-8 * k, 8.5 * k);
      ctx.closePath();
      ctx.fillStyle = '#ffb648';
      ctx.fill();
      ctx.lineWidth = big ? 2.6 : 1.6;
      ctx.strokeStyle = 'rgba(8, 15, 13, 0.95)';
      ctx.stroke();
      ctx.restore();
      if (big) {
        ctx.font = `700 ${S * 0.02}px "Microsoft YaHei", sans-serif`;
        ctx.textAlign = 'left';
        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(5, 12, 11, 0.9)';
        ctx.strokeText('孤狼_01', px + 18, pz - 14);
        ctx.fillStyle = '#ffd181';
        ctx.fillText('孤狼_01', px + 18, pz - 14);
      }
    }
    // Vignette corners on the larger map.
    if (big) {
      const g = ctx.createRadialGradient(S / 2, S / 2, S * 0.36, S / 2, S / 2, S * 0.72);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(1, 'rgba(2,10,9,.45)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, S, S);
    }
    ctx.restore();
  }

  /* --------------------------- pause / results --------------------------- */

  updatePauseStats(game) {
    this.el['pause-alive'].textContent = String(game.getAliveTotal());
    this.el['pause-kills'].textContent = String(game.kills);
    this.el['pause-time'].textContent = formatTime(game.elapsed);
  }

  showResult(data) {
    const el = this.el.result;
    el.classList.toggle('is-win', data.win);
    el.classList.toggle('is-lose', !data.win);
    this.el['result-rank'].textContent = String(data.placement);
    this.el['result-total'].textContent = `/ ${data.total}`;
    this.el['result-kills'].textContent = String(data.kills);
    this.el['result-damage'].textContent = Math.round(data.damage).toLocaleString('en-US');
    this.el['result-accuracy'].textContent = `${data.accuracy}%`;
    this.el['result-time'].textContent = formatTime(data.time);
    this.el['result-grade'].textContent = data.grade;
    this.el['result-tag'].textContent = data.tag;
    this.el['result-title'].textContent = data.title;
    this.el['result-sub'].textContent = data.sub;
    this.el['result-eyebrow'].innerHTML = data.win
      ? 'MATCH COMPLETE <i>//</i> 最后的幸存者'
      : 'MATCH COMPLETE <i>//</i> 战局结算';
    this.el['result-footnote'].textContent = data.win
      ? '最后圈 · 晨雾岛孤狼行动 · 你是今晚唯一的幸存者'
      : '最后圈 · 网页大逃杀试玩 · 每一局都是新的开始';
    this._buildConfetti(data.win);
    this.openScreen('result');
  }

  _buildConfetti(win) {
    const host = this.el.confetti;
    host.innerHTML = '';
    if (!win) return;
    const colors = ['#ffb648', '#ffd990', '#fff3d3', '#62d7c1', '#ff8d59', '#e9ddba'];
    const frag = document.createDocumentFragment();
    for (let i = 0; i < 46; i++) {
      const s = document.createElement('span');
      s.style.left = `${Math.random() * 100}%`;
      s.style.setProperty('--c', colors[i % colors.length]);
      s.style.setProperty('--dx', `${(Math.random() - 0.5) * 240}px`);
      s.style.setProperty('--r', `${Math.random() * 1280 - 640}deg`);
      s.style.setProperty('--d', `${5.8 + Math.random() * 5.5}s`);
      s.style.setProperty('--delay', `${-Math.random() * 9}s`);
      if (i % 3 === 0) { s.style.width = '5px'; s.style.height = '16px'; }
      if (i % 4 === 0) s.style.borderRadius = '50%';
      frag.appendChild(s);
    }
    host.appendChild(frag);
  }

  setSoundUI(muted, volumePct = null) {
    document.body.classList.toggle('is-muted', !!muted);
    this.el['sound-state-label'].textContent = muted ? '声音已静音' : '声音已开启';
    const btn = this.el['btn-sound-menu'];
    btn.setAttribute('aria-pressed', muted ? 'false' : 'true');
    if (volumePct !== null) {
      this.el['volume-value'].textContent = `${volumePct}%`;
      const v = this.el['set-volume'];
      v.value = String(volumePct);
      v.style.setProperty('--pct', `${volumePct}%`);
    }
  }

  setSensUI(value) {
    this.el['sens-value'].textContent = Number(value).toFixed(2);
    const s = this.el['set-sens'];
    s.value = String(value);
    s.style.setProperty('--pct', `${((value - 0.4) / 1.8) * 100}%`);
  }
}
