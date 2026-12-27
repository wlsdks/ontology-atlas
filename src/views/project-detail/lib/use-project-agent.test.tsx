import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

import { useProjectAgent } from './use-project-agent';

const said = vi.hoisted(() => ({ show: vi.fn() }));
vi.mock('use-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/shared/ui', async (original) => ({ ...await original<typeof import('@/shared/ui')>(), useToast: () => said }));
vi.mock('@/widgets/agent-talk-panel/model/use-vault-agent-runtime', () => ({
  useVaultAgentRuntime: () => ({ route: 'agent', runtime: { id: 'claude', label: 'Claude' }, runtimes: [], setRuntimeId: () => {}, mcpServers: [] }),
}));

beforeEach(() => said.show.mockReset());

it('numbers a request anew on each visit, and says so when the page goes before the agent took it', () => {
  const press = () => {
    const page = renderHook(() => useProjectAgent('/repo'));
    act(() => page.result.current.start('Map this project.', 'build'));
    const { nonce } = page.result.current.openingRequest!;
    page.unmount();
    return nonce;
  };
  expect(press()).not.toBe(press());
  expect(said.show).toHaveBeenCalledTimes(2);
  expect(said.show.mock.lastCall).toEqual(['connectStopped.body', 'error', undefined, { description: 'emptyAskAgent' }]);
});

it('never hands a request to the next folder, and says it was not sent', () => {
  const page = renderHook((root: string) => useProjectAgent(root), { initialProps: '/repo' });
  act(() => page.result.current.start('Map this project.', 'build'));
  page.rerender('/other');
  expect(page.result.current.openingRequest).toBeNull();
  expect(said.show).toHaveBeenCalledOnce();
});
