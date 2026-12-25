import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../../../messages/en.json';
import ko from '../../../../messages/ko.json';
import { mappingFiguresOf } from '../../../../tests/helpers/mapped-share-program';
import { subscribeAgentChatIntent } from '@/shared/lib/agent-chat/agent-chat-intent';
import { seatRuns } from '../model/use-work-run';
import { workRuns } from '../model/work-run-store';
import { WorkRunsDialog } from './WorkRunsDialog';

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const { navigateRecorder } = await import("@/tests/helpers/navigate-recorder");
  return { ...(await importOriginal<typeof import("@tanstack/react-router")>()), useNavigate: () => navigateRecorder({ push: vi.fn() }) };
});
vi.mock("@/entities/vault-session", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/entities/vault-session")>()),
  useMapAddress: () => ({ to: "/$locale/topology/", search: { lens: "workarounds" } }),
}));
vi.mock("@/shared/lib/navigation/use-committed-address", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/navigation/use-committed-address")>()),
  useCommittedAddress: () => ({ pathname: '/topology/', searchString: "" }),
}));

/** A mapping run carries the open folder's root path, as the map's conversation keys it. */
const FOLDER = '/Users/probe/Ontology Atlas/launch';
const KEY = `mapping:${FOLDER}`;
const CATALOGUES = { en, ko } as const;

const figures = await mappingFiguresOf(120);

function plantRunning() {
  workRuns.leaveFolder('local:launch#1', 0);
  workRuns.enterFolderRoot(FOLDER);
  workRuns.beginMapping({ folder: FOLDER, folderName: 'launch', project: 'launch', agent: 'Claude Agent', figures: figures(96), startedAt: 10_000 });
  workRuns.endMappingBatch(FOLDER, { outcome: { kind: 'completed' }, figures: figures(72), draft: false, at: 130_000, sessionId: 's-1' });
  workRuns.observeMappingWork(FOLDER, { kind: 'reading', label: null, target: 'src/routes/checkout.ts', asking: false }, 131_000);
}

function renderList(locale: keyof typeof CATALOGUES = 'en') {
  render(
    <IntlProvider locale={locale} messages={CATALOGUES[locale]}>
      <WorkRunsDialog open runs={seatRuns(workRuns.read())} onClose={() => {}} />
    </IntlProvider>,
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(200_000);
});

afterEach(() => {
  act(() => workRuns.reset());
  vi.useRealTimers();
});

describe('a mapping run in the Runs list', () => {
  it.each([
    ['en', 'Filling in the code features missing from the map', 'Request 2·48 of 120 features on the map (40%)·about 6 minutes left'],
    ['ko', '지도에 아직 없는 코드 기능을 채우는 중', '요청 2번째·기능 120개 중 48개(40%)·약 6분 남음'],
  ] as const)('lists the run with its count on the map, what the agent reads and Stop in %s', (locale, title, figuresLine) => {
    plantRunning();
    renderList(locale);
    const dialog = screen.getByRole('dialog');
    const tab = within(dialog).getByRole('tab');
    expect(tab).toHaveTextContent(title);
    expect(tab).toHaveTextContent('48');
    expect(within(dialog).getByTestId('work-runs-pane')).toHaveAttribute('data-run-key', KEY);
    expect(within(dialog).getByTestId('work-runs-pane-title')).toHaveTextContent(title);
    expect(within(dialog).getByTestId('work-runs-pane-line')).toHaveTextContent('src/routes/checkout.ts');
    expect(within(dialog).getByTestId('work-runs-pane-figures').textContent).toBe(figuresLine);
    expect(within(dialog).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '40');

    const stop = vi.fn();
    workRuns.setMappingStop(FOLDER, stop);
    fireEvent.click(within(dialog).getByTestId('work-runs-stop'));
    expect(stop).toHaveBeenCalledTimes(1);
    expect(workRuns.read().runs.get(KEY)?.run.phase).toBe('stopping');
  });

  it('says why a stopped run ended and continues in the map conversation with nothing sent', () => {
    plantRunning();
    workRuns.endMappingBatch(FOLDER, { outcome: { kind: 'completed' }, figures: figures(72), draft: false, at: 250_000, sessionId: 's-1' });
    renderList();
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByTestId('work-runs-pane-title')).toHaveTextContent('Stopped: the last request put nothing new on the map');
    expect(within(dialog).getByTestId('work-runs-pane-line')).toHaveTextContent('It stays at 48 of 120.');
    expect(within(dialog).queryByRole('progressbar')).not.toBeInTheDocument();
    const opened = vi.fn(() => true);
    const unsubscribe = subscribeAgentChatIntent(opened);
    fireEvent.click(within(dialog).getByTestId('work-runs-open'));
    expect(within(dialog).getByTestId('work-runs-open')).toHaveTextContent('Continue');
    expect(opened).toHaveBeenCalledExactlyOnceWith(null, null, null, 'send');
    unsubscribe();
    fireEvent.click(within(dialog).getByTestId('work-runs-close-run'));
    expect(workRuns.read().runs.has(KEY)).toBe(false);
  });
});
