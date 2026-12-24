import { render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { expect, it } from 'vitest';

import { useCaretAfterKeptText } from './use-caret-after-kept-text';

function Field({ text }: { text: string }) {
  const inputRef = useRef<HTMLTextAreaElement>(null);
  useCaretAfterKeptText(inputRef);
  return <textarea ref={inputRef} value={text} onChange={() => {}} />;
}

it('stands at the end of text a field comes back with, and moves no caret after', () => {
  const { rerender } = render(<Field text="half a sentence" />);
  const field = screen.getByRole<HTMLTextAreaElement>('textbox');
  expect([field.selectionStart, field.selectionEnd]).toEqual([15, 15]);
  field.setSelectionRange(4, 4);
  rerender(<Field text="half a sentence" />);
  expect(field.selectionStart).toBe(4);
});
