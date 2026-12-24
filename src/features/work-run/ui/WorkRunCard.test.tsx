import { act, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../../../messages/en.json';
import ko from '../../../../messages/ko.json';
import { mappingFiguresOf } from '../../../../tests/helpers/mapped-share-program';
import { subscribeAgentChatIntent } from '@/shared/lib/agent-chat/agent-chat-intent';
import type { MappingRequestEnd } from '../model/mapping-run';
import { workRuns } from '../model/work-run-store';
import { MAP_CONVERSATION_WAIT_MS } from './use-run-doors';
import { WorkRunCard } from './WorkRunCard';

const push = vi.fn();
const route = vi.hoisted(() => ({ pathname: '/library/' }));
vi.mock("@tanstack/react-router", async (importOriginal) => {
  const { navigateRecorder } = await import("@/tests/helpers/navigate-recorder");
  return { ...(await importOriginal<typeof import("@tanstack/react-router")>()), useNavigate: () => navigateRecorder({ push }) };
});
vi.mock("@/entities/vault-session", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/entities/vault-session")>()),
  useMapAddress: () => ({ to: "/$locale/topology/", search: { lens: "workarounds" } }),
}));
vi.mock("@/shared/lib/navigation/use-committed-address", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/navigation/use-committed-address")>()),
  useCommittedAddress: () => ({ pathname: route.pathname, searchString: "" }),
}));
vi.mock('@/shared/lib/navigation/route-crossfade', () => ({ navigateWithCrossfade: (_href: string, go: () => void) => go() }));
vi.mock('@/shared/lib/navigation/map-navigation-pending', () => ({ beginMapNavigation: (go: () => void) => go() }));

const FOLDER = 'local:launch';
const CATALOGUES = { en, ko } as const;

function renderCard(locale: keyof typeof CATALOGUES = 'en') {
  return render(
    <IntlProvider locale={locale} messages={CATALOGUES[locale]}>
      <WorkRunCard />
    </IntlProvider>,
  );
}

/** A mapping run carries the open folder's root path, as the map's conversation keys it. */
const ROOT = '/Users/probe/Ontology Atlas/launch';

const figures = await mappingFiguresOf(120, 400);
const requestEnd = (uncovered: number | null, at: number, outcome: MappingRequestEnd['outcome'] = { kind: 'completed' }): MappingRequestEnd =>
  ({ outcome, figures: uncovered === null ? null : figures(uncovered), draft: false, at, sessionId: `s-${at}` });

/** A run on its second request: 48 of 120 on the map after one request that took two minutes. */
function openMappingFolder() {
  act(() => {
    workRuns.leaveFolder(FOLDER, 0);
    workRuns.enterFolderRoot(ROOT);
  });
}

function runningMapping() {
  openMappingFolder();
  workRuns.beginMapping({ folder: ROOT, folderName: 'launch', project: 'launch', agent: 'Claude Agent', figures: figures(96), startedAt: 10_000 });
  workRuns.endMappingBatch(ROOT, requestEnd(72, 130_000));
  workRuns.observeMappingWork(ROOT, { kind: 'reading', label: null, target: 'src/routes/checkout.ts', asking: false }, 131_000);
}

const ASKING = { kind: 'writing', label: null, target: 'wiki/a.md', asking: true };

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(10_000);
  push.mockReset();
});

afterEach(() => {
  act(() => workRuns.reset());
  vi.useRealTimers();
  route.pathname = '/library/';
});

describe('a mapping run on the work card', () => {
  it('opens the map conversation from Review with nothing sent, at once on the map', () => {
    route.pathname = '/topology/';
    runningMapping();
    workRuns.observeMappingWork(ROOT, ASKING, 140_000);
    const opened = vi.fn(() => true);
    const unsubscribe = subscribeAgentChatIntent(opened);
    renderCard();
    fireEvent.click(screen.getByTestId('work-run-review'));
    expect(opened).toHaveBeenCalledExactlyOnceWith(null, null, null, 'send');
    expect(push).not.toHaveBeenCalled();
    unsubscribe();
  });

  it('goes to the map from another screen and asks until its conversation opens, still with nothing sent', () => {
    runningMapping();
    workRuns.observeMappingWork(ROOT, ASKING, 140_000);
    renderCard();
    const notYet = vi.fn((_runtimeId: string | null, _prompt: string | null) => false);
    const offMap = subscribeAgentChatIntent(notYet);
    fireEvent.click(screen.getByTestId('work-run-review'));
    expect(push).toHaveBeenCalledWith('/topology/?lens=workarounds');
    offMap();
    const opened = vi.fn(() => true);
    const unsubscribe = subscribeAgentChatIntent(opened);
    act(() => vi.advanceTimersByTime(MAP_CONVERSATION_WAIT_MS));
    expect(opened).toHaveBeenCalledExactlyOnceWith(null, null, null, 'send');
    expect(notYet.mock.calls.every((call) => call[0] === null && call[1] === null)).toBe(true);
    unsubscribe();
  });
});
