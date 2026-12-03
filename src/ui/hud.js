// The overlay: title and date, contributors, file types, commit log, transport bar with a scrubbable activity
// histogram, name labels over the travellers, hover cards, drag-and-drop loading and keyboard shortcuts.

import { SPEEDS } from '../sim/player.js';
import { cssColor, extColor, actorColor } from '../world/palette.js';

const el = (tag, cls, html) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  return e;
};
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const OP_GLYPH = { add: '+', modify: '~', delete: '−', rename: '→' };

const fmtDate = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const fmtTime = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });

export class Hud {
  constructor(root, player, world) {
    this.player = player;
    this.world = world;
    this.root = root;
    this.onFile = null;
    this.onSource = null;

    this.dom = el('div', 'hud');
    this.dom.innerHTML = `
      <header class="hud-title">
        <a class="brand scrya-brand" href="https://studio.scrya.com/" target="_blank" rel="noopener" aria-label="Scrya veloCity">
          <img class="scrya-brand__logo" src="scrya-crystal-ball.png" alt="" width="30" height="30">
          <span class="scrya-brand__word"><span class="scrya-brand__name">Scrya</span><span class="scrya-brand__sub">veloCity</span></span>
        </a>
        <h1 class="repo">—</h1>
        <div class="when"><span class="date">waiting for history…</span><span class="time"></span></div>
        <div class="sky-chip" title="The sky takes the colour of the time of day each commit was made, in its author's time zone">
          <span class="sw"></span><span class="sky-name"></span><span class="sky-local"></span>
        </div>
        <div class="counts"></div>
      </header>
      <aside class="panel people"><h2>Contributors</h2><ol></ol></aside>
      <aside class="panel kinds"><h2>Files</h2><ul></ul></aside>
      <section class="log"></section>
      <div class="labels"></div>
      <div class="card" hidden></div>
      <footer class="transport">
        <button class="btn play" title="Play / pause (space)" aria-label="Play or pause"></button>
        <div class="scrub">
          <canvas class="hist"></canvas>
          <div class="played"></div>
          <div class="head"></div>
          <div class="scrub-tip" hidden></div>
        </div>
        <select class="speed" title="Playback speed ([ and ])"></select>
        <button class="btn follow on" title="Follow the action (F)">Follow</button>
        <button class="btn lookmode" title="City · Bloom (floating islands, glowing fungus) · Classic (islands, crystals) (L)">Look: Bloom</button>
        <button class="btn lightsmode" title="Lights: the city lit by its sky, or blackout where only headlamps, searchlights and fresh work show (B)">Lights: on</button>
        <button class="btn aimode" title="AI help (Copilot, Claude, ...) as tripods that materialise the work, or as cars (T)">AI: tripods</button>
        <button class="btn skymode" title="Sky follows commit time, or stays night (K)">Sky: commits</button>
        <button class="btn sound" title="Sound (M)">Sound off</button>
        <button class="btn open" title="Open a repository or file (O)">Open…</button>
        <button class="btn help" title="Keys (?)">?</button>
      </footer>
      <div class="loading" hidden><div class="spinner"></div><span></span></div>
      <div class="toast" hidden></div>
      <div class="drop" hidden><div>Drop a <b>.ndjson</b> history or a pipe-delimited change log</div></div>
      <div class="keys" hidden>
        <h2>Keys</h2>
        <dl>
          <dt>Space</dt><dd>play / pause</dd>
          <dt>[ ]</dt><dd>slower / faster</dd>
          <dt>← →</dt><dd>skip back / ahead</dd>
          <dt>F</dt><dd>follow the action</dd>
          <dt>V</dt><dd>city map: the whole city from above</dd>
          <dt>T</dt><dd>AI help as tripods, or as cars</dd>
          <dt>B</dt><dd>blackout: only what is lit can be seen</dd>
          <dt>Drag</dt><dd>pan · right-drag or shift-drag to turn</dd>
          <dt>Wheel</dt><dd>zoom</dd>
          <dt>M</dt><dd>sound</dd>
          <dt>L</dt><dd>look: city / bloom / classic</dd>
          <dt>K</dt><dd>sky: commit time / night</dd>
          <dt>H</dt><dd>hide the interface</dd>
          <dt>O</dt><dd>open a repository or file</dd>
        </dl>
        <p>Sources: <code>?source=owner/repo</code>, <code>?source=git:URL</code>, <code>?source=ndjson:URL</code>, <code>?source=gource:URL</code>, <code>?source=ws://host/feed</code>, <code>?source=demo</code></p>
      </div>
      <div class="opener" hidden>
        <form class="opener-card" autocomplete="off">
          <h2>Open a history</h2>
          <label class="field">
            <span>Git repository</span>
            <input name="url" type="text" spellcheck="false" placeholder="owner/repo · https://… · git@host:owner/repo.git">
          </label>
          <div class="row">
            <label class="check"><input name="all" type="checkbox"> every branch</label>
            <button class="btn primary" type="submit">Load</button>
          </div>
          <p class="hint">Cloned once (commits and trees only), then refreshed. Private repos use your own git credentials.</p>
          <div class="or"><span>or</span></div>
          <div class="row">
            <button class="btn choose" type="button">Choose a file…</button>
            <button class="btn demo" type="button">Synthetic demo</button>
          </div>
          <p class="hint">Files: protocol <b>.ndjson</b>, or a pipe-delimited change log. You can also drop them on the page.</p>
        </form>
      </div>
      <input type="file" class="file" accept=".ndjson,.jsonl,.json,.log,.txt" hidden>
    `;
    root.appendChild(this.dom);
    const q = (s) => this.dom.querySelector(s);
    this.$ = {
      repo: q('.repo'), date: q('.date'), time: q('.time'), counts: q('.counts'),
      people: q('.people ol'), kinds: q('.kinds ul'), log: q('.log'), labels: q('.labels'), card: q('.card'),
      play: q('.play'), scrub: q('.scrub'), hist: q('.hist'), played: q('.played'), head: q('.head'), tip: q('.scrub-tip'),
      speed: q('.speed'), follow: q('.follow'), sound: q('.sound'), open: q('.open'), help: q('.help'),
      loading: q('.loading'), toast: q('.toast'), drop: q('.drop'), keys: q('.keys'), file: q('.file'),
      opener: q('.opener'), openForm: q('.opener-card'),
      skyChip: q('.sky-chip'), skyName: q('.sky-name'), skyLocal: q('.sky-local'), skySw: q('.sky-chip .sw'), skyMode: q('.skymode'), lookMode: q('.lookmode'),
    };

    SPEEDS.forEach((s, i) => this.$.speed.appendChild(new Option(s.label, i)));
    this.$.speed.addEventListener('change', () => player.setSpeedIndex(Number(this.$.speed.value)));
    this.$.play.addEventListener('click', () => player.togglePlay());
    this.$.follow.addEventListener('click', () => world.rig.resumeFollow());
    this.$.sound.addEventListener('click', () => this.toggleSound());
    this.$.skyMode.addEventListener('click', () => this.toggleSky());
    this.$.lookMode.addEventListener('click', () => this.toggleLook());
    this.$.aiMode = this.dom.querySelector('.aimode');
    this.$.aiMode.hidden = !world.setTripods;
    this.$.aiMode.addEventListener('click', () => this.toggleTripods());
    this.$.lightsMode = this.dom.querySelector('.lightsmode');
    this.$.lightsMode.hidden = !world.setLightsOut;
    this.$.lightsMode.addEventListener('click', () => this.toggleLights());
    this.labelLights();
    this.labelTripods();
    this.$.skyMode.classList.add('on');
    this.$.lookMode.classList.add('on');
    this.labelLook();
    this.$.open.addEventListener('click', () => this.showOpener(true));
    this.$.opener.addEventListener('click', (e) => {
      if (e.target === this.$.opener) this.showOpener(false);
    });
    this.$.openForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const url = this.$.openForm.url.value.trim();
      if (!url) return;
      this.showOpener(false);
      this.onSource?.(`${this.$.openForm.all.checked ? 'git+all' : 'git'}:${url}`);
    });
    this.$.openForm.querySelector('.choose').addEventListener('click', () => {
      this.showOpener(false);
      this.$.file.click();
    });
    this.$.openForm.querySelector('.demo').addEventListener('click', () => {
      this.showOpener(false);
      this.onSource?.('demo');
    });
    this.$.help.addEventListener('click', () => (this.$.keys.hidden = !this.$.keys.hidden));
    this.$.keys.addEventListener('click', () => (this.$.keys.hidden = true));
    this.$.file.addEventListener('change', () => {
      const f = this.$.file.files[0];
      if (f) this.onFile?.(f);
      this.$.file.value = '';
    });
    this.bindScrub();
    this.bindDrop();
    this.bindKeys();

    this.labelEls = new Map();
    this.logItems = [];
    this.histDirty = true;
    this.slowTimer = 0;

    player.on((type, data) => {
      if (type === 'reset') {
        this.$.log.innerHTML = '';
        this.histDirty = true;
        for (const e of this.labelEls.values()) e.remove();
        this.labelEls.clear();
      }
      if (type === 'meta') this.setMeta(data);
      if (type === 'data') this.histDirty = true;
      if (type === 'finished') this.toast('End of history — press space to watch again');
    });
    world.on((type, data) => {
      if (type === 'commit-visual') this.logCommit(data);
    });
  }

  setMeta(m) {
    this.$.repo.textContent = m.name ?? 'Repository';
    document.title = `${m.name ?? 'Repository'} · Scrya veloCity`;
    this.dom.classList.toggle('live', !!m.live);
  }

  setLoading(text) {
    this.$.loading.hidden = !text;
    if (text) this.$.loading.querySelector('span').textContent = text;
  }

  showOpener(on) {
    this.$.opener.hidden = !on;
    if (on) setTimeout(() => this.$.openForm.url.focus(), 0);
  }

  showError(msg) {
    this.setLoading(null);
    this.toast(msg, 8000, true);
  }

  toast(msg, ms = 3500, bad = false) {
    const t = this.$.toast;
    t.textContent = msg;
    t.classList.toggle('bad', bad);
    t.hidden = false;
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => (t.hidden = true), ms);
  }

  toggleLook(look) {
    const w = this.world;
    const order = ['city', 'bloom', 'classic'];
    const next = look ?? order[(order.indexOf(w.look) + 1) % order.length];
    // the city and the islands are different worlds: switch by reloading with the same source
    if ((next === 'city') !== (w.kind === 'city')) {
      const u = new URL(location.href);
      u.searchParams.delete('world');
      if (next === 'city') u.searchParams.delete('look');
      else u.searchParams.set('look', next);
      location.href = u.toString();
      return;
    }
    w.setLook(next);
    this.labelLook();
  }

  toggleLights() {
    if (!this.world.setLightsOut) return;
    this.world.setLightsOut(!this.world.lightsOut);
    this.labelLights();
  }

  labelLights() {
    const b = this.$.lightsMode;
    if (!b || !this.world.setLightsOut) return;
    b.textContent = this.world.lightsOut ? 'Lights: out' : 'Lights: on';
    b.classList.toggle('on', this.world.lightsOut);
  }

  toggleTripods() {
    if (!this.world.setTripods) return;
    this.world.setTripods(!this.world.tripods);
    this.labelTripods();
  }

  labelTripods() {
    const b = this.$.aiMode;
    if (!b || !this.world.setTripods) return;
    b.textContent = this.world.tripods ? 'AI: tripods' : 'AI: cars';
    b.classList.toggle('on', this.world.tripods);
  }

  labelLook() {
    const l = this.world.look;
    this.$.lookMode.textContent = `Look: ${l[0].toUpperCase()}${l.slice(1)}`;
    this.$.lookMode.classList.toggle('on', l !== 'classic');
  }

  toggleSky(mode) {
    const sky = this.world.sky;
    sky.setMode(mode ?? (sky.mode === 'commit' ? 'night' : 'commit'));
    this.$.skyMode.textContent = sky.mode === 'commit' ? 'Sky: commits' : 'Sky: night';
    this.$.skyMode.classList.toggle('on', sky.mode === 'commit');
  }

  updateSky() {
    const s = this.world.sky.state;
    this.$.skyName.textContent = s.name;
    this.$.skySw.style.background = `linear-gradient(180deg, ${s.css[0]}, ${s.css[1]}, ${s.css[2]})`;
    if (s.mode === 'commit' && s.commitT != null) {
      const off = s.tz ?? -new Date(s.commitT).getTimezoneOffset();
      const d = new Date(s.commitT + off * 6e4);
      const hh = String(d.getUTCHours()).padStart(2, '0');
      const mm = String(d.getUTCMinutes()).padStart(2, '0');
      const sign = off >= 0 ? '+' : '−';
      const z = s.tz == null ? 'your time' : `UTC${sign}${Math.floor(Math.abs(off) / 60)}${Math.abs(off) % 60 ? ':' + String(Math.abs(off) % 60).padStart(2, '0') : ''}`;
      this.$.skyLocal.textContent = `${hh}:${mm} · ${z}`;
    } else this.$.skyLocal.textContent = '';
  }

  toggleSound() {
    const on = !this.world.sound.enabled;
    this.world.sound.setEnabled(on);
    this.$.sound.textContent = on ? 'Sound on' : 'Sound off';
    this.$.sound.classList.toggle('on', on);
  }

  bindKeys() {
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.showOpener(false);
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      const p = this.player;
      switch (e.key) {
        case ' ':
          e.preventDefault();
          if (!p.playing && p.ended && p.cursor >= p.commits.length) p.seek(p.startTime - 1);
          p.togglePlay();
          break;
        case '[':
          p.setSpeedIndex((p.speedIndex ?? p.autoSpeed) - 1);
          break;
        case ']':
          p.setSpeedIndex((p.speedIndex ?? p.autoSpeed) + 1);
          break;
        case 'ArrowLeft':
          p.seek((p.simTime ?? p.startTime) - p.msPerSecond * 10);
          break;
        case 'ArrowRight':
          p.seek((p.simTime ?? p.startTime) + p.msPerSecond * 10);
          break;
        case 'f':
        case 'F':
          this.world.rig.resumeFollow();
          break;
        case 'v':
        case 'V':
          this.world.overview?.();
          break;
        case 'm':
        case 'M':
          this.toggleSound();
          break;
        case 'l':
        case 'L':
          this.toggleLook();
          break;
        case 'k':
        case 'K':
          this.toggleSky();
          break;
        case 'b':
        case 'B':
          this.toggleLights();
          break;
        case 't':
        case 'T':
          this.toggleTripods();
          break;
        case 'h':
        case 'H':
          this.dom.classList.toggle('bare');
          break;
        case 'o':
        case 'O':
          e.preventDefault();
          this.showOpener(true);
          break;
        case '?':
          this.$.keys.hidden = !this.$.keys.hidden;
          break;
        case 'Escape':
          this.$.keys.hidden = true;
          this.showOpener(false);
          break;
      }
    });
  }

  bindDrop() {
    let depth = 0;
    window.addEventListener('dragenter', (e) => {
      e.preventDefault();
      depth++;
      this.$.drop.hidden = false;
    });
    window.addEventListener('dragleave', () => {
      if (--depth <= 0) this.$.drop.hidden = true;
    });
    window.addEventListener('dragover', (e) => e.preventDefault());
    window.addEventListener('drop', (e) => {
      e.preventDefault();
      depth = 0;
      this.$.drop.hidden = true;
      const f = e.dataTransfer.files[0];
      if (f) this.onFile?.(f);
    });
  }

  bindScrub() {
    const s = this.$.scrub;
    const tAt = (x) => {
      const r = s.getBoundingClientRect();
      const u = Math.min(1, Math.max(0, (x - r.left) / r.width));
      return this.player.startTime + u * (this.player.endTime - this.player.startTime);
    };
    let dragging = false;
    s.addEventListener('pointerdown', (e) => {
      dragging = true;
      s.setPointerCapture(e.pointerId);
      this.player.seek(tAt(e.clientX));
    });
    s.addEventListener('pointermove', (e) => {
      const t = tAt(e.clientX);
      this.$.tip.hidden = !this.player.commits.length;
      this.$.tip.textContent = fmtDate.format(t);
      const r = s.getBoundingClientRect();
      this.$.tip.style.left = `${e.clientX - r.left}px`;
      if (dragging) this.player.seek(t);
    });
    s.addEventListener('pointerleave', () => (this.$.tip.hidden = true));
    s.addEventListener('pointerup', () => (dragging = false));
  }

  drawHistogram() {
    const cv = this.$.hist;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = cv.clientWidth;
    const h = cv.clientHeight;
    if (!w || !h) return;
    cv.width = w * dpr;
    cv.height = h * dpr;
    const g = cv.getContext('2d');
    g.scale(dpr, dpr);
    const p = this.player;
    if (!p.commits.length) return;
    const bins = new Float32Array(Math.max(10, Math.floor(w / 3)));
    const span = Math.max(1, p.endTime - p.startTime);
    for (const c of p.commits) bins[Math.min(bins.length - 1, Math.floor(((c.t - p.startTime) / span) * bins.length))] += c.changes.length;
    const max = Math.max(...bins);
    const bw = w / bins.length;
    g.fillStyle = 'rgba(255, 196, 128, 0.55)';
    bins.forEach((v, i) => {
      if (!v) return;
      const bh = Math.max(1.5, (Math.sqrt(v) / Math.sqrt(max)) * (h - 4));
      g.fillRect(i * bw + 0.5, h - bh, Math.max(1, bw - 1), bh);
    });
  }

  logCommit({ commit, traveller, results }) {
    const item = el('div', 'entry');
    const counts = { add: 0, modify: 0, delete: 0, rename: 0 };
    for (const r of results) counts[r.op]++;
    const chips = Object.entries(counts)
      .filter(([, n]) => n)
      .map(([op, n]) => `<span class="chip ${op}">${OP_GLYPH[op]}${n}</span>`)
      .join('');
    const team = traveller.team?.length > 1 ? traveller.team.slice(1).map((t) => ` <span class="with">&amp; ${esc(t.actor.name)}</span>`).join('') : '';
    item.innerHTML = `<span class="dot" style="background:${cssColor(traveller.color)}"></span>
      <div><div class="who">${esc(commit.actor.name)}${team}${chips}</div>
      <div class="msg">${esc(commit.message ?? results.map((r) => r.node.path).slice(0, 2).join(', '))}</div></div>`;
    this.$.log.prepend(item);
    requestAnimationFrame(() => item.classList.add('in'));
    while (this.$.log.children.length > 5) this.$.log.lastChild.remove();
  }

  updatePanels() {
    const w = this.world;
    const people = [...w.actors.values()].sort((a, b) => b.lastActive - a.lastActive || b.changes - a.changes).slice(0, 9);
    this.$.people.innerHTML = people
      .map((t) => {
        const fresh = w.clock - t.lastActive < 4;
        return `<li class="${fresh ? 'active' : ''}"><span class="dot" style="background:${cssColor(t.color)}"></span><span class="name">${esc(t.actor.name)}</span><span class="n">${t.changes}</span></li>`;
      })
      .join('');
    const kinds = new Map();
    for (const f of w.tree.files.values()) kinds.set(f.ext, (kinds.get(f.ext) ?? 0) + 1);
    const top = [...kinds.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
    this.$.kinds.innerHTML = top
      .map(([ext, n]) => `<li><span class="gem" style="--c:${cssColor(extColor(ext))}"></span><span class="name">${ext ? '.' + esc(ext) : 'no ext'}</span><span class="n">${n}</span></li>`)
      .join('');
    this.$.counts.textContent = `${w.tree.files.size.toLocaleString()} files · ${Math.max(0, w.tree.dirs.size - 1).toLocaleString()} folders · ${this.player.changeCount.toLocaleString()} changes`;
  }

  updateLabels() {
    const w = this.world;
    const seen = new Set();
    // Most recently busy first; a label that would sit on top of one already placed is faded out.
    const placed = [];
    const order = [...w.travellers].sort((a, b) => b[1].lastActive - a[1].lastActive);
    for (const [id, t] of order) {
      if (t.presence < 0.15) continue;
      const p = w.project({ x: t.pos.x, y: (t.labelY ?? 1.75) * (t.scale ?? 1), z: t.pos.z });
      if (!p.visible) continue;
      const clash = placed.some((q) => Math.abs(q.x - p.x) < 110 && Math.abs(q.y - p.y) < 34);
      placed.push(p);
      seen.add(id);
      let e = this.labelEls.get(id);
      if (!e) {
        e = el('div', 'label', '<span class="nm"></span><span class="act"></span>');
        this.$.labels.appendChild(e);
        this.labelEls.set(id, e);
      }
      e.style.transform = `translate(${p.x}px, ${p.y}px) translate(-50%, -100%)`;
      const recent = w.clock - t.lastActive < 5;
      e.style.opacity = clash ? 0 : (recent ? 1 : 0.45) * Math.min(1, t.presence);
      e.querySelector('.nm').textContent = t.actor.name;
      e.querySelector('.nm').style.borderColor = cssColor(t.color);
      const a = t.lastAction;
      const act = e.querySelector('.act');
      if (a && w.clock - a.at < 2.2) {
        act.textContent = `${OP_GLYPH[a.op]} ${a.path.split('/').slice(-2).join('/')}`;
        act.className = `act show ${a.op}`;
      } else act.className = 'act';
    }
    for (const [id, e] of this.labelEls)
      if (!seen.has(id)) {
        e.remove();
        this.labelEls.delete(id);
      }
  }

  updateCard() {
    const h = this.world.hover();
    const c = this.$.card;
    if (!h) {
      c.hidden = true;
      return;
    }
    if (h.node) {
      const n = h.node;
      c.innerHTML = `<div class="path"><span class="gem" style="--c:${cssColor(extColor(n.ext))}"></span>${esc(n.path)}</div>`;
    } else {
      const t = h.traveller;
      c.innerHTML = `<div class="path"><span class="dot" style="background:${cssColor(t.color)}"></span>${esc(t.actor.name)}</div>
        <div class="sub">${t.changes.toLocaleString()} changes${t.lastCommit?.message ? ` · ${esc(t.lastCommit.message)}` : ''}</div>`;
    }
    c.style.transform = `translate(${h.x + 14}px, ${h.y + 14}px)`;
    c.hidden = false;
  }

  update(dt) {
    const p = this.player;
    if (p.simTime != null && p.commits.length) {
      const t = Math.max(p.startTime, p.simTime);
      this.$.date.textContent = fmtDate.format(t);
      this.$.time.textContent = fmtTime.format(t);
      const u = (t - p.startTime) / Math.max(1, p.endTime - p.startTime);
      this.$.played.style.width = `${u * 100}%`;
      this.$.head.style.left = `${u * 100}%`;
    }
    this.$.play.classList.toggle('paused', !p.playing);
    const si = String(p.speedIndex ?? p.autoSpeed);
    if (this.$.speed.value !== si) this.$.speed.value = si;
    this.$.follow.classList.toggle('on', this.world.rig.following);

    this.updateLabels();
    this.slowTimer -= dt;
    if (this.slowTimer <= 0) {
      this.slowTimer = 0.25;
      this.updatePanels();
      this.updateCard();
      this.updateSky();
      if (this.histDirty) {
        this.histDirty = false;
        this.drawHistogram();
      }
    }
  }
}
