// geometry.cjs — open-book geometry suite: spine/cover alignment.
//
// The user-visible regressions: the spine poking above the cover top
// edge (it was 15 mm too high: centred at spineH/2 instead of PAGE_H/2),
// and the spine not sitting between the cover boards. Everything is
// checked in the book's LOCAL frame (spine position+size attributes) so
// it is independent of the head pose, plus a world-frame no-overhang
// check that captures exactly what the eye sees.
//
// Detection: the reader's spine is the ONLY a-box in the scene with
// depth 0.0035 (shelf book boxes and page slabs are all thicker); its
// parent is the open-book entity. Pages and cover halves live inside
// per-side pivot entities, so plane lookups walk the subtree.
'use strict';
const cdp = require('./lib/cdp.cjs');
const path = require('path');
const pageUrl = process.argv[2] ||
  (process.env.LIBARR_BASE || 'http://127.0.0.1:8000') + '/vr-library/';
const PORT = process.env.CDP_PORT || 9377;
const BOOK_ID = process.env.TEST_BOOK_ID || '5001';
// Reader constants (must match vr-library.js):
const PAGE_H = 0.40, HALF_H = PAGE_H + 0.03;
const SPINE_DEPTH = 0.0035, INNER_Z = -0.016, OUTER_Z = -0.0195;
const OUT_DIR = process.env.SCREENSHOT_DIR || path.join(__dirname, 'out', 'geometry');

(async () => {
  const c = await cdp.launch(PORT);
  const T = cdp.makeCheck();
  const ev = c.ev;
  try {
    await cdp.openVrPage(c, pageUrl);
    await ev(`__sfLib.vrOpenBook(${JSON.stringify(BOOK_ID)})`);
    await cdp.waitRead(c);

    // ---- find the open book via its unique spine box -------------------
    const found = JSON.parse(await ev(`JSON.stringify((() => {
      const spineEl = Array.from(document.querySelectorAll('a-box'))
        .find((b) => b.components.geometry &&
          Math.abs(b.components.geometry.data.depth - ${SPINE_DEPTH}) < 1e-9);
      const rb = spineEl ? spineEl.parentNode : null;
      if (!rb || !rb.querySelectorAll) { return null; }
      // Since the slab rework: pages are a-box slabs (depth 0.016),
      // cover halves are a-plane (4 of them).
      const slabs = Array.from(rb.querySelectorAll('a-box')).filter((b) =>
        b !== spineEl && b.components.geometry &&
        Math.abs(b.components.geometry.data.depth - 0.016) < 1e-9).length;
      return {
        id: rb.getAttribute('id') || '(no id)',
        parent: rb.parentNode && rb.parentNode.getAttribute('id'),
        planeCount: rb.querySelectorAll('a-plane').length,
        slabCount: slabs,
      };
    })())`));
    T.check('open book found (spine box depth 0.0035)', !!found, found);
    if (!found) { throw new Error('no spine box — book not open'); }
    T.check('open book has 4 cover-half planes + 2 page slabs',
      found.planeCount === 4 && found.slabCount === 2, found);

    // ---- spine in the book's local frame -------------------------------
    const spine = JSON.parse(await ev(`JSON.stringify((() => {
      const spineEl = Array.from(document.querySelectorAll('a-box'))
        .find((b) => b.components.geometry &&
          Math.abs(b.components.geometry.data.depth - ${SPINE_DEPTH}) < 1e-9);
      if (!spineEl) { return null; }
      const g = spineEl.components.geometry.data;
      const p = spineEl.components.position.data;
      const txt = spineEl.querySelector('a-text');
      return {
        h: g.height, d: g.depth,
        y: p.y, z: p.z,
        title: txt ? txt.getAttribute('value') : null,
      };
    })())`));
    T.check('spine height = cover half height (0.43)',
      spine && Math.abs(spine.h - HALF_H) < 1e-6, spine && spine.h);
    T.check('spine centred at PAGE_H/2 (0.20) — the +15 mm bug',
      spine && Math.abs(spine.y - PAGE_H / 2) < 1e-6, spine && spine.y);
    T.check('spine sits between the cover boards',
      spine && spine.z <= INNER_Z + 1e-6 && spine.z >= OUTER_Z - 1e-6,
      spine && spine.z);
    T.check('spine carries the book title text',
      spine && typeof spine.title === 'string' && spine.title.length > 0,
      spine && spine.title && spine.title.slice(0, 40));

    // ---- world-frame: no overhang past the cover extent ----------------
    const world = JSON.parse(await ev(`JSON.stringify((() => {
      const spineEl = Array.from(document.querySelectorAll('a-box'))
        .find((b) => b.components.geometry &&
          Math.abs(b.components.geometry.data.depth - ${SPINE_DEPTH}) < 1e-9);
      if (!spineEl) { return null; }
      const rb = spineEl.parentNode;
      const box3 = new THREE.Box3();
      // three.js needs Object3Ds, not A-Frame DOM elements.
      const yrange = (el) => { box3.setFromObject(el.object3D); return [box3.min.y, box3.max.y]; };
      // cover halves: subtree planes whose local z is behind the pages
      const covers = Array.from(rb.querySelectorAll('a-plane')).filter((p) => {
        const pos = p.components.position;
        return pos && pos.data.z < -0.01;
      });
      if (covers.length < 4) { return null; }
      return { spine: yrange(spineEl), cover: yrange(covers[0]) };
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
