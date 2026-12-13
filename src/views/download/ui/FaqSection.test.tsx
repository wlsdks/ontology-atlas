import { render, screen, within } from '@testing-library/react';
import { createTranslator, IntlProvider } from 'use-intl';
import { describe, expect, it } from 'vitest';

import enMessages from '../../../../messages/en.json';
import { LINUX_SHIPPED } from '@/shared/config/site/release-platforms.generated';

import { FAQ_KEYS } from '../model/faq';
import { linuxArgument } from '../model/linux-argument';
import { FaqSection } from './FaqSection';

const FAQ = enMessages.download.faq;
const t = createTranslator({ locale: 'en', messages: enMessages, namespace: 'download.faq' });

/** Each row's paragraphs as the page must print them, the answer's `{linux}` choice resolved. */
const PARAGRAPHS: Record<(typeof FAQ_KEYS)[number], string[]> = {
  requirements: [t('items.requirements.a', { linux: linuxArgument(LINUX_SHIPPED) }), FAQ.items.requirements.source],
  privacy: [FAQ.items.privacy.a, FAQ.items.privacy.updates],
  agentSummary: [FAQ.items.agentSummary.a],
  difference: [FAQ.items.difference.a],
};

function renderFaq() {
  render(
    <IntlProvider locale="en" messages={enMessages}>
      <FaqSection />
    </IntlProvider>,
  );
  return screen.getByTestId('gateway-faq-section');
}

describe('the FAQ', () => {
  it('stands each question over its whole answer, one row each', () => {
    const rows = within(renderFaq()).getAllByTestId('gateway-faq-row');
    expect(rows).toHaveLength(FAQ_KEYS.length);
    rows.forEach((row, index) => {
      const key = FAQ_KEYS[index];
      expect(row).toHaveAttribute('data-faq-key', key);
      expect(within(row).getByRole('heading', { level: 3 })).toHaveTextContent(FAQ.items[key].q);
      expect([...row.querySelectorAll('p')].map((p) => p.textContent)).toEqual(PARAGRAPHS[key]);
    });
  });

  it('draws the privacy answer with every label as page text', () => {
    const drawing = within(renderFaq()).getByTestId('gateway-faq-drawing');
    expect(drawing.closest('[data-faq-key]')).toHaveAttribute('data-faq-key', 'privacy');
    expect([...drawing.querySelectorAll('[data-faq-label]')].map((label) => label.textContent).sort()).toEqual(
      Object.values(FAQ.diagram).sort(),
    );
  });
});
