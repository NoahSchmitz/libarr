// aim.cjs — aim-assist (nearest-spine) focus regression suite.
//
// Poses the REAL right-controller raycaster at several points and checks
// __sfLib.vrFocusState() plus the VISUAL truth (which books carry the
// focus highlight — the `focused` variable alone let a release-ordering
// leak slip through). T2/T3 are the old failure geometry: oblique beams
// that miss/overlap hitbox volumes but land on the book's visible
// silhouette; T7 is the steep-beam screenshot case.
'use strict';
const cdp = require('./lib/cdp.cjs');
const pageUrl = process.argv[2] ||
  (process.env.LIBARR_BASE || 'http://127.0.0.1:8000') + '/vr-library/';
const PORT = process.env.CDP_PORT || 9362;

// Pose the controller so its world -Z (the raycaster direction) points
// at a spine-relative target point. Offsets are in the book's
// (bookcase-aligned) frame, relative to the book centre.
function poseExpr (bookTitle, tDx, tDy, eyeDx, eyeDy, eyeDz) {
  return `(() => {
    const ctrl = document.getElementById('sf-ctrl-right');
    const box = Array.from(document.querySelectorAll('.book-hitbox'))
      .find((b) => b.getAttribute('data-book-title') === ${JSON.stringify(bookTitle)});
    if (!box || !box.object3D) { return 'NO_BOOK'; }
    box.object3D.updateWorldMatrix(true, false);
    const c = box.object3D.getWorldPosition(new THREE.Vector3());
    const target = new THREE.Vector3(c.x + ${tDx}, c.y + ${tDy}, c.z + 0.017);
    const eye = new THREE.Vector3(c.x + ${eyeDx}, c.y + ${eyeDy}, c.z + ${eyeDz});
    ctrl.object3D.position.copy(eye);
    const dir = target.clone().sub(eye).normalize();
    ctrl.object3D.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), dir);
    ctrl.object3D.updateMatrixWorld(true);
    return 'posed ' + box.getAttribute('data-book-id');
  })()`;
}

(async () => {
  const c = await cdp.launch(PORT);
  const T = cdp.makeCheck();
  try {
    const { bookCount } = await cdp.openVrPage(c, pageUrl);
    console.log('  books on shelf:', bookCount);

    // Neutralise the desktop cursor + left controller so only the posed
    // right controller matters.
    await c.ev(`(() => {
      const dc = document.querySelector('[cursor]');
      if (dc) { dc.setAttribute('visible', 'false'); dc.setAttribute('raycaster', 'enabled', false); }
      const cl = document.getElementById('sf-ctrl-left');
      if (cl) { cl.setAttribute('raycaster', 'enabled', false); }
      return 'ok';
    })()`);
    await cdp.sleep(400);

    const books = JSON.parse(await c.ev(`JSON.stringify(Array.from(document.querySelectorAll('.book-hitbox')).map((b) => ({
      id: b.getAttribute('data-book-id'),
      title: b.getAttribute('data-book-title'),
      x: b.components.position.data.x,
    })))`));
    if (books.length < 4) { throw new Error('need >= 4 books on the shelf, found ' + books.length); }

    const state = async () => JSON.parse(await c.ev('JSON.stringify(__sfLib.vrFocusState())'));
    // The VISUAL truth: which books actually carry the focus highlight
    // (focus color on their .book-visual). This is what the user sees.
    const highlighted = async () => JSON.parse(await c.ev(`JSON.stringify(Array.from(document.querySelectorAll('.book-hitbox'))
      .filter((b) => {
        const v = b.querySelector('.book-visual');
        return v && v.getAttribute('color') === '#E6B84C';
      })
      .map((b) => b.getAttribute('data-book-id')))`));
    const pose = async (expr) => {
      const r = await c.ev(expr);
      await cdp.sleep(450); // > a 100 ms focus tick, pop anim settled
      return { pose: r, state: await state(), lit: await highlighted() };
    };
    const checkLit = (name, r, expect) =>
      T.check(name + ' [visual]', JSON.stringify(r.lit) === JSON.stringify(expect));

    const mid = books[Math.floor(books.length / 2)]; // both neighbours
    const first = books[0];

    // T1: dead-on at spine centre, 1.6 m ahead.
    let r = await pose(poseExpr(mid.title, 0, 0, 0, 0.35, 1.6));
    T.check('T1 dead-on focuses mid book', r.state.focused === mid.id && r.pose.startsWith('posed'));
    checkLit('T1', r, [mid.id]);

    // T2: oblique from the left (~57 deg off the shelf normal) — the old
    // first-surface rule could hand focus to the left neighbour's
    // overlapping volume.
    r = await pose(poseExpr(mid.title, 0, 0, -1.4, 0.5, 0.9));
    T.check('T2 oblique-left still focuses mid book', r.state.focused === mid.id);
    checkLit('T2', r, [mid.id]);

    // T3: beam 1.5 cm off the spine centre, oblique + steep from the
    // right (head tilted down, arm across) — the ray's approach crosses
    // the right neighbour's hitbox volume first.
    r = await pose(poseExpr(mid.title, 0.015, 0, 0.9, 0.7, 0.7));
    T.check('T3 steep-oblique off-centre focuses mid book', r.state.focused === mid.id);
    checkLit('T3', r, [mid.id]);

    // T4: aim 50 cm above the book centre — no spine within 7 cm.
    r = await pose(poseExpr(mid.title, 0, 0.5, 0, 1.2, 1.0));
    T.check('T4 above shelf releases focus', r.state.focused === null);
    checkLit('T4', r, []);

    // T5: pop retention — hold T1 for 1.2 s (visual pops +0.15 m
    // forward); the stationary spine axis must keep focus.
    await pose(poseExpr(mid.title, 0, 0, 0, 0.35, 1.6));
    await cdp.sleep(1200);
    const s5 = await state();
    const l5 = await highlighted();
    T.check('T5 focus survives the pop animation', s5.focused === mid.id);
    T.check('T5 only mid lit [visual]', JSON.stringify(l5) === JSON.stringify([mid.id]));

    // T6: move to the first book (far from mid) — focus must transfer AND
    // mid's highlight must actually clear (the stuck-highlight
    // regression).
    r = await pose(poseExpr(first.title, 0, 0, 0, 0.35, 1.6));
    T.check('T6 moving to first book transfers focus', r.state.focused === first.id);
    checkLit('T6 (no stuck mid)', r, [first.id]);

    // T7: the screenshot case — steep beam onto the Hound's spine from a
    // high, slightly-left stance (head tilted down at the shelf).
    const hound = books.find((x) => x.id === '5004') || books[3];
    r = await pose(poseExpr(hound.title, 0, 0, -0.3, 1.1, 0.8));
    T.check('T7 steep beam on the Hound focuses the Hound', r.state.focused === hound.id);
    checkLit('T7 (no stuck first)', r, [hound.id]);

    // T8: hop mid -> first -> mid quickly, then leave the shelf
    // entirely: nothing may stay lit.
    await pose(poseExpr(mid.title, 0, 0, 0, 0.35, 1.6));
    await pose(poseExpr(first.title, 0, 0, 0, 0.35, 1.6));
    await pose(poseExpr(mid.title, 0, 0, 0, 0.35, 1.6));
    r = await pose(poseExpr(mid.title, 0, 1.0, 0, 1.5, 0.9)); // well above all books
    T.check('T8 after hops + leaving, nothing stays lit',
      r.state.focused === null && JSON.stringify(r.lit) === '[]');

    // T9: single active laser — the hand that LAST PULLED THE TRIGGER
    // owns the laser (raycaster enabled, line shown); the other hand's
    // raycaster is disabled (and line hidden) until it pulls.
    const rayState = async () => JSON.parse(await c.ev(`JSON.stringify({
      active: (__sfLib.vrFocusState() || {}).active,
      lEn: !!document.getElementById('sf-ctrl-left').components.raycaster.data.enabled,
      rEn: !!document.getElementById('sf-ctrl-right').components.raycaster.data.enabled,
      lLine: !!document.getElementById('sf-ctrl-left').components.raycaster.data.showLine,
      rLine: !!document.getElementById('sf-ctrl-right').components.raycaster.data.showLine,
    })`));
    let rs9 = await rayState();
    T.check('T9 laser starts on the right hand',
      rs9.active === 'sf-ctrl-right' && rs9.rEn && !rs9.lEn && rs9.rLine && !rs9.lLine, rs9);
    await c.ev(`document.getElementById('sf-ctrl-left')
      .dispatchEvent(new CustomEvent('sf-triggerdown'))`);
    await cdp.sleep(250);
    rs9 = await rayState();
    T.check('T9 left trigger pull switches the laser to left',
      rs9.active === 'sf-ctrl-left' && rs9.lEn && !rs9.rEn && rs9.lLine && !rs9.rLine, rs9);
    await c.ev(`document.getElementById('sf-ctrl-right')
      .dispatchEvent(new CustomEvent('sf-triggerdown'))`);
    await cdp.sleep(250);
    rs9 = await rayState();
    T.check('T9 right trigger pull switches it back',
      rs9.active === 'sf-ctrl-right' && rs9.rEn && !rs9.lEn && rs9.rLine && !rs9.lLine, rs9);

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
