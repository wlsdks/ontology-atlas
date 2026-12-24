import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';
import en from '../../../../../messages/en.json';
import { PatchBody } from './PatchBody';

const added = (from: number, count: number) => Array.from({ length: count }, (_, at) => `+line ${from + at}`).join('\n');
const PATCH = `@@ -1,0 +1,9 @@\n${added(1, 9)}\n@@ -20,0 +29,9 @@ function settle() {\n${added(10, 9)}\n`;

function Shown() {
  const [showsAll, setShowsAll] = useState(false);
  return <IntlProvider locale="en" messages={en} timeZone="UTC"><PatchBody patch={PATCH} previewed={6} showsAll={showsAll} onShowsAll={setShowsAll} testId="lines" /></IntlProvider>;
}

describe('the changed lines of a file', () => {
  it('unfold whole, name what the lines after a gap stand under, and fold back in sight', () => {
    const intoView = vi.fn();
    Element.prototype.scrollIntoView = intoView;
    render(<Shown />);
    const lines = screen.getByTestId('lines');
    expect(lines).not.toHaveTextContent('function settle()');
    fireEvent.click(screen.getByRole('button', { name: 'Show 12 more lines' }));
    expect(lines).toHaveTextContent('function settle()');
    expect(lines).toHaveTextContent('line 18');
    fireEvent.click(screen.getByRole('button', { name: 'Show fewer lines' }));
    expect(lines).not.toHaveTextContent('line 18');
    expect(intoView).toHaveBeenCalledWith({ block: 'nearest' });
  });
});
