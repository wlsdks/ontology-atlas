import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Until the page paints, the window shows its own colour, and the WebView shows white unless it is
 * told to draw no backing (`macos-private-api`). Then the boot frame and the launch cover hold the
 * screen until it stands. All of them are the map's ground, the surface a remembered folder opens
 * onto, so the launch lifts onto the map with no change of tint (a warm canvas cut to the cool map).
 */

const repoRoot = path.resolve(__dirname, '..', '..', '..');
const read = (relative: string) => readFileSync(path.join(repoRoot, relative), 'utf8');

/** A global token: the launch paints it before the map's own tokens mean anything. */
const LAUNCH_TOKEN = '--color-map-ground';

function launchSurface(): string {
  const match = new RegExp(`${LAUNCH_TOKEN}:\\s*(#[0-9a-fA-F]{6})\\s*;`).exec(read('app/styles/tokens.css'));
  if (!match) throw new Error(`app/styles/tokens.css declares no hex ${LAUNCH_TOKEN}`);
  return match[1]!.toLowerCase();
}

describe('the window is the map ground until the screen stands', () => {
  const config = JSON.parse(read('src-tauri/tauri.conf.json')) as {
    app: { macOSPrivateApi?: boolean; windows: { label?: string; backgroundColor?: string }[] };
  };

  it('gives every window the map ground', () => {
    expect(config.app.windows.length).toBeGreaterThan(0);
    for (const window of config.app.windows) {
      expect(window.backgroundColor?.toLowerCase(), `window ${window.label ?? '(main)'}`).toBe(launchSurface());
    }
  });

  it('lets the WebView draw no white backing of its own', () => {
    expect(config.app.macOSPrivateApi).toBe(true);
    const dependencies = read('src-tauri/Cargo.toml').split(/^\[dependencies\]$/m)[1]?.split(/^\[/m)[0] ?? '';
    expect(dependencies.split('\n').find((line) => /^tauri\s*=/.test(line))).toMatch(/"macos-private-api"/);
  });

  it('names the same colour as the document before its stylesheet loads', () => {
    expect(/<meta name="theme-color" content="(#[0-9a-fA-F]{6})"/.exec(read('index.html'))?.[1]?.toLowerCase()).toBe(launchSurface());
  });

  it('paints the boot frame and the launch cover with the same token', () => {
    const paint = `bg-[color:var(${LAUNCH_TOKEN})]`;
    expect(read('scripts/vite/atlas-index-html.ts')).toContain(paint);
    expect(read('src/app/providers/ColdStartCover.tsx')).toContain(paint);
  });

  it('is the ground the map draws on, so the lift onto the map changes no tint', () => {
    expect(read('app/styles/base-map-tokens.css')).toMatch(new RegExp(`--map-canvas-bg-near:\\s*var\\(${LAUNCH_TOKEN}\\)\\s*;`));
  });
});
