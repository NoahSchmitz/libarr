/**
 * VR Library mode (A-Frame 1.5).
 *
 * Steam Frame support:
 *   - Controller model converted from Valve's official Steam Frame controller
 *     CAD release:
 *       https://gitlab.steamos.cloud/SteamHardware/SteamFrame
 *       (documents-controller/Valve_Steam_Frame_Controller_20260925.zip)
 *     License: CC BY-NC-SA 4.0, (c) 2026 Valve Corporation — see
 *     static/models/STEAM_FRAME_CONTROLLER_LICENSE.txt.
 *     The GLB files are centered near the head (laser) end and
 *     pre-scaled to meters; the pose (face up, grip down, laser along
 *     local -Z) is derived at runtime from the mesh geometry below, with
 *     small hardware-fit tweaks (MODEL_Z_OFFSET / MODEL_PITCH_BIAS).
 *   - A-Frame 1.5 has no Steam Frame input profile, so the raw WebXR gamepad
 *     is polled directly:
 *       axes[0..1] = thumbstick   (or axes[2..3] if the driver reports a
 *                                  4-axis touchpad+stick layout)
 *       buttons[0] = trigger, buttons[1] = grip
 *
 * Locomotion (VR):
 *   - Left stick  -> smooth view-relative walk (left stick Y = forward)
 *   - Right stick -> 45-degree snap turn, re-armed when the stick recenters
 *   - WASD + mouse-look remain available on desktop
 *
 * Selection:
 *   - Either laser focusing a book highlights it + shows a title card
 *   - Trigger on a focused book opens it (/player/<id>/)
 *   - Mouse click does the same on desktop
 */

(function () {
  'use strict';

  const AIM_BIAS = 0; // radians; nudge if the laser/model mismatch on hardware
  // Hardware fit (Steam Frame, verified by the user in-headset): the tracked
  // pose origin sits a couple of cm ahead of the model, and the derived aim
  // leaves the trigger end slightly high. Both are single-value tweaks:
  // positive MODEL_Z_OFFSET moves the model toward the user (+Z is the
  // laser's opposite); negative MODEL_PITCH_BIAS tips the trigger end down
  // and the grip end up. Tune these, not the derivation.
  const MODEL_Z_OFFSET = 0.025;
  const MODEL_PITCH_BIAS = -0.25;

  // Test hook: expose the pure geometry->pose math to Node unit tests
  // (the browser path is unaffected). Placed before the scene guard so it
  // exists even when no a-scene is present.
  if (typeof globalThis !== 'undefined') { globalThis.__sfLib = { deriveFromTriangles }; }
  // Node loads this file without a DOM: stop here so the hook above works
  // even though everything below needs document.
  if (typeof document === 'undefined') { return; }

  const sceneEl = document.querySelector('a-scene');
  if (!sceneEl) { return; }

  const MODEL_URLS = {
    left: '/static/models/steamframe-controller-left.glb',
    right: '/static/models/steamframe-controller-right.glb',
  };
  const FOCUS_COLOR = '#E6B84C';
  const SELECT_COLOR = '#FFD700';
  const STICK_DEADZONE = 0.22;

  const V3 = () => new THREE.Vector3();

  /* ------------------------------------------------------------------ *
   * Geometry -> controller pose
   * ------------------------------------------------------------------ */

  /**
   * Derive the rotation that orients the controller mesh into A-Frame/WebXR
   * convention (aim along local -Z, face plate up, no roll around the aim
   * axis).
   *
   * The raw CAD is Z-up (long axis ~Y, head at +Y, face normal ~+Z); the GLB
   * the browser loads is Y-up, where the head sits on the OTHER end of the
   * long axis. Both L/R hands are mirror images, so nothing is hardcoded:
   * the long axis, the head end, and the face plate normal are all measured
   * from the loaded geometry (see deriveFromTriangles).
   *
   * The aim is the front-of-head diagonal: halfway between the head-top
   * direction and the trigger side. This is the one knob: if the model looks
   * tilted relative to the laser on real hardware, tweak AIM_BIAS (positive
   * tilts the face plate further back/up).
   */

  function deriveControllerRotation (modelRoot) {
    // Gather triangles (positions + normals + face centers), model space.
    const pos = [];
    const nrm = [];
    const cen = [];
    const area = [];
    modelRoot.updateWorldMatrix(true, true);
    // Gather in the glTF scene's own space: relative to modelRoot, so
    // internal glTF node transforms are kept but the controller entity's
    // live tracking pose is excluded. Positions and normals go through the
    // same relative matrix (normalize handles uniform scale).
    const inv = new THREE.Matrix4().copy(modelRoot.matrixWorld).invert();
    const m4 = new THREE.Matrix4();
    modelRoot.traverse((o) => {
      if (!o.isMesh || !o.geometry) { return; }
      const p = o.geometry.attributes.position;
      const n = o.geometry.attributes.normal;
      const idx = o.geometry.index;
      if (!p || !n) { return; }
      m4.copy(inv).multiply(o.matrixWorld);
      // Normals are direction vectors: transform them with the normal matrix
      // (rotation+scale, no translation) — applyMatrix4 would treat them as
      // points and corrupt them on any glTF node with an offset. And three
      // separate scratch vectors: fromBufferAttribute() mutates in place and
      // returns `this`, so a single vector would alias all three corners.
      const nm = new THREE.Matrix3().getNormalMatrix(m4);
      const v = V3();
      const na = V3();
      const nb = V3();
      const nc = V3();
      const N = idx ? idx.count : p.count;
      for (let i = 0; i < N; i += 3) {
        const a = idx ? idx.getX(i) : i;
        const b = idx ? idx.getX(i + 1) : i + 1;
        const c = idx ? idx.getX(i + 2) : i + 2;
        const va = v.fromBufferAttribute(p, a).applyMatrix4(m4).clone();
        const vb = v.fromBufferAttribute(p, b).applyMatrix4(m4).clone();
        const vc = v.fromBufferAttribute(p, c).applyMatrix4(m4).clone();
        na.fromBufferAttribute(n, a).applyMatrix3(nm).normalize();
        nb.fromBufferAttribute(n, b).applyMatrix3(nm).normalize();
        nc.fromBufferAttribute(n, c).applyMatrix3(nm).normalize();
        const e1 = vb.clone().sub(va);
        const e2 = vc.clone().sub(va);
        const A = 0.5 * e1.clone().cross(e2).length();
        pos.push([va.x, va.y, va.z]);
        nrm.push([(na.x + nb.x + nc.x) / 3, (na.y + nb.y + nc.y) / 3, (na.z + nb.z + nc.z) / 3]);
        cen.push([(va.x + vb.x + vc.x) / 3, (va.y + vb.y + vc.y) / 3, (va.z + vb.z + vc.z) / 3]);
        area.push(A);
      }
    });

    return deriveFromTriangles({ pos, nrm, cen, area });
  }

  /**
   * Pure geometry -> pose math (no three.js; unit-tested in Node through the
   * __sfLib hook).
   *
   * Space-agnostic: works in whatever space the triangles are given in (raw
   * CAD/Blender Z-up, glTF Y-up world space as the browser sees it, ...).
   * The HEAD end of the long axis is detected from the mesh — the wide
   * mallet end — instead of assuming which end it is, because the glTF
   * Y-up conversion flips which end of the long axis the head sits on.
   */
  function deriveFromTriangles (tri) {
    const pos = tri.pos, nrm = tri.nrm, cen = tri.cen, area = tri.area;
    const count = pos.length;
    if (count < 8) { return null; }

    // Bounding box -> long axis.
    let mn = [Infinity, Infinity, Infinity];
    let mx = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < count; i++) {
      for (let k = 0; k < 3; k++) {
        if (pos[i][k] < mn[k]) { mn[k] = pos[i][k]; }
        if (pos[i][k] > mx[k]) { mx[k] = pos[i][k]; }
      }
    }
    const ext = [mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]];
    let longAxis = 0;
    if (ext[1] > ext[longAxis]) { longAxis = 1; }
    if (ext[2] > ext[longAxis]) { longAxis = 2; }
    const span = ext[longAxis] || 1;

    // Which end of the long axis is the HEAD (wide mallet end)? Measure the
    // per-slice transverse footprint and compare the outer 25% at each end:
    // the head end is far wider than the handle end.
    const N_SL = 16;
    // The two axes perpendicular to the long axis (the old
    // (1-longAxis)%3 / (2-longAxis)%3 formula returned the long axis itself
    // for longAxis 1 and 2, measuring slice thickness instead of width).
    const t0 = (longAxis + 1) % 3;
    const t1 = (longAxis + 2) % 3;
    const slMin = [];
    const slMax = [];
    const slW = new Array(N_SL).fill(0);
    for (let s = 0; s < N_SL; s++) { slMin.push([Infinity, Infinity]); slMax.push([-Infinity, -Infinity]); }
    for (let i = 0; i < count; i++) {
      const t = (cen[i][longAxis] - mn[longAxis]) / span;
      const s = Math.max(0, Math.min(N_SL - 1, Math.floor(t * N_SL)));
      const v0 = cen[i][t0], v1 = cen[i][t1];
      if (v0 < slMin[s][0]) { slMin[s][0] = v0; }
      if (v0 > slMax[s][0]) { slMax[s][0] = v0; }
      if (v1 < slMin[s][1]) { slMin[s][1] = v1; }
      if (v1 > slMax[s][1]) { slMax[s][1] = v1; }
      slW[s]++;
    }
    let loFoot = 0, hiFoot = 0;
    for (let s = 0; s < N_SL; s++) {
      const f = slW[s] ? (slMax[s][0] - slMin[s][0]) * (slMax[s][1] - slMin[s][1]) : 0;
      if (s < 4) { loFoot += f; }
      if (s >= N_SL - 4) { hiFoot += f; }
    }
    const headSign = hiFoot >= loFoot ? 1 : -1; // +1 = head at MAX end

    // Face plate normal: head-region (outer 45% from the head end) triangles
    // whose normals are ~perpendicular to the long axis; area-weighted sum,
    // projected into the plane perpendicular to the long axis.
    let nx = 0, ny = 0, nz = 0;
    for (let i = 0; i < count; i++) {
      const t = (cen[i][longAxis] - mn[longAxis]) / span;
      const inHead = headSign > 0 ? t >= 0.55 : t <= 0.45;
      if (!inHead) { continue; }
      if (Math.abs(nrm[i][longAxis]) > 0.3) { continue; }
      nx += nrm[i][0] * area[i];
      ny += nrm[i][1] * area[i];
      nz += nrm[i][2] * area[i];
    }
    let n = [nx, ny, nz];
    n[longAxis] = 0;
    let len = Math.hypot(n[0], n[1], n[2]);
    if (len < 1e-9) { return null; }
    n = [n[0] / len, n[1] / len, n[2] / len];

    // Head direction along the long axis (toward the detected head end).
    const hd = [0, 0, 0];
    hd[longAxis] = headSign;

    // Aim = front-of-head diagonal (head-top and trigger side are unit
    // vectors, so this is the 45-degree bisector).
    let aim = [hd[0] - n[0], hd[1] - n[1], hd[2] - n[2]];
    aim = norm3(aim);

    // Build rotation: aim -> (0,0,-1), face normal -> up, no roll.
    const mForward = aim;
    let mUp = sub3(n, mul3(mForward, dot3(n, mForward)));
    mUp = norm3(mUp);
    const mRight = norm3(cross3(mForward, mUp));

    // R = E * M^T with M columns [mRight, mUp, mForward]
    // and E columns [(1,0,0), (0,1,0), (0,0,-1)].
    const M = [
      [mRight[0], mUp[0], mForward[0]],
      [mRight[1], mUp[1], mForward[1]],
      [mRight[2], mUp[2], mForward[2]],
    ];
    const E = [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, -1],
    ];
    const R = mul3m(E, transpose3(M));

    // Optional aim bias: extra rotation about the pose-frame X axis, applied
    // AFTER R (mul3m(Rx, R) => rotate in pose space). Positive tilts the face
    // plate further back/up. (Applying Rx before R would rotate about the raw
    // CAD axis, which is not the aligned forward axis.)
    if (AIM_BIAS) {
      const c = Math.cos(AIM_BIAS), s = Math.sin(AIM_BIAS);
      const Rx = [
        [1, 0, 0],
        [0, c, -s],
        [0, s, c],
      ];
      return mul3m(Rx, R);
    }
    return R;
  }

  function norm3 (v) {
    const l = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
  }
  function dot3 (a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function sub3 (a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function mul3 (v, s) { return [v[0] * s, v[1] * s, v[2] * s]; }
  function cross3 (a, b) {
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  }
  function transpose3 (m) {
    return [
      [m[0][0], m[1][0], m[2][0]],
      [m[0][1], m[1][1], m[2][1]],
      [m[0][2], m[1][2], m[2][2]],
    ];
  }
  function mul3m (a, b) {
    const r = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) {
        r[i][j] = a[i][0] * b[0][j] + a[i][1] * b[1][j] + a[i][2] * b[2][j];
      }
    }
    return r;
  }

  /* ------------------------------------------------------------------ *
   * steamframe-controller component
   * ------------------------------------------------------------------ */

  AFRAME.registerComponent('steamframe-controller', {
    schema: {
      hand: { type: 'string', default: 'right' },
      modelUrl: { type: 'string', default: '' },
    },

    init: function () {
      this.stick = { x: 0, y: 0 };
      this.triggerValue = 0;
      this.gripValue = 0;
      this.btnState = {};
      this.modelEl = null;
      this.materials = [];

      const url = this.data.modelUrl || MODEL_URLS[this.data.hand];
      const modelEl = document.createElement('a-entity');
      modelEl.setAttribute('gltf-model', url);
      modelEl.addEventListener('model-loaded', (evt) => {
        const R = deriveControllerRotation(evt.detail.model);
        if (!R) {
          console.warn('[vr-library] could not derive controller pose for', this.data.hand);
          return;
        }
        const m = new THREE.Matrix4().set(
          R[0][0], R[0][1], R[0][2], 0,
          R[1][0], R[1][1], R[1][2], 0,
          R[2][0], R[2][1], R[2][2], 0,
          0, 0, 0, 1,
        );
        // Hardware fit pitch: extra rotation about the entity X axis,
        // applied in pose space (premultiply) AFTER the derived R.
        if (MODEL_PITCH_BIAS) {
          m.premultiply(new THREE.Matrix4().makeRotationX(MODEL_PITCH_BIAS));
        }
        modelEl.object3D.rotation.setFromRotationMatrix(m);
        evt.detail.model.traverse((o) => {
          if (o.isMesh && o.material) { this.materials.push(o.material); }
        });
      });
      modelEl.addEventListener('model-error', () => {
        console.warn('[vr-library] failed to load controller model', url);
      });
      this.modelEl = modelEl;
      this.el.appendChild(modelEl);
    },

    tick: function () {
      const tc = this.el.components['tracked-controls-webxr'];
      const controller = tc && tc.controller;
      const gp = controller && controller.gamepad;
      if (!gp) { return; }

      if (!this._logged) {
        this._logged = true;
        console.log('[vr-library] controller', this.data.hand,
          (controller.profiles || []).join(','), '| gamepad:', gp.id || '(n/a)',
          '| axes:', (gp.axes || []).length, '| buttons:', (gp.buttons || []).length);
      }

      // Stick: single thumbstick, RAW values — the radial deadzone lives in
      // sf-locomotion, which owns the deadzone setting. SteamVR's standard
      // gamepad mapping puts the stick at axes 0-1; if the driver reports a
      // 4-axis touchpad+stick layout, take the stick half (axes 2-3).
      const ax = gp.axes || [];
      let sx = 0, sy = 0;
      if (ax.length >= 4) { sx = ax[2] || 0; sy = ax[3] || 0; }
      else if (ax.length >= 2) { sx = ax[0] || 0; sy = ax[1] || 0; }
      if (sx !== this.stick.x || sy !== this.stick.y) {
        this.stick = { x: sx, y: sy };
        this.el.emit('sf-stickmoved', this.stick);
      }

      // Buttons: 0 = trigger, 1 = grip.
      const b = gp.buttons || [];
      this.updateButton(b[0], 'sf-trigger');
      this.updateButton(b[1], 'sf-grip');

      // Trigger: subtle pull-back toward the user (+Z in the controller's
      // frame; -Z is the laser direction) + blue glow.
      this.triggerValue = b[0] ? (b[0].value || 0) : 0;
      this.gripValue = b[1] ? (b[1].value || 0) : 0;
      if (this.modelEl) {
        this.modelEl.object3D.position.z = MODEL_Z_OFFSET + 0.006 * this.triggerValue;
        for (let i = 0; i < this.materials.length; i++) {
          const mat = this.materials[i];
          if (mat && mat.emissive) {
            const v = this.triggerValue * 0.6;
            mat.emissive.setRGB(0.05 * v, 0.25 * v, 0.55 * v);
          }
        }
      }

      // Debug channel: raw gamepad snapshot -> /vr-debug/ (throttled 2 Hz)
      // + on-head overlay. Best-effort; never blocks the render loop.
      vrDebugSample(this.data.hand, gp, this.stick, this.triggerValue, this.gripValue);
    },

    updateButton: function (btn, name) {
      if (!btn) { return; }
      const pressed = !!btn.pressed;
      if (this.btnState[name] === pressed) { return; }
      this.btnState[name] = pressed;
      this.el.emit(pressed ? name + 'down' : name + 'up');
    },

    /** Haptic pulse on the physical controller. */
    pulse: function (intensity, ms) {
      const tc = this.el.components['tracked-controls-webxr'];
      const gp = tc && tc.controller && tc.controller.gamepad;
      const act = gp && gp.hapticActuators && gp.hapticActuators[0];
      if (act && typeof act.pulse === 'function') {
        try { act.pulse(intensity, ms); } catch (e) { /* not fatal */ }
      }
    },
  });

  /* ------------------------------------------------------------------ *
   * sf-locomotion component (attach to the #player rig)
   * ------------------------------------------------------------------ */

  AFRAME.registerComponent('sf-locomotion', {
    schema: {
      speed: { type: 'number', default: 2.0 },
      turnDegrees: { type: 'number', default: 45 },
      smoothing: { type: 'number', default: 9 },
      deadzone: { type: 'number', default: STICK_DEADZONE },
      snapDuration: { type: 'number', default: 0.24 },
      bounds: { type: 'number', default: 18.5 },
    },

    init: function () {
      this.vel = V3();
      this.yaw = 0;
      this.snap = null; // {from, to, t}
      this.stickArmed = true;
      this.camEl = this.el.querySelector('[camera]');
      this.leftEl = document.getElementById('sf-ctrl-left');
      this.rightEl = document.getElementById('sf-ctrl-right');
      this._q = new THREE.Quaternion();
      this._fwd = V3();
      this._right = V3();
      this._target = V3();
      this._p0 = V3(); // rig position at snap start (permanent scratch)
      this._h = V3(); // head XZ at snap start (permanent scratch)
    },

    tick: function (_, dt) {
      // navigator.xr has no getSession(); A-Frame tracks VR state on the
      // scene instead (the webxr system adds the 'vr-mode' state).
      const sceneEl = this.el.sceneEl;
      if (!sceneEl || !sceneEl.is('vr-mode')) { return; }
      dt = Math.min((dt || 16) / 1000, 0.1);
      const cam = this.camEl && this.camEl.object3D;
      if (!cam) { return; }

      const L = this.leftEl && this.leftEl.components['steamframe-controller'];
      const R = this.rightEl && this.rightEl.components['steamframe-controller'];
      const ls = L ? L.stick : { x: 0, y: 0 };
      const rs = R ? R.stick : { x: 0, y: 0 };
      const dz = this.data.deadzone;

      // Radial deadzone + linear rescale: no axial stickiness, no 0->dz
      // speed jump, cardinal and diagonal inputs equally fast.
      const radialScale = (x, y) => {
        const mag = Math.hypot(x, y);
        if (mag <= dz) { return 0; }
        return Math.min((mag - dz) / (1 - dz), 1) / mag;
      };

      // --- smooth walk (left stick), view-relative, yaw only ---
      // Frame/SteamVR runtime reports stick-up (forward) as NEGATIVE Y —
      // verified on hardware: pushing the stick away made us walk backward,
      // so forward = -ls.y. (The WebXR standard mapping says +Y; the
      // SteamVR runtime inverts it.)
      this._target.set(0, 0, 0);
      const lsScale = radialScale(ls.x, ls.y);
      if (lsScale > 0 && cam.parent) {
        cam.getWorldQuaternion(this._q);
        this._fwd.set(0, 0, -1).applyQuaternion(this._q);
        this._fwd.y = 0;
        if (this._fwd.lengthSq() > 1e-6) { this._fwd.normalize(); }
        this._right.set(-this._fwd.z, 0, this._fwd.x);
        this._target
          .addScaledVector(this._fwd, -ls.y * lsScale)
          .addScaledVector(this._right, ls.x * lsScale)
          .multiplyScalar(this.data.speed);
      }
      const k = 1 - Math.exp(-this.data.smoothing * dt);
      this.vel.x += (this._target.x - this.vel.x) * k;
      this.vel.z += (this._target.z - this.vel.z) * k;

      // --- snap turn (right stick x), pivoted at the head ---
      const rsScale = radialScale(rs.x, rs.y);
      const rsX = rs.x * rsScale;
      if (this.snap) {
        this.snap.t += dt / this.data.snapDuration;
        const pr = Math.min(this.snap.t, 1);
        const e = 1 - Math.pow(1 - pr, 3); // ease-out cubic
        this.yaw = this.snap.from + (this.snap.to - this.snap.from) * e;
        this.el.object3D.rotation.y = this.yaw;
        // Rotate around the head, not the rig origin, so room-scale users
        // who have walked away from their spawn pivot in place.
        if (this._p0 && this._h) {
          const a = this.yaw - this.snap.from;
          const c = Math.cos(a), s = Math.sin(a);
          const dx = this._p0.x - this._h.x, dz0 = this._p0.z - this._h.z;
          this.el.object3D.position.set(
            this._h.x + dx * c + dz0 * s,
            this._p0.y,
            this._h.z - dx * s + dz0 * c,
          );
        }
        if (pr >= 1) { this.snap = null; }
      } else {
        if (!this.stickArmed && Math.abs(rsX) < 0.15) {
          // Hysteresis: snap fires above 0.5, but only re-arms when the stick
          // is nearly recentered — otherwise thumb jitter near the halfway
          // point re-triggers rapid snaps.
          this.stickArmed = true;
        } else if (this.stickArmed && Math.abs(rsX) > 0.5) {
          // three.js is right-handed: +rotation.y turns LEFT, so pushing the
          // stick RIGHT must turn right (negative yaw).
          const dir = rsX > 0 ? -1 : 1;
          this.snap = {
            from: this.yaw,
            to: this.yaw + dir * THREE.MathUtils.degToRad(this.data.turnDegrees),
            t: 0,
          };
          const p = this.el.object3D.position;
          cam.getWorldPosition(this._h);
          this._h.set(this._h.x, p.y, this._h.z);
          this._p0.copy(p); // scratch vector — never null, getWorldPosition(_h) is safe on every trigger
          this.stickArmed = false;
          if (R && R.pulse) { R.pulse(0.3, 30); }
        }
        this.yaw = this.el.object3D.rotation.y;
      }

      // --- room bounds ---
      const p = this.el.object3D.position;
      const b = this.data.bounds;
      p.x = THREE.MathUtils.clamp(p.x + (this.snap ? 0 : this.vel.x * dt), -b, b);
      p.z = THREE.MathUtils.clamp(p.z + (this.snap ? 0 : this.vel.z * dt), -b, b);
    },
  });

  /* ------------------------------------------------------------------ *
   * Book focus + selection
   * ------------------------------------------------------------------ */

  function initSelection () {
    const label = document.getElementById('vr-focus-label');
    const labelText = label ? label.querySelector('a-text') : null;
    // Per-raycaster focus: both controllers (and the desktop cursor) can
    // focus different books at once; the visual highlight follows the most
    // recent focus. Keys are the raycaster OWNER entities (e.detail.el).
    const focusByRay = new Map();
    let focused = null;
    let navigating = false;

    function showLabel (box) {
      if (!label) { return; }
      const wp = box.object3D.getWorldPosition(V3());
      label.object3D.position.set(wp.x, wp.y + 0.34, wp.z);
      if (labelText) { labelText.setAttribute('value', box.getAttribute('data-book-title') || ''); }
      label.setAttribute('visible', 'true');
    }

    function releaseVisual () {
      if (!focused) { return; }
      const box = focused;
      focused = null;
      box.setAttribute('color', box.dataset.baseColor);
      box.setAttribute('animation__focus', {
        property: 'scale', to: '1 1 1', dur: 100, easing: 'easeOutQuad',
      });
      // Animate back to the box's captured base position, not a hardcoded
      // '0 0 0' — the box sits at the origin of its positioned parent today,
      // but the animation must not assume that.
      box.setAttribute('animation__pop', {
        property: 'position', to: box.dataset.basePos, dur: 200, easing: 'easeOutQuad',
      });
      if (label) { label.setAttribute('visible', 'false'); }
    }

    function setFocus (box, owner) {
      if (!box.object3D) { return; }
      // Capture the box's own position once, at first focus — by then the
      // entity is initialized (reading object3D at script-load time, before
      // A-Frame has initialized the scene, would throw). The pop animation
      // goes to baseZ + 0.15 and back to base, never a hardcoded origin.
      if (box.dataset.basePos === undefined) {
        const bp = box.object3D.position;
        box.dataset.basePos = bp.x + ' ' + bp.y + ' ' + bp.z;
        box.dataset.popPos = bp.x + ' ' + bp.y + ' ' + (bp.z + 0.15);
      }
      if (owner) { focusByRay.set(owner, box); }
      if (focused === box) { showLabel(box); return; }
      releaseVisual();
      focused = box;
      box.setAttribute('color', FOCUS_COLOR);
      // Single animation instance per property; changing `to` re-triggers it,
      // so hover in/out never fights a second instance.
      box.setAttribute('animation__focus', {
        property: 'scale', to: '1.05 1.05 1.05', dur: 100, easing: 'easeOutQuad',
      });
      box.setAttribute('animation__pop', {
        property: 'position', to: box.dataset.popPos, dur: 200, easing: 'easeOutQuad',
      });
      showLabel(box);
    }

    function clearFocusFor (owner, box) {
      if (owner) {
        if (focusByRay.get(owner) !== box) { return; }
        focusByRay.delete(owner);
      }
      if (focused !== box) { return; }
      if (focusByRay.size > 0) {
        const otherBox = focusByRay.values().next().value;
        if (otherBox === box) { return; } // another ray still on the same book
        setFocus(otherBox, null);
        return;
      }
      releaseVisual();
    }

    function selectBook (box, ctrlComp) {
      if (navigating) { return; }
      const id = box.getAttribute('data-book-id');
      if (!id) { return; }
      navigating = true; // until the page goes away; no double fire
      if (ctrlComp && ctrlComp.pulse) { ctrlComp.pulse(0.8, 90); }
      box.setAttribute('color', SELECT_COLOR);
      if (label) { label.setAttribute('visible', 'false'); }
      setTimeout(() => { window.location.href = '/player/' + id + '/'; }, 160);
    }

    // Trigger selects the book THIS controller's laser is on — no
    // cross-hand misfires, and if both lasers share a book, only the
    // triggering hand's haptics fire.
    ['sf-ctrl-left', 'sf-ctrl-right'].forEach((id) => {
      const el = document.getElementById(id);
      if (!el) { return; }
      el.addEventListener('sf-triggerdown', () => {
        const box = focusByRay.get(el);
        if (box) { selectBook(box, el.components['steamframe-controller']); }
      });
    });

    document.querySelectorAll('.clickable[data-book-id]').forEach((box) => {
      box.dataset.baseColor = box.getAttribute('color') || '#4A3B32';

      const wire = (node) => {
        // A-Frame's raycaster emits raycaster-intersected(-cleared) on the
        // hit entity; e.detail.el is the raycaster owner. The box is a solid
        // volume — it stays intersected whenever any of its child surfaces
        // is — so the box's OWN events are authoritative for focus.
        // (There is no 'rayhit'/'rayout' in A-Frame 1.5 — those never fired.)
        node.addEventListener('raycaster-intersected', (e) => {
          if (e.detail && e.detail.el) { setFocus(box, e.detail.el); }
        });
        node.addEventListener('raycaster-intersected-cleared', (e) => {
          if (e.detail && e.detail.el) { clearFocusFor(e.detail.el, box); }
        });
        // Desktop path (mouse cursor + click).
        node.addEventListener('mouseenter', () => setFocus(box, null));
        node.addEventListener('mouseleave', () => clearFocusFor(null, box));
        node.addEventListener('click', () => selectBook(box, null));
      };
      wire(box);
      // Child cover/text planes sit flush on the box faces and fire their
      // own raycaster-intersected-cleared as the beam slides between the
      // child surface and the box — listening to them would drop focus
      // (and flicker) while the beam is still on the book. Children only
      // forward desktop clicks (they're the visible face).
      box.querySelectorAll('a-text, a-plane, a-sphere').forEach((node) => {
        node.addEventListener('click', () => selectBook(box, null));
      });
    });

    // Desktop cursor lifecycle across VR transitions: three's raycaster
    // ignores visibility, so a hidden mouse cursor would keep a frozen ray
    // holding a stale highlight in VR. Disable (not remove) the raycaster —
    // removal loses the template config — and drop the cursor's focus entry
    // so nothing stale survives the transition.
    const dc = document.querySelector('[cursor]');
    if (dc) {
      sceneEl.addEventListener('enter-vr', () => {
        dc.setAttribute('visible', 'false');
        dc.setAttribute('raycaster', 'enabled', false);
        if (focusByRay.has(dc)) { clearFocusFor(dc, focusByRay.get(dc)); }
      });
      sceneEl.addEventListener('exit-vr', () => {
        dc.setAttribute('visible', 'true');
        dc.setAttribute('raycaster', 'enabled', true);
      });
    }
  }

  /* ------------------------------------------------------------------ *
   * Debug: raw gamepad telemetry (dev-only)
   *
   * While in VR, each controller's raw gamepad state is POSTed to
   * /vr-debug/ (2 Hz) so input mapping (axis indices, button indices,
   * stick sign conventions) can be verified against the real device, and a
   * small on-head overlay shows the live values. Best-effort: every failure
   * is swallowed — the render loop and VR session never depend on it.
   * ------------------------------------------------------------------ */

  const debugState = {
    lastSent: {}, // hand -> perf.now() of last POST
    lines: {}, // hand -> last overlay line
    lastTxt: '',
    overlay: null,
    overlayText: null,
    shownAt: 0,
  };

  function vrDebugOverlayInit () {
    const cam = sceneEl.querySelector('[camera]');
    if (!cam) { return; }
    const ov = document.createElement('a-entity');
    ov.id = 'vr-debug-overlay';
    ov.setAttribute('visible', 'false');
    const plane = document.createElement('a-plane');
    plane.setAttribute('width', '1.15');
    plane.setAttribute('height', '0.30');
    plane.setAttribute('color', '#000000');
    plane.setAttribute('opacity', '0.55');
    plane.setAttribute('shader', 'flat');
    const txt = document.createElement('a-text');
    txt.setAttribute('value', '');
    txt.setAttribute('width', '1.05');
    txt.setAttribute('align', 'left');
    txt.setAttribute('color', '#9ff09f');
    txt.setAttribute('position', '0 0 0.01');
    ov.appendChild(plane);
    ov.appendChild(txt);
    // Set the transform via attributes, not object3D: A-Frame's default
    // position/rotation components initialize from attributes when the
    // entity attaches and would clobber direct object3D writes made before
    // cam.appendChild(ov).
    ov.setAttribute('position', '-0.45 0.27 -0.95');
    ov.setAttribute('rotation', '-4.6 8 0'); // degrees, Euler XYZ
    cam.appendChild(ov);
    debugState.overlay = ov;
    debugState.overlayText = txt;
    sceneEl.addEventListener('enter-vr', () => {
      debugState.shownAt = Date.now();
      ov.setAttribute('visible', 'true');
    });
    sceneEl.addEventListener('exit-vr', () => {
      ov.setAttribute('visible', 'false');
    });
  }

  function vrDebugSample (hand, gp, stick, trig, grip) {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();

    // Server-side snapshot: OPT-IN via ?debug=1 (throttled to 2 Hz per
    // hand). The axis/button mapping is confirmed on hardware, so don't keep
    // POSTing 4 req/s for the life of every session — the local overlay
    // below still shows live values for the first 90 s of each VR session.
    const debugMode = /[?&]debug=1/.test(window.location.search);
    if (debugMode && now - (debugState.lastSent[hand] || 0) >= 500) {
      debugState.lastSent[hand] = now;
      const payload = {
        ts: new Date().toISOString(),
        hand: hand,
        id: gp.id || null,
        axes: Array.prototype.slice.call(gp.axes || []),
        buttons: (gp.buttons || []).map(function (x) { return x ? [!!x.pressed, x.value] : null; }),
        stick: stick,
        trig: +trig.toFixed(3),
        grip: +grip.toFixed(3),
      };
      try {
        fetch('/vr-debug/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          keepalive: true,
        }).catch(function () { /* telemetry is best-effort */ });
      } catch (e) { /* telemetry is best-effort */ }
    }

    if (!debugState.overlayText) { return; }
    debugState.lines[hand] = hand.toUpperCase() + ' stick(' + stick.x.toFixed(2) + ',' +
      stick.y.toFixed(2) + ') trig=' + trig.toFixed(2) + ' grip=' + grip.toFixed(2) +
      ' axes=' + (gp.axes || []).length + ' btn=' + (gp.buttons || []).length;
    const txt = (debugState.lines.left || 'L: (no gamepad yet)') + '\n' +
      (debugState.lines.right || 'R: (no gamepad yet)');
    if (txt !== debugState.lastTxt) {
      debugState.lastTxt = txt;
      debugState.overlayText.setAttribute('value', txt);
    }
    // Auto-hide after 90s unless the page was loaded with ?debug=1.
    if (debugState.overlay &&
        !/[?&]debug=1/.test(window.location.search) &&
        Date.now() - debugState.shownAt > 90000) {
      debugState.overlay.setAttribute('visible', 'false');
    }
  }

  /* ------------------------------------------------------------------ *
   * Enter VR button
   * ------------------------------------------------------------------ */

  function initEnterVRButton () {
    const btn = document.getElementById('enter-vr-btn');
    if (!btn) { return; }
    btn.addEventListener('click', () => {
      try { sceneEl.enterVR(); } catch (e) { console.warn(e); }
    });
    sceneEl.addEventListener('enter-vr', () => { btn.style.display = 'none'; });
    sceneEl.addEventListener('exit-vr', () => { btn.style.display = ''; });

    if (navigator.xr && navigator.xr.isSessionSupported) {
      navigator.xr.isSessionSupported('immersive-vr')
        .then((ok) => { if (!ok) { btn.style.display = 'none'; } })
        .catch(() => { btn.style.display = 'none'; });
    } else {
      btn.style.display = 'none';
    }
  }

  /* ------------------------------------------------------------------ */

  vrDebugOverlayInit();
  initEnterVRButton();
  initSelection();
})();
