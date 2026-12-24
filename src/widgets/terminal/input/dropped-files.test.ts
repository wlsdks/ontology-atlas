import { beforeEach, describe, expect, it, vi } from 'vitest';

type Drag = { payload: { type: string; paths?: string[]; position?: { x: number; y: number } } };
const drag = vi.hoisted(() => ({ say: (_event: unknown) => {} }));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true }));
vi.mock('@tauri-apps/api/webview', () => ({
  getCurrentWebview: () => ({
    onDragDropEvent: async (listener: (event: unknown) => void) => {
      drag.say = listener;
      return () => {};
    },
  }),
}));

import { droppedPathsText, watchDroppedFiles } from './dropped-files';

describe('droppedPathsText', () => {
  it('leaves a plain or Korean path as it is and quotes one the shell would read otherwise', () => {
    expect(droppedPathsText(['/tmp/a.png', '/Users/me/문서/메모.md'])).toBe('/tmp/a.png /Users/me/문서/메모.md ');
    expect(droppedPathsText(['/tmp/my file.png'])).toBe(`'/tmp/my file.png' `);
    expect(droppedPathsText([`/tmp/$(rm x)'s.png`])).toBe(`'/tmp/$(rm x)'\\''s.png' `);
    expect(droppedPathsText(['/tmp/a\nls'])).toBe(`'/tmp/a\nls' `);
  });
});

describe('watchDroppedFiles', () => {
  const host = { getBoundingClientRect: () => ({ left: 400, right: 1000, top: 50, bottom: 700 }) } as HTMLElement;
  const over = vi.fn();
  const drop = vi.fn();

  beforeEach(() => {
    over.mockClear();
    drop.mockClear();
    watchDroppedFiles(host, { over, drop });
  });

  it('takes files dropped on the terminal, by the points macOS reports', () => {
    drag.say({ payload: { type: 'over', position: { x: 900, y: 600 } } } satisfies Drag);
    expect(over).toHaveBeenLastCalledWith(true);
    drag.say({ payload: { type: 'drop', paths: ['/tmp/a b'], position: { x: 900, y: 600 } } } satisfies Drag);
    expect(over).toHaveBeenLastCalledWith(false);
    expect(drop).toHaveBeenCalledWith(`'/tmp/a b' `);
  });

  it('leaves files dropped beside the terminal alone', () => {
    drag.say({ payload: { type: 'drop', paths: ['/tmp/a'], position: { x: 200, y: 600 } } } satisfies Drag);
    expect(drop).not.toHaveBeenCalled();
  });
});
