import { expect, it, vi } from 'vitest';

import { createStampedRead, type Stamp } from './stamped-read';

function world() {
  const at = { ms: 0 };
  const stamp: { is: Stamp } = { is: { kind: 'known', stamp: 'a' } };
  let count = 0;
  const read = vi.fn(async (before: { read: number } | null) => ({ read: (count += 1), after: before?.read ?? null }));
  const stamped = createStampedRead({ readStamp: async () => stamp.is, read, beatMs: 10_000, now: () => at.ms });
  return { at, stamp, read, stamped };
}

it('reads once while the stamp stands, and gives the very same answer', async () => {
  const { at, read, stamped } = world();
  const first = await stamped.look();
  at.ms = 9_999;
  expect(await stamped.look()).toBe(first);
  expect(read).toHaveBeenCalledTimes(1);
});

it('reads again when the stamp moves, when its beat comes and when it is asked', async () => {
  const { at, stamp, read, stamped } = world();
  await stamped.look();
  stamp.is = { kind: 'known', stamp: 'b' };
  await stamped.look();
  expect(read).toHaveBeenCalledTimes(2);
  at.ms = 10_000;
  await stamped.look();
  expect(read).toHaveBeenCalledTimes(3);
  stamped.readNext();
  await stamped.look();
  await stamped.look();
  expect(read).toHaveBeenCalledTimes(4);
});

it('takes no folder yet for a stamp like any other', async () => {
  const { stamp, read, stamped } = world();
  stamp.is = { kind: 'known', stamp: null };
  await stamped.look();
  await stamped.look();
  expect(read).toHaveBeenCalledTimes(1);
});

it('reads at every look while the stamp is not known, since it hides every change', async () => {
  const { stamp, read, stamped } = world();
  stamp.is = { kind: 'unknown' };
  await stamped.look();
  await stamped.look();
  expect(read).toHaveBeenCalledTimes(2);
});

it('reads again after a refusal though the stamp stands, and hands on the answer from before', async () => {
  const { at, read, stamped } = world();
  await stamped.look();
  at.ms = 10_000;
  read.mockRejectedValueOnce(new Error('refused'));
  await expect(stamped.look()).rejects.toThrow('refused');
  await expect(stamped.look()).resolves.toEqual({ read: 2, after: 1 });
});
