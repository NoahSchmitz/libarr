// bigbook.cjs — large-book async text pipeline suite (the VR freeze).
//
// Regression: selecting a big book used to freeze the whole VR scene —
// openBook() awaited the full text fetch and then word-wrapped every
// word in one synchronous pass. Now the book flies in immediately on
// placeholder pages while the text loads (loadText, retried) and wraps
// in small budgeted slices (wrapStep, a few ms per frame).
//
// Requires the fixture book (fixtures/make-big-book.py). The expected
// word count is EMBEDDED IN THE FIXTURE'S TITLE as "[words=N]" so this
// suite can never drift out of sync with a regenerated fixture. If the
// book is not in the library the suite SKIPs (exit 0) with a hint.
'use strict';
const cdp = require('./lib/cdp.cjs');
const pageUrl = process.argv[2] ||
  (process.env.LIBARR_BASE || 'http://127.0.0.1:8000') + '/vr-library/';
const PORT = process.env.CDP_PORT || 9381;
const BOOK_ID = process.env.BIG_BOOK_ID || '9999';

(async () => {
  const c = await cdp.launch(PORT);
  const T = cdp.makeCheck();
  const ev = c.ev;
  try {
    const { base } = await cdp.openVrPage(c, pageUrl);

    const info = JSON.parse(await ev(`JSON.stringify((() => {
      const b = Array.from(document.querySelectorAll('.book-hitbox'))
        .find((x) => x.getAttribute('data-book-id') === ${JSON.stringify(BOOK_ID)});
      return b ? { title: b.getAttribute('data-book-title') } : null;
    })())`));
    if (!info) {
      console.log(`SKIP bigbook: book ${BOOK_ID} not in this library —` +
        ' run vr-tests/fixtures/make-big-book.py to create it (see README).');
      c.close();
      process.exit(0);
    }
    // The template renders the title through Django's escapejs filter,
    // which \u-escapes characters like '=' inside the attribute value.
    const unescapeJs = (s) => String(s)
      .replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
      .replace(/\\x([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
    const title = unescapeJs(info.title);
    const m = title.match(/\[words=(\d+)\]/);
    if (!m) {
      throw new Error('fixture title has no [words=N] tag — regenerate the fixture ' +
        '(fixtures/make-big-book.py). got: ' + title);
    }
    const EXPECT_WORDS = parseInt(m[1], 10);
    console.log('  fixture:', info.title, 'expected words:', EXPECT_WORDS);

    const st = async () => {
      const raw = await ev('JSON.stringify(__sfLib && __sfLib.vrReaderState())');
      return (typeof raw === 'string' && raw !== 'undefined') ? JSON.parse(raw) : null;
    };
    const dbg = async () =>
      JSON.parse(await ev('JSON.stringify(__sfLib && __sfLib.vrReaderDebug())'));

    const t0 = Date.now();
    // Frame-delta sampler for the WHOLE wrap (the freeze regression is
    // "main thread locked while wrapping"), not just after it: start
    // before the open, stop before the close.
    await ev(`window.__frRun = true;
      window.__fr = new Promise((res) => {
        let last = performance.now(), maxD = 0, n = 0;
        const t0 = last;
        const loop = () => {
          const now = performance.now();
          maxD = Math.max(maxD, now - last);
          last = now; n++;
          if (!window.__frRun || now - t0 > 300000) {
            const out = { max_ms: Math.round(maxD), frames: n };
            window.__frD = out;
            res(out);
          } else { requestAnimationFrame(loop); }
        };
        requestAnimationFrame(loop);
      });
      'ok'`);
    await ev(`__sfLib.vrOpenBook(${JSON.stringify(BOOK_ID)})`);
    await cdp.sleep(1000);

    // 1. The book must be in flight (or already open) a second after the
    //    open — it can no longer wait on the text fetch to start flying.
    let s = await st();
    T.check('open: book in flight immediately',
      s && (s.phase === 'fly' || s.phase === 'open'), s);

    // 2. Text must arrive asynchronously (state flips loading -> ready
    //    without blocking the fly).
    let readyAt = null;
    for (let i = 0; i < 120 && readyAt === null; i++) {
      s = await st();
      if (s && s.textState === 'ready') { readyAt = (Date.now() - t0) / 1000; }
      if (!readyAt) { await cdp.sleep(250); }
    }
    T.check('text arrived async', readyAt !== null && readyAt < 60, { tReady_s: readyAt });
    s = await st();

    // 3. Wrapping progresses incrementally (sample the estimate while it
    //    grows) and finishes with the EXACT page count.
    let samples = 0, grew = false, prev = 0;
    const tWrap = Date.now();
    while (Date.now() - tWrap < 180000) {
      const d = await dbg();
      samples++;
      if (d && !d.wrapDone && d.pagesReady > 0) {
        if (d.pagesReady > prev && samples > 1) { grew = true; }
        prev = d.pagesReady;
      }
      s = await st();
      if (s && s.phase === 'read' && d && d.wrapDone) { break; }
      await cdp.sleep(500);
    }
    T.check('wrap progressed incrementally', grew && samples > 3,
      { grew, tWrap_s: ((Date.now() - tWrap) / 1000).toFixed(1) });
    T.check('wrap finished with phase=read', s && s.phase === 'read', s);
    let d = await dbg();
    T.check('exact page count reached', s && s.pages > 4000 && d.wrapDone === true,
      { pages: s && s.pages, wrapDone: d.wrapDone });

    // 4. Word integrity: every single word of the book survived the
    //    chunked wrap + pagination (count words across all pages).
    const wordCount = await ev(`__sfLib.vrReaderDebug().wordCount`);
    T.check('every word survived pagination', wordCount === EXPECT_WORDS,
      { got: wordCount, want: EXPECT_WORDS });

    // 5. Page geometry: every page but the last is full (21 lines).
    T.check('page geometry (full pages x 21 lines)',
      d.fullPages >= 4000 && d.fullPages * 21 <= EXPECT_WORDS,
      { fullPages: d.fullPages, pages: s.pages });

    // 6. First wrapped line is the EPUB title.
    T.check('first line is the title',
      typeof d.line1 === 'string' && d.line1.startsWith('Big Test Book'),
      d.line1 && d.line1.slice(0, 60));

    // 7. Turn ahead of the wrap — next() must clamp to the estimate, not
    //    crash or skip to the exact end.
    await ev(`document.getElementById('sf-ctrl-left')
      .dispatchEvent(new CustomEvent('sf-b10down'))`);
    await cdp.sleep(1200);
    s = await st();
    T.check('page turned ahead of wrap', s && s.page === 3, s);

    // 8. No long main-thread blocks across the whole fetch+wrap: the
    //    sampler started before the open covers the entire pipeline.
    //    (Poll __frD — Runtime.evaluate returnByValue can't await
    //    promises, and we can't add awaitPromise after Runtime.enable
    //    was called without it.)
    await ev(`window.__frRun = false; 'ok'`);
    let frame = null;
    for (let i = 0; i < 40 && !frame; i++) {
      await cdp.sleep(250);
      frame = await ev(`window.__frD`);
    }
    T.check('no long main-thread block (<1500 ms per frame, whole wrap)',
      frame && frame.max_ms < 1500 && frame.frames > 100, frame);

    // 9. Warm text fetch is fast (server-side LRU cache). awaitPromise:
    //    this is an async IIFE — a plain ev() would hand back a promise.
    const warm = (await c.S('Runtime.evaluate', {
      expression: `(async () => {
        const t0 = performance.now();
        const r = await fetch('/vr-book-text/${BOOK_ID}', { credentials: 'include' });
        const j = await r.json();
        return { ms: Math.round(performance.now() - t0), bytes: (j.text || '').length, status: r.status };
      })()`,
      returnByValue: true, awaitPromise: true,
    })).result.value;
    T.check('warm text fetch < 3 s', warm && warm.status === 200 &&
      warm.ms < 3000 && warm.bytes > 1000000, warm);

    // 10. Close returns to the shelf cleanly.
    await ev(`__sfLib.vrCloseBook()`);
    let closed = null;
    for (let i = 0; i < 14; i++) {
      await cdp.sleep(500);
      closed = await st();
      if (closed === null) { break; }
    }
    T.check('close returns to shelf', closed === null, closed);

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
