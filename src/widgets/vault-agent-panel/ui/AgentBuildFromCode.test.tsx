import { fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';

import messages from '../../../../messages/en.json';

import { AgentBuildFromCode } from './AgentBuildFromCode';

function renderAction(code: 'connected' | 'none' | 'checking', onBuild = vi.fn()) {
  render(
    <IntlProvider locale="en" messages={messages}>
      <AgentBuildFromCode code={code} busy={false} onBuild={onBuild} />
    </IntlProvider>,
  );
  return onBuild;
}

describe('AgentBuildFromCode', () => {
  it('starts the build on one press when code is connected', () => {
    const onBuild = renderAction('connected');
    fireEvent.click(screen.getByTestId('construction-action'));
    expect(onBuild).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('construction-line')).toHaveTextContent(messages.vaultAgentPanel.construction.boundary);
  });

  it('is off with one line saying why when no code folder is connected', () => {
    renderAction('none');
    expect(screen.getByTestId('construction-action')).toBeDisabled();
    expect(screen.getByTestId('construction-line')).toHaveTextContent(messages.vaultAgentPanel.construction.noCode);
  });
});
