import { describe, expect, it } from 'vitest';

import { foldersApart, LEAST_ROOM } from './folders-apart';

/** What a row that holds `room` characters shows: of a short name the beginning, of a whole path the end. */
function drawn(path: string, names: ReadonlyMap<string, string>, room: number): string {
  const short = names.get(path);
  const text = short ?? path;
  if (text.length <= room) return text;
  return short === undefined ? `…${text.slice(1 - room)}` : `${text.slice(0, room - 1)}…`;
}

function alikeIn(paths: string[]): string[] {
  const names = foldersApart(paths);
  return [LEAST_ROOM, 19, 24, 29, 50].flatMap((room) => {
    const seen = new Map<string, string>();
    return paths.flatMap((path) => {
      const text = drawn(path, names, room);
      const other = seen.get(text);
      seen.set(text, path);
      return other === undefined || other === path ? [] : [`${other} and ${path} are both ${text} in ${room}`];
    });
  });
}

function numbersFrom(seed: number) {
  let state = seed;
  return (below: number) => {
    // Exact in 32 bits: a plain product loses digits, and the numbers soon repeat.
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return Math.floor((state / 2 ** 32) * below);
  };
}

const deep = (folder: string) => `src/integrations/payment-providers/${folder}/reconciliation-of-late-refunds/server/`;

describe('folders in a row that cuts them', () => {
  it('are named by the folder that differs, before the last one', () => {
    const names = foldersApart([deep('card'), deep('bank'), deep('wallet'), 'src/integrations/payment-providers/settlement-documents/']);
    expect([...names.values()]).toEqual(['…/card/…/server/', '…/bank/…/server/', '…/wallet/…/server/']);
  });

  it('keep their whole name where the end alone tells them apart, or it fits', () => {
    expect(foldersApart(['src/views/first-run/', 'src-tauri/src/app_shell/tray/', 'a/server/', 'b/server/']).size).toBe(0);
  });

  it('are known by as many folders as it takes, and by where they begin', () => {
    const paths = ['one/red/long-common-end/server/', 'two/red/long-common-end/server/', 'one/tan/long-common-end/server/', 'red/long-common-end/server/'];
    expect(alikeIn(paths)).toEqual([]);
    expect(foldersApart(paths).get(paths[0]!)).toBe('one/red/…/server/');
    expect(foldersApart(paths).get(paths[3]!)).toBe('red/…/server/');
  });

  it('show of a long name the part that differs', () => {
    const paths = ['ledger-of-every-card', 'ledger-of-every-bank', 'ledger-of-some-cards'].map(deep);
    expect(alikeIn(paths)).toEqual([]);
    expect(foldersApart(paths).get(paths[0]!)).toBe('…/…f-every-card/…/server/');
    const inside = ['ledger-of-card-1-and-all-its-payments', 'ledger-of-card-2-and-all-its-payments'].map(deep);
    expect([...foldersApart(inside).values()]).toEqual(['…/…r-of-card-1…/…/server/', '…/…r-of-card-2…/…/server/']);
  });

  it('never read the same, in 1,000 sets of long paths with one other folder in the middle', () => {
    const tried = new Set<string>();
    const below = numbersFrom(20_261_231);
    const word = () => Array.from({ length: 2 + below(22) }, () => 'abcdefghijklmnopqrstuvwxyz-_'[below(28)]).join('');
    for (let round = 0; round < 1_000; round += 1) {
      const folders = Array.from({ length: 4 + below(6) }, word);
      const middle = 1 + below(folders.length - 2);
      // In half of the sets that folder has a long name too, of which one character differs.
      const long = `${word()}${word()}${word()}`;
      const at = below(long.length);
      const other = () => (round % 2 === 0 ? word() : `${long.slice(0, at)}${below(10)}${long.slice(at + 1)}`);
      const paths = [...new Set(Array.from({ length: 2 + below(9) }, () => `${folders.with(middle, other()).join('/')}/`))];
      tried.add(paths.join());
      expect(alikeIn(paths)).toEqual([]);
    }
    expect(tried.size).toBe(1_000);
  });

  it('never read the same, in 1,000 sets of paths that share folders at any depth', () => {
    const below = numbersFrom(7);
    for (let round = 0; round < 1_000; round += 1) {
      const paths = [...new Set(Array.from({ length: 2 + below(10) }, () => `${Array.from({ length: 2 + below(6) }, () => ['src', 'server', 'settlement-documents', 'routes', 'payment-providers'][below(5)]).join('/')}/`))];
      expect(alikeIn(paths)).toEqual([]);
    }
  });
});
