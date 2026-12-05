import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const world = vi.hoisted(() => ({
  started: [] as Array<{ text: string; shown: string; kind: string }>,
  refreshes: [] as boolean[],
  route: 'agent' as string,
}));

vi.mock('use-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/shared/ui', () => ({ useToast: () => ({ show: vi.fn() }) }));
vi.mock('@/entities/vault-session', () => ({ useLocalVaultActions: () => ({ markSelfWrite: vi.fn() }) }));
vi.mock('@/features/work-run', () => ({
  turnScreen: () => 'measures',
  useActiveTurn: () => null,
  useTurnStage: () => undefined,
  useWorkRunSnapshot: () => ({ turnDoor: null, runs: new Map() }),
  workRuns: { beginTurn: () => 1, finishTurn: vi.fn(), turnOwnedBy: () => null, takeTurnDoor: vi.fn() },
}));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-organization', () => ({
  nativeOrganizationOverview: async () => ({
    documents: [{ slug: 'organization/goals/faster', type: 'goal', title: 'Faster', summary: '', relations: [], openQuestions: [], hasReading: false }],
    sourcesUnread: [],
  }),
  nativeOrganizationMeasures: async () => ({ goals: [], goalsWithout: [{ slug: 'organization/goals/faster', title: 'Faster' }] }),
}));
vi.mock('@/widgets/acp-chat-panel', () => ({
  organizationDocumentSlug: () => null,
  organizationDocumentWritten: () => null,
  organizationTurnScope: () => null,
  turnToolEvents: () => [],
  useOrganizationAgent: () => ({
    route: world.route,
    runtime: { id: 'claude', label: 'Claude' },
    open: false,
    openingRequest: null,
    setOpen: vi.fn(),
    withdraw: vi.fn(),
    start: (text: string, shown: string, kind: string) => world.started.push({ text, shown, kind }),
  }),
  useOrganizationShapeRefresh: () => async () => world.refreshes.shift() ?? true,
}));

import { useFindMeasures } from './use-find-measures';

function render() {
  return renderHook(() => useFindMeasures({ rootPath: '/acme', folder: 'acme', folderName: 'acme', locale: 'en', reread: vi.fn() }));
}

describe('useFindMeasures', () => {
  beforeEach(() => {
    world.started = [];
    world.refreshes = [];
    world.route = 'agent';
  });

  it('sends one request for two presses in a row, at the find door, naming the shape file and the goal', async () => {
    const hook = render();
    await act(async () => {
      void hook.result.current.press();
      void hook.result.current.press();
    });
    expect(world.started).toHaveLength(1);
    expect(world.started[0]!.kind).toBe('find-measures');
    expect(world.started[0]!.text).toContain('organization/_template.md');
    expect(world.started[0]!.text).toContain('organization/goals/faster | Faster | ');
    expect(hook.result.current.finding).toBe(true);
  });

  it('sends nothing when the shape file could not be made current, and sends on the next press', async () => {
    world.refreshes = [false];
    const hook = render();
    await act(async () => {
      await hook.result.current.press();
    });
    expect(world.started).toHaveLength(0);
    expect(hook.result.current.finding).toBe(false);
    await act(async () => {
      await hook.result.current.press();
    });
    expect(world.started).toHaveLength(1);
  });

  it('sends nothing with no agent set up', async () => {
    world.route = 'unavailable';
    const hook = render();
    await act(async () => {
      await hook.result.current.press();
    });
    expect(world.started).toHaveLength(0);
    expect(hook.result.current.connecting).toBe(false);
  });
});
