import { render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';

import enMessages from '../../../../messages/en.json';
import { StartSection } from './StartSection';

function IntlWrapper({ children }: { children: ReactNode }) {
  return (
    <IntlProvider locale="en" messages={enMessages}>
      {children}
    </IntlProvider>
  );
}

describe('the start steps', () => {
  it('names the app’s own places and button in three numbered steps', () => {
    render(<StartSection />, { wrapper: IntlWrapper });
    const steps = screen.getByTestId('gateway-start-steps');
    expect(steps.querySelectorAll(':scope > li')).toHaveLength(3);
    for (const word of [enMessages.navRail.agents, enMessages.navRail.mcp, enMessages.agentConnect.short.connect]) {
      expect(steps.textContent, word).toContain(word);
    }
  });
});
