import { afterEach, expect, it } from 'vitest';

import { earlyPressScript, KEEPS_PRESS, takeEarlyPress } from './early-press';

afterEach(() => document.body.replaceChildren());

it('keeps a press that comes before the code, once, for its own button and for five seconds', () => {
  new Function(earlyPressScript())();
  const [button, other] = [document.createElement('button'), document.createElement('button')];
  for (const name of Object.keys(KEEPS_PRESS)) button.setAttribute(name, '');
  button.append(document.createElement('span'));
  document.body.append(button, other);

  other.click();
  expect(takeEarlyPress(other)).toBe(false);
  button.querySelector('span')!.click();
  expect(takeEarlyPress(other)).toBe(false);
  expect(takeEarlyPress(button)).toBe(true);
  expect(takeEarlyPress(button)).toBe(false);
  button.click();
  expect(takeEarlyPress(button, performance.now() + 6_000)).toBe(false);
});
