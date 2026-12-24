---
title: Motion recording verification
doc_type: runbook
status: current
area: harness
---

# Motion verification from a recording

Screenshots prove only that an animation reaches sampled states. Jank and frozen
frames hide between them. Record the page in a headless browser, inspect a phase
strip, then measure adjacent-frame change.

**Never capture or record the person's screen or display.** It shows whatever they
have open. Record only a headless browser started for this. A native window is
captured only when you started it, by its window id, as a still
(`captureWindow` in `scripts/lib/verify-macos/visual-evidence.mjs`). If the window
is not found, stop and say so; nothing wider takes its place.

Run for every timing, easing, animation, or camera-travel change (`/ui-proof`). This is the completion
proof for temporal output, not an optional craft review.

## Preconditions

- Screenshots taken one after another may diagnose a defect but cannot approve
  motion; if recording is unavailable, report the proof as deferred.
- Inspect motion at **60 fps minimum**, from the browser's own frames and their
  timestamps. A constant-rate video, such as Playwright's `recordVideo`, repeats
  the last frame over a stall and hides it.
- The recording proves the page, not the installed app's WebView and not a 120 Hz
  display. The macOS tool offers no video of one window, so report motion that
  only the installed app has as deferred.
- Put recordings and frames in an external session scratch directory.

## Frame-interval bar

CI cannot enforce the 50 ms frame bar. Run the headed bar on the static export
before approving a primitive: `MAP_PERF_BARS=1 PLAYWRIGHT_STATIC=1 pnpm exec
playwright test --project=post-merge --headed tests/e2e/motion`. Put every
printed `[smoothness]` line in the pull request.

## 1. Prepare a deterministic state

Set the exact URL, zoom, and state. The map sleeps while idle, so confirm the
motion keeps it awake and disable simulated reduced motion unless that is the
subject.

Add `?guides=off`. A first-run overlay contaminates the opening frames; closing it
by hand adds its own animation and focus change. Use `?guides=reset` only when the
guide itself is under test.

## 2. Record

Run from the repository root, with the page's address and the scratch directory:

```bash
node --input-type=module - <url> <scratch-directory> <<'EOF'
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const [url, out] = process.argv.slice(2);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
await page.goto(url);
// Bring the page to the state under test here.
const cdp = await page.context().newCDPSession(page);
const frames = [];
cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
  frames.push({ data, at: metadata.timestamp });
  void cdp.send('Page.screencastFrameAck', { sessionId });
});
await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 90, everyNthFrame: 1 });
// Give the input that starts the motion here.
await page.waitForTimeout(4000);
await cdp.send('Page.stopScreencast');
await browser.close();

mkdirSync(`${out}/vidframes`, { recursive: true });
frames.forEach(({ data }, i) => writeFileSync(`${out}/vidframes/f${String(i + 1).padStart(4, '0')}.jpg`, Buffer.from(data, 'base64')));
writeFileSync(`${out}/frame-times.csv`, frames.map(({ at }) => at).join('\n'));
const gaps = frames.slice(1).map(({ at }, i) => Math.round((at - frames[i].at) * 1000));
console.log(`${frames.length} frames; gaps over 25 ms, as frame:ms:`, gaps.flatMap((ms, i) => (ms > 25 ? [`${i + 2}:${ms}`] : [])).join(' ') || 'none');
EOF
```

A page that paints nothing new sends no frame, so a stall is a gap in
`frame-times.csv`, not a repeated picture. Check the gaps against the 16.67 ms
cadence as well as the pixel changes, and report each gap within the active motion
interval in milliseconds. Exclude only observed intentional holds or rest states.

## 3. Find the crop carefully

Colour can locate candidates but cannot identify motion. A prior
amber-ring search cropped a static project hexagon and almost concluded that the
ring was frozen. Build and inspect a strip for candidate crops before computing
statistics.

## 4. Build a phase strip

Sample six frames 166ms apart and inspect them visually:

```python
from PIL import Image
box = (x0, y0, x1, y1)
strip = Image.new("RGB", (320 * 6, 320))
for k, i in enumerate([1, 11, 21, 31, 41, 51]):
    frame = Image.open(f"vidframes/f{i:04d}.jpg").convert("RGB")
    strip.paste(frame.crop(box).resize((320, 320)), (k * 320, 0))
strip.save("phase-strip.png")
```

Identify the active transition or continuous-motion interval in the strip.
Expected resting frames before or after a finite transition are not stalls.
Select that active interval for statistics; report its bounds and retain the
full recording so the selection can be checked.

## 5. Measure adjacent-frame change

```python
from PIL import Image
import statistics
from pathlib import Path

# Set start_frame/end_frame from the phase strip (zero-based, end exclusive).
frames = sorted(Path("vidframes").glob("f*.jpg"))[start_frame:end_frame]
if len(frames) < 2:
    raise ValueError("Active interval needs at least two recorded frames")
prev, diffs = None, []
for path in frames:
    frame = Image.open(path).convert("L").crop(box)
    if prev is not None:
        a, b = frame.tobytes(), prev.tobytes()
        samples = [abs(a[j] - b[j]) for j in range(0, len(a), 7)]
        if not samples:
            raise ValueError("The crop contains no pixels")
        diffs.append(statistics.mean(samples))
    prev = frame

mean = statistics.mean(diffs)
if mean == 0:
    raise ValueError("No change in the selected active interval; verify target and motion")
sd = statistics.pstdev(diffs)
stalls = [i for i, d in enumerate(diffs) if d < mean * 0.25]
spikes = [i for i, d in enumerate(diffs) if d > mean * 3]
print(f"mean={mean:.3f} cv={sd/mean:.2f} min={min(diffs):.3f} stalls={len(stalls)} spikes={len(spikes)}")
```

- `stalls == 0` is the primary pass condition within the declared active interval.
  Do not apply it to an intentional hold or the settled state of a finite transition.
- Consecutive stalls suggest idle-gate sleep or dropped browser frames; inspect
  `src/widgets/ontology-map/model/ambient/idle-gate.ts` activity flags first.
- `cv <= 0.4` is usually compression noise. Periodic spikes may be another motion;
  identify them in the phase strip.
- Do not judge pleasing speed from the statistic. Inspect the strip and apply the
  HIG principle that motion must not compete with content. Repeating above roughly
  twice per second is suspicious; this slowed the spotlight orbit to 750ms.

## Report

Open with the verdict in one line (approved, or the stall or defect), then state
route and viewport, recording duration and fps, gaps over 25 ms, crop target,
stalls and cv, the visual phase-strip finding, reduced-motion result, and
before/after values when tuned. Keep raw
recordings and frames in scratch, not the repository. No recording means no
motion approval.
