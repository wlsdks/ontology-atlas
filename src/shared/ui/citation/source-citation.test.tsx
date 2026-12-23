import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '../../../../messages/en.json';
import type { SourceCitationResolution } from '@/shared/lib/library/source-citation';
import { SourceCitation } from './source-citation';

const known: SourceCitationResolution = { status: 'known', path: 'sources/refund-policy.md', rawPath: 'sources/refund-policy.md', anchor: 'l7' };

function show(citation: SourceCitationResolution, onPress?: (button: HTMLButtonElement) => void, isLabelled = false) {
  return render(
    <IntlProvider locale="en" messages={en}>
      <p>Refunds take three days.<SourceCitation citation={citation} isNext={false} isLabelled={isLabelled} onPress={onPress}>line 7</SourceCitation> Nobody waits.</p>
    </IntlProvider>,
  );
}

function copyAll(container: HTMLElement) {
  const selection = window.getSelection()!;
  selection.removeAllRanges();
  const range = document.createRange();
  range.selectNodeContents(container);
  selection.addRange(range);
  const copied = new Map<string, string>();
  fireEvent.copy(container, { clipboardData: { setData: (type: string, value: string) => copied.set(type, value) } });
  return copied;
}

afterEach(() => {
  window.getSelection()?.removeAllRanges();
  cleanup();
});

describe('a citation on the screen', () => {
  it('says its place, and names its whole address to a pointer, a screen reader and paper', () => {
    const onPress = vi.fn();
    show(known, onPress);
    const button = screen.getByRole('button', { name: 'Open original source sources/refund-policy.md · line 7' });
    expect(button).toHaveTextContent(/^line 7$/);
    expect(button).toHaveAttribute('title', 'sources/refund-policy.md · line 7');
    expect(button).toHaveAttribute('data-citation-address', 'sources/refund-policy.md#l7');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(button);
    expect(onPress).toHaveBeenCalledWith(button);
  });

  it('marks a file that is not in the folder at once', () => {
    show({ status: 'missing', path: null, rawPath: 'sources/gone.md', anchor: 'l7' }, vi.fn());
    expect(screen.getByRole('button')).toHaveAttribute('data-citation-state', 'missing');
    expect(screen.getByRole('button')).toHaveAttribute('title', 'Original source not in this folder: sources/gone.md');
  });

  it("keeps the author's own words in a copy and on paper", () => {
    const { container } = show(known, vi.fn(), true);
    expect(screen.getByText('line 7')).not.toHaveClass('print:hidden');
    expect(copyAll(container).get('text/plain')).toBe('Refunds take three days. line 7 [sources/refund-policy.md#l7] Nobody waits.');
  });

  it('is copied as its full address, and leaves other copying alone once it is gone', () => {
    const { container, unmount } = show(known, vi.fn());
    const copied = copyAll(container);
    expect(copied.get('text/plain')).toBe('Refunds take three days. [sources/refund-policy.md#l7] Nobody waits.');
    expect(copied.get('text/html')).not.toContain('<button');
    unmount();
    const plain = render(<p>Only words.</p>);
    expect(copyAll(plain.container).size).toBe(0);
  });
});
