import { expect, it } from 'vitest';

import { limitLevel, limitPercent } from './agent-usage';

it('takes the tone of the percent a person reads, not of a hidden fraction below it', () => {
  const levelOf = (fraction: number) => limitLevel(limitPercent(fraction));
  expect([0.69, 0.7, 0.844, 0.846].map(levelOf)).toEqual(['calm', 'notice', 'notice', 'warning']);
});
