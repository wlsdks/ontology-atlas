import { expect, it } from 'vitest';

import type { TicketFile } from '@/shared/contract/tickets';

import { fileName, folderOf, largestFirst, lastChanged, sizeOf } from './place-size';

const file = (path: string, lines: TicketFile['lines'], changedAt: string | null = null) => ({ path, lines, changedAt }) as TicketFile;
const place = (key: string, files: TicketFile[]) => ({ key, name: key, files });

it('counts every file and only the lines that Git counted', () => {
  expect(sizeOf([file('a', { added: 2, removed: 1 }), file('b', null)])).toEqual({ files: 2, added: 2, removed: 1 });
});

it('names the file that changed last, and none where no file tells when', () => {
  const [early, late, never] = [file('early', null, '2026-12-29T01:00:00.000Z'), file('late', null, '2026-12-29T02:00:00.000Z'), file('never', null)];
  expect(lastChanged([early, never, late])).toBe(late);
  expect(lastChanged([never])).toBeNull();
});

it('puts the place with the most changed lines first and leaves equal ones as they are', () => {
  const places = [place('none', [file('n', null)]), place('few', [file('f', { added: 1, removed: 0 })]), place('many', [file('m', { added: 1, removed: 9 })]), place('few too', [file('t', { added: 0, removed: 1 })])];
  expect(largestFirst(places).map(({ key }) => key)).toEqual(['many', 'few', 'few too', 'none']);
});

it('splits a path into its name and its folder', () => {
  expect([fileName('src/a/b.ts'), folderOf('src/a/b.ts')]).toEqual(['b.ts', 'src/a']);
  expect([fileName('b.ts'), folderOf('b.ts')]).toEqual(['b.ts', '']);
});
