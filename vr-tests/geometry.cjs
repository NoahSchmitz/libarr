// geometry.cjs — open-book geometry suite: spine/cover alignment.
//
// The user-visible regressions: the spine poking above the cover top
// edge (it was 15 mm too high: centred at spineH/2 instead of PAGE_H/2),
// and the spine not sitting between the cover boards. Everything is
// checked in the book's LOCAL frame (spine/cover position+size attrs)
// so it is independent of the head pose, plus a world-frame no-overhang
// check that captures exactly what the eye sees.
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

    // Find the open book: the entity that owns the page planes. Works
    // for the test hook path (vrOpenBook anchors rb under [camera]) and
    // the real-VR path (rb under a controller entity).
    const found = await ev(`(() => {
      for (const ch of document.querySelectorAll('a-entity')) {
        const n = ch.querySelectorAll(':scope > a-plane').length;
        if (n >= 2) {
          return {
            id: ch.getAttribute('id') || '(no id)',
            parent: ch.parentNode && ch.parentNode.getAttribute('id'),
            planes: Array.from(ch.querySelectorAll(':scope > a-plane')).map((p) => ({
              x: p.components.position.data.x,
              z: p.components.position.data.z,
              ry: p.components.rotation.data.y,
            })),
          };
        }
      }
      return null;
    })()`);
    if (!found) { throw new Error('open book entity not found under controllers'); }
    console.log('  open book entity:', JSON.stringify(found));

    // ---- spine in the book's local frame -------------------------------
    const spine = JSON.parse(await ev(`(() => {
      for (const b of document.querySelectorAll('a-entity a-box')) {
        const g = b.components.geometry && b.components.geometry.data;
        const p = b.components.position && b.components.position.data;
        if (g && Math.abs(g.depth - ${SPINE_DEPTH}) < 1e-9) {
          const txt = b.querySelector('a-text');
          return {
            h: g.height, d: g.depth,
            y: p.y, z: p.z,
            title: txt ? txt.getAttribute('value') : null,
          };
        }
      }
      return null;
    })()`));
    T.check('spine a-box found (depth 0.0035)', !!spine, spine);
    if (!spine) { throw new Error('no spine'); }
    T.check('spine height = cover half height (0.43)', Math.abs(spine.h - HALF_H) < 1e-6, spine.h);
    T.check('spine centred at PAGE_H/2 (0.20) — the +15 mm bug',
      Math.abs(spine.y - PAGE_H / 2) < 1e-6, spine.y);
    T.check('spine sits between the cover boards',
      spine.z <= INNER_Z + 1e-6 && spine.z >= OUTER_Z - 1e-6, spine.z);
    T.check('spine carries the book title text',
      typeof spine.title === 'string' && spine.title.length > 0,
      spine.title && spine.title.slice(0, 40));

    // ---- world-frame: no overhang past the cover extent ----------------
    const world = JSON.parse(await ev(`(() => {
      const box3 = new THREE.Box3();
      const yrange = (el) => {
        box3.setFromObject(el);
        return [box3.min.y, box3.max.y];
      };
      let spineEl = null, coverEls = [];
      for (const ch of document.querySelectorAll('a-entity')) {
        if (ch.querySelectorAll(':scope > a-plane').length >= 2) {
          coverEls = Array.from(ch.querySelectorAll(':scope > a-plane'));
          spineEl = ch.querySelector('a-box');
        }
      }
      if (!spineEl || coverEls.length < 4) { return null; }
      return { spine: yrange(spineEl), cover: yrange(coverEls[0]) };
    })()`));
    T.check('world geometry captured', !!world, world);
    if (world) {
      const [sMin, sMax] = world.spine;
      const [cMin, cMax] = world.cover;
      T.check('spine top not above cover top (no spike)', sMax <= cMax + 0.005,
        { spineTop: sMax.toFixed(4), coverTop: cMax.toFixed(4) });
      T.check('spine bottom not below cover bottom', sMin >= cMin - 0.005,
        { spineBot: sMin.toFixed(4), coverBot: cMin.toFixed(4) });
      T.check('spine/cover vertical overlap > 30 cm', (Math.min(sMax, cMax) - Math.max(sMin, cMin)) > 0.30,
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
