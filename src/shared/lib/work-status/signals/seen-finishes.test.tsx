import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => {
  sessionStorage.clear();
  vi.resetModules();
});

const loadPage = async () => {
  vi.resetModules();
  return (await import('./running-board')).runningSeen;
};

it('still knows after a reload which ends were looked at, and none from what it cannot read', async () => {
  (await loadPage()).mark('agent:1@5');
  expect([...(await loadPage()).read()]).toEqual(['agent:1@5']);
  sessionStorage.setItem(sessionStorage.key(0)!, '{"agent"');
  expect([...(await loadPage()).read()]).toEqual([]);
});

it('keeps the latest 200 of them', async () => {
  const seen = await loadPage();
  for (let index = 0; index < 203; index += 1) seen.mark(`agent:${index}@5`);
  const after = [...(await loadPage()).read()];
  expect(after).toHaveLength(200);
  expect(after.at(-1)).toBe('agent:202@5');
});
