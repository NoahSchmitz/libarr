#!/usr/bin/env node
// run-all.cjs — run the VR library regression suite.
//
//   node vr-tests/run-all.cjs            # all suites, in order
//   node vr-tests/run-all.cjs aim input  # a subset (suite name, with or
//                                         # without the .cjs suffix)
//
// Suites run sequentially (each owns its own headless Chromium + CDP
// port). Exit code 0 = everything passed (bigbook SKIPs when its
// fixture book isn't in the library — that counts as pass).
'use strict';
const { spawnSync } = require('child_process');
const path = require('path');

const ALL = ['aim', 'input', 'lifecycle', 'geometry', 'bigbook'];
const pageUrl = (process.env.LIBARR_BASE || 'http://127.0.0.1:8000') + '/vr-library/';
const args = process.argv.slice(2).filter((a) => !a.startsWith('-'));
const wanted = args.length ? args : ALL;

const suites = [];
for (const w of wanted) {
  const name = w.replace(/\.cjs$/, '');
  if (!ALL.includes(name)) {
    console.log('unknown suite: ' + w + ' (known: ' + ALL.join(', ') + ')');
    process.exit(2);
  }
  suites.push(name);
}

console.log('VR test suite — target:', pageUrl);
console.log('user:', process.env.LIBARR_USER || '(anonymous)');
const t0 = Date.now();
let failed = 0;
const results = [];
for (const s of suites) {
  console.log('\n================== ' + s + '.cjs ==================');
  const st = Date.now();
  const r = spawnSync(process.execPath, [path.join(__dirname, s + '.cjs'), pageUrl],
    { stdio: 'inherit', env: process.env, timeout: 15 * 60 * 1000 });
  const secs = ((Date.now() - st) / 1000).toFixed(0);
  const ok = r.status === 0;
  if (!ok) { failed++; }
  results.push([s, ok, secs]);
}

console.log('\n================== SUMMARY ==================');
for (const [s, ok, secs] of results) {
  console.log((ok ? 'PASS' : 'FAIL') + '  ' + s + '  (' + secs + ' s)');
}
console.log('total ' + ((Date.now() - t0) / 1000).toFixed(0) + ' s — ' +
  (failed === 0 ? 'ALL PASS' : failed + ' suite(s) failed'));
process.exit(failed ? 1 : 0);
