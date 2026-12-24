import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { RowList } from './row-list';

afterEach(cleanup);

it('tells which row the keys came to, and nothing when they came to no other', () => {
  const onWalk = vi.fn((row: HTMLElement) => expect(document.activeElement).toBe(row));
  render(<RowList label="rows" onWalk={onWalk}>{['a', 'b', 'c'].map((name) => <li key={name}><button type="button" data-row>{name}</button></li>)}</RowList>);
  screen.getByText('a').focus();
  for (const key of ['ArrowUp', 'ArrowDown', 'End', 'ArrowDown', 'x', 'Home']) fireEvent.keyDown(document.activeElement!, { key });
  expect(onWalk.mock.calls.map(([row]) => row.textContent)).toEqual(['b', 'c', 'a']);
});
