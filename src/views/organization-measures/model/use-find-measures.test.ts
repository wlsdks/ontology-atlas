import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const world = vi.hoisted(() => ({
  started: [] as Array<{ text: string; shown: string; kind: string }>,
  refreshes: [] as boolean[],
  route: 'agent' as string,
  opening: null as { text: string; nonce: number } | null,
  marked: [] as string[],
}));

vi.mock('use-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/shared/ui', () => ({ useToast: () => ({ show: vi.fn() }) }));
vi.mock('@/entities/vault-session', () => ({ useLocalVaultActions: () => ({ markSelfWrite: (slug: string) => world.marked.push(slug) }) }));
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
// The real press guard, over a shape-file refresh that answers from `world`.
vi.mock('@/widgets/acp-chat-panel/model/organization-turn/use-organization-shape-refresh', () => ({
  useOrganizationShapeRefresh: () => async () => world.refreshes.shift() ?? true,
}));
vi.mock('@/widgets/acp-chat-panel', async () => ({
  organizationDocumentSlug: (path: string | null) => path?.replace(/^\/acme\//, '').replace(/\.md$/, '') ?? null,
  organizationDocumentWritten: (event: { rawInput: { file_path: string } }) => event.rawInput.file_path.replace(/^\/acme\//, '').replace(/\.md$/, ''),
  organizationTurnScope: () => null,
  turnToolEvents: () => [],
  useOrganizationAgent: () => ({
    route: world.route,
    runtime: { id: 'claude', label: 'Claude' },
    open: false,
    openingRequest: world.opening,
    setOpen: vi.fn(),
    withdraw: vi.fn(),
    start: (text: string, shown: string, kind: string) => world.started.push({ text, shown, kind }),
  }),
  useOrganizationRequestPress: (await vi.importActual<typeof import('@/widgets/acp-chat-panel/model/organization-turn/use-organization-request-press')>('@/widgets/acp-chat-panel/model/organization-turn/use-organization-request-press')).useOrganizationRequestPress,
}));

import { keptPanels } from '@/widgets/acp-chat-panel/model/kept-panels';

import { useFindMeasures } from './use-find-measures';

function render() {
  return renderHook(() => useFindMeasures({ rootPath: '/acme', folder: 'acme', folderName: 'acme', locale: 'en', reread: vi.fn() }));
}

describe('useFindMeasures', () => {
  beforeEach(() => {
    world.started = [];
    world.refreshes = [];
    world.route = 'agent';
    world.marked = [];
    world.opening = null;
  });

  it('frees the screen when its panel throws before the request was sent', async () => {
    const hook = render();
    await act(async () => {
      await hook.result.current.press();
    });
    world.opening = { text: world.started[0]!.text, nonce: 1 };
    hook.rerender();
    keptPanels.seat('measures', {
      runtimeId: 'claude', runtimeLabel: 'Claude', vaultRoot: '/acme', resumeLatest: false,
      openingRequest: world.opening, onOpeningRequestUnsent: hook.result.current.dock.onOpeningRequestUnsent,
    });
    act(() => keptPanels.crashed('measures'));
    expect(hook.result.current.finding).toBe(false);
    keptPanels.reset();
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

  it("keeps a goal its own turn writes out of the change toasts, even when the write is reported before the turn's render", async () => {
    const hook = render();
    await act(async () => {
      await hook.result.current.press();
    });
    // A tool report before any turn of this screen is not its own.
    const write = { kind: 'tool', id: 'w', title: 'Write', toolKind: 'edit', status: 'completed', rawInput: { file_path: '/acme/organization/goals/faster.md' } } as const;
    hook.result.current.dock.onTerminalToolObservation(write as never);
    expect(world.marked).toEqual([]);
    // The callbacks of the render before the turn started, as the dock holds them until it renders again.
    const dock = hook.result.current.dock;
    act(() => {
      dock.onTurnStarted({ text: world.started[0]!.text, vaultRoot: '/acme', runtimeId: 'claude' } as never);
      dock.onTerminalToolObservation(write as never);
      dock.autoDecide({ toolKind: 'edit', filePath: '/acme/organization/goals/other.md' } as never);
    });
    expect(world.marked).toEqual(['organization/goals/faster', 'organization/goals/other']);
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
