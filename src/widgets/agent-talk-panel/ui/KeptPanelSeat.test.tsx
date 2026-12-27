import { act, fireEvent, render, screen } from '@testing-library/react';
import { StrictMode, type ReactNode } from 'react';
import { IntlProvider } from 'use-intl';

import en from '../../../../messages/en.json';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { TalkTurnStart } from '@/features/agent-talk';
import { folderHolds } from '@/shared/lib/agent-chat/folder-holds';

import { heldProps, keptPanels } from '../model/kept-panels';
import type { AgentTalkPanelProps } from './chat-panel/chat-panel-props';
import { AgentTalkPanelKeeper } from './AgentTalkPanelKeeper';
import { KeptPanelSeat } from './KeptPanelSeat';

let onShow = true;
vi.mock('@/shared/lib/navigation/use-is-screen-on-show', () => {
  const isScreenOnShow = () => onShow;
  return { useIsScreenOnShow: () => isScreenOnShow };
});

/** The app as it holds kept panels: the keeper beside the screen that seats one. */
function App({ children }: { children?: ReactNode }) {
  return (
    <StrictMode>
      <IntlProvider locale="en" messages={en}>
        <AgentTalkPanelKeeper />
        {children}
      </IntlProvider>
    </StrictMode>
  );
}

const props: AgentTalkPanelProps = { runtimeId: 'claude', runtimeLabel: 'Claude', vaultRoot: '/a', resumeLatest: false };
const keys = () => keptPanels.read().map((panel) => panel.key);

afterEach(() => {
  onShow = true;
  keptPanels.reset();
});

describe('KeptPanelSeat', () => {
  it('drops a panel at rest in the commit that leaves its screen, with no timer to wait for', () => {
    const view = render(<App><KeptPanelSeat keepKey="map:a" props={props} /></App>);
    expect(keys()).toEqual(['map:a']);
    view.rerender(<App />);
    expect(keys()).toEqual([]);
  });

  it("gives a screen its half sentence back, also under another tool of the same dock, and no other dock", async () => {
    const box = () => screen.findByRole('textbox');
    const dock = (keepKey: string, runtimeId = 'claude') => (
      <App><KeptPanelSeat key={keepKey} keepKey={keepKey} props={{ ...props, runtimeId, sessionEnabled: false }} /></App>
    );
    const view = render(dock('library:/a:claude'));
    fireEvent.change(await box(), { target: { value: 'Which pages still' } });
    view.rerender(<App />);
    expect(keys()).toEqual([]);
    view.rerender(dock('project:/a:claude'));
    expect(await box()).toHaveValue('');
    view.rerender(dock('library:/a:codex', 'codex'));
    expect(await box()).toHaveValue('Which pages still');
    fireEvent.change(await box(), { target: { value: '' } });
  });

  it('lets a turn that only reads end before its panel gives way to another conversation of the folder', () => {
    const session = () => heldProps('map:a', keptPanels.read()[0]!.props).sessionEnabled;
    render(<App><KeptPanelSeat keepKey="map:a" props={props} /></App>);
    act(() => {
      keptPanels.busyReporter('map:a')(true, true);
      folderHolds.tell('built-in', [{ key: 'built-in:/a', folder: '/a', waiting: false, stop: () => {}, yields: false }]);
    });
    expect(session()).not.toBe(false);
    act(() => keptPanels.busyReporter('map:a')(false));
    expect(session()).toBe(false);
    act(() => folderHolds.tell('built-in', []));
    expect(session()).not.toBe(false);
  });

  it.each([
    ['keeps', 'while its screen was being left', false, ['map:a']],
    ['drops', 'on its screen, before the person left', true, []],
  ] as const)('%s a conversation whose turn ended %s', (_what, _when, shownAtEnd, kept) => {
    const view = render(<App><KeptPanelSeat keepKey="map:a" props={props} /></App>);
    act(() => keptPanels.busyReporter('map:a')(true));
    onShow = shownAtEnd;
    act(() => keptPanels.busyReporter('map:a')(false));
    onShow = false;
    view.rerender(<App />);
    expect(keys()).toEqual(kept);
  });

  it('hands the same panel to a seat of the same key that replaces it in one commit, under StrictMode too', () => {
    const view = render(<App><KeptPanelSeat key="first" keepKey="map:a" props={props} /></App>);
    const node = keptPanels.read()[0]!.node;
    view.rerender(<App><KeptPanelSeat key="second" keepKey="map:a" props={props} /></App>);
    expect(keys()).toEqual(['map:a']);
    expect(keptPanels.read()[0]!.node).toBe(node);
    expect(keptPanels.read()[0]!.seated).toBe(true);
  });

  it.each([
    ['closes', false, 190],
    ['is stopped', true, null],
  ] as const)('sends the request of a turn left on its card with the next tool only if the card %s', (_how, stopping, sent) => {
    const screen: AgentTalkPanelProps = { ...props, parksTurns: 'chosen', openingRequest: { text: 'why', nonce: sent ?? 191 } };
    const view = render(<App><KeptPanelSeat key="claude" keepKey="library:/a:claude" props={screen} /></App>);
    act(() => {
      keptPanels.turnReporter('library:/a:claude')({ text: 'why' } as TalkTurnStart);
      keptPanels.sentReporter('library:/a:claude')(screen.openingRequest!.nonce);
      keptPanels.busyReporter('library:/a:claude')(true, false, false, () => {}, true);
      keptPanels.toolPicker('library:/a:claude')('codex');
    });
    view.rerender(<App><KeptPanelSeat key="codex" keepKey="library:/a:codex" props={{ ...screen, runtimeId: 'codex' }} /></App>);
    const codex = () => keptPanels.read().find((panel) => panel.key === 'library:/a:codex')!.props;
    expect(keys()).toEqual(['library:/a:claude', 'library:/a:codex']);
    expect(codex().openingRequest).toBeNull();
    act(() => keptPanels.busyReporter('library:/a:claude')(true, false, false, () => {}, false, stopping));
    expect(keys()).toEqual(['library:/a:codex']);
    expect(codex().sessionEnabled).not.toBe(false);
    expect(codex().openingRequest?.nonce ?? null).toBe(sent);
  });
});
