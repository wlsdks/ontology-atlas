import { describe, expect, it } from 'vitest';

import { lastAppScreen, rememberAppScreen } from './last-app-screen';

describe('lastAppScreen', () => {
  it('keeps the last screen and its query without the language, so a language change keeps the place', () => {
    rememberAppScreen('/ko/', '');
    rememberAppScreen('/ko/library/', '?page=wiki%2Frefunds');
    expect(lastAppScreen('/en/changelog/')).toBe('/library/?page=wiki%2Frefunds');
  });

  it('never sends a reader back to the page they are on', () => {
    rememberAppScreen('/ko/nowhere/', '');
    expect(lastAppScreen('/ko/nowhere/')).toBe('/');
  });
});
