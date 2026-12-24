import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';
import type { RecordedUnknown } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';
import { TooltipProvider } from '@/shared/ui';
import en from '../../../../messages/en.json';
import { UnknownsStrip, type CheckState } from './UnknownsStrip';

const row = (line: number): RecordedUnknown => ({ slug: 'capabilities/a', line, statement: `Line ${line}`, state: 'unread', paths: [] });
const domain = { id: 'domains/billing', slug: 'domains/billing', title: 'Billing' };
const CHECK: CheckState = { batch: [row(1), row(2)], blockedReason: null, connect: null, onCheck: vi.fn(), progress: null, onStop: null };

function strip(check: Partial<CheckState> = {}, over: Partial<Parameters<typeof UnknownsStrip>[0]> = {}) {
  render(
    <IntlProvider locale="en" messages={en}>
      <TooltipProvider>
        <UnknownsStrip
          counts={{ unread: 3, needsRun: 0, question: 1, kept: 1 }}
          figure="question"
          onPickFigure={vi.fn()}
          unread={{ domains: [{ domain, rows: [row(1), row(2)] }, { domain: null, rows: [row(3)] }], domainName: (group) => group.domain?.title ?? 'No domain', onPick: vi.fn() }}
          check={{ ...CHECK, ...check }}
          settled={null}
          outcome={null}
          copy={{ label: 'Copy 1 as a checklist', onPress: vi.fn() }}
          {...over}
        />
      </TooltipProvider>
    </IntlProvider>,
  );
}

const order = () => screen.getAllByRole('button').map((button) => button.getAttribute('data-testid'));

describe('the strip over the lines', () => {
  it('says what leaves the computer beside a check that can be pressed', () => {
    strip();
    const check = screen.getByRole('button', { name: 'Check 2 lines against the code' });
    expect(check).toHaveTextContent('Check 2 lines');
    expect(check).toHaveAccessibleDescription(en.unknowns.transfer);
    expect(screen.getByText(en.unknowns.transfer)).toBeVisible();
  });

  it('holds the menu, the check, the figures and the copy in that order, and no more stops', () => {
    strip();
    expect(order()).toEqual(['unknowns-figure-unread', 'unknowns-settle', 'unknowns-figure-question', 'unknowns-figure-kept', 'unknowns-figure-needsRun', 'unknowns-copy-questions']);
    expect(screen.queryByTestId('unknowns-settled')).not.toBeInTheDocument();
  });

  it('names questions and what is to decide with the words of Needs you', () => {
    strip();
    expect(screen.getByTestId('unknowns-figure-question')).toHaveTextContent(/^Questions1$/);
    expect(screen.getByTestId('unknowns-figure-kept')).toHaveTextContent(`${en.forYou.groupKept}1`);
  });

  it('goes to connect an agent when there is none, and promises no transfer', () => {
    const onPress = vi.fn();
    strip({ connect: { onPress }, blockedReason: 'Saving needs an agent.' });
    fireEvent.click(screen.getByRole('button', { name: 'Connect an agent to check' }));
    expect(onPress).toHaveBeenCalledOnce();
    expect(screen.queryByTestId('unknowns-check-note')).not.toBeInTheDocument();
  });

  it('says why the check waits in the place of what leaves', () => {
    strip({ blockedReason: 'The agent is still working.' });
    expect(screen.getByTestId('unknowns-settle')).toBeDisabled();
    expect(screen.getByTestId('unknowns-check-note')).toHaveTextContent('The agent is still working.');
  });

  it('counts the running check with Stop in its place', () => {
    const onStop = vi.fn();
    strip({ progress: { done: 1, total: 2 }, onStop });
    expect(screen.getByTestId('unknowns-checking')).toHaveTextContent('Checking 1/2');
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(onStop).toHaveBeenCalledOnce();
    expect(screen.queryByTestId('unknowns-settle')).not.toBeInTheDocument();
  });

  it('draws no check with nothing left, and says when every line left is reserved', () => {
    strip({ batch: [] }, { counts: { unread: 0, needsRun: 0, question: 1, kept: 1 } });
    expect(order()).toEqual(['unknowns-figure-unread', 'unknowns-figure-question', 'unknowns-figure-kept', 'unknowns-figure-needsRun', 'unknowns-copy-questions']);
    expect(screen.queryByTestId('unknowns-settle-none')).not.toBeInTheDocument();
  });

  it('closes its menu on Escape and gives the focus back', async () => {
    strip({ batch: [] });
    expect(screen.getByTestId('unknowns-settle-none')).toHaveTextContent(en.unknowns.settleNone);
    const trigger = screen.getByTestId('unknowns-figure-unread');
    fireEvent.click(trigger);
    const items = await screen.findAllByRole('menuitem');
    expect(items.map((item) => item.textContent)).toEqual(['Billing2', 'No domain1', 'Copy 1 as a checklist']);
    await waitFor(() => expect(items[0]).toHaveFocus());
    fireEvent.keyDown(items[0]!, { key: 'Escape' });
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
  });
});
