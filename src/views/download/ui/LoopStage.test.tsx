import { fireEvent, render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { IntlProvider } from 'use-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import enMessages from '../../../../messages/en.json';
import { LoopStage } from './LoopStage';

const ROWS = ['commit', 'marks', 'file', 'write'] as const;
const { rows } = enMessages.download.loop;

const page = () => (
  <IntlProvider locale="en" messages={enMessages}>
    <LoopStage />
  </IntlProvider>
);

const captureOf = (id: (typeof ROWS)[number]) => screen.getByTestId(`gateway-loop-capture-${id}`);

describe('LoopStage', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('opens on the commit row and its capture, the other captures mounted but hidden', () => {
    render(page());

    expect(screen.getByTestId('gateway-loop-row-commit')).toHaveAttribute('aria-checked', 'true');
    expect(captureOf('commit')).toHaveAttribute('data-state', 'active');
    expect(captureOf('commit').querySelector('img')).toHaveAttribute('src', '/gateway/git.en.webp');
    for (const id of ROWS.slice(1)) expect(captureOf(id)).toHaveAttribute('data-state', 'hidden');
  });

  it('swaps the capture in place when a row is pressed, and the arrow keys move between rows', () => {
    render(page());

    fireEvent.click(screen.getByTestId('gateway-loop-row-file'));
    expect(screen.getByTestId('gateway-loop-row-file')).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('gateway-loop-row-commit')).toHaveAttribute('aria-checked', 'false');
    expect(captureOf('file')).toHaveAttribute('data-state', 'active');
    expect(captureOf('file').querySelector('img')).toHaveAttribute('src', '/gateway/concept-file.en.webp');
    expect(captureOf('file').querySelector('img')).toHaveAccessibleName(rows.file.alt);
    expect(captureOf('commit')).toHaveAttribute('data-state', 'leaving');

    fireEvent.keyDown(screen.getByTestId('gateway-loop-row-file'), { key: 'ArrowDown' });
    expect(screen.getByTestId('gateway-loop-row-write')).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('gateway-loop-row-write')).toHaveFocus();
    expect(captureOf('write').querySelector('img')).toHaveAttribute('src', '/gateway/start-path.en.webp');

    fireEvent.keyDown(screen.getByTestId('gateway-loop-row-write'), { key: 'ArrowUp' });
    expect(screen.getByTestId('gateway-loop-row-file')).toHaveAttribute('aria-checked', 'true');
  });

  it('names each row by its title, described by its body, in a group named for the list', () => {
    render(page());

    expect(screen.getByRole('radiogroup', { name: enMessages.download.loop.listLabel })).toBeInTheDocument();
    for (const id of ROWS) {
      const row = screen.getByTestId(`gateway-loop-row-${id}`);
      expect(row).toHaveAccessibleName(rows[id].title);
      expect(row).toHaveAccessibleDescription(rows[id].body);
    }
  });

  it('reads with scripts off: the first capture and all four rows in the prerendered HTML', () => {
    const html = renderToStaticMarkup(page());

    expect(html).toContain('src="/gateway/git.en.webp"');
    for (const id of ROWS) {
      expect(html).toContain(rows[id].title.replace(/'/g, '&#x27;'));
      expect(html).toContain(rows[id].body.replace(/'/g, '&#x27;'));
    }
    expect(html.match(/data-state="active"/g)).toHaveLength(1);
  });

  it('reads as a plain list below md, with nothing to choose', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(width < 48rem)',
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    render(page());

    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(screen.queryAllByRole('radio')).toEqual([]);
    const list = screen.getByRole('list', { name: enMessages.download.loop.listLabel });
    expect(list.querySelectorAll('[aria-checked]')).toHaveLength(0);
    for (const id of ROWS) {
      expect(screen.getByTestId(`gateway-loop-row-${id}`)).toHaveTextContent(rows[id].title);
      expect(screen.getByRole('heading', { name: rows[id].title })).toBeInTheDocument();
    }
  });
});
