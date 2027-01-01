import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { Tooltip } from '../hints/tooltip';
import { ONE_WALK, RowList } from './row-list';

afterEach(cleanup);

it('tells which row the keys came to, and nothing when they came to no other', () => {
  const onWalk = vi.fn((row: HTMLElement) => expect(document.activeElement).toBe(row));
  render(<RowList label="rows" onWalk={onWalk}>{['a', 'b', 'c'].map((name) => <li key={name}><button type="button" data-row>{name}</button></li>)}</RowList>);
  screen.getByText('a').focus();
  for (const key of ['ArrowUp', 'ArrowDown', 'End', 'ArrowDown', 'x', 'Home']) fireEvent.keyDown(document.activeElement!, { key });
  expect(onWalk.mock.calls.map(([row]) => row.textContent)).toEqual(['b', 'c', 'a']);
});

const rows = (names: string[]) => names.map((name) => <li key={name}><button type="button" data-row>{name}</button></li>);

it('walks from the end of one list into the next where they are read as one', () => {
  render(<div {...ONE_WALK}><RowList label="first">{rows(['a', 'b'])}</RowList><RowList label="second">{rows(['c'])}</RowList></div>);
  screen.getByText('b').focus();
  fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
  expect(screen.getByText('c')).toHaveFocus();
  fireEvent.keyDown(document.activeElement!, { key: 'Home' });
  expect(screen.getByText('a')).toHaveFocus();
});

it('goes on from a row that was pressed, which WebKit leaves without the focus, and opens no hint for it', () => {
  render(<RowList label="rows"><li><Tooltip content="whole title"><button type="button" data-row>a</button></Tooltip></li>{rows(['b'])}</RowList>);
  // A click alone moves no focus in jsdom, as a press on a button moves none in WebKit.
  fireEvent.click(screen.getByText('a'));
  expect(screen.getByText('a')).toHaveFocus();
  expect(screen.queryByRole('tooltip')).toBeNull();
  fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
  expect(screen.getByText('b')).toHaveFocus();
});
