import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';

import messages from '../../../../messages/en.json';
import { MapStartScreen, type MapStartScreenProps, type MapStartStage } from './MapStartScreen';

function show(change: Partial<MapStartScreenProps> = {}) {
  const act = {
    onBuild: vi.fn(), onSetUpAgent: vi.fn(), onOpenConversation: vi.fn(), onStop: vi.fn(), onCreateByHand: vi.fn(),
    onChooseFolder: vi.fn(), onOpenDocuments: vi.fn(), onOpenMcp: vi.fn(), onOpenHarness: vi.fn(), onUseAsOrganization: vi.fn(),
  };
  render(
    <IntlProvider locale="en" messages={messages}>
      <MapStartScreen
        project="shop" folders={[{ path: 'src', files: 3 }]} pictureReady holds={{ kind: 'code' }}
        stage={{ kind: 'ready', agent: 'Codex', provider: 'OpenAI' }} mapPlace="atlas/" read={new Set()} prompt="Build the map" onAskWhere={null}
        organizationBusy={false} isOrganizationChosen={false} isConversationOpen={false} {...act} {...change}
      />
    </IntlProvider>,
  );
  return act;
}
/** What each press says; a busy one also holds its resting word, hidden, for the width. */
const presses = () => screen.getAllByRole('button').map((button) => {
  const said = button.cloneNode(true) as HTMLElement;
  said.querySelectorAll('[aria-hidden]').forEach((hidden) => hidden.remove());
  return said.textContent;
});

describe('the Map before its first concept', () => {
  it('names the agent, what leaves the computer and where the map goes, and builds with one press', () => {
    const act = show();
    expect(screen.getByTestId('map-start-body')).toHaveTextContent('Codex');
    expect(screen.getByRole('status')).toHaveTextContent('OpenAI');
    expect(screen.getByRole('status')).toHaveTextContent('atlas/');
    fireEvent.click(screen.getByTestId('map-start-build'));
    expect(act.onBuild).toHaveBeenCalledOnce();
  });

  it('says where code or documents go before the press that sets Claude up', () => {
    show({ stage: { kind: 'no-agent' } });
    expect(screen.getByTestId('map-start-goes')).toHaveTextContent(messages.mapStart.noAgent.goesCode);
    cleanup();
    show({ stage: { kind: 'no-agent' }, holds: { kind: 'notes', count: 2 } });
    expect(screen.getByTestId('map-start-goes')).toHaveTextContent(messages.mapStart.noAgent.goesNotes);
  });

  it('offers what agents would read only for code, with no agent here, where Harness can read it', () => {
    const act = show({ stage: { kind: 'no-agent' } });
    fireEvent.click(screen.getByTestId('map-start-open-harness'));
    expect(act.onOpenHarness).toHaveBeenCalledOnce();
    for (const change of [{ onOpenHarness: null }, { holds: { kind: 'notes', count: 2 } as const }]) {
      cleanup();
      show({ stage: { kind: 'no-agent' }, ...change });
      expect(screen.queryByTestId('map-start-harness')).toBeNull();
    }
  });

  const STAGES: [MapStartStage, string[]][] = [
    [{ kind: 'no-agent' }, ['Set up Claude', 'Copy prompt for your agent', 'Build it yourself', 'See what agents would read here']],
    [{ kind: 'setting-up' }, ['Build it yourself']],
    [{ kind: 'ready', agent: 'Codex', provider: 'OpenAI' }, ['Build the map', 'Build it yourself']],
    [{ kind: 'connecting', agent: 'Codex', provider: 'OpenAI' }, ['Connecting to Codex…', 'Build it yourself']],
    [{ kind: 'drawing', startedAt: 0, reading: null, stopping: false }, ['Stop']],
    [{ kind: 'asking', agent: 'Codex' }, ['Go and answer']],
    [{ kind: 'ended', stopped: true }, ['Build again', 'Open the conversation']],
  ];
  it.each(STAGES)('%o offers %j', (stage, offered) => {
    show({ stage });
    expect(presses()).toEqual(offered);
  });

  it('does not offer to open a conversation that stands open beside it', () => {
    show({ stage: { kind: 'ended', stopped: false }, isConversationOpen: true });
    expect(presses()).toEqual(['Build again']);
  });

  it('a second press cannot be made while the agent connects or a stop is on its way', () => {
    const act = show({ stage: { kind: 'connecting', agent: 'Codex', provider: 'OpenAI' } });
    expect(screen.getByTestId('map-start-build')).toHaveAttribute('aria-busy', 'true');
    fireEvent.click(screen.getByTestId('map-start-build'));
    expect(act.onBuild).not.toHaveBeenCalled();
    show({ stage: { kind: 'drawing', startedAt: 0, reading: null, stopping: true } });
    expect(screen.getByTestId('map-start-stop')).toBeDisabled();
  });

  it('counts documents, offers them, and asks about an organization only there', () => {
    show({ holds: { kind: 'notes', count: 5 } });
    expect(screen.getByRole('heading')).toHaveTextContent('5');
    expect(screen.getByTestId('map-start-documents')).toBeVisible();
    expect(screen.getByTestId('map-start-use-organization')).toBeVisible();
  });

  it('offers an organization folder for documents with no agent here, since it needs none', () => {
    const act = show({ holds: { kind: 'notes', count: 2 }, stage: { kind: 'no-agent' } });
    fireEvent.click(screen.getByTestId('map-start-use-organization'));
    expect(act.onUseAsOrganization).toHaveBeenCalledTimes(1);
  });

  it('leads on with the kind the person chose for the folder, and keeps the map one press away', () => {
    const act = show({ holds: { kind: 'notes', count: 3 }, isOrganizationChosen: true });
    expect(presses()).toEqual(['Use as an FDE folder', 'Build a map instead']);
    fireEvent.click(screen.getByTestId('map-start-use-organization'));
    expect(act.onUseAsOrganization).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByTestId('map-start-map-instead'));
    expect(screen.getByRole('status')).toHaveTextContent('OpenAI');
    expect(screen.getByTestId('map-start-build')).toBeVisible();
    expect(act.onBuild).not.toHaveBeenCalled();
  });

  it('asks nothing about an organization of code', () => {
    show();
    expect(screen.queryByTestId('map-start-organization')).toBeNull();
  });

  it('starts an empty folder with a project, whether or not an agent is there', () => {
    show({ holds: { kind: 'nothing' }, stage: { kind: 'no-agent' }, folders: [] });
    expect(screen.getByTestId('map-start-first-project')).toBeVisible();
    expect(screen.queryByTestId('map-start-set-up')).toBeNull();
  });
});
