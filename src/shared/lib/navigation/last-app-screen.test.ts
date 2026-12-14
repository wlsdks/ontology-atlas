import { beforeEach, describe, expect, it, vi } from 'vitest';

async function fresh() {
  vi.resetModules();
  return import('./last-app-screen');
}

describe('lastAppScreen', () => {
  let screen: Awaited<ReturnType<typeof fresh>>;
  beforeEach(async () => { screen = await fresh(); });

  it('names the first screen of the app when none was drawn before', () => {
    expect(screen.lastAppScreen('/ko/guide/')).toBe('/');
  });

  it('keeps the last screen and its query without the language, so a language change keeps the place', () => {
    screen.rememberAppScreen('/ko/', '');
    screen.rememberAppScreen('/ko/library/', '?page=wiki%2Frefunds');
    expect(screen.lastAppScreen('/en/changelog/')).toBe('/library/?page=wiki%2Frefunds');
  });

  it('never sends a reader back to the page they are on', () => {
    screen.rememberAppScreen('/ko/nowhere/', '');
    expect(screen.lastAppScreen('/ko/nowhere/')).toBe('/');
  });
});
