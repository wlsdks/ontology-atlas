import { render, screen, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it } from 'vitest';

import enMessages from '../../../../messages/en.json';
import { GITHUB_REPO_URL } from '@/shared/config/site/social-links';
import { REPO_FACTS } from '../model/repo-facts.generated';
import { OpenSourceSection } from './OpenSourceSection';

function renderSection() {
  render(
    <IntlProvider locale="en" messages={enMessages} timeZone="UTC">
      <OpenSourceSection />
    </IntlProvider>,
  );
  return screen.getByTestId('gateway-source-section');
}

describe('the open-source section points at this repository as it is', () => {
  it('opens every link on this repository, without a referrer', () => {
    const links = within(renderSection()).getAllByRole('link');

    expect(links.length).toBeGreaterThan(0);
    for (const link of links) {
      expect(link.getAttribute('href')).toMatch(new RegExp(`^${GITHUB_REPO_URL}(?:/|$)`));
      expect(link).toHaveAttribute('target', '_blank');
      expect(link.getAttribute('rel')).toContain('noreferrer');
    }
  });

  it('prints the committed star count beside the day it was read', () => {
    const section = renderSection();
    const [year, , day] = REPO_FACTS.readOn.split('-').map(Number);

    expect(within(section).getByTestId('gateway-source-stars')).toHaveTextContent(new Intl.NumberFormat('en').format(REPO_FACTS.stars));
    expect(section).toHaveTextContent(new RegExp(`\\b${day}, ${year}`));
  });
});
