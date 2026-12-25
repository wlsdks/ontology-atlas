import { render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { expect, it } from 'vitest';

import { caretAfterText, useCaretAfterText } from './caret-after-text';

function HeldRef({ text }: { text: string }) {
  const field = useRef<HTMLTextAreaElement>(null);
  useCaretAfterText(field);
  return <textarea ref={field} value={text} onChange={() => {}} />;
}
const OwnRef = ({ text }: { text: string }) => <input ref={caretAfterText} autoFocus value={text} onChange={() => {}} />;

it.each([['a hook', HeldRef], ['a ref', OwnRef]])('stands at the end of the text a field opens with, and moves no caret after: %s', (_how, Field) => {
  const { rerender } = render(<Field text="half a sentence" />);
  const field = screen.getByRole<HTMLTextAreaElement>('textbox');
  expect([field.selectionStart, field.selectionEnd]).toEqual([15, 15]);
  field.setSelectionRange(4, 4);
  rerender(<Field text="half a sentence" />);
  field.blur();
  field.focus();
  expect(field.selectionStart).toBe(4);
});

it('leaves a name that opens selected as it is', () => {
  render(<input aria-label="name" defaultValue="Refund" ref={(field) => { field?.select(); caretAfterText(field); }} />);
  const field = screen.getByRole<HTMLInputElement>('textbox');
  expect([field.selectionStart, field.selectionEnd]).toEqual([0, 6]);
});

it('leaves a field that has no caret alone', () => {
  render(<input type="number" aria-label="count" ref={caretAfterText} defaultValue={3} />);
  expect(screen.getByRole('spinbutton')).toHaveValue(3);
});
