import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { expect, it } from 'vitest';

import { NumberStepper } from './number-stepper';

function Size({ from }: { from: number }) {
  const [value, setValue] = useState(from);
  return <NumberStepper value={value} min={9} max={28} onChange={setValue} ariaLabel="Text size" decreaseLabel="Smaller" increaseLabel="Larger" />;
}

it('is one spin button that Up and Down move within its limits', () => {
  render(<Size from={27} />);
  const number = screen.getByRole('spinbutton', { name: 'Text size' });
  fireEvent.keyDown(number, { key: 'ArrowUp' });
  fireEvent.keyDown(number, { key: 'ArrowUp' });
  expect(number).toHaveAttribute('aria-valuenow', '28');
  fireEvent.keyDown(number, { key: 'Home' });
  fireEvent.keyDown(number, { key: 'ArrowDown' });
  expect(number).toHaveAttribute('aria-valuenow', '9');
});

it('keeps the keyboard on the number when a press reaches the limit', () => {
  render(<Size from={27} />);
  const larger = screen.getByRole('button', { name: 'Larger' });
  fireEvent.click(larger);
  expect(larger).toBeDisabled();
  expect(screen.getByRole('spinbutton')).toHaveFocus();
});
