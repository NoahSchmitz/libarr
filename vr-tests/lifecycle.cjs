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
//   page slabs centred at x=+-PAGE_W/2 (live scale.z = thickness);
//   cover boards centred at x=+-0.165 (see the geom block below for the
//   full layout — cover Z is dynamic: -totalT - COVER_T/2).
const PAGE_X = 0.15, HALF_X = 0.165;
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

    // Cover + page geometry while open. Since the "solid cover boards"
    // rework:
    //   - pages are unit-depth a-box slabs, thickness = live object3D
    //     scale.z (updateBookGeometry() writes object3D directly,
    //     bypassing A-Frame components — read live transforms);
    //   - cover halves are solid 3.5 mm a-box boards, coplanar with the
    //     spine at z = -totalT - COVER_T/2;
    //   - the LEFT board carries the cover art on face 5 (-Z) as an
    //     unlit MeshBasicMaterial; slab face 4 (+Z) is the unlit page
    //     CanvasTexture, slab edge faces are lit procedural stripes.
    // At page 1: dL = MIN_SIDE_T, dR = totalT - MIN_SIDE_T.
    const COVER_T = 0.0035, MIN_SIDE_T = 0.0018;
    const geom = JSON.parse(await ev(`JSON.stringify((() => {
      const spineEl = Array.from(document.querySelectorAll('a-box'))
        .find((b) => b.components.geometry &&
          Math.abs(b.components.geometry.data.depth - ${COVER_T}) < 1e-9 &&
          b.object3D && Math.abs(b.object3D.position.x) < 1e-6 &&
          b.querySelector('a-text'));
      const rb = spineEl && spineEl.parentNode;
      if (!rb || !rb.querySelectorAll) { return []; }
      const info = (el, kind) => {
        const g = el.components.geometry.data;
        const mesh = el.object3D && el.object3D.children
          ? el.object3D.children.find((ch) => ch.isMesh) : null;
        const mats = mesh && mesh.material;
        const pageMat = mats && Array.isArray(mats) ? mats[4] : mats;
        const tex = pageMat && pageMat.map;
        const artMat = mats && Array.isArray(mats) ? mats[5] : null;
        const artTex = artMat && artMat.map;
        return {
          kind,
          x: +el.object3D.position.x.toFixed(4),
          z: +el.object3D.position.z.toFixed(4),
          scaleZ: +el.object3D.scale.z.toFixed(5),
          w: +g.width, h: +g.height, d: +g.depth,
          pageMatType: pageMat ? pageMat.type : null,
          map: !!tex,
          mapIsCanvas: !!(tex && tex.isCanvasTexture),
          srgb: tex ? tex.colorSpace === 'srgb' : null,
          artType: artMat ? artMat.type : null,
          artMap: !!artTex,
          artSrgb: artTex ? artTex.colorSpace === 'srgb' : null,
        };
      };
      const out = [];
      Array.from(rb.querySelectorAll('a-box')).forEach((b) => {
        if (b === spineEl) { return; }
        const g = b.components.geometry.data;
        if (Math.abs(g.depth - ${COVER_T}) < 1e-9) { out.push(info(b, 'board')); }
        else if (Math.abs(g.width - 0.30) < 1e-6) { out.push(info(b, 'slab')); }
      });
      return out;
    })())`));
    const slabL = geom.find((p) => p.kind === 'slab' && p.x < 0);
    const slabR = geom.find((p) => p.kind === 'slab' && p.x > 0);
    const boardL = geom.find((p) => p.kind === 'board' && p.x < 0);
    const boardR = geom.find((p) => p.kind === 'board' && p.x > 0);
    // totalT from the right slab's live thickness at page 1.
    const totalT = slabR ? slabR.scaleZ + MIN_SIDE_T : null;
    T.check('two page slabs at +-0.15 with page-1 thickness',
      !!slabL && !!slabR &&
        Math.abs(slabL.x + PAGE_X) < 0.001 && Math.abs(slabR.x - PAGE_X) < 0.001 &&
        Math.abs(slabL.scaleZ - MIN_SIDE_T) < 1e-4 &&
        totalT !== null &&
        Math.abs(slabR.scaleZ - (totalT - MIN_SIDE_T)) < 1e-4 &&
        slabL.d === 1 && slabR.d === 1,
      geom.map((p) => (p.kind[0] + p.x.toFixed(2) + ',z' + p.z.toFixed(3) +
        ',d' + p.scaleZ.toFixed(4))).join(' | '));
    T.check('two solid cover boards (0.0035) at +-0.165, coplanar (z equal)',
      !!boardL && !!boardR && totalT !== null &&
        Math.abs(boardL.x + HALF_X) < 0.001 && Math.abs(boardR.x - HALF_X) < 0.001 &&
        Math.abs(boardL.d - COVER_T) < 1e-9 && Math.abs(boardR.d - COVER_T) < 1e-9 &&
        Math.abs(boardL.z - boardR.z) < 1e-4 &&
        Math.abs(boardL.z + (totalT + COVER_T / 2)) < 1e-4,
      { L: boardL && [boardL.x, boardL.z, boardL.d],
        R: boardR && [boardR.x, boardR.z, boardR.d], totalT });
    T.check('left board face 5 (-Z) carries the cover art (unlit, sRGB)',
      boardL && boardL.artType === 'MeshBasicMaterial' &&
        boardL.artMap === true && boardL.artSrgb === true,
      boardL && { artType: boardL.artType, artMap: boardL.artMap, artSrgb: boardL.artSrgb });
    T.check('page +Z face is unlit (MeshBasicMaterial) with ink canvas texture',
      slabR && slabR.pageMatType === 'MeshBasicMaterial' &&
        slabR.map === true && slabR.mapIsCanvas === true, slabR);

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
