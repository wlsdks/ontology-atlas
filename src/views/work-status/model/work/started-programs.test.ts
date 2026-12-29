import { expect, it } from 'vitest';

import { createStartedPrograms, type Startable } from './started-programs';

const dev: Startable = { line: 'pnpm dev', name: 'pnpm dev', agent: null };

it('names a terminal by what was started in it until that is over, and not while the line is still on its way', async () => {
  const system = { runs: false as boolean | null, now: 0 };
  const programs = createStartedPrograms(() => Promise.resolve(system.runs), () => system.now);
  const isNamed = () => programs.read().has('t1');
  programs.start('t1', dev);
  await programs.look();
  expect(isNamed(), 'the line is on its way').toBe(true);
  system.runs = true;
  await programs.look();
  system.runs = null;
  await programs.look();
  expect(isNamed(), 'the system does not say').toBe(true);
  system.runs = false;
  await programs.look();
  expect(isNamed()).toBe(false);

  programs.start('t1', dev);
  system.now = 16_000;
  await programs.look();
  expect(isNamed(), 'it began and ended between two looks').toBe(false);
});
