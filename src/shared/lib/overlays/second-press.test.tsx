import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { stopsSecondPress, takesNoFallenPress } from './second-press';

/** What is remembered of a press outlives a test, so each test has a stretch of time of its own. */
let begins = 0;
beforeEach(() => {
  begins += 10_000;
});

/** One press as the browser sends it, `detail` counted by the system. */
function press(target: Element, { at, x = 10, detail = 1 }: { at: number; x?: number; detail?: number }) {
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'] as const) {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: 10, detail });
    Object.defineProperty(event, 'timeStamp', { value: begins + at });
    fireEvent(target, event);
  }
}

function Leaves({ onBehind, leaves = true }: { onBehind: () => void; leaves?: boolean }) {
  const [isShown, setShown] = useState(true);
  return (
    <>
      {isShown ? <div ref={stopsSecondPress}><button type="button" onClick={() => leaves && setShown(false)}>make</button></div> : null}
      <button type="button" onPointerDown={onBehind} onClick={onBehind}>behind</button>
      <button type="button" onClick={() => setShown(false)}>elsewhere</button>
    </>
  );
}

describe('the second of two quick presses on a surface that goes at the first', () => {
  const shown = () => {
    const onBehind = vi.fn();
    render(<Leaves onBehind={onBehind} />);
    return { onBehind, behind: screen.getByText('behind') };
  };

  it('does nothing to what lies behind', () => {
    const { onBehind, behind } = shown();
    press(screen.getByText('make'), { at: 1_000 });
    expect(screen.queryByText('make')).toBeNull();
    press(behind, { at: 1_180, detail: 2 });
    press(behind, { at: 1_400, detail: 1 });
    expect(onBehind).not.toHaveBeenCalled();
  });

  it('counts where it comes later, or at another place', () => {
    const { onBehind, behind } = shown();
    press(screen.getByText('make'), { at: 1_000 });
    press(behind, { at: 1_100, x: 90 });
    expect(onBehind).toHaveBeenCalledTimes(2);
    press(behind, { at: 1_600 });
    expect(onBehind).toHaveBeenCalledTimes(4);
  });

  it('counts where the surface went at a press made elsewhere', () => {
    const { onBehind, behind } = shown();
    press(screen.getByText('elsewhere'), { at: 1_000 });
    press(behind, { at: 1_100 });
    expect(onBehind).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['a key', () => fireEvent.keyDown(document.body, { key: 'Enter' })],
    ['a way back', () => fireEvent.popState(window)],
  ])('counts after %s in between', (_, comesBetween) => {
    const { onBehind, behind } = shown();
    press(screen.getByText('make'), { at: 1_000 });
    comesBetween();
    press(behind, { at: 1_200 });
    expect(onBehind).toHaveBeenCalledTimes(2);
  });

  it('lets the keyboard press at once', () => {
    const { onBehind, behind } = shown();
    press(screen.getByText('make'), { at: 1_000 });
    fireEvent.click(behind, { detail: 0, clientX: 10, clientY: 10 });
    expect(onBehind).toHaveBeenCalledTimes(1);
  });
});

it('does nothing to the map under a panel that shrank at the first press, and a new press there counts', () => {
  const onMap = vi.fn();
  render(
    <>
      <div data-testid="map" onPointerDown={onMap} onClick={onMap} />
      <button type="button">cut</button>
    </>,
  );
  const map = screen.getByTestId('map');
  const leave = takesNoFallenPress(map);
  press(screen.getByText('cut'), { at: 1_000 });
  press(map, { at: 1_250, detail: 2 });
  expect(onMap).not.toHaveBeenCalled();
  press(map, { at: 2_000 });
  press(map, { at: 2_200, detail: 2 });
  expect(onMap).toHaveBeenCalledTimes(4);
  leave();
});
