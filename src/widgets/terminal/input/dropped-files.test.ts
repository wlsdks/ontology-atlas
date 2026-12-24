import { beforeEach, describe, expect, it, vi } from 'vitest';

const heard = vi.hoisted(() => new Map<string, (event: { payload: object }) => void>());
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true }));
vi.mock('@tauri-apps/api/event', async (original) => ({
  ...(await original<object>()),
  listen: async (name: string, listener: (event: { payload: object }) => void) => {
    heard.set(name, listener);
    return () => {};
  },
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

const say = (name: string, payload: object) => heard.get(`tauri://drag-${name}`)!({ payload });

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
    say('over', { position: { x: 900, y: 600 } });
    expect(over).toHaveBeenLastCalledWith(true);
    say('drop', { paths: ['/tmp/a b'], position: { x: 900, y: 600 } });
    expect(over).toHaveBeenLastCalledWith(false);
    expect(drop).toHaveBeenCalledWith(`'/tmp/a b' `);
  });

  it('leaves files dropped beside the terminal alone', () => {
    say('drop', { paths: ['/tmp/a'], position: { x: 200, y: 600 } });
    expect(drop).not.toHaveBeenCalled();
  });
});
