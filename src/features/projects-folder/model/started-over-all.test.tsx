import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';

import { useFollowScreens, useIsOverAllProjects } from './started-over-all';

afterEach(cleanup);

it('means no project on Work after all of them were shown, and one after any screen of a project', () => {
  const { result, rerender } = renderHook(({ at }) => {
    useFollowScreens(at);
    return useIsOverAllProjects();
  }, { initialProps: { at: '/ko/work-status' } });
  expect(result.current).toBe(false);
  const seen = ['/ko/all-projects/', '/ko/work-status', '/ko/git', '/ko/work-status'].map((at) => {
    rerender({ at });
    return result.current;
  });
  expect(seen).toEqual([true, true, false, false]);
});
