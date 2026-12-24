import { execFileSync } from 'node:child_process';

import { expect, it } from 'vitest';

/**
 * The person's screen is never captured: it shows whatever they have open. A picture of the app is one
 * window by its id, through `captureWindow`; everything else is a page of a headless browser. This is a
 * contract, not a script test, because a capture can be added to any file, a guide included, and
 * contracts run for each. Only the frozen records are left out.
 */

// No line holds a name it makes, so this file is searched like any other.
const TOOL = ['screen', 'capture'].join('');
/** Plain texts and no pattern: Git finds these three through the whole repository with a seventh of the work. */
const CAPTURES = [TOOL, ...['Display', 'WindowList'].map((what) => ['CG', what, 'CreateImage'].join(''))];

/** Every line that may name the tool: the one call, which takes a window id, and texts about it. */
const NAMED = [
  `docs/specs/2026-12-19-agent-one-team.md: ${TOOL} 41, \`ui:look\`/\`ui:proof\` 35, \`verify-install\` 22.`,
  `scripts/desktop/check-desktop-readiness.mjs: if (codexBuildRunScript.includes("--print-window-diagnostics") && !codexBuildRunScript.includes("${TOOL}")) {`,
  `scripts/lib/verify-macos/visual-evidence.mjs: const result = spawnSync("${TOOL}", ["-x", "-l", String(target.id), outPath], {`,
  `scripts/lib/verify-macos/visual-evidence.mjs: summary: "${TOOL} failed for the matching CoreGraphics window.",`,
  `scripts/lib/verify-macos/visual-evidence.mjs: summary: "${TOOL} returned a blank or low-contrast image.",`,
  `scripts/quality/dead-code/exceptions.json: "key": "scripts:runtime:binaries:scripts/lib/verify-macos/visual-evidence.mjs:${TOOL}",`,
  `scripts/quality/dead-code/exceptions.json: "witness": "${TOOL}"`,
  `scripts/verify-macos/verify-macos-app-launch.evidence-payload.test.mjs: summary: "${TOOL} returned a blank or low-contrast image.",`,
  `scripts/verify-macos/verify-macos-app-launch.evidence-payload.test.mjs: summary: "${TOOL} returned a blank or low-contrast image.",`,
];

it('no file captures a display or a region, only a window by its id', () => {
  // A comment counts too: a pattern that skips comments can be led past a call by a `//` in a string.
  const found = execFileSync('git', ['grep', '--untracked', '-I', '-i', '-F', ...CAPTURES.flatMap((name) => ['-e', name]), '--', '.', ':!docs/records'], { encoding: 'utf8' });
  const lines = found.trimEnd().split(/\r?\n/).map((line) => line.replace(/:\s*/, ': '));
  expect(
    lines.sort(),
    'Never capture the screen. Capture a window you started with captureWindow() in ' +
      'scripts/lib/verify-macos/visual-evidence.mjs, or a headless browser page. A text that only names the tool goes in NAMED.',
  ).toEqual([...NAMED].sort());
});
