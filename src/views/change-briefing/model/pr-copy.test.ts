import { expect, it } from 'vitest';
import { prCopyDetails } from './pr-copy';

const FETCHED = '2026-10-25T01:00:00Z';

it('names a copy kept only until the app closes once the saved copies were cleared after it was read', () => {
  expect(prCopyDetails({ fetchedAt: FETCHED, copyKind: 'saved' }, 0, 'en').key).toBe('prSavedVersion');
  expect(prCopyDetails({ fetchedAt: FETCHED, copyKind: 'fresh' }, 0, 'en').key).toBe('prFreshVersion');
  expect(prCopyDetails({ fetchedAt: FETCHED, copyKind: 'fresh' }, Date.parse(FETCHED) + 1, 'en').key).toBe('prSessionVersion');
  expect(prCopyDetails({ fetchedAt: FETCHED, copyKind: 'session' }, 0, 'en').key).toBe('prSessionVersion');
});
