import { act, renderHook } from '@testing-library/react';
import type { PointerEvent } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { FieldGeometry } from './field-geometry';
import type { Mark } from './field-marks';
import { useFieldPointer } from './use-field-pointer';

const field = { x: Float32Array.of(20), y: Float32Array.of(20), pitch: Float32Array.of(10) } as FieldGeometry;
const marks = [{ dot: 0, parts: [], twice: false }] as readonly Mark[];

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it('closes the card of a dot the pointer left as it opened, before the page drew it', () => {
  const area = document.createElement('div');
  area.getBoundingClientRect = () => new DOMRect(0, 0, 100, 100);
  Object.defineProperty(area, 'offsetWidth', { value: 100 });
  const { result } = renderHook(() => useFieldPointer({ current: area }, field, marks));
  const { handlers } = result.current;
  act(() => {
    handlers.onPointerMove({ clientX: 20, clientY: 20, target: area } as unknown as PointerEvent);
    vi.runAllTimers();
    handlers.onPointerLeave();
  });
  expect(result.current.pointed).toEqual({ dot: 0, isLit: true });
  act(() => void vi.runAllTimers());
  expect(result.current.pointed).toBeNull();
});
