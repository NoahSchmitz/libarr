// Shared headless-Chromium CDP harness for the VR library regression
// suite. Plain Node >= 21 (global WebSocket + fetch), no dependencies.
//
// Each suite: launch() -> openVrPage() -> scenario + check() -> finish().
'use strict';

const { spawn, execSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function findChrome () {
  const cands = [process.env.CHROME_BIN, 'chromium', 'chromium-browser',
    'google-chrome', 'google-chrome-stable'];
  for (const c of cands) {
    if (!c) { continue; }
    try {
      const p = execSync('command -v ' + JSON.stringify(c),
        { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
      if (p) { return p; }
    } catch (e) { /* not on PATH — try the next candidate */ }
  }
  return null;
}

// Spawn headless Chromium with the swiftshader GL flags the VR scene
// needs under headless, and connect the CDP client. Resolves to:
//   { proc, ws, S, ev, exceptions, close }
// S(method, params)  -> CDP call, resolves to the CDP result object.
// ev(expression)     -> Runtime.evaluate returnByValue -> raw value
//                       (undefined while the page is mid-navigation).
// exceptions         -> array of uncaught page exceptions (strings).
async function launch (port, opts = {}) {
  const chromeBin = findChrome();
  if (!chromeBin) {
    throw new Error('no Chromium/Chrome found — set CHROME_BIN to the binary path');
  }
  const udd = opts.profile || fs.mkdtempSync(path.join(os.tmpdir(), 'libarr-vr-cdp-'));
  fs.rmSync(udd, { recursive: true, force: true });
  const proc = spawn(chromeBin, [
    '--headless=new', `--remote-debugging-port=${port}`,
    '--disable-gpu', '--use-gl=angle', '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    `--window-size=${opts.width || 1600},${opts.height || 900}`,
    '--no-first-run', '--no-default-browser-check',
    `--user-data-dir=${udd}`, 'about:blank',
  ], { stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = '';
  proc.stderr.on('data', (d) => { stderr += d.toString(); });

  let target = null;
  for (let i = 0; i < 40 && !target; i++) {
    await sleep(500);
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      target = list.find((t) => t.type === 'page');
    } catch (e) { /* devtools not up yet */ }
  }
  if (!target) {
    proc.kill('SIGTERM');
    throw new Error('chromium devtools never came up\n' + stderr.slice(-2000));
  }

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = () => rej(new Error('devtools websocket failed'));
  });

  let idc = 0;
  const S = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++idc;
    const timer = setTimeout(() => reject(new Error('CDP timeout: ' + method)), 120000);
    const handler = (ev) => {
      const msg = JSON.parse(ev.data.toString());
      if (msg.id === id) {
        clearTimeout(timer);
        ws.removeEventListener('message', handler);
        msg.error ? reject(new Error(method + ': ' + JSON.stringify(msg.error)))
          : resolve(msg.result);
      }
    };
    ws.addEventListener('message', handler);
    ws.send(JSON.stringify({ id, method, params }));
  });

  const exceptions = [];
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data.toString());
    if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      exceptions.push((d.exception && d.exception.description) || d.text);
    }
  });

  await S('Runtime.enable');
  await S('Page.enable');
  const ev = async (expression) =>
    (await S('Runtime.evaluate', { expression, returnByValue: true })).result.value;

  return {
    proc, ws, S, ev, exceptions,
    close () {
      try { ws.close(); } catch (e) { /* already gone */ }
      proc.kill('SIGTERM');
    },
  };
}

// Log in (when LIBARR_USER/LIBARR_PASS are set) and open the VR page.
// Polls for the shelf instead of using a fixed wait, and FAILS FAST with
// a clear message if the session never authenticates (a bad login used
// to fail later, deep in a suite, as confusing "no books" errors).
async function openVrPage (c, pageUrl) {
  const base = new URL(pageUrl).origin;
  const user = process.env.LIBARR_USER;
  for (let attempt = 1; attempt <= 2; attempt++) {
    if (user) {
      if (!process.env.LIBARR_PASS) {
        throw new Error('LIBARR_USER is set but LIBARR_PASS is missing');
      }
      await c.S('Page.navigate', { url: base + '/profile/login/?next=' + encodeURIComponent(new URL(pageUrl).pathname) });
      // Wait for the login FORM (fixed sleeps raced a slow dev server,
      // leaving the POST with no CSRF token and no session).
      for (let i = 0; i < 30; i++) {
        const ready = await c.ev(`!!document.querySelector('input[name="csrfmiddlewaretoken"]')`);
        if (ready) { break; }
        await sleep(500);
      }
      // awaitPromise: the login is an async IIFE; without it the eval
      // returns a promise (useless in the log). The body carries `next`
      // so the 302 lands on the VR page (200) — the view's default
      // redirect target /profile/ does not exist (404), which used to
      // make the logged status look like a login failure.
      const res = (await c.S('Runtime.evaluate', {
        expression: `(async () => {
          const token = document.querySelector('input[name="csrfmiddlewaretoken"]');
          if (!token) return 'NO_TOKEN: ' + location.href;
          const body = new URLSearchParams({
            csrfmiddlewaretoken: token.value,
            username: ${JSON.stringify(user)},
            password: ${JSON.stringify(process.env.LIBARR_PASS)},
            next: ${JSON.stringify(new URL(pageUrl).pathname)},
          });
          const r = await fetch('/profile/login/', { method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: body.toString(), credentials: 'include' });
          return 'status=' + r.status + ' redir=' + r.redirected;
        })()`,
        returnByValue: true, awaitPromise: true,
      })).result.value;
      console.log('  login (attempt ' + attempt + '):', res);
    }
    await c.S('Page.navigate', { url: pageUrl });
    // Poll for the shelf. If nothing shows up, one full retry (a
    // transient dev-server hiccup during login — e.g. an auto-reload —
    // used to cost a whole 60 s stall per suite).
    const t0 = Date.now();
    let n = 0;
    for (;;) {
      n = await c.ev(`document.querySelectorAll('.book-hitbox').length`);
      if (n > 0) { return { base, bookCount: n }; }
      if (Date.now() - t0 > 25000) { break; }
      await sleep(1000);
    }
    if (attempt === 2) {
      const loc = await c.ev('location.href');
      throw new Error('no books on the shelf after two login attempts ' +
        '(auth failed, or wrong page). page=' + loc +
        ' — check LIBARR_USER/LIBARR_PASS and pageUrl.');
    }
    console.log('  no books after attempt 1 — retrying login…');
  }
  throw new Error('unreachable');
}

// Poll __sfLib.vrReaderState() until phase === 'read' (the reader is
// fully open, text fetched and pages drawn) or the timeout.
async function waitRead (c, timeoutMs = 45000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const raw = await c.ev('JSON.stringify(__sfLib && __sfLib.vrReaderState())');
    if (typeof raw === 'string' && raw !== 'undefined') {
      const s = JSON.parse(raw);
      if (s && s.phase === 'read') { return s; }
    }
    await sleep(500);
  }
  throw new Error('reader never reached phase=read within ' + timeoutMs + ' ms');
}

// Assertion collector: check() logs PASS/FAIL, finish() returns the
// process exit code (0 = all pass).
function makeCheck () {
  const T = [];
  return {
    check (name, cond, extra) {
      T.push([name, !!cond]);
      console.log((cond ? 'PASS' : 'FAIL') + ' ' + name +
        (extra !== undefined
          ? ' :: ' + (typeof extra === 'string' ? extra : JSON.stringify(extra))
          : ''));
    },
    finish () {
      const failed = T.filter((t) => !t[1]);
      return { failed, count: T.length, allPass: failed.length === 0 };
    },
  };
}

module.exports = {
  sleep, launch, openVrPage, waitRead, makeCheck,
  // Screenshot helper: pose the desktop camera, capture, save to dir.
  async shot (c, dir, name, px, py, pz, tx, ty, tz) {
    fs.mkdirSync(dir, { recursive: true });
    await c.ev(`(() => {
      const cam = document.querySelector('[camera]');
      cam.object3D.position.set(${px}, ${py}, ${pz});
      cam.object3D.lookAt(new THREE.Vector3(${tx}, ${ty}, ${tz}));
      cam.object3D.updateMatrixWorld(true);
      return 'ok';
    })()`);
    await sleep(600);
    const s = await c.S('Page.captureScreenshot', { format: 'png' });
    const p = path.join(dir, name);
    fs.writeFileSync(p, Buffer.from(s.data, 'base64'));
    console.log('  shot:', p);
  },
};
