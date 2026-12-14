import { render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { IntlProvider } from 'use-intl';
import { describe, expect, it } from 'vitest';
import enMessages from '../../../../messages/en.json';
import { LoopStage } from './LoopStage';

const ROWS = [
  ['commit', 'git'],
  ['marks', 'start-map'],
  ['file', 'concept-file'],
  ['write', 'start-path'],
] as const;
const { rows } = enMessages.download.loop;

const page = () => (
  <IntlProvider locale="en" messages={enMessages}>
    <LoopStage />
  </IntlProvider>
);

describe('LoopStage', () => {
  it('lists the four steps in order, each a numbered heading over its body with its own capture', () => {
    render(page());

    const list = screen.getByRole('list', { name: enMessages.download.loop.listLabel });
    expect([...list.querySelectorAll('h3')].map((heading) => heading.textContent)).toEqual(ROWS.map(([id], index) => `${index + 1}${rows[id].title}`));
    for (const [id, file] of ROWS) {
      const row = screen.getByTestId(`gateway-loop-row-${id}`);
      expect(row).toHaveTextContent(rows[id].body);
      expect(screen.getByRole('img', { name: rows[id].alt })).toHaveAttribute('src', `/gateway/${file}.en.webp`);
    }
  });

  it('offers nothing to choose: no step is a control', () => {
    render(page());

    expect(screen.queryAllByRole('radio')).toEqual([]);
    expect(screen.getByTestId('gateway-loop').querySelectorAll('button')).toHaveLength(0);
  });

  it('reads with scripts off: every capture and all four steps in the prerendered HTML', () => {
    const html = renderToStaticMarkup(page());

    for (const [id, file] of ROWS) {
      expect(html).toContain(`src="/gateway/${file}.en.webp"`);
      expect(html).toContain(rows[id].title.replace(/'/g, '&#x27;'));
      expect(html).toContain(rows[id].body.replace(/'/g, '&#x27;'));
    }
  });
});
