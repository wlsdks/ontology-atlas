import { isRedirect } from '@tanstack/react-router';
import { describe, expect, it, vi } from 'vitest';

import { parseSearch } from '@/shared/lib/navigation/atlas-search';

vi.mock('@/app-providers/project-screens/ProjectFallbackScreen', () => ({ ProjectFallbackScreen: () => null }));

const { Route } = await import('./fallback');

/** Runs the route's `beforeLoad` for `query` under `/ko/`; returns what it throws, or nothing. */
function arrive(query: string): unknown {
  const beforeLoad = Route.options.beforeLoad as (context: unknown) => void;
  try {
    beforeLoad({ params: { locale: 'ko' }, search: parseSearch(query) });
  } catch (thrown) {
    return thrown;
  }
  return undefined;
}

describe('the project fallback address', () => {
  it('sends an address that names no project back to the project list, replacing the entry', () => {
    const thrown = arrive('');
    expect(isRedirect(thrown)).toBe(true);
    expect((thrown as { options: unknown }).options).toMatchObject({
      to: '/$locale/projects/',
      params: { locale: 'ko' },
      replace: true,
    });
  });

  it('lets an address that names a project through to its screen', () => {
    expect(arrive('slug=project')).toBeUndefined();
    expect(arrive('slug=project&mode=edit')).toBeUndefined();
  });
});
