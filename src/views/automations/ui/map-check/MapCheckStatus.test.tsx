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
const evidence = vi.hoisted(() => ({ availability: 'no-paths' }));
vi.mock('@/features/vault-ontology', () => ({
  useOntologyInsight: () => ({ insight: { nodes: [{}] } }),
  useMapEvidenceStates: () => evidence,
}));
const { MapCheckStatus } = await import('./MapCheckStatus');

const row = (kind: 'nothingCompared' | 'noGit') =>
  ({ schedule: {}, now: 'scheduled', startedAt: null, last: { runId: 'r', endedAt: '2026-12-22T00:00:00.000Z', outcome: { kind } }, unrecordedFiles: [] }) as unknown as MapCheckRow;
const draw = (kind: 'nothingCompared' | 'noGit') => render(<IntlProvider locale="en" messages={en}><MapCheckStatus row={row(kind)} /></IntlProvider>);

describe('a map check that compared nothing', () => {
  beforeEach(() => {
    sessionStorage.clear();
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

  it('adds no such step to another outcome', () => {
    draw('noGit');
    expect(screen.queryByTestId('map-check-next')).toBeNull();
  });
});
