// Orthographic camera looking down at ~35.3° (the true isometric elevation). It follows where the work is,
// framing the active travellers, until the viewer takes over by dragging or zooming.

import * as THREE from 'three';

const ELEVATION = Math.atan(1 / Math.SQRT2); // 35.26°
const DISTANCE = 90;

export class CameraRig {
  constructor(dom) {
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 400);
    this.azimuth = Math.PI / 4;
    this.target = new THREE.Vector3();
    this.goal = new THREE.Vector3();
    this.height = 22; // world units visible vertically
    this.goalHeight = 22;
    this.manualUntil = 0;
    this.follow = true;
    this.now = 0;
    this.maxHeight = 400; // the city raises this to fit itself
    this.aspect = 1;
    this.attach(dom);
  }

  get viewDir() {
    return new THREE.Vector3(
      Math.cos(ELEVATION) * Math.sin(this.azimuth),
      Math.sin(ELEVATION),
      Math.cos(ELEVATION) * Math.cos(this.azimuth),
    );
  }

  resize(w, h) {
    this.aspect = w / h;
    this.pxH = h;
  }

  attach(dom) {
    let drag = null;
    dom.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.button !== 2) return;
      drag = { x: e.clientX, y: e.clientY, rotate: e.button === 2 || e.shiftKey };
      dom.setPointerCapture(e.pointerId);
    });
    dom.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      drag.x = e.clientX;
      drag.y = e.clientY;
      if (drag.rotate) {
        this.azimuth -= dx * 0.006;
      } else {
        const perPx = this.height / this.pxH;
        const right = new THREE.Vector3(Math.cos(this.azimuth), 0, -Math.sin(this.azimuth));
        const fwd = new THREE.Vector3(-Math.sin(this.azimuth), 0, -Math.cos(this.azimuth));
        this.goal.addScaledVector(right, -dx * perPx).addScaledVector(fwd, (dy * perPx) / Math.sin(ELEVATION));
        this.target.copy(this.goal);
      }
      this.takeOver();
    });
    const end = () => {
      drag = null;
    };
    dom.addEventListener('pointerup', end);
    dom.addEventListener('pointercancel', end);
    dom.addEventListener('contextmenu', (e) => e.preventDefault());
    dom.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.goalHeight = THREE.MathUtils.clamp(this.goalHeight * Math.exp(e.deltaY * 0.0012), 5, this.maxHeight);
        this.takeOver();
      },
      { passive: false },
    );
  }

  takeOver() {
    this.manualUntil = this.now + 10;
  }

  resumeFollow() {
    this.manualUntil = 0;
    this.follow = true;
  }

  get following() {
    return this.follow && this.now > this.manualUntil;
  }

  /** focus: { center: Vector3, size: number } of what matters right now, or null. */
  update(dt, focus) {
    this.now += dt;
    if (this.following && focus) {
      this.goal.copy(focus.center);
      this.goalHeight = THREE.MathUtils.clamp(focus.size * 1.35 + 8, 12, 160);
    }
    const k = 1 - Math.exp(-dt * (this.following ? 1.1 : 6));
    this.target.lerp(this.goal, k);
    this.height += (this.goalHeight - this.height) * (1 - Math.exp(-dt * (this.following ? 0.9 : 8)));

    const h = this.height / 2;
    const c = this.camera;
    c.top = h;
    c.bottom = -h;
    c.left = -h * this.aspect;
    c.right = h * this.aspect;
    // stand back further when zoomed out, so a big city is never cut by the clipping planes
    const dist = DISTANCE + this.height * 1.2;
    c.far = dist * 2 + this.height * 2;
    c.position.copy(this.target).addScaledVector(this.viewDir, dist);
    c.lookAt(this.target);
    c.updateProjectionMatrix();
  }
}

export const CAMERA_DISTANCE = DISTANCE;
