import { expect, it } from 'vitest';

import { commandSteps } from './command-steps';

it.each([
  ['git add -A && git commit -m "a && b; c" | tee log', ['git add -A ', '&& git commit -m "a && b; c" ', '| tee log']],
  ["echo 'a; b' ; ls || true", ["echo 'a; b' ", '; ls ', '|| true']],
  ['echo a\\;b & sleep 1; ls >| out', ['echo a\\;b & sleep 1', '; ls >| out']],
  ['ls', ['ls']],
])('cuts %s between its steps', (command, steps) => {
  expect(commandSteps(command)).toEqual(steps);
});

it.each(['a && b\nc', 'echo `a; b`', 'cat << E; ls', 'echo $(a; b)', 'echo "a; b', "echo 'a", ''])('leaves %s as it is written', (command) => {
  expect(commandSteps(command)).toEqual([command].filter(Boolean));
});

it('drops no letter, whatever is asked', () => {
  const letters = ['a', ' ', ';', '|', '&', '"', "'", '\\', '>', '\n', '$(', '`', '한'];
  let seed = 7;
  const next = (below: number) => (seed = (seed * 48_271) % 2_147_483_647) % below;
  for (let run = 0; run < 5_000; run += 1) {
    const command = Array.from({ length: 1 + next(14) }, () => letters[next(letters.length)]).join('');
    expect(commandSteps(command).join('')).toBe(command);
  }
});
