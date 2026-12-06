// geometry.cjs — open-book geometry regression suite.
//
// Layout (must match vr-library.js — "cover halves solid boxes" rework):
//   rb (book entity, child of the controller anchor)
//     ├─ spine    a-box  spineW × 0.43 × COVER_T  @ (0, 0.20, coverZ) + title a-text
//     ├─ pivot L  a-entity (ry = +PAGE_ANGLE)
//     │    ├─ slab    a-box  0.30 × 0.40 × unit-depth, scale.z = thickness
//     │    │          @ (-0.15, 0.20, -totalT + dL/2); +Z face = unlit page
//     │    │          CanvasTexture, edge faces = lit procedural stripe maps
//     │    └─ cover   a-box  0.33 × 0.43 × COVER_T @ (-0.165, 0.20, coverZ);
//     │                 LEFT board carries the cover art on face 5 (-Z)
//     └─ pivot R  (mirror; the right board is solid colour)
//   coverZ   = -totalT - COVER_T/2  (spine, both boards coplanar)
//   totalT   = clamp(shelfSpineW - 2·COVER_T, MIN_BOOK_T, MAX_BOOK_T),
//              then clamp(0.006 + words·1.8e-7, …) once the text loads.
//   Page 1:  dL = MIN_SIDE_T, dR = totalT - MIN_SIDE_T (frac = 0); the
//              slabs trade thickness as the reader progresses.
//
// updateBookGeometry() writes object3D.position/scale DIRECTLY (bypassing
// A-Frame components), so the probes read live transforms, not component
// data. totalT is derived from the right slab's live scale at page 1.
'use strict';
const cdp = require('./lib/cdp.cjs');
const path = require('path');
const pageUrl = process.argv[2] ||
  (process.env.LIBARR_BASE || 'http://127.0.0.1:8000') + '/vr-library/';
const PORT = process.env.CDP_PORT || 9377;
const BOOK_ID = process.env.TEST_BOOK_ID || '5001';
// Reader constants (must match vr-library.js):
const COVER_T = 0.0035, MIN_SIDE_T = 0.0018, STRIPE_UNIT = 0.016;
const PAGE_W = 0.30, PAGE_H = 0.40, HALF_H = 0.43;
const PAGE_X = 0.15, BOARD_X = 0.165, BOARD_W = 0.33;
const OUT_DIR = process.env.SCREENSHOT_DIR || path.join(__dirname, 'out', 'geometry');

(async () => {
  const c = await cdp.launch(PORT);
  const T = cdp.makeCheck();
  const ev = c.ev;
  try {
    await cdp.openVrPage(c, pageUrl);
    await ev(`__sfLib.vrOpenBook(${JSON.stringify(BOOK_ID)})`);
    await cdp.waitRead(c);

    // ---- full open-book inventory (one eval) ----------------------------
    const inv = JSON.parse(await ev(`JSON.stringify((() => {
      const spineEl = Array.from(document.querySelectorAll('a-box'))
        .find((b) => b.components.geometry &&
          Math.abs(b.components.geometry.data.depth - ${COVER_T}) < 1e-9 &&
          b.object3D && Math.abs(b.object3D.position.x) < 1e-6 &&
          b.querySelector('a-text'));
      if (!spineEl) { return null; }
      const rb = spineEl.parentNode;
      if (!rb || !rb.querySelectorAll) { return null; }
      const faceInfo = (mat) => {
        if (!mat) { return null; }
        return {
          type: mat.type,
          map: !!mat.map,
          mapCanvas: !!(mat.map && mat.map.isCanvasTexture),
          srgb: mat.map ? mat.map.colorSpace === 'srgb' : null,
          repX: mat.map && mat.map.repeat ? +mat.map.repeat.x.toFixed(3) : null,
        };
      };
      const boxInfo = (b) => {
        const g = b.components.geometry.data;
        const mesh = b.object3D && b.object3D.children
          ? b.object3D.children.find((ch) => ch.isMesh) : null;
        const mats = mesh ? mesh.material : null;
        return {
          x: +b.object3D.position.x.toFixed(4),
          y: +b.object3D.position.y.toFixed(4),
          z: +b.object3D.position.z.toFixed(4),
          scaleZ: +b.object3D.scale.z.toFixed(5),
          w: +g.width, h: +g.height, d: +g.depth,
          title: b.querySelector('a-text')
            ? (b.querySelector('a-text').getAttribute('value') || '') : null,
          faces: Array.isArray(mats)
            ? mats.map(faceInfo) : [faceInfo(mats)],
        };
      };
      const boxes = Array.from(rb.querySelectorAll('a-box'))
        .filter((b) => b !== spineEl)
        .map(boxInfo)
        .sort((a, b) => a.x - b.x);
      return { spine: boxInfo(spineEl), boxes };
    })())`));
    T.check('open book found (spine box COVER_T @ x=0 with title text)',
      !!inv, inv && inv.spine);
    if (!inv) { throw new Error('no spine box — book not open'); }

    // Classify: boards (d=COVER_T) vs slabs (w=PAGE_W, unit depth).
    const boards = inv.boxes.filter((b) => Math.abs(b.d - COVER_T) < 1e-9);
    const slabs = inv.boxes.filter((b) => Math.abs(b.w - PAGE_W) < 1e-9);
    const boardL = boards.find((b) => b.x < 0);
    const boardR = boards.find((b) => b.x > 0);
    const slabL = slabs.find((b) => b.x < 0);
    const slabR = slabs.find((b) => b.x > 0);
    // totalT derived from the right slab's live scale at page 1:
    // dR = totalT - MIN_SIDE_T.
    const totalT = slabR ? slabR.scaleZ + MIN_SIDE_T : null;
    const coverZ = totalT !== null ? -(totalT + COVER_T / 2) : null;

    T.check('open book has 2 cover boards + 2 page slabs',
      boards.length === 2 && slabs.length === 2,
      { boards: boards.length, slabs: slabs.length });
    T.check('cover boards 0.33×0.43×0.0035 at ±0.165',
      !!boardL && !!boardR &&
        Math.abs(boardL.w - BOARD_W) < 1e-6 && Math.abs(boardR.w - BOARD_W) < 1e-6 &&
        Math.abs(boardL.h - HALF_H) < 1e-6 && Math.abs(boardR.h - HALF_H) < 1e-6 &&
        Math.abs(boardL.x + BOARD_X) < 0.001 && Math.abs(boardR.x - BOARD_X) < 0.001,
      { L: boardL && [boardL.x, boardL.w, boardL.h, boardL.d],
        R: boardR && [boardR.x, boardR.w, boardR.h, boardR.d] });
    T.check('boards coplanar with spine at z=-totalT-COVER_T/2',
      coverZ !== null &&
        Math.abs(boardL.z - coverZ) < 1e-4 &&
        Math.abs(boardR.z - coverZ) < 1e-4 &&
        Math.abs(inv.spine.z - coverZ) < 1e-4,
      { coverZ, boardL: boardL && boardL.z, boardR: boardR && boardR.z,
        spine: inv.spine.z });

    T.check('page slabs 0.30×0.40 unit-depth at ±0.15',
      !!slabL && !!slabR &&
        Math.abs(slabL.h - PAGE_H) < 1e-6 && Math.abs(slabR.h - PAGE_H) < 1e-6 &&
        Math.abs(slabL.d - 1) < 1e-9 && Math.abs(slabR.d - 1) < 1e-9 &&
        Math.abs(slabL.x + PAGE_X) < 0.001 && Math.abs(slabR.x - PAGE_X) < 0.001,
      { L: slabL && [slabL.x, slabL.d, slabL.scaleZ],
        R: slabR && [slabR.x, slabR.d, slabR.scaleZ] });
    T.check('page-1 thickness: left=MIN_SIDE_T, right=totalT-MIN_SIDE_T',
      slabL && slabR &&
        Math.abs(slabL.scaleZ - MIN_SIDE_T) < 1e-4 &&
        Math.abs(slabR.scaleZ - (totalT - MIN_SIDE_T)) < 1e-4,
      { dL: slabL && slabL.scaleZ, dR: slabR && slabR.scaleZ, totalT });
    T.check('slab z-centres at -totalT + d/2 (back faces meet at -totalT)',
      totalT !== null && slabL && slabR &&
        Math.abs(slabL.z - (-totalT + slabL.scaleZ / 2)) < 1e-4 &&
        Math.abs(slabR.z - (-totalT + slabR.scaleZ / 2)) < 1e-4,
      { zL: slabL && slabL.z, zR: slabR && slabR.z });

    // ---- spine -----------------------------------------------------------
    T.check('spine height = 0.43',
      Math.abs(inv.spine.h - HALF_H) < 1e-6, inv.spine.h);
    T.check('spine centred at y=0.20 (PAGE_H/2)',
      Math.abs(inv.spine.y - PAGE_H / 2) < 1e-6, inv.spine.y);
    T.check('spine carries the book title text',
      typeof inv.spine.title === 'string' && inv.spine.title.length > 0,
      inv.spine.title && inv.spine.title.slice(0, 40));

    // ---- materials --------------------------------------------------------
    const art = boardL && boardL.faces[5];
    const artEdge = boardL && boardL.faces[0];
    T.check('left board face 5 (-Z) carries the cover art (unlit, sRGB)',
      art && art.type === 'MeshBasicMaterial' && art.map === true &&
        art.mapCanvas === false && art.srgb === true, art);
    T.check('left board other faces solid (no map)',
      artEdge && artEdge.map === false, artEdge);
    const faceOk = (slab, d) => {
      const f = slab && slab.faces;
      if (!f || f.length !== 6) { return false; }
      // +Z face (4): unlit page canvas; ±X (0,1) & -Z (5): lit vert stripes;
      // ±Y (2,3): lit horiz stripes.
      if (f[4].type !== 'MeshBasicMaterial' || !f[4].map || !f[4].mapCanvas) { return false; }
      for (const i of [0, 1, 2, 3, 5]) {
        if (f[i].type !== 'MeshStandardMaterial' || !f[i].map) { return false; }
      }
      // stripe repeat keeps 16 mm physical spacing: repeat ≈ d / STRIPE_UNIT
      const wantX = Math.max(0.15, d / STRIPE_UNIT);
      return Math.abs(f[0].repX - wantX) < 0.05;
    };
    T.check('slab +Z unlit page canvas; edges lit stripes (16 mm repeat)',
      faceOk(slabL, MIN_SIDE_T) && faceOk(slabR, totalT !== null ? totalT - MIN_SIDE_T : 0),
      { L: slabL && slabL.faces.map((f) => [f.type, f.repX]),
        R: slabR && slabR.faces.map((f) => [f.type, f.repX]) });

    // ---- world frame: spine within the cover extent ----------------------
    const world = JSON.parse(await ev(`JSON.stringify((() => {
      const spineEl = Array.from(document.querySelectorAll('a-box'))
        .find((b) => b.components.geometry &&
          Math.abs(b.components.geometry.data.depth - ${COVER_T}) < 1e-9 &&
          b.object3D && Math.abs(b.object3D.position.x) < 1e-6 &&
          b.querySelector('a-text'));
      if (!spineEl) { return null; }
      const rb = spineEl.parentNode;
      const boardEl = Array.from(rb.querySelectorAll('a-box'))
        .find((b) => b !== spineEl &&
          Math.abs(b.components.geometry.data.depth - ${COVER_T}) < 1e-9);
      if (!boardEl) { return null; }
      const box3 = new THREE.Box3();
      const yrange = (el) => { box3.setFromObject(el.object3D); return [box3.min.y, box3.max.y]; };
      return { spine: yrange(spineEl), cover: yrange(boardEl) };
    })())`));
    T.check('world geometry captured', !!world, world);
    if (world) {
      const [sMin, sMax] = world.spine;
      const [cMin, cMax] = world.cover;
      T.check('spine top not above cover top (no spike)', sMax <= cMax + 0.005,
        { spineTop: sMax.toFixed(4), coverTop: cMax.toFixed(4) });
      T.check('spine bottom not below cover bottom', sMin >= cMin - 0.005,
        { spineBot: sMin.toFixed(4), coverBot: cMin.toFixed(4) });
      T.check('spine/cover vertical overlap > 30 cm',
        (Math.min(sMax, cMax) - Math.max(sMin, cMin)) > 0.30,
        (Math.min(sMax, cMax) - Math.max(sMin, cMin)).toFixed(3));
    }

    // Reference shots for manual eyeballing (saved under OUT_DIR).
    await cdp.shot(c, OUT_DIR, 'back.png', 0, 1.7, 2.2, 0, 1.6, 0);
    await cdp.shot(c, OUT_DIR, 'top.png', 0, 2.6, 0.7, 0, 1.7, 0);
    await cdp.shot(c, OUT_DIR, 'front.png', 0, 1.62, 0.6, 0, 1.62, 0);

    await ev(`__sfLib.vrCloseBook()`);
    await cdp.sleep(2500);

    T.check('zero page exceptions', c.exceptions.length === 0, c.exceptions.slice(0, 3));
    c.exceptions.forEach((e) => console.log('  exception:', e.slice(0, 200)));
    const f = T.finish();
    console.log(f.allPass ? 'ALL PASS' : 'FAILED: ' + f.failed.length + '/' + f.count);
    c.close();
    process.exit(f.allPass ? 0 : 1);
  } catch (e) {
    console.log('FATAL', e.message);
    c.close();
    process.exit(1);
  }
})();
