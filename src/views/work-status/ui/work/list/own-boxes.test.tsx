import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import type { ProjectBoxes, ProjectList } from '@/shared/lib/features/list-seat';

import { OwnBoxes } from './own-boxes';

it('keeps the projects of a box in the list when the feature cannot draw it', () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const own = { draw: () => { throw new Error('planted'); } } as unknown as ProjectBoxes;
  const list = { project: (path: string) => <p key={path}>{path}</p> } as unknown as ProjectList;
  render(<OwnBoxes own={own} shown={[{ key: 'box', projects: [{ path: '/code/shop', name: 'shop' }, { path: '/code/blog', name: 'blog' }] }]} list={list} />);
  expect(screen.getByText('/code/shop')).toBeVisible();
  expect(screen.getByText('/code/blog')).toBeVisible();
});
