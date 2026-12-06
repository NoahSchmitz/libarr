// input.cjs — controller input-mapping + in-book control scheme suite.
//
// Injects fake gamepads into the tracked-controls component and checks
// the events it emits and the reader's response to them.
//
// Confirmed in-headset with the user (Dec 2026):
//   right hand: trigger (0) = select/open only; face X (7) = prev,
//               face B (5) = next, face Y (8) = close & return to shelf
//   left hand:  trigger (0) = select/open only; d-pad left (9) = prev,
//               d-pad right (10) = next, d-pad up (7) = close & return
//   grip: right index 10 -> sf-gripaltdown, left index 1 -> sf-gripdown
//   trigger threshold: press >= 0.9, release < 0.75 (hysteresis)
'use strict';
const cdp = require('./lib/cdp.cjs');
const pageUrl = process.argv[2] ||
  (process.env.LIBARR_BASE || 'http://127.0.0.1:8000') + '/vr-library/';
const PORT = process.env.CDP_PORT || 9365;
const BOOK_ID = process.env.TEST_BOOK_ID || '5001';

// Build a gamepad object literal: n buttons, pressed index -> value 1.
function fakeGp (n, pressed) {
  const btns = [];
  for (let i = 0; i < n; i++) {
    btns.push({ pressed: i === pressed, touched: false, value: i === pressed ? 1 : 0 });
  }
  return JSON.stringify({ id: 'fake', axes: [0, 0, 0, 0], buttons: btns,
    hapticActuators: [], mapping: null });
}

(async () => {
  const c = await cdp.launch(PORT);
  const T = cdp.makeCheck();
  const ev = c.ev;
  try {
    await cdp.openVrPage(c, pageUrl);

    // Install fake gamepads on both controllers' tracked-controls and
    // record the events each emits.
    await ev(`(() => {
      window.__gpEvents = [];
      ['sf-ctrl-left', 'sf-ctrl-right'].forEach((id) => {
        const el = document.getElementById(id);
        const tc = el && el.components['tracked-controls-webxr'];
        if (!tc) { return; }
        tc.controller = { gamepad: null };
        ['sf-triggerdown', 'sf-gripdown', 'sf-gripaltdown',
         'sf-b3down', 'sf-b4down', 'sf-b5down', 'sf-b10down', 'sf-b12down'].forEach((evn) => {
          el.addEventListener(evn, () => { window.__gpEvents.push(id + ':' + evn); });
        });
      });
      return 'ok';
    })()`);
    const setGp = async (hand, n, pressed) => ev(`(() => {
      const el = document.getElementById('${hand === 'left' ? 'sf-ctrl-left' : 'sf-ctrl-right'}');
      el.components['tracked-controls-webxr'].controller.gamepad = ${fakeGp(n, pressed)};
      return 'set';
    })()`);
    const fire = async (elId, evName) =>
      ev(`document.getElementById('${elId}').dispatchEvent(new CustomEvent('${evName}'))`);
    const readState = async () => {
      const raw = await ev('JSON.stringify(__sfLib && __sfLib.vrReaderState())');
      return (typeof raw === 'string' && raw !== 'undefined') ? JSON.parse(raw) : null;
    };
    const page = async () => (await readState())?.page ?? null;

    // G1: right hand, face A (4) pressed -> overlay names A(4); event
    // sf-b4down fires.
    await setGp('right', 12, 4);
    await cdp.sleep(400);
    let overlayTxt = await ev(`(() => {
      const t = document.querySelector('#vr-debug-overlay a-text');
      return t ? t.getAttribute('value') : 'NO_OVERLAY';
    })()`);
    console.log('  overlay:', JSON.stringify(overlayTxt));
    T.check('G1 overlay names A(4)', typeof overlayTxt === 'string' && overlayTxt.indexOf('A(4)') >= 0);
    let evts = JSON.parse(await ev('JSON.stringify(window.__gpEvents)'));
    T.check('G1 sf-b4down fired', evts.indexOf('sf-ctrl-right:sf-b4down') >= 0);
    T.check('G1 no sf-gripalt (10 unpressed)', evts.indexOf('sf-ctrl-right:sf-gripaltdown') < 0);

    // G2: right hand, grip at 10 -> sf-gripaltdown (+ grip=1.00 in overlay).
    await setGp('right', 12, 10);
    await cdp.sleep(400);
    evts = JSON.parse(await ev('JSON.stringify(window.__gpEvents)'));
    T.check('G2 sf-gripaltdown fired', evts.indexOf('sf-ctrl-right:sf-gripaltdown') >= 0);
    overlayTxt = await ev(`(() => {
      const t = document.querySelector('#vr-debug-overlay a-text');
      return t ? t.getAttribute('value') : '';
    })()`);
    T.check('G2 overlay grip=1.00 (right)', /RIGHT stick.*grip=1\.00/.test(overlayTxt));

    // G3: left hand, grip at 1 -> sf-gripdown (not gripalt).
    await setGp('left', 13, 1);
    await cdp.sleep(400);
    evts = JSON.parse(await ev('JSON.stringify(window.__gpEvents)'));
    T.check('G3 left sf-gripdown fired', evts.indexOf('sf-ctrl-left:sf-gripdown') >= 0);
    T.check('G3 no left sf-gripalt', evts.indexOf('sf-ctrl-left:sf-gripaltdown') < 0);

    // G4: right-hand reader scheme — B(5) next, X(7) prev, Y(8) close.
    await ev(`__sfLib.vrOpenBook(${JSON.stringify(BOOK_ID)})`);
    await cdp.waitRead(c);
    await fire('sf-ctrl-right', 'sf-b5down');
    await cdp.sleep(1500);
    const p4a = await page();
    await fire('sf-ctrl-right', 'sf-b7down');
    await cdp.sleep(1500);
    const p4b = await page();
    await fire('sf-ctrl-right', 'sf-b8down');
    await cdp.sleep(3500);
    const p4c = await page();
    console.log('  G4 pages:', 1, '->', p4a, '->', p4b, '->', p4c);
    T.check('G4 right B(5) turns leaf (1->3)', p4a === 3);
    T.check('G4 right X(7) turns back (3->1)', p4b === 1);
    T.check('G4 right Y(8) closes the reader', p4c === null);

    // G5: left-hand scheme — dR(10) next, dL(9) prev, dU(7) close.
    await ev(`__sfLib.vrOpenBook(${JSON.stringify(BOOK_ID)})`);
    await cdp.waitRead(c);
    await fire('sf-ctrl-left', 'sf-b10down');
    await cdp.sleep(1500);
    const p5a = await page();
    await fire('sf-ctrl-left', 'sf-b9down');
    await cdp.sleep(1500);
    const p5b = await page();
    await fire('sf-ctrl-left', 'sf-b7down');
    await cdp.sleep(3500);
    const p5c = await page();
    console.log('  G5 pages:', 1, '->', p5a, '->', p5b, '->', p5c);
    T.check('G5 left dR(10) turns leaf (1->3)', p5a === 3);
    T.check('G5 left dL(9) turns back (3->1)', p5b === 1);
    T.check('G5 left dU(7) closes the reader', p5c === null);

    // G6: trigger is INERT while reading (the trigger only selects/opens
    // in selection mode).
    // G7: driver-ghost safety — right X/Y presses also light LEFT
    // buttons 4/5; those must be inert (unbound).
    await ev(`__sfLib.vrOpenBook(${JSON.stringify(BOOK_ID)})`);
    await cdp.waitRead(c);
    await fire('sf-ctrl-right', 'sf-triggerdown');
    await cdp.sleep(1200);
    const p6 = await page();
    await fire('sf-ctrl-left', 'sf-b4down'); // ghost of a right X press
    await cdp.sleep(800);
    await fire('sf-ctrl-left', 'sf-b5down'); // ghost of a right Y press
    await cdp.sleep(800);
    const p7 = await page();
    await fire('sf-ctrl-right', 'sf-b8down');
    await cdp.sleep(3500);
    const p8 = await page();
    console.log('  G6/G7 pages:', 1, '->', p6, '->', p7, '->', p8);
    T.check('G6 trigger inert while reading', p6 === 1);
    T.check('G7 left ghost buttons 4/5 are inert', p7 === 1);
    T.check('G7 close via right Y(8)', p8 === null);

    // G8: anchor distance — rb must sit exactly at READER_POS under the
    // anchor (the value is tuned live in-headset, so read it from the
    // hook instead of hardcoding).
    await ev(`__sfLib.vrOpenBook(${JSON.stringify(BOOK_ID)})`);
    const expectPos = JSON.parse(await ev('JSON.stringify(__sfLib.vrReaderPos())'));
    let rbPos2 = 'none';
    for (let i = 0; i < 40 && rbPos2 === 'none'; i++) {
      rbPos2 = await ev(`(() => {
        const cam = document.querySelector('[camera]');
        const want = ${JSON.stringify(expectPos)};
        for (const c of cam.children) {
          const p = c.object3D && c.object3D.position;
          if (!p) { continue; }
          // The book entity is the only camera-subtree entity whose o3d
          // matches READER_POS; skip the headset offset and the overlay.
          if (Math.abs(p.x - want[0]) < 0.005 &&
              Math.abs(p.y - want[1]) < 0.005 &&
              Math.abs(p.z - want[2]) < 0.005) {
            return [p.x, p.y, p.z].map((v) => v.toFixed(3)).join(',');
          }
        }
        return 'none';
      })()`);
      await cdp.sleep(500);
    }
    console.log('  anchor pos:', rbPos2, '(expected', expectPos.join(',') + ')');
    T.check('G8 anchor at READER_POS', rbPos2 !== 'none');
    await ev(`__sfLib.vrCloseBook()`);
    await cdp.sleep(3500);

    // G9: trigger threshold hysteresis — half squeeze (0.6) must NOT
    // fire the trigger event; full squeeze (0.95) must; release below
    // 0.9 must not re-fire.
    const setTrig = async (v) => ev(`(() => {
      const gp = document.getElementById('sf-ctrl-right')
        .components['tracked-controls-webxr'].controller.gamepad;
      gp.buttons[0] = { pressed: ${v} >= 0.5, touched: false, value: ${v} };
      return 'ok';
    })()`);
    const trigCount = async () =>
      JSON.parse(await ev('JSON.stringify(window.__gpEvents)'))
        .filter((e) => e === 'sf-ctrl-right:sf-triggerdown').length;
    const t0 = await trigCount();
    await setTrig(0.6);
    await cdp.sleep(500);
    T.check('G9 half squeeze (0.6) does not fire', (await trigCount()) === t0);
    await setTrig(0.95);
    await cdp.sleep(500);
    T.check('G9 full squeeze (0.95) fires', (await trigCount()) === t0 + 1);
    await setTrig(0.0);
    await cdp.sleep(500);
    T.check('G9 release below 0.9 no re-fire', (await trigCount()) === t0 + 1);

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
