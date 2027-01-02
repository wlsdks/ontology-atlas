import { act, render } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';

import { forClosedWindow } from '../../../shared/lib/desktop-shell/closed-window';
import { keepsAwake } from '../model/keeps-awake';
import { KeepsAwake } from './KeepsAwake';

afterEach(() => window.localStorage.clear());

it('has Rust keep the Mac awake only once the person asked for it', () => {
  const told = () => forClosedWindow().keepsAwake;
  const { unmount } = render(<KeepsAwake />);
  expect(told()).toBe(false);
  act(() => keepsAwake.write(true));
  expect(told()).toBe(true);
  act(() => keepsAwake.write(false));
  expect(told()).toBe(false);
  act(() => keepsAwake.write(true));
  unmount();
  expect(told()).toBe(false);
});
