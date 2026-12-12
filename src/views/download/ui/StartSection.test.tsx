import { fireEvent, render, screen } from '@testing-library/react';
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

describe('the start stage', () => {
  it('names the app’s own places and button in three sentences without numbers', () => {
    render(<StartSection />, { wrapper: IntlWrapper });
    const steps = screen.getByTestId('gateway-start-steps');
    expect(steps.querySelectorAll(':scope > li')).toHaveLength(3);
    expect(steps.textContent).not.toMatch(/^\s*1/);
    for (const word of [enMessages.navRail.agents, enMessages.navRail.mcp, enMessages.agentConnect.short.connect]) {
      expect(steps.textContent, word).toContain(word);
    }
  });

  it('shows the state of the sentence pressed and stops advancing, offering Replay', () => {
    render(<StartSection />, { wrapper: IntlWrapper });
    fireEvent.click(screen.getByTestId('gateway-start-step-1'));
    const stage = screen.getByTestId('gateway-start-stage');
    expect(stage.getAttribute('data-start-state')).toBe('1');
    expect(stage.getAttribute('data-start-phase')).toBe('held');
    expect(screen.getByTestId('gateway-start-step-1').getAttribute('aria-current')).toBe('step');
    expect(screen.getByTestId('gateway-start-replay')).toBeTruthy();
  });
});
