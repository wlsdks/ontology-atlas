// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { currentOpening, nextOpening, OPENINGS, openingScript, SERVED_OPENING, watchOpening } from './openings';

const root = document.documentElement;
/** Runs the script as the page does: from its text, with nothing of this module in reach. */
const visit = () => {
  delete root.dataset.opening;
  new Function(openingScript())();
  return root.dataset.opening;
};

/** A window as wide as a desk's or as narrow as a phone's, which `turn` changes. */
let narrow = false;
const heard = new Set<() => void>();
const turn = (next: boolean) => {
  narrow = next;
  for (const changed of heard) changed();
};

beforeEach(() => {
  localStorage.clear();
  narrow = false;
  vi.stubGlobal('matchMedia', () => ({
    get matches() {
      return narrow;
    },
    addEventListener: (_: string, changed: () => void) => heard.add(changed),
    removeEventListener: (_: string, changed: () => void) => heard.delete(changed),
  }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete root.dataset.opening;
  history.replaceState(null, '', '/');
});

describe('the opening of /download', () => {
  it('shows every scene in time, and never the same one twice in a row', () => {
    const seen = Array.from({ length: 200 }, visit);
    expect(new Set(seen)).toEqual(new Set(OPENINGS));
    expect(seen.filter((name, visitNumber) => name === seen[visitNumber - 1])).toEqual([]);
  });

  it('shows the scene the address asks for, and ignores a name it does not know', () => {
    history.replaceState(null, '', '/?scene=compass');
    expect(visit()).toBe('compass');
    history.replaceState(null, '', '/?scene=__proto__');
    expect(OPENINGS).toContain(visit());
  });

  it('opens on the upright scene on a phone, whatever was asked for, and when a window becomes as narrow', () => {
    narrow = true;
    history.replaceState(null, '', '/?scene=compass');
    expect(visit()).toBe('receipt');
    narrow = false;
    expect(visit()).toBe('compass');
    const changed = vi.fn();
    const stop = watchOpening(changed);
    turn(true);
    expect(currentOpening()).toBe('receipt');
    expect(changed).toHaveBeenCalledOnce();
    turn(false);
    expect(currentOpening()).toBe('receipt');
    stop();
    expect(heard.size).toBe(0);
  });

  it('keeps the scene when the same page is asked for in another language', () => {
    vi.spyOn(document, 'referrer', 'get').mockReturnValue(`${location.origin}/en/download/?scene=word`);
    history.replaceState(null, '', '/ko/download/');
    localStorage.setItem('atlas.site.opening', 'word');
    expect(Array.from({ length: 20 }, visit)).toEqual(Array(20).fill('word'));
    history.replaceState(null, '', '/ko/download/?scene=map');
    expect(visit()).toBe('word');
    history.replaceState(null, '', '/en/download/');
    expect(visit()).not.toBe('word');
  });

  it('still shows a scene where the browser keeps nothing', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(OPENINGS).toContain(visit());
    expect(nextOpening('map')).toBe('receipt');
  });

  it('keeps the served choice, and chooses when the script did not run', () => {
    root.dataset.opening = 'word';
    expect(currentOpening()).toBe('word');
    delete root.dataset.opening;
    expect(OPENINGS).toContain(currentOpening());
  });

  it('walks through all of them by hand and comes back to the first', () => {
    const walked = OPENINGS.map(() => 0).reduce<string[]>((names) => [...names, nextOpening((names.at(-1) ?? SERVED_OPENING) as (typeof OPENINGS)[number])], []);
    expect(walked).toEqual([...OPENINGS.slice(1), SERVED_OPENING]);
  });
});
