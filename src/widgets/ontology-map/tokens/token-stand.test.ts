import { afterEach, describe, expect, it } from 'vitest';
import { standTokensIn, tokenStand, tokenTurn } from './token-stand';

describe('whose values the map reads', () => {
  let release: (() => void)[] = [];
  const stand = (element: Element) => release.push(standTokensIn(element));
  afterEach(() => { release.forEach((each) => each()); release = []; });

  it('is the root element until a map stands in one of its own, and again once it leaves', () => {
    const aside = document.createElement('div');
    const before = tokenTurn();
    stand(aside);
    expect(tokenStand()).toBe(aside);
    expect(tokenTurn(), 'a value cached before is read again').not.toBe(before);
    const during = tokenTurn();
    release.pop()!();
    expect(tokenStand()).toBe(document.documentElement);
    expect(tokenTurn()).not.toBe(during);
  });

  it('is not taken from the next map by one that leaves late', () => {
    const [first, second] = [document.createElement('div'), document.createElement('div')];
    stand(first);
    stand(second);
    release.shift()!();
    expect(tokenStand()).toBe(second);
  });
});
