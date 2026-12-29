import { afterEach, expect, it } from 'vitest';

import { isKeyboardFree } from './use-server-stops';

afterEach(() => document.body.replaceChildren());

it('takes the keyboard from what stands around the list, where WebKit leaves it after a press, and from no other control', () => {
  document.body.innerHTML = '<main tabindex="-1"><section><button>Stop</button></section></main><input>';
  const [around, list, button, elsewhere] = ['main', 'section', 'button', 'input'].map((name) => document.querySelector<HTMLElement>(name)!);
  const freeWith = (one: HTMLElement) => {
    one.focus();
    return isKeyboardFree(list!);
  };
  expect(isKeyboardFree(list!)).toBe(true);
  expect([around!, button!, elsewhere!].map(freeWith)).toEqual([true, false, false]);
});
