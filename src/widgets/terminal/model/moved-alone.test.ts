import { Terminal } from '@xterm/xterm';
import { expect, it, vi } from 'vitest';

import { onMovedAlone } from './moved-alone';

const screenOf = () => {
  const library = new Terminal({ cols: 20, rows: 6, allowProposedApi: true });
  const clock = { nowMs: 10_000 };
  const heard = vi.fn();
  const write = (text: string) => new Promise<void>((resolve) => library.write(text, resolve));
  return { library, clock, heard, write, stop: onMovedAlone(library, () => 3, heard, () => clock.nowMs) };
};

it('hears a program that goes on by itself once its rows reach the watched ones', async () => {
  const { write, heard, stop } = screenOf();
  await write('one\r\ntwo\r\nthree\r\n');
  heard.mockClear();
  await write('\x1b[6;1Hthe foot');
  expect(heard, 'the last rows are not watched').not.toHaveBeenCalled();
  await write('\r\n\r\nWhich one?\r\n');
  expect(heard).toHaveBeenCalled();
  heard.mockClear();
  stop();
  await write('\r\nmore\r\n');
  expect(heard).not.toHaveBeenCalled();
});

it('takes what follows a key or a new size for its answer', async () => {
  const { library, clock, write, heard } = screenOf();
  await write('one\r\n');
  heard.mockClear();
  library.input('a');
  clock.nowMs += 400;
  await write('\x1b[1;1Ha longer box');
  library.resize(30, 6);
  await write('\x1b[1;1Hdrawn anew');
  expect(heard).not.toHaveBeenCalled();
  clock.nowMs += 5000;
  await write('\x1b[1;1Hawake');
  expect(heard).toHaveBeenCalledTimes(1);
});
