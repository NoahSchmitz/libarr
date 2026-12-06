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
 *     is polled directly. Button map (confirmed via the ?debug=1 overlay
 *     in-headset) — the two hands report ASYMMETRIC mappings:
 *       axes[0..1] = thumbstick   (or axes[2..3] if the driver reports a
 *                                  4-axis touchpad+stick layout)
 *       both hands:  0 = trigger (registers as pressed only past a 0.9
 *                    value — a full squeeze, so half-pulls don't select)
 *       left hand:   1 = grip, 3 = stick click, 7/8/9/10 = d-pad
 *                    up/down/left/right, 12 = menu
 *       right hand:  3 = stick click, 4/5/7/8 = face A/B/X/Y,
 *                    10 = grip (left reports it at 1; the right grip is
 *                    accepted at 1 or 10)
 *
 * Locomotion (VR):
 *   - Left stick  -> smooth view-relative walk (left stick Y = forward)
 *   - Right stick -> 45-degree snap turn, re-armed when the stick recenters
 *   - WASD + mouse-look remain available on desktop
 *
 * Selection:
 *   - Either laser focusing a book highlights it + shows a title card
 *   - Trigger on a focused book opens the IMMERSIVE READER in VR: the book
 *     flies to the selecting controller and opens as a two-page spread
 *     rendered from /vr-book-text/<id>/ onto page textures (no DOM exists
 *     in immersive VR, so the text is drawn to canvases, not embedded).
 *     Book controls (verified via ?debug=1 in-headset): right hand face
 *     X (7) = previous, face B (5) = next, face Y (8) = close & return to
 *     shelf; left hand d-pad left (9) = previous, d-pad right (10) =
 *     next, d-pad up (7) = close & return. Trigger (0, either hand) opens
 *     a book in selection mode; while reading the trigger is inert.
 *   - Books without an ebook (audio/comic) fall back to /player/<id>/.
 *   - Mouse click does the same navigation on desktop (no reader there).
 */

(function () {
  'use strict';

  // Hardware fit (Steam Frame, verified by the user in-headset): the tracked
  // pose origin sits a couple of cm ahead of the model, and the derived aim
  // leaves the trigger end slightly high. Both are single-value tweaks:
  // positive MODEL_Z_OFFSET moves the model toward the user (+Z is the
  // laser's opposite); negative MODEL_PITCH_BIAS tips the trigger end down
  // and the grip end up. Tune these, not the derivation.
  const MODEL_Z_OFFSET = 0.025;
  const MODEL_PITCH_BIAS = -0.8; // user: trigger a bit further toward the floor, grip toward the ceiling

  // Test hook: expose the pure geometry->pose math (and the reader test
  // entry) to Node/headless unit tests (the browser path is unaffected).
  // Placed before the scene guard so it exists even when no a-scene is
  // present; `reader` is resolved at call time, after full initialization.
  if (typeof globalThis !== 'undefined') {
    globalThis.__sfLib = {
      deriveFromTriangles,
      vrOpenBook: function (id) {
        const box = document.querySelector('.book-hitbox[data-book-id="' + id + '"]');
        if (box && sceneEl) {
          reader.openBook(box, sceneEl.querySelector('[camera]'));
        }
      },
      vrReaderState: function () {
        if (!reader.active) { return null; }
        const r = reader.active;
        // Page count: 0 while fetching, estimate while the wrap is
        // running, exact once wrapping is done.
        const pages = r.textState === 'loading'
          ? 0
          : (r.wrapDone ? r.pages.length : estimatePages(r));
        return {
          phase: r.phase,
          page: r.page,
          pages: pages,
          textState: r.textState,
        };
      },
      // Raw reader internals for headless tests (text pipeline progress,
      // wrapped line content) — not part of the UI contract.
      vrReaderDebug: function () {
        const r = reader.active;
        if (!r) { return null; }
        let wordCount = 0;
        let fullPages = 0;
        if (r.wrapDone) {
          for (let i = 0; i < r.pages.length; i++) {
            const pg = r.pages[i];
            if (pg.length === r.linesPerPage) { fullPages++; }
            for (let j = 0; j < pg.length; j++) {
              if (pg[j]) { wordCount += pg[j].split(' ').length; }
            }
          }
        }
        return {
          textState: r.textState,
          wrapDone: r.wrapDone,
          pagesReady: r.pages.length,
          wrapNext: r.wrapNext,
          chunks: r.chunks.length,
          needPage: r.needPage,
          wordCount: wordCount,
          fullPages: fullPages,
          line1: r.pages.length ? (r.pages[0] || [])[0] : null,
          lastLine: r.pages.length
            ? ((r.pages[r.pages.length - 1] || []).slice(-1) || [])[0]
            : null,
        };
      },
      // READER_POS is tuned live in-headset — expose it so headless tests
      // can assert against the current value instead of a hardcoded one.
      vrReaderPos: function () {
        return READER_POS ? [READER_POS.x, READER_POS.y, READER_POS.z] : null;
      },
      vrCloseBook: function () {
        reader.closeBook();
      },
      vrFocusState: function () {
        return focusDebug ? focusDebug() : null;
      },
    };
  }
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

  // Filled by initSelection() with a closure over the live focus state, so
  // headless tests can read which book each raycaster currently points at.
  let focusDebug = null;

  // Single active laser: the controller that LAST PULLED THE TRIGGER owns
  // the visible laser — its raycaster stays enabled (line shown, aim
  // assist running, trigger selecting) while the other hand's raycaster
  // is disabled until it pulls. Default owner: the right hand. Set in
  // initSelection(); consulted by setRaycasterLines().
  let activeRayEl = null;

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
   * direction and the trigger side. If the model looks tilted relative to
   * the laser on real hardware, tweak MODEL_PITCH_BIAS / MODEL_Z_OFFSET
   * (applied at model load).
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

      // Buttons — per-hand map, confirmed via the ?debug=1 overlay
      // in-headset (the two hands report asymmetric mappings): trigger is
      // 0 on both; the grip is 1 on the LEFT but 10 on the RIGHT (11 vs 12
      // button arrays), so the right grip is accepted at 1 OR 10. The rest
      // is emitted by raw index as sf-b<i> (right face A/B/X/Y = 4/5/7/8,
      // left d-pad up/down/left/right = 7/8/9/10, left menu = 12).
      const b = gp.buttons || [];
      // Trigger: full-squeeze only (value >= 0.9) so a half pull doesn't
      // select/open.
      this.updateButton(b[0], 'sf-trigger', 0.9, 0.75); // press >= 0.9, release < 0.75
      this.updateButton(b[1], 'sf-grip');
      if (this.data.hand === 'right') { this.updateButton(b[10], 'sf-gripalt'); }
      for (let i = 2; i < b.length; i++) { this.updateButton(b[i], 'sf-b' + i); }

      // Trigger: subtle pull-back toward the user (+Z in the controller's
      // frame; -Z is the laser direction) + blue glow.
      this.triggerValue = b[0] ? (b[0].value || 0) : 0;
      this.gripValue = Math.max(b[1] ? (b[1].value || 0) : 0,
        (this.data.hand === 'right' && b[10]) ? (b[10].value || 0) : 0);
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

    updateButton: function (btn, name, threshold = null, releaseThreshold = null) {
      if (!btn) { return; }
      // threshold == null: trust the driver's `pressed` flag. Otherwise
      // hysteresis: press at `threshold`, release only below
      // `releaseThreshold` (defaults to the press threshold) — a trigger
      // hovered right on the stop chatters without a release margin.
      let pressed;
      if (threshold == null) {
        pressed = !!btn.pressed;
      } else if (this.btnState[name]) {
        pressed = (btn.value || 0) >= (releaseThreshold == null ? threshold : releaseThreshold);
      } else {
        pressed = (btn.value || 0) >= threshold;
      }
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
      bounds: { type: 'number', default: 18.5 },
    },

    init: function () {
      this.vel = V3();
      this.yaw = 0;
      this.stickArmed = true;
      this.camEl = this.el.querySelector('[camera]');
      this.leftEl = document.getElementById('sf-ctrl-left');
      this.rightEl = document.getElementById('sf-ctrl-right');
      this._q = new THREE.Quaternion();
      this._fwd = V3();
      this._right = V3();
      this._target = V3();
      this._h = V3(); // head XZ at snap trigger (permanent scratch)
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

      // --- snap turn (right stick x), INSTANT, pivoted at the head ---
      // The full turn is applied in a single frame — animating a snap turn
      // over time reads as slow rotation and is nauseating in VR; an
      // atomic 45-degree step reads as a deliberate head turn.
      const rsScale = radialScale(rs.x, rs.y);
      const rsX = rs.x * rsScale;
      if (!this.stickArmed && Math.abs(rsX) < 0.15) {
        // Hysteresis: snap fires above 0.5, but only re-arms when the stick
        // is nearly recentered — otherwise thumb jitter near the halfway
        // point re-triggers rapid snaps.
        this.stickArmed = true;
      } else if (this.stickArmed && Math.abs(rsX) > 0.5) {
        // three.js is right-handed: +rotation.y turns LEFT, so pushing the
        // stick RIGHT must turn right (negative yaw).
        const dir = rsX > 0 ? -1 : 1;
        const a = dir * THREE.MathUtils.degToRad(this.data.turnDegrees);
        this.yaw += a;
        this.el.object3D.rotation.y = this.yaw;
        // Rotate the rig around the head, not the rig origin, so
        // room-scale users who walked away from their spawn pivot in place.
        const p = this.el.object3D.position;
        cam.getWorldPosition(this._h);
        this._h.set(this._h.x, p.y, this._h.z);
        const c = Math.cos(a), s = Math.sin(a);
        const dx = p.x - this._h.x, dz0 = p.z - this._h.z;
        this.el.object3D.position.set(
          this._h.x + dx * c + dz0 * s,
          p.y,
          this._h.z - dx * s + dz0 * c,
        );
        this.stickArmed = false;
        if (R && R.pulse) { R.pulse(0.3, 30); }
      }
      this.yaw = this.el.object3D.rotation.y;

      // --- room bounds ---
      const p = this.el.object3D.position;
      const b = this.data.bounds;
      p.x = THREE.MathUtils.clamp(p.x + this.vel.x * dt, -b, b);
      p.z = THREE.MathUtils.clamp(p.z + this.vel.z * dt, -b, b);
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

    // `box` is the invisible, STATIONARY hitbox volume (.clickable); the
    // visible book is its .book-visual child. Focus tracking keys off the
    // hitbox (so the beam never loses the book while the visual slides
    // forward), while all visual effects (color, scale, pop) target the
    // visual. A book that is "checked out" (flying to / open in the reader)
    // ignores focus and selection entirely.
    function vis (box) { return box.querySelector('.book-visual'); }

    function showLabel (box) {
      if (!label) { return; }
      const v = vis(box);
      const wp = ((v && v.object3D) ? v : box).object3D.getWorldPosition(V3());
      label.object3D.position.set(wp.x, wp.y + 0.34, wp.z);
      if (labelText) { labelText.setAttribute('value', box.getAttribute('data-book-title') || ''); }
      label.setAttribute('visible', 'true');
    }

    function releaseVisual () {
      if (!focused) { return; }
      const box = focused;
      const v = vis(box);
      focused = null;
      if (v) {
        v.setAttribute('color', box.dataset.baseColor);
        v.setAttribute('animation__focus', {
          property: 'scale', to: '1 1 1', dur: 100, easing: 'easeOutQuad',
        });
        // Animate back to the visual's captured base position, not a
        // hardcoded '0 0 0'.
        v.setAttribute('animation__pop', {
          property: 'position', to: box.dataset.basePos, dur: 200, easing: 'easeOutQuad',
        });
      }
      if (label) { label.setAttribute('visible', 'false'); }
    }

    // Aim-assist scoring ------------------------------------------------
    // The hitbox volumes are only ~5 cm wider than each spine, but from
    // an oblique angle a book's VISIBLE silhouette (thickness +
    // depth·sin θ) is much wider, so a beam landing on the book's
    // apparent edge can miss the volume entirely (or cross a
    // neighbour's overlapping volume first). Focus is therefore decided
    // by proximity to each book's STATIONARY spine axis — the vertical
    // line on the spine face — not by which volume surface the ray
    // crosses first. The thin spines make the nearest-axis test
    // unambiguous even where the oversized hitboxes overlap, and the
    // axis stays put while the visual pops forward, so the beam never
    // loses a book mid-pop.
    const AIM_TOL = 0.07;        // m: beam must be within 7 cm of a spine
    const SPINE_HALF_H = 0.16;   // half of the visual's 0.32 m height
    const SPINE_Z_OFF = 0.017;   // spine face = hitbox centre + 0.017 m
                                 // (visual front 0.107 − hitbox offset 0.09)
    const allHitboxes = Array.from(document.querySelectorAll('.book-hitbox'));
    const aimQ = new THREE.Quaternion();
    const aimN = new THREE.Vector3();
    const aimP0 = new THREE.Vector3();
    const aimP1 = new THREE.Vector3();
    const aimV = new THREE.Vector3(0, 2 * SPINE_HALF_H, 0); // world Y: an
                                                            // upright book's spine is vertical
    const AIM_C_SQ = aimV.dot(aimV);
    const aimW = new THREE.Vector3();
    const aimC = new THREE.Vector3();
    const aimTmp = new THREE.Vector3();

    // Perpendicular distance from the ray (origin o, unit dir d) to the
    // spine segment (bottom p1, direction v), scored only UP TO sPlane —
    // the distance at which the ray crosses this shelf's spine plane. An
    // unclamped ray pierces the target book and keeps going, passing
    // closer to a NEIGHBOUR'S spine behind the shelf than to the aimed
    // one; the beam physically stops at the book, so scoring stops there.
    function raySpineDist (o, d, p1, v, sPlane) {
      aimW.copy(o).sub(p1);
      const b = d.dot(v);
      const cSq = AIM_C_SQ;
      const dDot = d.dot(aimW);
      const e = v.dot(aimW);
      const denom = cSq - b * b; // |d|=1: |d|²|v|² − (d·v)²
      let s, t;
      if (denom < 1e-12) {
        s = 0;
        t = cSq > 1e-12 ? Math.min(1, Math.max(0, e / cSq)) : 0;
      } else {
        s = (b * e - cSq * dDot) / denom;
        t = (e - b * dDot) / denom;
        if (s < 0) {
          // Minimize |w − v·t|² over t → t = e/|v|².
          s = 0;
          t = cSq > 1e-12 ? Math.min(1, Math.max(0, e / cSq)) : 0;
        } else if (t < 0) {
          // Minimize |w + d·s|² over s → s = −d·w.
          t = 0;
          s = Math.max(0, -dDot);
        } else if (t > 1) {
          // Minimize |(w − v) + d·s|² over s → s = −d·(w − v) = b − dDot.
          // (s is a distance along the UNIT ray — no /cSq here; dDot is
          // negative when the ray points toward the shelf, so the old
          // (dDot + b)/cSq collapsed to 0 or overshot for beams that
          // arrive just above a spine's top edge.)
          t = 1;
          s = Math.max(0, b - dDot);
        }
      }
      const sClamped = s > sPlane;
      s = Math.min(s, sPlane);
      if (sClamped) {
        // t was optimal for the unclamped s — re-project it onto the
        // spine segment for the clamped one (t*(s) = (e + (d·v)s)/|v|²).
        t = Math.min(1, Math.max(0, (e + b * s) / cSq));
      }
      // |(o + d·s) − (p1 + v·t)| — scratch vector, no per-call clone.
      aimTmp.copy(v).multiplyScalar(t);
      return aimW.copy(o).addScaledVector(d, s).sub(p1).sub(aimTmp).length();
    }

    function bestBookForRay (ownerEl) {
      const rc = ownerEl && ownerEl.components && ownerEl.components.raycaster;
      if (!rc || !rc.data || rc.data.enabled === false) { return null; }
      const ray = rc.raycaster && rc.raycaster.ray;
      if (!ray) { return null; }
      const o = ray.origin;
      const d = ray.direction;
      let best = null;
      let bestS = Infinity;
      let bestD = AIM_TOL;
      for (const box of allHitboxes) {
        if (box.dataset.checkedOut || !box.object3D) { continue; }
        box.object3D.getWorldPosition(aimC);
        // Outward spine normal from the book's world orientation (local
        // +Z is the spine face) — works for shelves rotated in any
        // direction, not just world +Z. A ray that isn't travelling
        // toward this spine face (facing away / parallel) can't aim it.
        box.object3D.getWorldQuaternion(aimQ);
        aimN.set(0, 0, 1).applyQuaternion(aimQ);
        const denomN = d.dot(aimN);
        if (denomN >= -1e-6) { continue; }
        // Spine plane = box centre offset along the normal; sPlane is
        // where the ray crosses it — the beam stops at the book, so
        // scoring beyond is phantom (see raySpineDist). Raw value, NOT
        // clamped: a spine behind the ray origin (sPlane <= 0) can't be
        // aimed, and clamping to 0 used to let a shelf within a hand
        // width BEHIND the origin win over the one actually aimed.
        aimP0.copy(aimC).addScaledVector(aimN, SPINE_Z_OFF);
        const sPlane = aimW.copy(aimP0).sub(o).dot(aimN) / denomN;
        if (sPlane <= 0) { continue; }
        aimP1.copy(aimP0);
        aimP1.y -= SPINE_HALF_H;
        const dist = raySpineDist(o, d, aimP1, aimV, sPlane);
        if (dist >= AIM_TOL) { continue; }
        // Aisle occlusion: the ray crosses the NEARER spine plane first,
        // so when two books both score, the front one wins even if an
        // occluded spine behind it happens to be closer to the beam line.
        // "Same shelf" is a ~5 cm depth band around the best spine plane,
        // not 1e-4: the unbounded old tie band let any farther aisle with
        // a smaller dist steal focus through the front shelf, and the
        // epsilon boundary made same-shelf books with different spine
        // thicknesses compare at the edge. Inside the band, break ties on
        // perpendicular distance; a spine more than 5 cm behind the best
        // plane can never win.
        if (!best || sPlane < bestS - 0.05 ||
            (sPlane <= bestS + 0.05 && dist < bestD)) {
          best = box;
          bestS = sPlane;
          bestD = dist;
        }
      }
      return best;
    }

    function setFocus (box, owner) {
      if (box.dataset.checkedOut) { return; }
      // While a book is open in the reader, shelf focus stays off:
      // otherwise pointing across the room pops other books out and floats
      // the title label over the pages.
      if (reader.active) { return; }
      if (!box.object3D) { return; }
      // (Which book a ray points at is decided by recomputeFocus() via
      // bestBookForRay — the nearest-spine aim assist — not by the first
      // surface the ray crosses.)
      const v = vis(box);
      // Capture the visual's own position once, at first focus — by then
      // the entity is initialized (reading object3D at script-load time,
      // before A-Frame has initialized the scene, would throw). The pop
      // animation goes to baseZ + 0.15 and back to base.
      if (v && v.object3D && box.dataset.basePos === undefined) {
        const bp = v.object3D.position;
        box.dataset.basePos = bp.x + ' ' + bp.y + ' ' + bp.z;
        box.dataset.popPos = bp.x + ' ' + bp.y + ' ' + (bp.z + 0.15);
      }
      if (owner) { focusByRay.set(owner, box); }
      if (focused === box) { showLabel(box); return; }
      releaseVisual();
      focused = box;
      if (v) {
        v.setAttribute('color', FOCUS_COLOR);
        // Single animation instance per property; changing `to` re-triggers
        // it, so hover in/out never fights a second instance.
        v.setAttribute('animation__focus', {
          property: 'scale', to: '1.05 1.05 1.05', dur: 100, easing: 'easeOutQuad',
        });
        v.setAttribute('animation__pop', {
          property: 'position', to: box.dataset.popPos, dur: 200, easing: 'easeOutQuad',
        });
      }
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

    // Single re-evaluation entry point: every event (and the 100 ms tick)
    // funnels here with the owner's aim-assist winner as `best`.
    function applyFocusChange (ownerEl, best) {
      const prev = focusByRay.get(ownerEl);
      if (best === prev) { return; }
      if (prev) { focusByRay.delete(ownerEl); }
      if (best) { focusByRay.set(ownerEl, best); }
      // The highlighted book belongs to whichever ray focused it most
      // recently; if no ray keeps it, hand the highlight to a live ray's
      // book (or release).
      if (focused && focused !== best) {
        let stillOwned = false;
        for (const b of focusByRay.values()) {
          if (b === focused) { stillOwned = true; break; }
        }
        if (!stillOwned) {
          // Release FIRST, while `focused` still names the old book —
          // releaseVisual() is a no-op once focused is null, and the old
          // book's highlight would otherwise stick (the every-hop leak).
          releaseVisual();
          if (focusByRay.size > 0) {
            setFocus(focusByRay.values().next().value, null);
          }
        }
      }
      if (best && focused !== best) { setFocus(best, ownerEl); }
    }

    function recomputeFocus (ownerEl) {
      // No aim-assist work while a book is open (lasers are off anyway) —
      // otherwise the 10 Hz tick scores every book in the library for
      // nothing.
      const best = reader.active ? null : bestBookForRay(ownerEl);
      applyFocusChange(ownerEl, best);
    }

    function selectBook (box, ctrlEl) {
      if (navigating || box.dataset.checkedOut) { return; }
      const id = box.getAttribute('data-book-id');
      if (!id) { return; }
      if (ctrlEl) {
        // VR: immersive reader. Release the highlight if this book was the
        // focused one, then hand off. openBook falls back to /player/<id>/
        // navigation for books without extractable text.
        if (focused === box) { releaseVisual(); }
        reader.openBook(box, ctrlEl);
        return;
      }
      // Desktop: classic navigation.
      navigating = true; // until the page goes away; no double fire
      const v = vis(box);
      if (v) { v.setAttribute('color', SELECT_COLOR); }
      if (label) { label.setAttribute('visible', 'false'); }
      setTimeout(() => { window.location.href = '/player/' + id + '/'; }, 160);
    }

    // Hitboxes overlap by the selection slack, and the raycaster only
    // emits per-book intersected/cleared when the intersected SET changes.
    // The closest entity can flip between two already-intersected books
    // with no set change — the raycaster's closest-changed event covers
    // that transition (it also re-fires on first hit / all-cleared, which
    // the per-book listeners already handle idempotently).
    // Raycaster events are only triggers: the nearest-spine aim assist
    // (recomputeFocus) is the sole arbiter of which book a beam points at.
    function wireRaycasterFocus (ownerEl) {
      if (!ownerEl) { return; }
      ownerEl.addEventListener('raycaster-closest-entity-changed', () => {
        recomputeFocus(ownerEl);
      });
    }

    // --- Single active laser ----------------------------------------------
    // Only one controller raycaster is live at a time. Ownership passes to
    // whichever controller LAST PULLED THE TRIGGER (sf-triggerdown is the
    // >=0.9 squeeze, hysteresis already applied upstream): its laser line
    // is shown, its aim assist runs, and its trigger selects — while the
    // other hand's raycaster is disabled. A disabled owner scores no books
    // (bestBookForRay returns null), so any stale focus entry it left
    // behind self-clears on the next 100 ms tick.
    const raycastEls = ['sf-ctrl-left', 'sf-ctrl-right'].map(
      (id) => document.getElementById(id)).filter(Boolean);
    if (!activeRayEl) { activeRayEl = document.getElementById('sf-ctrl-right'); }
    function setRayActive (el, on) {
      if (!el) { return; }
      el.setAttribute('raycaster', 'enabled', !!on);
      // Line follows the active hand, but stays hidden while a book is
      // open (setRaycasterLines(false) owns that state during reading).
      el.setAttribute('raycaster', 'showLine', !!on && !reader.active);
    }
    function activateRaycast (el) {
      if (!el || el === activeRayEl) { return; }
      const old = activeRayEl;
      activeRayEl = el;
      setRayActive(old, false);
      setRayActive(el, true);
      // Recompute the incoming hand FIRST so clearFocusFor() sees its
      // entry — when both hands were on the same book the highlight is
      // kept alive instead of blinking out during the handoff.
      recomputeFocus(el);
      if (old && focusByRay.has(old)) {
        clearFocusFor(old, focusByRay.get(old));
      }
    }
    // Initial state: right hand owns the laser.
    raycastEls.forEach((el) => setRayActive(el, el === activeRayEl));

    // Trigger selects the book THIS controller's laser is on — no
    // cross-hand misfires, and if both lasers share a book, only the
    // triggering hand's haptics fire. Pulling the trigger also makes THIS
    // hand the laser owner (single active raycaster, above).
    ['sf-ctrl-left', 'sf-ctrl-right'].forEach((id) => {
      const el = document.getElementById(id);
      if (!el) { return; }
      wireRaycasterFocus(el);
      el.addEventListener('sf-triggerdown', () => {
        activateRaycast(el);
        const box = focusByRay.get(el);
        // Pass the ENTITY, not the component — the reader reparents DOM
        // nodes under it (anchorEl.appendChild / addEventListener /
        // object3D.localToWorld all require a DOM element).
        if (box) { selectBook(box, el); }
      });
    });

    document.querySelectorAll('.clickable[data-book-id]').forEach((box) => {
      const v = box.querySelector('.book-visual');
      box.dataset.baseColor = (v && v.getAttribute('color')) || '#4A3B32';

      const wire = (node) => {
        // A-Frame's raycaster emits raycaster-intersected(-cleared) on the
        // hit entity; e.detail.el is the raycaster owner. The events are
        // used only to trigger a re-evaluation — bestBookForRay decides
        // (there is no 'rayhit'/'rayout' in A-Frame 1.5 — those never fired).
        node.addEventListener('raycaster-intersected', (e) => {
          if (e.detail && e.detail.el) { recomputeFocus(e.detail.el); }
        });
        node.addEventListener('raycaster-intersected-cleared', (e) => {
          if (e.detail && e.detail.el) { recomputeFocus(e.detail.el); }
        });
        // Desktop hover comes from the mouse raycaster: the cursor's
        // raycaster-closest-entity-changed (wired in wireRaycasterFocus).
        // DOM mouseenter/mouseleave are the wrong signal for 3D hover, and
        // the old handler referenced an undefined `e` (ReferenceError on
        // first hover). Clicks still arrive on the hovered entity.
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
    // Desktop hover: the cursor entity's raycaster drives the same
    // closest-entity focus path as the VR lasers (covers closest flips
    // inside the overlap slack that per-book events miss).
    wireRaycasterFocus(document.querySelector('[cursor]'));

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

    // Aim assist is computed from the raw ray (nearest spine within a
    // tolerance), which changes as the head moves even when the
    // intersected-SET is unchanged — so re-evaluate on a slow tick as well
    // as on raycaster events. 10 Hz is plenty for hover feel; each pass is
    // a handful of ray-segment distance tests.
    const aimOwners = [
      document.getElementById('sf-ctrl-left'),
      document.getElementById('sf-ctrl-right'),
      document.querySelector('[cursor]'),
    ].filter(Boolean);
    setInterval(() => {
      aimOwners.forEach((o) => recomputeFocus(o));
    }, 100);

    // Test hook (headless): which book each raycaster currently points at.
    focusDebug = function () {
      return {
        focused: focused ? focused.getAttribute('data-book-id') : null,
        active: (activeRayEl && activeRayEl.id) || null,
        byRay: Object.fromEntries(
          Array.from(focusByRay.entries()).map((kv) => [
            (kv[0] && (kv[0].id || kv[0].tagName)) || 'unknown',
            kv[1] ? kv[1].getAttribute('data-book-id') : null,
          ]),
        ),
      };
    };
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
    // Keep the panel well inside the per-eye FOV (roughly ±27° H, ±19° V
    // on the Frame): at z=-1.1 a 0.88×0.22 panel spans ~±22° H and
    // ~12..18° V, so it is never clipped when the head tilts toward the
    // shelf. (The old 1.15 m panel at x=-0.45 sat at the FOV edge and its
    // top/left corners ran off-frame.)
    const plane = document.createElement('a-plane');
    plane.setAttribute('width', '0.88');
    plane.setAttribute('height', '0.22');
    plane.setAttribute('color', '#000000');
    plane.setAttribute('opacity', '0.55');
    plane.setAttribute('shader', 'flat');
    const txt = document.createElement('a-text');
    txt.setAttribute('value', '');
    txt.setAttribute('width', '0.80');
    txt.setAttribute('align', 'left');
    txt.setAttribute('color', '#9ff09f');
    txt.setAttribute('position', '-0.40 0 0.01');
    ov.appendChild(plane);
    ov.appendChild(txt);
    // Set the transform via attributes, not object3D: A-Frame's default
    // position/rotation components initialize from attributes when the
    // entity attaches and would clobber direct object3D writes made before
    // cam.appendChild(ov).
    ov.setAttribute('position', '0 0.24 -1.1');
    ov.setAttribute('rotation', '0 0 0');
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
    // Display names from the in-headset-confirmed mapping (file header);
    // unknown indices stay raw. (The two hands map differently.)
    const NAMES = {
      left: { 0: 'trig', 1: 'grip', 3: 'stick', 7: 'dU', 8: 'dD', 9: 'dL', 10: 'dR', 12: 'menu' },
      right: { 0: 'trig', 3: 'stick', 4: 'A', 5: 'B', 7: 'X', 8: 'Y', 10: 'grip' },
    }[hand] || {};
    const pressed = (gp.buttons || []).map((x, i) => (x && x.pressed ? i : -1)).filter((i) => i >= 0);
    debugState.lines[hand] = hand.toUpperCase() + ' stick(' + stick.x.toFixed(2) + ',' +
      stick.y.toFixed(2) + ') trig=' + trig.toFixed(2) + ' grip=' + grip.toFixed(2) +
      ' btn=' + (gp.buttons || []).length +
      (pressed.length ? ' down=[' + pressed
        .map((i) => (NAMES[i] ? NAMES[i] + '(' + i + ')' : String(i)))
        .join(',') + ']' : '');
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
   * Immersive reader: the selected book flies to the selecting
   * controller and opens into a two-page spread. Immersive VR has no DOM,
   * so the book's text (fetched from /vr-book-text/<id>/) is wrapped and
   * drawn onto canvas page textures.
   *
   *   right: face X (7)    previous page
   *   right: face B (5)    next page
   *   right: face Y (8)    close & return the book to its shelf slot
   *   left:  d-pad left (9)   previous page
   *   left:  d-pad right (10) next page
   *   left:  d-pad up (7)     close & return the book to its shelf slot
   * ------------------------------------------------------------------ */

  // Reading anchor in controller space 0 cm in front of the palm
  // (was -0.22; moved closer at the user's request). Tune here if needed.
  const READER_POS = new THREE.Vector3(0, 0.02, 0); // in controller space
  const READER_TILT_X = -16; // tilt the spread back toward the face (deg)
  const PAGE_W = 0.30, PAGE_H = 0.40, PAGE_ANGLE = 8; // per-side V-open (deg)
  const CANVAS_W = 1024, CANVAS_H = 1360, FONT = '36px Georgia, serif';
  const MARGIN = 64, LINE_H = 56;
  const LINES_PER_PAGE = Math.floor((CANVAS_H - 2 * MARGIN - 50) / LINE_H);
  const FLY_MS = 800, OPEN_MS = 300;
  const PAPER = '#f6efe0', INK = '#2a2018';

  // A-Frame 1.5 primitive entities (a-plane, a-box, ...) keep a bare
  // THREE.Object3D as el.object3D and parent the actual Mesh inside it —
  // el.object3D.material does NOT exist. This finds the real mesh.
  function getMesh (el) {
    if (!el || !el.object3D) { return null; }
    if (el.object3D.isMesh) { return el.object3D; }
    const kids = el.object3D.children || [];
    for (let i = 0; i < kids.length; i++) {
      if (kids[i].isMesh) { return kids[i]; }
    }
    return null;
  }

  // Hide/show the laser lines while a book is open. Only the ACTIVE
  // raycaster (activeRayEl) ever shows a line.
  function setRaycasterLines (show) {
    ['sf-ctrl-left', 'sf-ctrl-right'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) { el.setAttribute('raycaster', 'showLine', show && el === activeRayEl); }
    });
  }

  // The visual's resting LOCAL position inside its hitbox (dataset.basePos,
  // captured at first focus) — the fly-back destination. (0 0 0 unless the
  // visual has a non-zero resting offset inside the hitbox.)
  function slotLocalPos (box) {
    const bp = (box && box.dataset.basePos || '0 0 0').trim().split(/\s+/).map(Number);
    return new THREE.Vector3(bp[0] || 0, bp[1] || 0, bp[2] || 0);
  }

  // Total page count while a book is still wrapping: scale the lines
  // produced so far by the fraction of the text consumed (lines track
  // words roughly linearly). Grows with wrapStep() and converges to the
  // exact count when wrapping finishes.
  function estimatePages (r) {
    if (r.wrapDone) { return r.pages.length; }
    const linesSoFar = r.pages.length * r.linesPerPage +
      r.pendingLines.length + (r.openLine ? 1 : 0);
    if (!r.totalWords || !r.wordsDone) { return r.pages.length; }
    const estLines = linesSoFar * (r.totalWords / r.wordsDone);
    return Math.max(r.pages.length, Math.ceil(estLines / r.linesPerPage));
  }

  const COVER_T = 0.0035;      // 3.5 mm hardcover boards & spine
  const MIN_BOOK_T = 0.008;    // 8 mm thinnest page block (short works)
  const MAX_BOOK_T = 0.038;    // 38 mm thickest page block (long tomes)
  const MIN_SIDE_T = 0.0018;   // 1.8 mm minimum leaf stack per side
  const STRIPE_UNIT = 0.016;   // 16 mm of paper per procedural stripe cycle
  const TURN_MS = 560;          // page-turn animation duration (ms)
  const LEAF_LIFT = 0.0006;     // 0.6 mm clearance above slab +Z surface
  const LEAF_SEGS = 14;         // horizontal subdivisions along the curl axis
  const LEAF_CURL_RAD = 0.3;   // peak mid-turn bend (~12.6 deg) from spine to fore-edge
  const LEAF_HALF_T = 0.00015;  // half-thickness separating front/back leaf faces
  const PAPER_BASE = '#f8f4ec'; // clean light paper base visible at outer edges

  // Exact stops from --background-split-page, applied outer edge (0%) -> spine (100%).
  const SPLIT_PAGE_STOPS = [
    [0.00, 'rgba(245, 241, 230, 0.05)'],
    [0.30, 'rgba(247, 238, 228, 0.10)'],
    [0.50, 'rgba(249, 236, 226, 0.20)'],
    [0.70, 'rgba(250, 234, 188, 0.40)'],
    [0.90, 'rgba(252, 232, 190, 0.80)'],
    [1.00, 'rgba(254, 230, 192, 0.90)'],
  ];

  function paintPageBackground (ctx, side) {
    ctx.fillStyle = PAPER_BASE;
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    const outerX = side === 'left' ? 0 : CANVAS_W;
    const spineX = side === 'left' ? CANVAS_W : 0;
    // Warm parchment gradient building from outer edge (0%) toward the spine (100%)
    const warm = ctx.createLinearGradient(outerX, 0, spineX, 0);
    for (let i = 0; i < SPLIT_PAGE_STOPS.length; i++) {
      warm.addColorStop(SPLIT_PAGE_STOPS[i][0], SPLIT_PAGE_STOPS[i][1]);
    }
    ctx.fillStyle = warm;
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    // Broad soft gutter shadow + narrow crease along the inner spine edge
    const shadowW = Math.round(CANVAS_W * 0.22);
    const sx0 = side === 'left' ? CANVAS_W - shadowW : shadowW;
    const gutter = ctx.createLinearGradient(sx0, 0, spineX, 0);
    gutter.addColorStop(0.00, 'rgba(92, 68, 46, 0.00)');
    gutter.addColorStop(0.45, 'rgba(92, 68, 46, 0.04)');
    gutter.addColorStop(0.78, 'rgba(92, 68, 46, 0.11)');
    gutter.addColorStop(0.96, 'rgba(84, 60, 40, 0.20)');
    gutter.addColorStop(1.00, 'rgba(72, 50, 32, 0.30)');
    ctx.fillStyle = gutter;
    ctx.fillRect(side === 'left' ? CANVAS_W - shadowW : 0, 0, shadowW, CANVAS_H);
  }

  // Arc-length-preserving curl along local X (spine=0 .. fore-edge=PAGE_W).
  // bend < 0 bows into -Z (forward right->left turn); bend > 0 bows into +Z (backward).
  function deformLeafGeometry (r, bend) {
    if (!r.leafGeoF || !r.leafGeoB) { return; }
    const cols = LEAF_SEGS + 1;
    const segLen = PAGE_W / LEAF_SEGS;
    const xs = r.leafCurveX;
    const zs = r.leafCurveZ;
    const nxs = r.leafCurveNX;
    const nzs = r.leafCurveNZ;
    let cx = 0;
    let cz = 0;
    xs[0] = 0;
    zs[0] = 0;
    nxs[0] = 0;
    nzs[0] = 1;
    for (let c = 1; c <= LEAF_SEGS; c++) {
      const uMid = (c - 0.5) / LEAF_SEGS;
      const uEnd = c / LEAF_SEGS;
      // Slightly stiffer near the binding, more flex toward the outer edge
      const midPhi = bend * Math.pow(uMid, 1.15);
      const endPhi = bend * Math.pow(uEnd, 1.15);
      cx += segLen * Math.cos(midPhi);
      cz += segLen * Math.sin(midPhi);
      xs[c] = cx;
      zs[c] = cz;
      nxs[c] = -Math.sin(endPhi);
      nzs[c] = Math.cos(endPhi);
    }
    const posF = r.leafGeoF.attributes.position;
    const posB = r.leafGeoB.attributes.position;
    for (let row = 0; row < 2; row++) {
      const base = row * cols;
      for (let ix = 0; ix < cols; ix++) {
        const idx = base + ix;
        // Front plane: ix=0 at spine, ix=LEAF_SEGS at fore-edge
        posF.setX(idx, xs[ix] + nxs[ix] * LEAF_HALF_T);
        posF.setZ(idx, zs[ix] + nzs[ix] * LEAF_HALF_T);
        // Back plane was rotated PI around Y: ix=0 is fore-edge, ix=LEAF_SEGS is spine
        const bc = LEAF_SEGS - ix;
        posB.setX(idx, xs[bc] - nxs[bc] * LEAF_HALF_T);
        posB.setZ(idx, zs[bc] - nzs[bc] * LEAF_HALF_T);
      }
    }
    posF.needsUpdate = true;
    posB.needsUpdate = true;
  }

  const TURN_SOUND_GAIN = 0.155; // overall page-turn volume
  // Procedural Web Audio paper-turn synth (lazy init, zero external assets).
  let turnAudioCtx = null;
  let paperTexBuf = null;
  let paperBodyBuf = null;

  function getTurnAudio () {
    const AudioCtx = typeof window !== 'undefined' &&
      (window.AudioContext || window.webkitAudioContext);
    if (!AudioCtx) { return null; }
    if (!turnAudioCtx) { turnAudioCtx = new AudioCtx(); }
    if (!paperTexBuf) {
      const sr = turnAudioCtx.sampleRate;
      const len = Math.floor(sr * 1.6);
      const tex = turnAudioCtx.createBuffer(1, len, sr);
      const body = turnAudioCtx.createBuffer(1, len, sr);
      const tOut = tex.getChannelData(0);
      const bOut = body.getChannelData(0);

      // Dry paper friction: differentiated white noise shaped by an irregular
      // stick-slip roughness envelope + sparse micro-crinkle impulses.
      let prevW = 0;
      let roughEnv = 0.5;
      let roughTarget = 0.5;
      let roughCount = 0;
      let crinkle = 0;
      let lpState = 0;
      const crinkleDecay = Math.exp(-1 / (sr * 0.00055));

      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        // Differentiate to emphasize dry high-mid paper grain over low rumble
        const diff = (w - prevW) * 0.5;
        prevW = w;

        // Choppy fiber-drag modulation (changes target every ~5-14 ms)
        if (--roughCount <= 0) {
          roughTarget = 0.25 + Math.random() * 0.75;
          roughCount = Math.floor(sr * (0.005 + Math.random() * 0.009));
        }
        roughEnv += (roughTarget - roughEnv) * 0.006;

        // Occasional tiny paper-stiffness micro-buckles
        if (Math.random() < 0.0014) {
          crinkle += (Math.random() * 2 - 1) * 0.7;
        }
        crinkle *= crinkleDecay;

        tOut[i] = Math.max(-1, Math.min(1, diff * roughEnv * 0.85 + crinkle * 0.45));

        // Soft low-passed noise for the subtle sheet-flex body layer
        lpState += (w - lpState) * 0.08;
        bOut[i] = lpState * 1.4;
      }

      paperTexBuf = tex;
      paperBodyBuf = body;
    }
    return { ctx: turnAudioCtx, tex: paperTexBuf, body: paperBodyBuf };
  }

  function playPageTurnSound (dir) {
    try {
      const audio = getTurnAudio();
      if (!audio) { return; }
      const ctx = audio.ctx;
      if (ctx.state === 'suspended') { ctx.resume().catch(() => {}); }

      const now = ctx.currentTime + 0.005;
      const jitter = 0.94 + Math.random() * 0.12;
      const randOffset = (buf, dur) =>
        Math.random() * Math.max(0.01, buf.duration - dur - 0.05);

      // Master bus with gentle stereo pan following the turning leaf
      const master = ctx.createGain();
      master.gain.value = TURN_SOUND_GAIN;
      if (typeof ctx.createStereoPanner === 'function') {
        const pan = ctx.createStereoPanner();
        const startPan = dir > 0 ? 0.22 : -0.22;
        pan.pan.setValueAtTime(startPan, now);
        pan.pan.linearRampToValueAtTime(-startPan, now + 0.26);
        master.connect(pan);
        pan.connect(ctx.destination);
      } else {
        master.connect(ctx.destination);
      }

      // Dry lift & slide friction (static broad band — no sweeping wind filter)
      const slideDur = 0.21;
      const slideSrc = ctx.createBufferSource();
      slideSrc.buffer = audio.tex;
      slideSrc.playbackRate.value = jitter;
      const slideHP = ctx.createBiquadFilter();
      slideHP.type = 'highpass';
      slideHP.frequency.value = 1750;
      const slideLP = ctx.createBiquadFilter();
      slideLP.type = 'lowpass';
      slideLP.frequency.value = 4200;
      const slideGain = ctx.createGain();
      slideGain.gain.setValueAtTime(0.0001, now);
      // Initial crisp separation off the stack, brief dip, lighter mid-flip rustle
      slideGain.gain.linearRampToValueAtTime(0.65, now + 0.016);
      slideGain.gain.linearRampToValueAtTime(0.28, now + 0.068);
      slideGain.gain.linearRampToValueAtTime(0.46, now + 0.125);
      slideGain.gain.exponentialRampToValueAtTime(0.0001, now + slideDur);
      slideSrc.connect(slideHP);
      slideHP.connect(slideLP);
      slideLP.connect(slideGain);
      slideGain.connect(master);
      slideSrc.start(now, randOffset(audio.tex, slideDur), slideDur + 0.02);

      // Subtle low-mid sheet flex (gives paper weight without airflow hiss)
      const bodyDur = 0.19;
      const bodySrc = ctx.createBufferSource();
      bodySrc.buffer = audio.body;
      bodySrc.playbackRate.value = jitter;
      const bodyBP = ctx.createBiquadFilter();
      bodyBP.type = 'bandpass';
      bodyBP.frequency.value = 420 * jitter;
      bodyBP.Q.value = 0.65;
      const bodyGain = ctx.createGain();
      bodyGain.gain.setValueAtTime(0.0001, now + 0.025);
      bodyGain.gain.linearRampToValueAtTime(0.3, now + 0.095);
      bodyGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.025 + bodyDur);
      bodySrc.connect(bodyBP);
      bodyBP.connect(bodyGain);
      bodyGain.connect(master);
      bodySrc.start(now + 0.025, randOffset(audio.body, bodyDur), bodyDur + 0.02);

      // Soft damped settle as the leaf lands flat on the opposite slab (~200-265 ms)
      const landAt = now + 0.185;
      const landDur = 0.085;
      const landSrc = ctx.createBufferSource();
      landSrc.buffer = audio.tex;
      landSrc.playbackRate.value = 0.88 * jitter;
      const landHP = ctx.createBiquadFilter();
      landHP.type = 'highpass';
      landHP.frequency.value = 380;
      const landLP = ctx.createBiquadFilter();
      landLP.type = 'lowpass';
      landLP.frequency.value = 2300;
      const landGain = ctx.createGain();
      landGain.gain.setValueAtTime(0.0001, landAt);
      landGain.gain.linearRampToValueAtTime(0.42, landAt + 0.014);
      landGain.gain.exponentialRampToValueAtTime(0.0001, landAt + landDur);
      landSrc.connect(landHP);
      landHP.connect(landLP);
      landLP.connect(landGain);
      landGain.connect(master);
      landSrc.start(landAt, randOffset(audio.tex, landDur), landDur + 0.02);
    } catch (e) { /* audio is best-effort */ }
  }

  function slabDepthsFor (r, page) {
    const backZ = r.totalT || MIN_BOOK_T;
    const totalPages = r.wrapDone ? r.pages.length : estimatePages(r);
    const frac = page <= 1
      ? 0
      : (totalPages <= 1
        ? 0.5
        : THREE.MathUtils.clamp((page - 1) / (totalPages - 1), 0, 1));
    const movable = Math.max(0, backZ - 2 * MIN_SIDE_T);
    return {
      backZ,
      dL: MIN_SIDE_T + movable * frac,
      dR: MIN_SIDE_T + movable * (1 - frac),
    };
  }

  // Spine-hinge position and Y-rotation in rb local space for a leaf lying flush
  // on top of the left or right slab at its current stack height.
  function leafHingeFor (backZ, slabDepth, side) {
    const ang = THREE.MathUtils.degToRad(PAGE_ANGLE);
    const zLocal = -backZ + slabDepth + LEAF_LIFT;
    if (side === 'right') {
      return {
        x: -zLocal * Math.sin(ang),
        z: zLocal * Math.cos(ang),
        rotY: -ang,
      };
    }
    return {
      x: zLocal * Math.sin(ang),
      z: zLocal * Math.cos(ang),
      rotY: ang - Math.PI,
    };
  }

  function computeBookThickness (totalWords) {
    if (!totalWords || totalWords <= 0) { return MIN_BOOK_T; }
    // ~0.18 mm per 1,000 words: 20k -> ~9.6 mm, 80k -> ~20.4 mm, 180k+ -> 38 mm
    return THREE.MathUtils.clamp(0.006 + totalWords * 0.00000018, MIN_BOOK_T, MAX_BOOK_T);
  }

  // Cached procedural paper-edge stripe canvases (shared pixel source across books):
  //   vert  (256x16): vertical stripes along U for +/-X fore-edge & gutter faces
  //   horiz (16x256): horizontal stripes along V for +/-Y top & bottom faces
  let pageEdgeCanvases = null;
  function getPageEdgeCanvases () {
    if (pageEdgeCanvases) { return pageEdgeCanvases; }
    const N = 256;
    const T = 16;
    const vert = document.createElement('canvas');
    vert.width = N; vert.height = T;
    const horiz = document.createElement('canvas');
    horiz.width = T; horiz.height = N;
    const vCtx = vert.getContext('2d');
    const hCtx = horiz.getContext('2d');
    let seed = 0x51f15e;
    const nextRand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return (seed & 0xff) / 255;
    };
    for (let i = 0; i < N; i++) {
      // Soft signature banding + subtle per-leaf tonal drift around warm cream
      const wave = Math.sin(i * 0.24) * 4;
      const jitter = (nextRand() - 0.5) * 14;
      const seam = (i % 5 === 0) ? -12 : (i % 13 === 0 ? -7 : 0);
      const delta = Math.round(wave + jitter + seam);
      const r = THREE.MathUtils.clamp(237 + delta, 195, 248);
      const g = THREE.MathUtils.clamp(229 + delta, 186, 241);
      const b = THREE.MathUtils.clamp(212 + delta, 168, 226);
      const fill = 'rgb(' + r + ',' + g + ',' + b + ')';
      vCtx.fillStyle = fill;
      vCtx.fillRect(i, 0, 1, T);
      hCtx.fillStyle = fill;
      hCtx.fillRect(0, i, T, 1);
    }
    pageEdgeCanvases = { vert, horiz };
    return pageEdgeCanvases;
  }

  // Resolve the shelf book's cover texture without duplicating VRAM when already loaded.
  function resolveCoverTexture (coverPlane, coverSrc) {
    const cm = getMesh(coverPlane);
    if (cm && cm.material && cm.material.map) {
      return { tex: cm.material.map, owned: false };
    }
    if (!coverSrc) { return null; }
    if (coverSrc.charAt(0) === '#') {
      const img = document.querySelector(coverSrc);
      if (img) {
        const tex = new THREE.Texture(img);
        if (THREE.SRGBColorSpace) { tex.colorSpace = THREE.SRGBColorSpace; }
        if (img.complete && img.naturalWidth) { tex.needsUpdate = true; }
        else { img.addEventListener('load', () => { tex.needsUpdate = true; }, { once: true }); }
        return { tex, owned: true };
      }
    }
    const tex = new THREE.TextureLoader().load(coverSrc);
    if (THREE.SRGBColorSpace) { tex.colorSpace = THREE.SRGBColorSpace; }
    return { tex, owned: true };
  }

  const reader = {
    active: null,

    pulse: function () {
      const r = this.active;
      if (!r) { return; }
      const comp = r.anchorEl.components && r.anchorEl.components['steamframe-controller'];
      if (comp && comp.pulse) { comp.pulse(0.2, 20); }
    },

    next: function () {
      const r = this.active;
      if (!r || r.phase !== 'read') { return; }
      // No turning while the text is still fetching (nothing to turn to
      // yet) or after a failed fetch (error page).
      if (r.textState === 'loading' || r.textState === 'error') { return; }
      // Bound: exact count once wrapping is done, estimate while it runs
      // (the estimate grows as text wraps, so the user can keep turning
      // ahead of the wrap; overshooting lands on the blank endpaper).
      const bound = r.wrapDone ? r.pages.length : estimatePages(r);
      if (r.page >= bound) { return; }
      this.startTurn(r, r.page + 2, 1);
      this.pulse();
    },

    prev: function () {
      const r = this.active;
      if (!r || r.phase !== 'read') { return; }
      if (r.page <= 1) { return; }
      this.startTurn(r, r.page - 2, -1);
      this.pulse();
    },

    step: function (dt) {
      const r = this.active;
      // Skip once idle in 'read' — except while page materials are still
      // unbound: A-Frame may initialize the plane meshes late, and if it
      // does after we stopped stepping, the textures would never attach.
      if (!r || (r.phase === 'read' && r.mats && !r.turn)) { return; }
      // Materials attach as soon as the plane meshes exist. NOTE: A-Frame
      // initializes the child Mesh asynchronously after appendChild — the
      // book entity is built at open time (before the text arrives), so
      // poll for the mesh (not object3D: that exists as a bare Object3D
      // from the start, with no material).
      if (!r.mats && r.planeL && r.planeR && r.coverL) {
        const meshL = getMesh(r.planeL);
        const meshR = getMesh(r.planeR);
        const coverMeshL = getMesh(r.coverL);
        if (meshL && meshR && coverMeshL &&
            meshL.material && meshR.material && coverMeshL.material) {
          r.mats = true;
          r.disposables = [];
          const renderer = r.anchorEl.sceneEl && r.anchorEl.sceneEl.renderer;
          const aniso = (renderer && renderer.capabilities)
            ? Math.min(8, renderer.capabilities.getMaxAnisotropy())
            : 4;
          const edges = getPageEdgeCanvases();
          const mkEdgeMat = (canvas) => {
            const tex = new THREE.CanvasTexture(canvas);
            tex.wrapS = THREE.RepeatWrapping;
            tex.wrapT = THREE.RepeatWrapping;
            if (THREE.SRGBColorSpace) { tex.colorSpace = THREE.SRGBColorSpace; }
            tex.anisotropy = aniso;
            const mat = new THREE.MeshStandardMaterial({
              map: tex,
              roughness: 0.95,
              metalness: 0,
            });
            r.disposables.push(tex, mat);
            return { tex, mat };
          };
          const mkPageTex = (cvs) => {
            const t = new THREE.CanvasTexture(cvs);
            if (THREE.SRGBColorSpace) { t.colorSpace = THREE.SRGBColorSpace; }
            t.anisotropy = aniso;
            r.disposables.push(t);
            return t;
          };
          r.texL = mkPageTex(r.cvsL);
          r.texR = mkPageTex(r.cvsR);
          const bindSlab = (mesh, pageTex, side) => {
            const pageMat = new THREE.MeshBasicMaterial({
              map: pageTex,
              side: THREE.FrontSide,
            });
            r.disposables.push(pageMat);
            const ex = mkEdgeMat(edges.vert);
            const ey = mkEdgeMat(edges.horiz);
            // BoxGeometry material order: [+x, -x, +y, -y, +z, -z]
            mesh.material = [ex.mat, ex.mat, ey.mat, ey.mat, pageMat, ex.mat];
            if (side === 'left') {
              r.matL = pageMat; r.edgeTexLX = ex.tex; r.edgeTexLY = ey.tex;
            } else {
              r.matR = pageMat; r.edgeTexRX = ex.tex; r.edgeTexRY = ey.tex;
            }
          };
          bindSlab(meshL, r.texL, 'left');
          bindSlab(meshR, r.texR, 'right');
          // Turning paper leaf (segmented for mid-turn curl, hinged along local Y)
          r.leafCvsF = document.createElement('canvas');
          r.leafCvsF.width = CANVAS_W; r.leafCvsF.height = CANVAS_H;
          r.leafCvsB = document.createElement('canvas');
          r.leafCvsB.width = CANVAS_W; r.leafCvsB.height = CANVAS_H;
          r.leafTexF = mkPageTex(r.leafCvsF);
          r.leafTexB = mkPageTex(r.leafCvsB);
          const leafGeoF = new THREE.PlaneGeometry(PAGE_W, PAGE_H, LEAF_SEGS, 1);
          leafGeoF.translate(PAGE_W / 2, PAGE_H / 2, 0);
          const leafGeoB = new THREE.PlaneGeometry(PAGE_W, PAGE_H, LEAF_SEGS, 1);
          leafGeoB.rotateY(Math.PI);
          leafGeoB.translate(PAGE_W / 2, PAGE_H / 2, 0);
          r.leafGeoF = leafGeoF;
          r.leafGeoB = leafGeoB;
          r.leafCurveX = new Float32Array(LEAF_SEGS + 1);
          r.leafCurveZ = new Float32Array(LEAF_SEGS + 1);
          r.leafCurveNX = new Float32Array(LEAF_SEGS + 1);
          r.leafCurveNZ = new Float32Array(LEAF_SEGS + 1);
          const leafMatF = new THREE.MeshBasicMaterial({
            map: r.leafTexF,
            side: THREE.FrontSide,
          });
          const leafMatB = new THREE.MeshBasicMaterial({
            map: r.leafTexB,
            side: THREE.FrontSide,
          });
          r.disposables.push(leafGeoF, leafGeoB, leafMatF, leafMatB);
          const leafFront = new THREE.Mesh(leafGeoF, leafMatF);
          const leafBack = new THREE.Mesh(leafGeoB, leafMatB);
          leafFront.frustumCulled = false;
          leafBack.frustumCulled = false;
          deformLeafGeometry(r, 0);
          r.leafPivot = new THREE.Group();
          r.leafPivot.add(leafFront, leafBack);
          r.leafPivot.visible = false;
          r.rbEl.object3D.add(r.leafPivot);
          // Left cover box: front cover art on face 5 (-Z)
          const cov = resolveCoverTexture(r.coverPlane, r.coverSrc);
          if (cov) {
            const boardMat = Array.isArray(coverMeshL.material)
              ? coverMeshL.material[0]
              : coverMeshL.material;
            const artMat = new THREE.MeshBasicMaterial({
              map: cov.tex,
              side: THREE.FrontSide,
            });
            r.disposables.push(artMat);
            if (cov.owned) { r.disposables.push(cov.tex); }
            coverMeshL.material = [boardMat, boardMat, boardMat, boardMat, boardMat, artMat];
          }
          this.updateBookGeometry(r);
          this.drawSpread();
        }
      }
      if (r.turn && r.leafPivot) {
        r.turn.t += dt / TURN_MS;
        const pr = Math.min(r.turn.t, 1);
        const e = pr < 0.5
          ? 4 * pr * pr * pr
          : 1 - Math.pow(-2 * pr + 2, 3) / 2;
        const a = r.turn.from;
        const b = r.turn.to;
        const sinArc = Math.sin(Math.PI * e);
        const archLift = sinArc * 0.003;
        const bend = -r.turn.dir * LEAF_CURL_RAD * sinArc;
        deformLeafGeometry(r, bend);
        r.leafPivot.position.set(
          a.x + (b.x - a.x) * e,
          0,
          a.z + (b.z - a.z) * e + archLift
        );
        r.leafPivot.rotation.y = a.rotY + (b.rotY - a.rotY) * e;
        if (pr >= 1) { this.finishTurn(r); }
      }
      if (r.phase === 'fly') {
        r.t += dt / FLY_MS;
        const pr = Math.min(r.t, 1);
        const e = pr < 0.5 ? 2 * pr * pr : 1 - Math.pow(-2 * pr + 2, 2) / 2;
        const target = r.anchorEl.object3D.localToWorld(READER_POS.clone());
        r.world.copy(r.from).lerp(target, e);
        // Closed book follows the world-space path in its parent
        // (hitbox) LOCAL frame — the same trick fly-back uses; no
        // reparenting, no world write.
        r.visEl.object3D.position.copy(r.hitbox.object3D.worldToLocal(r.world.clone()));
        if (pr >= 1) {
          // Hand off at the hand: hide the closed book and reveal the
          // open spread at the 'open' phase's starting scale (0.6), so
          // there's no 1-frame full-size flash before it grows to 1.0.
          r.visEl.setAttribute('visible', 'false');
          r.rbEl.object3D.scale.set(0.6, 0.6, 0.6);
          r.rbEl.setAttribute('visible', 'true');
          r.phase = 'open';
          r.t = 0;
        }
      } else if (r.phase === 'open') {
        r.t += dt / OPEN_MS;
        const pr = Math.min(r.t, 1);
        const s = 0.6 + 0.4 * (1 - Math.pow(1 - pr, 3));
        r.rbEl.object3D.scale.set(s, s, s);
        if (pr >= 1) { r.phase = 'read'; }
      } else if (r.phase === 'fly-back') {
        r.t += dt / FLY_MS;
        const pr = Math.min(r.t, 1);
        const e = 1 - Math.pow(1 - pr, 3);
        // r.from/r.to are both in the hitbox's local frame — interpolate
        // locally, no world<->local conversion on the fly-back path.
        r.world.copy(r.from).lerp(r.to, e);
        r.visEl.object3D.position.copy(r.world);
        if (pr >= 1) {
          r.visEl.setAttribute('visible', 'true');
          this.teardown(r);
        }
      }
    },

    // Size both slabs, covers, spine Z, and edge-stripe repeats from r.totalT and reading progress.
    updateBookGeometry: function (r, dLOverride, dROverride) {
      if (!r || !r.mats || !r.planeL || !r.planeR) { return; }
      const d = slabDepthsFor(r, r.page);
      const backZ = d.backZ;
      const dL = dLOverride != null ? dLOverride : d.dL;
      const dR = dROverride != null ? dROverride : d.dR;
      r.planeL.object3D.scale.z = dL;
      r.planeL.object3D.position.z = -backZ + dL / 2;
      r.planeR.object3D.scale.z = dR;
      r.planeR.object3D.position.z = -backZ + dR / 2;
      const coverZ = -backZ - COVER_T / 2;
      if (r.coverL && r.coverL.object3D) { r.coverL.object3D.position.z = coverZ; }
      if (r.coverR && r.coverR.object3D) { r.coverR.object3D.position.z = coverZ; }
      if (r.spineEl && r.spineEl.object3D) { r.spineEl.object3D.position.z = coverZ; }
      // Keep physical page-stripe spacing constant regardless of stack thickness
      if (r.edgeTexLX) { r.edgeTexLX.repeat.set(Math.max(0.15, dL / STRIPE_UNIT), 1); }
      if (r.edgeTexLY) { r.edgeTexLY.repeat.set(1, Math.max(0.15, dL / STRIPE_UNIT)); }
      if (r.edgeTexRX) { r.edgeTexRX.repeat.set(Math.max(0.15, dR / STRIPE_UNIT), 1); }
      if (r.edgeTexRY) { r.edgeTexRY.repeat.set(1, Math.max(0.15, dR / STRIPE_UNIT)); }
    },

    drawSpread: function () {
      const r = this.active;
      if (!r || !r.mats) { return; }
      const p = r.page;
      // Spread rule (like a real book): right page is odd, left is even.
      // Page 1 opens with the title page on the left.
      if (p === 1) { r.draw(r.cvsL, 0, 'left'); r.draw(r.cvsR, 1, 'right'); }
      else { r.draw(r.cvsL, p - 1, 'left'); r.draw(r.cvsR, p, 'right'); }
      // Either spread page beyond what's wrapped: wrapStep() redraws
      // this spread the frame the page becomes ready.
      r.needPage = p > r.pages.length;
      r.texL.needsUpdate = true;
      r.texR.needsUpdate = true;
      this.updateBookGeometry(r);
    },

    openBook: function (box, anchorEl) {
      if (this.active || !box || !anchorEl) { return; }
      const id = box.getAttribute('data-book-id');
      if (!id) { return; }
      box.dataset.checkedOut = '1';
      const r = {
        box, anchorEl, hitbox: box, phase: 'fetch', page: 1, t: 0,
        from: new THREE.Vector3(), world: new THREE.Vector3(),
      };
      this.active = r;
      // Hide the laser lines while the book is open (they'd cross the
      // pages); restored on close/teardown.
      setRaycasterLines(false);
      // --- text pipeline (incremental) -----------------------------------
      // The book flies to the hand and opens on a placeholder page while
      // loadText() fetches in the background — a slow EPUB parse on the
      // server or a huge book on the client must never hold the flight or
      // lock the main thread (synchronously word-wrapping a 2000-page
      // book used to freeze the whole scene). r.textState: 'loading' ->
      // 'ready' (wrapping under a per-frame time budget in wrapStep) ->
      // 'error' (transient fetch failure; stays in VR on an error page).
      // measureText context for the wrap: the font is set ONCE — the old
      // per-word font save/restore cost a CSS font-string parse per word
      // (tens of thousands of layout passes on large books).
      const meas = document.createElement('canvas').getContext('2d');
      meas.font = FONT;
      const maxW = CANVAS_W - 2 * MARGIN;
      // Streaming wrap state: chapters (blank-line chunks) can be huge —
      // a 30k-word chapter with no breaks — so wrapStep() consumes words
      // in windows and re-checks the time budget between windows; the
      // open line carries across windows so the output is identical to a
      // single-pass wrap.
      r.meas = meas;
      r.maxW = maxW;
      r.ci = -1;
      r.wordPos = 0;
      r.openLine = '';
      r.wordsDone = 0;
      r.chunkWords = [];
      r.totalWords = 0;
      r.textState = 'loading';
      r.pages = [];
      r.title = '';
      r.author = '';
      r.chunks = [];
      r.pendingLines = [];
      r.wrapNext = 0;
      r.linesPerPage = LINES_PER_PAGE;
      r.wrapDone = false;
      r.needPage = false;
      // --- draw helpers --------------------------------------------------
      r.draw = (cvs, pageIndex, side) => {
        const ctx = cvs.getContext('2d');
        const resolvedSide = side || ((cvs === r.cvsL || cvs === r.leafCvsB) ? 'left' : 'right');
        paintPageBackground(ctx, resolvedSide);
        if (pageIndex > r.pages.length) {
          if (r.wrapDone) { return; } // blank trailing endpaper, no number
            // Page not wrapped yet (or the fetch failed): show a status
            // instead of a blank sheet. wrapStep() redraws the spread as
            // soon as the page is ready (see r.needPage).
          let msg = 'Preparing pages\u2026';
          if (r.textState === 'loading') { msg = 'Fetching pages\u2026'; }
          else if (r.textState === 'error') { msg = "Couldn't load this book's text."; }
          ctx.fillStyle = INK;
          ctx.font = '30px Georgia, serif';
          ctx.textAlign = 'center';
          ctx.fillText(msg, CANVAS_W / 2, CANVAS_H / 2);
          return;
        }
        ctx.fillStyle = INK;
        if (pageIndex === 0) {
          // Title page. The title is known from the shelf even while the
          // text is still fetching; the author arrives with the text.
          ctx.textAlign = 'center';
          ctx.font = '46px Georgia, serif';
          const tw = (r.title || box.dataset.bookTitle || '').split(/\s+/);
          let line = '';
          let y = 360;
          for (let i = 0; i < tw.length; i++) {
            const test = line ? line + ' ' + tw[i] : tw[i];
            if (ctx.measureText(test).width > maxW && line) {
              ctx.fillText(line, CANVAS_W / 2, y);
              y += 62;
              line = tw[i];
            } else { line = test; }
          }
          if (line) { ctx.fillText(line, CANVAS_W / 2, y); }
          if (r.author) {
            ctx.font = '32px Georgia, serif';
            ctx.fillText(r.author, CANVAS_W / 2, y + 130);
          }
          return;
        }
        const lines = r.pages[pageIndex - 1] || [];
        ctx.font = FONT;
        ctx.textAlign = 'left';
        for (let i = 0; i < lines.length; i++) {
          if (lines[i]) { ctx.fillText(lines[i], MARGIN, MARGIN + 30 + i * LINE_H); }
        }
        ctx.font = '24px Georgia, serif';
        ctx.textAlign = 'center';
        ctx.fillText(String(pageIndex), CANVAS_W / 2, CANVAS_H - 28);
      };
      // --- build the open-book entity (child of the anchor) --------------
      const rb = document.createElement('a-entity');
      rb.setAttribute('visible', 'false');
      const vis = box.querySelector('.book-visual') || box;
      r.visEl = vis;
      const coverPlane = vis.querySelector('a-plane');
      // Use the raw attribute ("#cover-<id>"); A-Frame's parsed
      // getAttribute returns the resolved HTMLImageElement.
      const coverSrc = coverPlane
        ? window.HTMLElement.prototype.getAttribute.call(coverPlane, 'src')
        : null;
      r.coverPlane = coverPlane;
      r.coverSrc = coverSrc;
      const coverBase = box.dataset.baseColor || '#4A3B32';
      // Initial thickness guess before loadText() returns totalWords
      const visGeom = vis.components && vis.components.geometry;
      const shelfSpineW = (visGeom && visGeom.data && visGeom.data.width) || 0.034;
      r.totalT = THREE.MathUtils.clamp(shelfSpineW - 2 * COVER_T, MIN_BOOK_T, MAX_BOOK_T);
      const initCoverZ = -r.totalT - COVER_T / 2;
      // Ensure spine always bridges the tilted-cover V-gap even at MAX_BOOK_T
      const minSpineGap = 2 * (MAX_BOOK_T + COVER_T) * Math.sin(THREE.MathUtils.degToRad(PAGE_ANGLE)) + 0.008;
      const spineW = Math.max(shelfSpineW, minSpineGap);
      const spineH = PAGE_H + 0.03;
      const spine = document.createElement('a-box');
      spine.setAttribute('width', String(spineW));
      spine.setAttribute('height', String(spineH));
      spine.setAttribute('depth', String(COVER_T));
      spine.setAttribute('position', '0 ' + PAGE_H / 2 + ' ' + initCoverZ);
      spine.setAttribute('material', 'color: ' + coverBase + '; roughness: 0.9');
      const spineText = document.createElement('a-text');
      spineText.setAttribute('value', box.dataset.bookTitle || '');
      spineText.setAttribute('rotation', '0 180 -90');
      spineText.setAttribute('position', '0 0 -0.00275');
      spineText.setAttribute('align', 'center');
      spineText.setAttribute('baseline', 'center');
      spineText.setAttribute('color', '#E0E0E0');
      spineText.setAttribute('width', '0.34');
      const shelfText = vis.querySelector('a-text');
      const wrapN = shelfText ? shelfText.getAttribute('wrap-count') : null;
      if (wrapN) { spineText.setAttribute('wrap-count', String(wrapN)); }
      // z-offset (the primitive attribute is lowercased kebab-case; a
      // camelCase 'zOffset' attribute is ignored by a-text). At
      // z = -0.00275 the text already sits 1 mm proud of the spine's
      // -0.00175 back face; the offset just guarantees no z-fight.
      spineText.setAttribute('z-offset', '0.002');
      spine.appendChild(spineText);
      rb.appendChild(spine);
      r.spineEl = spine;
      // Solid 3.5 mm cover box inside each page pivot; left cover gets cover art on face 5 (-Z)
      const mkCoverHalf = (pivot, side) => {
        const wHalf = PAGE_W + 0.03;
        const xC = (side === 'right' ? 1 : -1) * wHalf / 2;
        const cover = document.createElement('a-box');
        cover.setAttribute('width', String(wHalf));
        cover.setAttribute('height', String(PAGE_H + 0.03));
        cover.setAttribute('depth', String(COVER_T));
        cover.setAttribute('position', xC + ' ' + PAGE_H / 2 + ' ' + initCoverZ);
        cover.setAttribute('material', 'color: ' + coverBase + '; roughness: 0.9');
        pivot.appendChild(cover);
        return cover;
      };
      // Unit-depth slab scaled along Z by updateBookGeometry() so page turns never rebuild BoxGeometry
      const mkPage = (side) => {
        const pivot = document.createElement('a-entity');
        // Hinge around the VERTICAL spine (Y), folding the outer edge
        // gently toward the reader — not Z, which would tilt the pages
        // into a crooked screen-plane chevron.
        pivot.setAttribute('rotation', '0 ' + (side === 'right' ? -PAGE_ANGLE : PAGE_ANGLE) + ' 0');
        const initD = side === 'left'
          ? MIN_SIDE_T
          : Math.max(MIN_SIDE_T, r.totalT - MIN_SIDE_T);
        const slab = document.createElement('a-box');
        slab.setAttribute('width', String(PAGE_W));
        slab.setAttribute('height', String(PAGE_H));
        slab.setAttribute('depth', '1');
        slab.setAttribute('scale', '1 1 ' + initD);
        slab.setAttribute(
          'position',
          (side === 'right' ? PAGE_W / 2 : -PAGE_W / 2) + ' ' + PAGE_H / 2 + ' ' + (-r.totalT + initD / 2)
        );
        slab.setAttribute('material', 'color: ' + PAPER + '; roughness: 0.95');
        pivot.appendChild(slab);
        const cover = mkCoverHalf(pivot, side);
        rb.appendChild(pivot);
        return { slab, cover };
      };
      const leftWing = mkPage('left');
      const rightWing = mkPage('right');
      r.planeL = leftWing.slab; r.coverL = leftWing.cover;
      r.planeR = rightWing.slab; r.coverR = rightWing.cover;
      r.cvsL = document.createElement('canvas');
      r.cvsL.width = CANVAS_W; r.cvsL.height = CANVAS_H;
      r.cvsR = document.createElement('canvas');
      r.cvsR.width = CANVAS_W; r.cvsR.height = CANVAS_H;
      r.draw(r.cvsL, 0, 'left');
      r.draw(r.cvsR, 1, 'right');
      rb.setAttribute('position', READER_POS.x + ' ' + READER_POS.y + ' ' + READER_POS.z);
      rb.setAttribute('rotation', READER_TILT_X + ' 0 0');
      r.rbEl = rb;
      anchorEl.appendChild(rb);
      // --- in-book controls — both controllers ---------------------------
      // Confirmed in-headset with the ?debug=1 overlay (user, Dec 2026):
      //   right hand: face X (7) = prev, face B (5) = next, face Y (8) =
      //               close & return to shelf
      //   left hand:  d-pad left (9) = prev, d-pad right (10) = next,
      //               d-pad up (7) = close & return
      //   trigger (0, either hand) opens books in selection mode only;
      //   in the reader the trigger is inert (page turns are face/d-pad).
      // Driver quirk: pressing right-hand X/Y ALSO lights left gamepad
      // buttons 4/5 — unbound here, so it's harmless. Right index 10
      // (grip or menu) is likewise unbound.
      const RIGHT_BTNS = { prev: 7, next: 5, close: 8 };
      const LEFT_BTNS = { prev: 9, next: 10, close: 7 };
      r.onBtnNext = () => { this.next(); };
      r.onBtnPrev = () => { this.prev(); };
      r.onBtnClose = () => { this.closeBook(); };
      // Attach to BOTH controllers (either hand can drive the book),
      // recorded as [el, name, fn] so teardown removes them per element.
      // Same event name on both hands is fine: e.g. left d-pad up (7)
      // and right face X (7) are distinct listeners on distinct elements.
      r.listeners = [];
      [[document.getElementById('sf-ctrl-right'), RIGHT_BTNS],
       [document.getElementById('sf-ctrl-left'), LEFT_BTNS]]
        .filter((c) => c[0])
        .forEach((c) => {
          const el = c[0];
          const btns = c[1];
          [['sf-b' + btns.prev + 'down', r.onBtnPrev],
           ['sf-b' + btns.next + 'down', r.onBtnNext],
           ['sf-b' + btns.close + 'down', r.onBtnClose]
          ].forEach((l) => {
            el.addEventListener(l[0], l[1]);
            r.listeners.push([el, l[0], l[1]]);
          });
        });
      // --- start the flight ----------------------------------------------
      // releaseVisual() may have just started the 200 ms pop/scale
      // animations — strip them, or the animation component keeps
      // overwriting position/scale once the open book appears.
      r.visEl.removeAttribute('animation__pop');
      r.visEl.removeAttribute('animation__focus');
      r.visEl.setAttribute('scale', '1 1 1');
      if (r.visEl.object3D) { r.visEl.object3D.getWorldPosition(r.from); }
      // The closed book REMAINS a DOM child of its hitbox for its whole
      // life: A-Frame's disconnectedCallback tears every component down
      // on a reparent and never re-inits them, so the vis is never moved
      // in the DOM. It also stays VISIBLE during the fly — step() drives
      // its hitbox-local position along the same world-space path the
      // fly-back animates, so the book visibly travels to the hand
      // instead of vanishing for the flight's 800 ms. r.world is
      // initialized to r.from so a frame-0 closeBook() reverses from the
      // shelf, not from (0,0,0).
      r.world.copy(r.from);
      r.phase = 'fly';
      r.t = 0;
      // Fetch + wrap in the background; the book is already in flight
      // and the pages show a placeholder until the text arrives.
      this.loadText(r, id);
    },

    // Background text load (called fire-and-forget from openBook).
    // /vr-book-text/ semantics: 404 = book has no text file (permanent
    // -> classic player page); 500 with a JSON {error} = EPUB has no
    // extractable text (also permanent). Anything else — dropped
    // connections while the dev server restarts, 5xx, empty bodies —
    // is transient: retry a few times before giving up, so a network
    // blip doesn't yank the user out of VR mid-session.
    loadText: async function (r, id) {
      let data;
      let lastErr = null;
      for (let attempt = 0; attempt < 4 && !data; attempt++) {
        // Cancelled (teardown clears active) or closed (fly-back in
        // progress): stop — a late completion must not start wrapping a
        // book that is flying home or redirect the user out of VR after
        // they already closed it.
        if (this.active !== r || r.phase === 'fly-back') { return; }
        try {
          const res = await fetch('/vr-book-text/' + id + '/', { cache: 'no-store' });
          if (!res.ok) {
            let body = null;
            try { body = await res.json(); } catch (e) { /* not JSON */ }
            if (res.status === 404 || (res.status >= 500 && body && body.error)) {
              throw { permanent: true, message: 'HTTP ' + res.status };
            }
            throw new Error('HTTP ' + res.status);
          }
          const parsed = await res.json();
          // A 200 with missing text would otherwise throw OUTSIDE any
          // try/catch and wedge the book; treat it as permanent.
          if (!parsed || !parsed.text) { throw { permanent: true, message: 'empty text' }; }
          data = parsed;
        } catch (e) {
          lastErr = e;
          if (e && e.permanent) { break; }
          console.warn('[vr-library] reader fetch attempt ' + (attempt + 1) +
            ' failed, retrying:', e);
          await new Promise((resolve) => { setTimeout(resolve, 800 * (attempt + 1)); });
        }
      }
      if (this.active !== r || r.phase === 'fly-back') { return; } // closed
      if (!data) {
        console.warn('[vr-library] reader fetch failed:', lastErr);
        if (lastErr && lastErr.permanent) {
          // No extractable text (audio/comic book): classic player page.
          window.location.href = '/player/' + id + '/';
          return;
        }
        // Transient: stay in VR. The open book shows an error page; the
        // user closes it like any other (teardown restores lasers and
        // clears checkedOut). No forced redirect mid-reading.
        r.textState = 'error';
        this.drawSpread();
        return;
      }
      r.title = data.title || '';
      r.author = data.author || '';
      // Tokenize into chapter chunks now (splits are cheap); the
      // expensive part — word-wrapping with measureText — runs
      // incrementally in wrapStep() under a per-frame time budget.
      r.chunks = data.text.split(/\n{2,}/)
        .map((c) => c.trim().split(/\s+/).filter(Boolean))
        .filter((ws) => ws.length);
      if (!r.chunks.length) {
        r.pages = [['(empty book)']];
        r.wrapDone = true;
        // wrapStep() won't run (wrapDone) — draw '(empty book)' now.
        // (No-op if the page meshes aren't bound yet: step() draws the
        // spread the frame it binds them.)
        this.drawSpread();
      } else {
        r.chunkWords = r.chunks.map((ws) => ws.length);
        r.totalWords = r.chunkWords.reduce((a, b) => a + b, 0);
        r.totalT = computeBookThickness(r.totalWords);
        this.updateBookGeometry(r);
      }
      r.textState = 'ready';
      this.wrapStep();
    },

    // Wrap the next slice of text, bounded to a few ms of main-thread
    // work per frame so the VR render loop never locks up — even for a
    // 3000-page book the wrap trickles in across frames while the user
    // reads. Words are consumed in small windows (250 at a time) so the
    // 6 ms budget check fires BETWEEN windows instead of after 4000
    // words of work; the open line carries across windows, keeping the
    // output identical to a one-pass wrap. The page stream (chapter
    // break blank line between chunks, linesPerPage per page) matches
    // the old one-shot wrap, so pagination and page numbers don't change.
    wrapStep: function () {
      const r = this.active;
      // A closed book (fly-back in progress) must not keep consuming
      // frame budget — loadText() bails on the same check.
      if (!r || r.phase === 'fly-back' || r.textState !== 'ready' || r.wrapDone) { return; }
      const t0 = performance.now();
      const WINDOW = 250; // words between budget checks
      while (this.active === r && r.phase !== 'fly-back' &&
             performance.now() - t0 < 6) {
        if (r.wrapNext >= r.chunks.length) { break; }
        if (r.wordPos === 0 && r.ci !== r.wrapNext) {
          // New chapter: chapter-break blank line, fresh open line.
          r.ci = r.wrapNext;
          r.openLine = '';
          if (r.ci > 0) { r.pendingLines.push(''); }
        }
        const ws = r.chunks[r.ci];
        const end = Math.min(r.wordPos + WINDOW, ws.length);
        let line = r.openLine;
        for (let i = r.wordPos; i < end; i++) {
          const w = ws[i];
          const test = line ? line + ' ' + w : w;
          // meas.font is set once at openBook — no per-word font
          // re-parse (8000+ layout passes per book used to land here).
          if (r.meas.measureText(test).width <= r.maxW || !line) { line = test; }
          else { r.pendingLines.push(line); line = w; }
        }
        r.openLine = line;
        r.wordsDone += end - r.wordPos;
        r.wordPos = end;
        while (r.pendingLines.length >= r.linesPerPage) {
          r.pages.push(r.pendingLines.splice(0, r.linesPerPage));
        }
        if (r.wordPos >= ws.length) {
          if (r.openLine) { r.pendingLines.push(r.openLine); r.openLine = ''; }
          r.wrapNext = r.ci + 1;
          r.wordPos = 0; // marker: start the next chunk
        }
      }
      if (r.wrapNext >= r.chunks.length) {
        if (r.pendingLines.length) {
          r.pages.push(r.pendingLines);
          r.pendingLines = [];
        }
        r.wrapDone = true;
        if (!r.turn) { this.updateBookGeometry(r); }
      }
      // If the user turned to a page that is still wrapping, redraw the
      // spread the frame it becomes ready (placeholder -> real text).
      // No phase gate: a fast LAN fetch can finish the whole wrap during
      // the 1.1 s fly+open window, and the canvas would sit on "Fetching
      // pages…" until the next manual page turn. wrapDone covers the user
      // having turned ahead of the TRUE final page count — draw the blank
      // endpaper instead of a stuck "Preparing pages…".
      if (r.needPage && r.mats && !r.turn && (r.page <= r.pages.length || r.wrapDone)) {
        r.needPage = false;
        this.drawSpread();
      }
    },

    startTurn: function (r, targetPage, dir) {
      if (r.turn) { this.finishTurn(r); }
      const oldPage = r.page;
      const oldD = slabDepthsFor(r, oldPage);
      r.page = targetPage;
      const newD = slabDepthsFor(r, targetPage);
      if (!r.mats || !r.leafPivot) {
        this.drawSpread();
        return;
      }
      const oldLeft = oldPage === 1 ? 0 : oldPage - 1;
      const oldRight = oldPage;
      const newLeft = targetPage === 1 ? 0 : targetPage - 1;
      const newRight = targetPage;
      let fromHinge, toHinge;
      if (dir > 0) {
        // Forward (right -> left): leaf carries old right on +Z and new left on -Z.
        // Right slab drops immediately to reveal newRight; left slab waits for landing.
        r.draw(r.leafCvsF, oldRight, 'right');
        r.draw(r.leafCvsB, newLeft, 'left');
        r.draw(r.cvsR, newRight, 'right');
        r.texR.needsUpdate = true;
        this.updateBookGeometry(r, oldD.dL, newD.dR);
        fromHinge = leafHingeFor(oldD.backZ, oldD.dR, 'right');
        toHinge = leafHingeFor(newD.backZ, newD.dL, 'left');
      } else {
        // Backward (left -> right): leaf carries old left on -Z and new right on +Z.
        // Left slab drops immediately to reveal newLeft; right slab waits for landing.
        r.draw(r.leafCvsB, oldLeft, 'left');
        r.draw(r.leafCvsF, newRight, 'right');
        r.draw(r.cvsL, newLeft, 'left');
        r.texL.needsUpdate = true;
        this.updateBookGeometry(r, newD.dL, oldD.dR);
        fromHinge = leafHingeFor(oldD.backZ, oldD.dL, 'left');
        toHinge = leafHingeFor(newD.backZ, newD.dR, 'right');
      }
      r.leafTexF.needsUpdate = true;
      r.leafTexB.needsUpdate = true;
      r.needPage = targetPage > r.pages.length;
      deformLeafGeometry(r, 0);
      r.leafPivot.position.set(fromHinge.x, 0, fromHinge.z);
      r.leafPivot.rotation.y = fromHinge.rotY;
      r.leafPivot.visible = true;
      r.turn = { t: 0, dir: dir, from: fromHinge, to: toHinge };
      playPageTurnSound(dir);
    },

    finishTurn: function (r) {
      if (!r) { return; }
      r.turn = null;
      deformLeafGeometry(r, 0);
      if (r.leafPivot) { r.leafPivot.visible = false; }
      this.drawSpread();
    },

    closeBook: function () {
      const r = this.active;
      if (!r || r.phase === 'fly-back') { return; }
      // (openBook() flips phase to 'fly' synchronously before returning,
      // so there is no 'fetch' phase reachable here.)
      // Start from where the book actually is: a mid-flight close reverses
      // from the flight's current world position; an open book sits at
      // READER_POS under its anchor.
      const fromWorld = (r.phase === 'fly')
        ? r.world.clone()
        : r.anchorEl.object3D.localToWorld(READER_POS.clone());
      // Both endpoints in the hitbox's LOCAL frame (the hitbox carries no
      // rotation, so this is a straight world-space line); the destination
      // is the visual's resting offset inside the hitbox (slotLocalPos).
      r.from = r.hitbox.object3D.worldToLocal(fromWorld.clone());
      r.to = slotLocalPos(r.box);
      r.world = r.from.clone();
      // The vis is still a child of the hitbox (it was never reparented) —
      // just place it and reveal it; fly-back animates the local position.
      r.visEl.object3D.position.copy(r.from);
      r.visEl.setAttribute('visible', 'true'); // closed book visible during fly-back
      r.rbEl.setAttribute('visible', 'false');
      r.rbEl.parentNode && r.rbEl.parentNode.removeChild(r.rbEl);
      this.disposePageGfx(r);
      // Kill the page-pipeline handles too: loadText() may still be in
      // flight (it bails on the fly-back check, and any late drawSpread
      // no-ops on r.mats === false), and step() must not (re)bind fresh
      // CanvasTextures to the detached planes during the fly-back.
      r.mats = false;
      r.turn = null;
      r.leafPivot = null;
      r.planeL = null;
      r.planeR = null;
      r.coverL = null;
      r.coverR = null;
      r.spineEl = null;
      r.phase = 'fly-back';
      r.t = 0;
    },

    // GPU cleanup for the page textures + cloned materials (a few MB of
    // VRAM per open book; three never frees these on its own here).
    disposePageGfx: function (r) {
      if (r.disposables) {
        for (let i = 0; i < r.disposables.length; i++) {
          if (r.disposables[i] && r.disposables[i].dispose) {
            r.disposables[i].dispose();
          }
        }
        r.disposables = null;
      }
      r.texL = null;
      r.texR = null;
      r.matL = null;
      r.matR = null;
      r.leafTexF = null;
      r.leafTexB = null;
      r.leafCvsF = null;
      r.leafCvsB = null;
      r.leafGeoF = null;
      r.leafGeoB = null;
      r.leafCurveX = null;
      r.leafCurveZ = null;
      r.leafCurveNX = null;
      r.leafCurveNZ = null;
      r.edgeTexLX = null;
      r.edgeTexLY = null;
      r.edgeTexRX = null;
      r.edgeTexRY = null;
    },

    // Emergency recovery from a bad frame in step()/wrapStep(): put the
    // closed book back in its slot, dispose the page gfx, and route
    // through teardown() so the anchor listeners come off and the laser
    // lines come back on (doing it inline leaked both).
    abort: function (bad) {
      if (!bad) { return; }
      if (bad.rbEl && bad.rbEl.parentNode) { bad.rbEl.parentNode.removeChild(bad.rbEl); }
      if (bad.visEl && bad.hitbox) {
        if (bad.visEl.object3D) {
          bad.visEl.object3D.position.copy(slotLocalPos(bad.box));
        }
        bad.visEl.setAttribute('visible', 'true');
      }
      this.disposePageGfx(bad);
      this.teardown(bad); // listeners, lasers, checkedOut, active
    },

    teardown: function (r) {
      // listeners are [el, name, fn] tuples — both controllers carry
      // bindings.
      (r.listeners || []).forEach((l) => { l[0].removeEventListener(l[1], l[2]); });
      setRaycasterLines(true);
      delete r.box.dataset.checkedOut;
      if (this.active === r) { this.active = null; }
    },
  };

  // Per-frame driver for the flight/open/close animations. A component tick
  // is the guaranteed per-frame callback (A-Frame 1.5 has no scene-level
  // 'renderframe' event); the scene's own components are ticked too. The
  // try/catch keeps a bad frame from killing A-Frame's whole render loop.
  AFRAME.registerComponent('vr-reader-driver', {
    tick: function (_, dt) {
      const r = reader.active;
      if (!r) { return; }
      // Also step while in 'read' until page materials are bound (late
      // mesh init) — see step().
      if (r.phase !== 'read' || !r.mats || r.turn) {
        try {
          reader.step(dt || 16);
        } catch (e) {
          console.error('[vr-library] reader step error:', e);
          reader.abort(reader.active);
          return;
        }
      }
      // Incremental text wrap: a few ms of work per frame while a book's
      // text is still being wrapped, so large books never lock the render
      // loop. Skipped while fly-back: the book is being closed and its
      // pipeline must not keep consuming frame budget.
      if (r.textState === 'ready' && !r.wrapDone && r.phase !== 'fly-back') {
        try {
          reader.wrapStep();
        } catch (e) {
          console.error('[vr-library] wrap step error:', e);
          reader.abort(reader.active);
        }
      }
    },
  });

  function initReader () {
    sceneEl.setAttribute('vr-reader-driver', '');
    // Leaving VR with a book open would leave it hidden under the (hidden)
    // desktop controller — fly it home.
    sceneEl.addEventListener('exit-vr', () => { if (reader.active) { reader.closeBook(); } });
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
  initReader();
})();
