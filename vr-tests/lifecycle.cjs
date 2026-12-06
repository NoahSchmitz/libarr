// lifecycle.cjs — open/read/close lifecycle suite.
//
// Covers: full open -> read -> close cycle (book returned to the shelf
// correctly: visual reparented, geometry+texture intact, checkout
// cleared), mid-flight close (close while still flying in — the old bug
// was a double teardown that left the book in the controller hand), and
// the open-book cover/page geometry (plane pattern, cover art texture,
// page material flags).
'use strict';
const cdp = require('./lib/cdp.cjs');
const path = require('path');
const pageUrl = process.argv[2] ||
  (process.env.LIBARR_BASE || 'http://127.0.0.1:8000') + '/vr-library/';
const PORT = process.env.CDP_PORT || 9333;
const BOOK_ID = process.env.TEST_BOOK_ID || '5001';
// Reader geometry constants (must match vr-library.js):
//   pages centred at x=+-PAGE_W/2, z=0
//   cover halves centred at x=+-0.165; inner z=-0.016, outer z=-0.0195
//   (outer halves rotated ry=180 so their front faces away from the reader)
const PAGE_X = 0.15, INNER_Z = -0.016, OUTER_Z = -0.0195, HALF_X = 0.165;
const OUT_DIR = process.env.SCREENSHOT_DIR || path.join(__dirname, 'out', 'lifecycle');

(async () => {
  const c = await cdp.launch(PORT);
  const T = cdp.makeCheck();
  const ev = c.ev;
  try {
    const { base } = await cdp.openVrPage(c, pageUrl);

    // ---- full open cycle ------------------------------------------------
    await ev(`__sfLib.vrOpenBook(${JSON.stringify(BOOK_ID)})`);
    const rs = await cdp.waitRead(c);
    console.log('  state:', JSON.stringify(rs));
    T.check('open reaches phase=read', rs.phase === 'read');
    T.check('starts on page 1', rs.page === 1);
    T.check('textState ready', rs.textState === 'ready');
    T.check('page count > 0', rs.pages > 0);
    const dbg = JSON.parse(await ev('JSON.stringify(__sfLib.vrReaderDebug())'));
    T.check('page canvas has wrapped text', typeof dbg.line1 === 'string' && dbg.line1.length > 0, dbg.line1);

    // Cover + page geometry while open. Note: pages/cover halves live
    // inside per-side PIVOT entities (the pivot carries the +-8 deg page
    // angle), and A-Frame only instantiates components set via
    // attributes — so read local positions from components and material
    // state from the three.js mesh (el.object3D is a bare Object3D;
    // the Mesh is its child).
    //
    // Since the "merge slab and page place" rework the PAGES are a-box
    // slabs (depth 0.016): the +Z face (group 4) carries the unlit
    // CanvasTexture, the other five faces keep the lit paper edge
    // material. Cover halves are still a-plane.
    const SLAB_DEPTH = 0.016;
    const geom = JSON.parse(await ev(`JSON.stringify((() => {
      const out = [];
      const push = (el, kind) => {
        const pos = el.components.position ? el.components.position.data : null;
        const rot = el.components.rotation ? el.components.rotation.data : null;
        const mesh = el.object3D && el.object3D.children
          ? el.object3D.children.find((ch) => ch.isMesh) : null;
        const mats = mesh && mesh.material;
        const pageMat = mats && Array.isArray(mats) ? mats[4] : mats;
        const tex = pageMat && pageMat.map;
        out.push({
          kind,
          x: pos ? pos.x : null,
          z: pos ? pos.z : null,
          ry: rot ? rot.y : null,
          src: el.getAttribute('src'),
          shader: null,
          pageMatType: pageMat ? pageMat.type : null,
          map: !!tex,
          mapIsCanvas: !!(tex && tex.isCanvasTexture),
          srgb: tex ? tex.colorSpace === 'srgb' : null,
          aniso: tex ? tex.anisotropy : null,
        });
      };
      Array.from(document.querySelectorAll('a-plane')).forEach((p) => push(p, 'plane'));
      // Page slabs: a-box with the slab depth, inside the open book
      // (located via the spine box, depth 0.0035).
      const spineEl = Array.from(document.querySelectorAll('a-box'))
        .find((b) => b.components.geometry &&
          Math.abs(b.components.geometry.data.depth - 0.0035) < 1e-9);
      const rb = spineEl && spineEl.parentNode;
      if (rb && rb.querySelectorAll) {
        Array.from(rb.querySelectorAll('a-box')).forEach((b) => {
          if (b === spineEl) { return; }
          if (b.components.geometry &&
              Math.abs(b.components.geometry.data.depth - ${SLAB_DEPTH}) < 1e-9) {
            push(b, 'slab');
          }
        });
      }
      return out;
    })())`));
    const bySig = (kind, x, z, ry) => geom.find((p) =>
      p.kind === kind && p.x !== null &&
      Math.abs(p.x - x) < 0.001 &&
      Math.abs(p.z - z) < 0.0015 &&
      (ry === null || Math.abs(p.ry - ry) < 1e-6));
    T.check('two page slabs at +-0.15, z=-SLAB_DEPTH/2',
      !!bySig('slab', PAGE_X, -SLAB_DEPTH / 2, null) &&
      !!bySig('slab', -PAGE_X, -SLAB_DEPTH / 2, null),
      geom.map((p) => (p.kind[0] + (p.x === null ? 'o' :
        p.x.toFixed(2) + ',' + p.z.toFixed(2) + ',ry' + p.ry))).join(' | '));
    T.check('inner cover halves at +-0.165 / -0.016',
      !!bySig('plane', HALF_X, INNER_Z, null) && !!bySig('plane', -HALF_X, INNER_Z, null));
    T.check('outer cover halves at +-0.165 / -0.0195 / ry180',
      !!bySig('plane', HALF_X, OUTER_Z, 180) && !!bySig('plane', -HALF_X, OUTER_Z, 180));
    const outerL = bySig('plane', -HALF_X, OUTER_Z, 180);
    T.check('outer LEFT half carries the cover art texture',
      outerL && outerL.src === '#cover-' + BOOK_ID, outerL && outerL.src);
    T.check('cover texture is sRGB (app only sets anisotropy on page canvases)',
      outerL && outerL.srgb === true,
      outerL && { srgb: outerL.srgb, aniso: outerL.aniso });
    const pg = bySig('slab', PAGE_X, -SLAB_DEPTH / 2, null);
    T.check('page +Z face is unlit (MeshBasicMaterial) with ink canvas texture',
      pg && pg.pageMatType === 'MeshBasicMaterial' &&
        pg.map === true && pg.mapIsCanvas === true, pg);

    await cdp.shot(c, OUT_DIR, 'open.png', 0, 1.7, 2.2, 0, 1.6, 0);

    // Close (in-book scheme: right Y(8) / left dU(7) both close).
    await ev(`document.getElementById('sf-ctrl-left')
      .dispatchEvent(new CustomEvent('sf-b7down'))`);
    let post = null;
    for (let i = 0; i < 14; i++) {
      await cdp.sleep(500);
      post = JSON.parse(await ev(`JSON.stringify({
        reader: (typeof __sfLib !== 'undefined' && __sfLib.vrReaderState()) || null,
        checkedOut: (document.getElementById('checkedOutId') || {}).value || null,
        vis: (() => {
          const b = Array.from(document.querySelectorAll('.book-hitbox'))
            .find((x) => x.getAttribute('data-book-id') === ${JSON.stringify(BOOK_ID)});
          const v = b && b.querySelector('.book-visual');
          if (!v) { return 'NO_VIS'; }
          // A-Frame 1.5 primitive: el.object3D is a bare Object3D; the
          // real meshes are its children. 'visible' is a typed attribute
          // so getAttribute returns a boolean — stringify it.
          const mesh = v.object3D && v.object3D.children
            ? v.object3D.children.find((ch) => ch.isMesh) : null;
          const txt = v.querySelector('a-text');
          let tMesh = null;
          if (txt && txt.object3D) {
            const walk = (n) => {
              if (tMesh) { return; }
              if (n.isMesh) { tMesh = n; return; }
              (n.children || []).forEach(walk);
            };
            walk(txt.object3D);
          }
          return {
            parent: v.parentNode && v.parentNode.tagName,
            visible: String(v.getAttribute('visible')),
            textVerts: tMesh && tMesh.geometry && tMesh.geometry.attributes
              && tMesh.geometry.attributes.position
                ? tMesh.geometry.attributes.position.count : 0,
            textMat: !!(tMesh && tMesh.material),
            mesh: !!mesh,
          };
        })(),
      })`));
      if (post.reader === null) { break; }
    }
    console.log('  post-cycle:', JSON.stringify(post));
    T.check('closed: no active reader', post.reader === null);
    T.check('closed: checkout cleared', post.checkedOut === null);
    T.check('closed: visual reparented to its shelf box', post.vis.parent === 'A-BOX');
    T.check('closed: visual visible again', post.vis.visible === 'true');
    T.check('closed: spine text mesh intact (geometry + material)',
      // A-Frame 1.5's a-text renders glyphs via a map-less RawShaderMaterial
      // on a BufferGeometry — vertex count is the liveness signal, not
      // material.map (older A-Frame used a canvas texture).
      post.vis.textVerts > 0 && post.vis.textMat === true);
    T.check('closed: visual mesh still present', post.vis.mesh === true);

    // ---- mid-flight close (the old double-teardown bug) -----------------
    await ev(`__sfLib.vrOpenBook(${JSON.stringify(BOOK_ID)})`);
    // wait until we are clearly mid-flight (phase=fly)
    let ph = null;
    for (let i = 0; i < 20 && ph !== 'fly'; i++) {
      await cdp.sleep(150);
      const raw = await ev('JSON.stringify(__sfLib && __sfLib.vrReaderState())');
      if (typeof raw === 'string' && raw !== 'undefined') { ph = JSON.parse(raw).phase; }
    }
    T.check('mid-flight: reached fly phase', ph === 'fly');
    await ev(`document.getElementById('sf-ctrl-right')
      .dispatchEvent(new CustomEvent('sf-b8down'))`);
    await cdp.sleep(1500);
    const mid = JSON.parse(await ev(`JSON.stringify({
      reader: (typeof __sfLib !== 'undefined' && __sfLib.vrReaderState()) || null,
      checkedOut: (document.getElementById('checkedOutId') || {}).value || null,
      vis: (() => {
        const b = Array.from(document.querySelectorAll('.book-hitbox'))
          .find((x) => x.getAttribute('data-book-id') === ${JSON.stringify(BOOK_ID)});
        const v = b && b.querySelector('.book-visual');
        return v ? {
          visible: String(v.getAttribute('visible')),
          pos: v.object3D.position.toArray().map((n) => n.toFixed(3)),
        } : 'NO_VIS';
      })(),
    })`));
    console.log('  mid-flight post:', JSON.stringify(mid));
    T.check('mid-flight close: no active reader', mid.reader === null);
    T.check('mid-flight close: checkout cleared', mid.checkedOut === null);
    T.check('mid-flight close: visual visible, back at shelf pos',
      mid.vis.visible === 'true' &&
      Math.abs(parseFloat(mid.vis.pos[1])) < 1e-6 &&
      Math.abs(parseFloat(mid.vis.pos[2])) < 1e-6);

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
