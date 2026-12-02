// Playback clock. Buffers change records into commits, advances "repository time" and hands commits to the
// world as their moment passes. Works the same for a finished file and for a live feed still arriving.

const DAY = 864e5;
export const SPEEDS = [
  { label: '1 hour / s', dps: 1 / 24 },
  { label: '6 hours / s', dps: 0.25 },
  { label: '1 day / s', dps: 1 },
  { label: '3 days / s', dps: 3 },
  { label: '1 week / s', dps: 7 },
  { label: '2 weeks / s', dps: 14 },
  { label: '1 month / s', dps: 30 },
  { label: '3 months / s', dps: 90 },
];
const MAX_VISUAL_COMMITS_PER_FRAME = 24;

export class Player {
  constructor(world) {
    this.world = world;
    this.listeners = new Set();
    this.playing = true;
    this.speedIndex = null; // null = automatic
    this.reset();
  }

  on(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  emit(type, data) {
    for (const fn of this.listeners) fn(type, data);
  }

  reset() {
    this.commits = [];
    this.changeCount = 0;
    this.cursor = 0;
    this.simTime = null;
    this.ended = false;
    this.meta = {};
    this.autoSpeed = 2;
    this.world.reset();
    this.emit('reset');
  }

  setMeta(m) {
    this.meta = { ...this.meta, ...m };
    if (m.live && this.speedIndex == null) this.liveRate = true;
    this.emit('meta', this.meta);
  }

  push(changes) {
    for (const c of changes) {
      const id = c.commit?.id ?? `${c.t}:${c.actor.id}`;
      let last = this.commits[this.commits.length - 1];
      if (last && last.id === id && last.actor.id === c.actor.id && this.commits.length - 1 >= this.cursor) {
        last.changes.push(c);
        continue;
      }
      const commit = { id, t: c.t, actor: c.actor, coActors: c.coActors ?? null, tz: c.tz ?? null, message: c.commit?.message ?? null, changes: [c] };
      if (!last || c.t >= last.t) this.commits.push(commit);
      else {
        // Out of order: insert by time, but never before what has already played.
        let lo = this.cursor;
        let hi = this.commits.length;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (this.commits[mid].t <= c.t) lo = mid + 1;
          else hi = mid;
        }
        this.commits.splice(lo, 0, commit);
      }
    }
    this.changeCount += changes.length;
    this.recomputeAutoSpeed();
    this.emit('data');
  }

  endOfStream() {
    this.ended = true;
    this.emit('data');
  }

  get startTime() {
    return this.commits.length ? this.commits[0].t : 0;
  }
  get endTime() {
    return this.commits.length ? this.commits[this.commits.length - 1].t : 0;
  }

  recomputeAutoSpeed() {
    const span = (this.endTime - this.startTime) / DAY;
    // Aim for roughly three minutes of footage for the whole history.
    const want = span / 180;
    let best = 0;
    for (let i = 0; i < SPEEDS.length; i++) if (Math.abs(Math.log(SPEEDS[i].dps / want)) < Math.abs(Math.log(SPEEDS[best].dps / want))) best = i;
    this.autoSpeed = best;
  }

  get speed() {
    return SPEEDS[this.speedIndex ?? this.autoSpeed];
  }
  setSpeedIndex(i) {
    this.speedIndex = Math.max(0, Math.min(SPEEDS.length - 1, i));
    this.liveRate = false;
    this.emit('speed');
  }
  get msPerSecond() {
    if (this.liveRate) return 1000;
    return this.speed.dps * DAY;
  }

  togglePlay(force) {
    this.playing = force ?? !this.playing;
    this.emit('play', this.playing);
  }

  update(dt) {
    if (!this.commits.length) return;
    if (this.simTime == null) this.simTime = this.commits[0].t - 1;
    if (!this.playing) return;
    const rate = this.msPerSecond;
    const next = this.commits[this.cursor];
    // Skip quiet stretches: never wait more than about a second of screen time for the next commit.
    if (next && next.t - this.simTime > rate * 1.1) this.simTime = next.t - rate * 0.2;
    this.simTime += dt * rate * this.world.timeScale;
    if (!next) {
      if (!this.ended || this.meta.live) this.simTime = Math.min(this.simTime, this.endTime);
      else if (this.simTime > this.endTime + rate * 3) {
        this.togglePlay(false);
        this.emit('finished');
      }
    }
    let n = 0;
    while (this.cursor < this.commits.length && this.commits[this.cursor].t <= this.simTime) {
      const c = this.commits[this.cursor++];
      const visual = n++ < MAX_VISUAL_COMMITS_PER_FRAME;
      this.world.applyCommit(c, { visual });
      if (visual) this.emit('commit', c);
    }
  }

  /** Jump to a moment: rebuild the world silently up to it. */
  seek(t) {
    if (!this.commits.length) return;
    t = Math.max(this.startTime - 1, Math.min(this.endTime, t));
    this.world.reset();
    this.cursor = 0;
    while (this.cursor < this.commits.length && this.commits[this.cursor].t <= t) {
      this.world.applyCommit(this.commits[this.cursor++], { visual: false });
    }
    this.world.settle();
    this.simTime = t;
    this.emit('seek', t);
  }
}
