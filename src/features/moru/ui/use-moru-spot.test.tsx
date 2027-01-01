import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { onTheTitleBar } from '../model/kept-place';
import { useMoruSpot } from './use-moru-spot';

const CORNER = onTheTitleBar('page');

/** A control of the page in the corner where he stands at his largest, and beside him at medium. */
function controlUnderHim() {
  const control = document.createElement('button');
  const left = window.innerWidth - 100;
  control.getBoundingClientRect = () => new DOMRect(left, 50, 60, 20);
  return control;
}

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

it('moves him off a control that the screen draws after its arrival', async () => {
  vi.useFakeTimers();
  const page = document.createElement('main');
  page.setAttribute('data-app-shell-pane', '');
  document.body.append(page);
  const { result } = renderHook(() => useMoruSpot(128, CORNER, '/git/', true));
  expect(result.current.spot?.size).toBe(128);

  await act(async () => {
    page.append(controlUnderHim());
    await vi.advanceTimersByTimeAsync(200);
  });

  expect(result.current.spot?.size).toBe(64);
});
