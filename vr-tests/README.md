# VR library regression suite

Headless-Chromium (CDP) tests for the A-Frame VR book library
(`library/templates/vr-library.html` + `static/js/vr-library.js`).
They exercise the real page against a running dev server: login,
shelf, aim-assist focus, controller input mapping, the in-book
reading scheme, open/close lifecycle, cover/spine geometry, and the
large-book async text pipeline (the "VR scene freezes on big books"
regression).

No VR hardware needed — the scene runs in headless Chromium with the
SwiftShader GL backend (the same setup the Frame uses for
`--use-gl=angle` under software GL). Screenshots are saved for manual
eyeballing.

## Requirements

- Node >= 21 (global `WebSocket` + `fetch`)
- A Chromium/Chrome binary on `PATH` (or set `CHROME_BIN`)
- A running Django dev server with the VR library reachable
  (default `http://127.0.0.1:8000`)
- A library user: `LIBARR_USER` / `LIBARR_PASS` — or, better, put the
  password in a file and use `LIBARR_PASS_FILE=/path/to/passfile`
  (file content = password, trailing newline ignored). **Why the file
  exists:** some shell/approval layers redact password-looking values
  in `VAR=value` command assignments to the literal string `***` before
  executing, which silently makes the suite log in with the wrong
  password while still "passing" any suite whose CDP port happens to be
  held by a stale logged-in Chrome (see Troubleshooting). **The
  redaction fires on the file PATH too** when the env name contains
  "PASS" — `LIBARR_PASS_FILE=/some/path` was rewritten to the literal
  `***` (suites then died with `ENOENT open '***'`). So don't put the
  path in a `VAR=value` command position either. `cdp.cjs` falls back
  to the machine-local default `/home/noah/.config/libarr-test/vrtest.txt`
  (0600; content = password) when `LIBARR_PASS_FILE` is unset — with
  that file in place you only need `LIBARR_USER=vrtest`.

## Run

```sh
cd /home/noah/dev/libarr/libarr
export LIBARR_USER=vrtest
node vr-tests/run-all.cjs                   # all 5 suites
node vr-tests/run-all.cjs aim input         # a subset
```

Exit code 0 = all passed. Per-suite CDP ports: aim 9362, input 9365,
lifecycle 9333, geometry 9377, bigbook 9381 (override with
`CDP_PORT` per invocation).

## Suites

| suite       | covers                                                                 |
|-------------|------------------------------------------------------------------------|
| `aim.cjs`   | aim-assist focus: dead-on, oblique, steep-beam, release above the shelf, pop-animation retention, focus transfer (no stuck highlights), the screenshot case |
| `input.cjs` | gamepad -> event mapping (both hands, per-button), in-book scheme (right X/B/Y, left dL/dR/dU), trigger hysteresis (>=0.9 press / <0.75 release), trigger-inert-while-reading, ghost-button safety, anchor distance |
| `lifecycle.cjs` | open -> read -> close (visual reparented, text geometry+texture intact, checkout cleared), mid-flight close (old double-teardown bug), cover/page plane pattern, cover art texture (sRGB, anisotropy), page material |
| `geometry.cjs` | spine/cover alignment: spine height = cover half height, centred at PAGE_H/2 (the old +15 mm spike), between the cover boards, no world-frame overhang past the cover extent; reference screenshots |
| `bigbook.cjs` | the 1M-word book: instant fly-in, async text arrival, incremental wrap (page estimate grows), exact final page count, word integrity (every word survives pagination), page geometry, turn-ahead clamp, no main-thread block over the whole fetch+wrap, warm fetch speed, clean close. **SKIPs** (exit 0) when the fixture book is absent |

## Test data

- `TEST_BOOK_ID` (default `5001`) — any real book in the library that
  the user can check out. aim.cjs additionally needs >= 4 books on the
  shelf (uses the middle one, the first one, and the Hound id `5004`
  when present, else the 4th book).
- `BIG_BOOK_ID` (default `9999`) — the fixture book.

### Creating the big-book fixture

```sh
docker exec vrtest-server python3 \
    /workspaces/libarr/vr-tests/fixtures/make-big-book.py
```

(or locally with the project venv + DB access). The expected word
count is embedded in the fixture's title as `[words=N]`; bigbook.cjs
parses it from the shelf, so regenerating the fixture never requires
touching the test.

Remove it: `Book.objects.filter(bookId=9999).delete()` and delete
`<media root>/bigtest9999.epub`.

## Layout

```
vr-tests/
  run-all.cjs              # orchestrator (sequential, summary, exit code)
  lib/cdp.cjs              # shared harness: Chrome launch, CDP, login,
                           #   scene wait, waitRead, screenshots
  aim.cjs / input.cjs / lifecycle.cjs / geometry.cjs / bigbook.cjs
  fixtures/make-big-book.py
  out/                     # screenshots (gitignored; SCREENSHOT_DIR to override)
```

## Troubleshooting

- **`no books on the shelf after 60 s`** — auth failed or wrong page
  URL. Check `LIBARR_USER`/`LIBARR_PASS` and that the dev server is
  serving `/vr-library/` for that user.
- **`chromium devtools never came up`** — check `CHROME_BIN`; the
  launcher prints Chromium's stderr tail.
- **Port conflicts / stale sessions** — an orphaned Chrome from a
  crashed run still holds a CDP port. The launcher now refuses to start
  on an in-use port (it would otherwise attach to the stale browser and
  reuse its profile, so a suite can "log in" and pass using a previous
  run's session cookie even though the real login is broken). Kill the
  stale browser — `pkill -f remote-debugging-port=93` — or pick another
  `CDP_PORT`.
- **A suite "passes" but you suspect the login never happened** — check
  the per-suite `login (attempt N):` line; `status=302 redir=true` is a
  real login. If you see `status=200 redir=false` yet books appeared, a
  stale browser session answered for you — kill orphaned Chromes and
  re-run.
- **bigbook SKIP** — the fixture book isn't in this library's DB; run
  the fixture script (above) if you want to exercise it.
