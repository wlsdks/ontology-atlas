import { fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../../../../messages/en.json';
import type { MapCheckRow } from '@/features/library-rounds';
import { consumeQueuedAgentChatIntent } from '@/shared/lib/agent-chat/agent-chat-intent';

// No router mounts here; the link is an anchor whose href names the address it opens.
vi.mock('@/shared/ui/routing/link', () => import('@/tests/helpers/address-link'));
vi.mock('@/entities/vault-session', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/entities/vault-session')>()),
  useLocalVaultState: () => ({ handle: null }),
}));
const evidence = vi.hoisted(() => ({ availability: 'no-paths', states: new Map<string, string>(), stalePaths: new Map(), untold: new Map<string, unknown>() }));
vi.mock('@/features/vault-ontology', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/vault-ontology')>()),
  useOntologyInsight: () => ({ insight: { nodes: [{}] } }),
  useMapEvidenceStates: () => evidence,
}));
const { MapCheckStatus } = await import('./MapCheckStatus');

const row = (outcome: object) =>
  ({ schedule: {}, now: 'scheduled', startedAt: null, last: { runId: 'r', endedAt: '2026-12-22T00:00:00.000Z', outcome }, unrecordedFiles: [] }) as unknown as MapCheckRow;
const show = (outcome: object) => render(<IntlProvider locale="en" messages={en}><MapCheckStatus row={row(outcome)} /></IntlProvider>);
const draw = (kind: 'nothingCompared' | 'noGit') => show({ kind });
const CUT = new Map(Array.from({ length: 65 }, (_, at) => [`capability:${at}`, { root: '/work/shop', connected: false, reached: true, cited: true }]));

describe('a map check that compared nothing', () => {
  beforeEach(() => {
    sessionStorage.clear();
    evidence.states = new Map();
    evidence.untold = new Map();
  });

  it('leads to linking a code file, with the request waiting as a draft on the map', () => {
    evidence.availability = 'no-paths';
    draw('nothingCompared');
    const link = screen.getByRole('link', { name: 'Link a code file' });
    expect(link).toHaveAttribute('href', '/topology/');
    fireEvent.click(link);
    expect(consumeQueuedAgentChatIntent()).toMatchObject({ mode: 'draft', prompt: en.automations.mapCheck.next.link.prompt });
  });

  it('leads to Git when the concepts name code and none of it is committed', () => {
    evidence.availability = 'measured';
    draw('nothingCompared');
    expect(screen.getByRole('link', { name: 'Open Git' })).toHaveAttribute('href', '/git/');
    expect(screen.queryByRole('link', { name: 'Link a code file' })).toBeNull();
  });

  it('names the missing history of a shallow clone, and never asks for a commit then', () => {
    evidence.availability = 'measured';
    evidence.untold = CUT;
    draw('nothingCompared');
    expect(screen.getByTestId('history-cut')).toHaveTextContent('This computer holds only part of the Git history of shop. For 65 concepts');
    expect(screen.getByTestId('history-cut')).toHaveTextContent('git fetch --unshallow');
    expect(screen.getByTestId('map-check-status')).not.toHaveTextContent(en.automations.mapCheck.next.commit.body);
  });

  it('asks for no commit once the concepts can be compared', () => {
    evidence.availability = 'measured';
    evidence.states = new Map([['capability:pay', 'current']]);
    draw('nothingCompared');
    expect(screen.queryByTestId('map-check-next')).toBeNull();
  });

  it('says beside a check that left concepts out that their history is missing', () => {
    evidence.availability = 'measured';
    evidence.untold = CUT;
    const notes = { notDated: 65, partlyListed: false, noCode: false, tooMany: false, otherBranch: null };
    const found = { kind: 'nothingFound', compared: 20, totalFindings: 0, newConcepts: 0, foundConcepts: 0, newKnown: true, notInReviewCount: 0, notes };
    const { unmount } = show(found);
    expect(screen.getByTestId('map-check-status')).toHaveTextContent('20 concepts compared');
    expect(screen.getByTestId('history-cut')).toBeInTheDocument();
    unmount();
    show({ ...found, notes: { ...notes, notDated: 0 } });
    expect(screen.queryByTestId('history-cut')).toBeNull();
  });

  it('adds no such step to another outcome', () => {
    draw('noGit');
    expect(screen.queryByTestId('map-check-next')).toBeNull();
  });
});
