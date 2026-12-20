import { fireEvent, render as rtlRender, screen } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { IntlProvider } from 'use-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import koMessages from '../../../../../messages/ko.json';
import type { VaultManifest } from '@/entities/docs-vault';
import { agentServerFromBundle } from '@/shared/config';
import { copyText } from '@/shared/lib/clipboard/copy-text';
import { TooltipProvider } from '@/shared/ui';
import { VaultAgentSetupPanel } from './VaultAgentSetupPanel';

// No router mounts here; the link is an anchor whose href names the address it opens.
vi.mock('@/shared/ui/routing/link', () => import('@/tests/helpers/address-link'));

vi.mock('@/shared/lib/clipboard/copy-text', () => ({
  copyText: vi.fn(),
}));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', () => ({
  getTauriVaultRootPath: (handle: FileSystemDirectoryHandle) =>
    (handle as unknown as { rootPath?: string }).rootPath,
}));

const copyTextMock = vi.mocked(copyText);
const bundledServer = agentServerFromBundle(
  '/Applications/Ontology Atlas.app/Contents/MacOS/ontology-atlas-mcp',
);

function render(ui: React.ReactElement) {
  return rtlRender(
    <IntlProvider locale="ko" messages={koMessages}>
      <TooltipProvider>{ui}</TooltipProvider>
    </IntlProvider>,
  );
}

const manifest: VaultManifest = {
  version: 'test',
  generatedAt: '2026-05-23T00:00:00.000Z',
  docs: [
    {
      slug: 'project',
      path: 'project.md',
      title: 'Project',
      tags: [],
      frontmatter: { kind: 'project' },
      updatedAt: '2026-05-23T00:00:00.000Z',
      linksOut: [],
    },
  ],
  backlinkSources: {},
  tags: {},
  tree: { name: '', path: '', type: 'dir', children: [] },
};

function makeLocalVault(
  overrides: Partial<React.ComponentProps<typeof VaultAgentSetupPanel>['localVault']> = {},
): React.ComponentProps<typeof VaultAgentSetupPanel>['localVault'] {
  return {
    status: 'loaded',
    handle: null,
    manifest,
    agentConfigStatus: {
      mcpJson: false,
      mcpJsonValid: false,
      codexConfig: true,
      codexConfigValid: true,
      mcpExample: false,
      mcpExampleValid: false,
    },
    recentVaults: [],
    ensureAgentConfigs: vi.fn().mockResolvedValue({ created: 2, skipped: 1 }),
    ...overrides,
  };
}

function renderPanel(
  overrides: Partial<React.ComponentProps<typeof VaultAgentSetupPanel>['localVault']> = {},
  props: Partial<Pick<React.ComponentProps<typeof VaultAgentSetupPanel>, 'validationSummary'>> = {},
) {
  const localVault = makeLocalVault(overrides);
  render(
    <VaultAgentSetupPanel
      canEditCurrent
      localVault={localVault}
      serverAvailability={bundledServer}
      validationSummary={props.validationSummary ?? null}
      onOpenWorkflowGuide={vi.fn()}
      openerLabel="Check connections"
    />,
  );
  // Opens the verification dialog and its "not working?" fold so assertions can see their content.
  const verifyOpen = screen.queryByTestId('agent-setup-verify-open');
  if (verifyOpen) fireEvent.click(verifyOpen);
  const advancedToggle = screen.queryByTestId('agent-setup-advanced-toggle');
  if (advancedToggle) fireEvent.click(advancedToggle);
  return localVault;
}

describe('VaultAgentSetupPanel', () => {
  beforeEach(() => {
    copyTextMock.mockReset();
  });

  it.each(['button', 'Escape'] as const)('returns to the check opener after %s closes a dialog opened without pointer focus', async (method) => {
    // fireEvent.click preserves WebKit's unfocused pointer activation instead of focusing the opener.
    renderPanel();
    const opener = screen.getByTestId('agent-setup-verify-open');
    expect(screen.getByTestId('agent-setup-verify-dialog')).toContainElement(document.activeElement as HTMLElement);
    if (method === 'button') {
      fireEvent.click(screen.getByRole('button', { name: /^닫기$/ }));
    } else {
      fireEvent.keyDown(window, { key: 'Escape' });
    }
    await waitFor(() => expect(opener).toHaveFocus());
  });

  it('copies the full connection config', async () => {
    copyTextMock.mockResolvedValue(true);
    renderPanel({
      handle: { name: 'team-vault' } as FileSystemDirectoryHandle,
      agentConfigStatus: {
        mcpJson: true,
        codexConfig: true,
        mcpExample: true,
      },
    });

    fireEvent.click(screen.getByRole('button', { name: '연결 설정 한 번에 복사' }));

    await waitFor(() => expect(copyTextMock).toHaveBeenCalledTimes(1));
    const packet = copyTextMock.mock.calls[0]?.[0] ?? '';
    for (const line of [
      'ontology-atlas agent setup packet',
      'Agent root: <absolute path to your codebase root>',
      'Ontology vault: `<absolute path to your team-vault folder>`',
      'First-contact proof contract:',
      'connection_info reports the current toolCount',
      'tools/list includes finalize_project_meaning and query_ontology',
      'MCP-connected proof:',
      'query_ontology({"operation":"workspace_brief","limit":5})',
      'query_ontology({"operation":"match_nodes","kind":"capability","sort":"degree","limit":10})',
      'Post-change ontology sync:',
      'Read-first run order from a codebase root:',
      "open Agents and press Connect in your agent's MCP column",
      '2. Restart Claude Code / Cursor / Codex from the agent root.',
      'docs/AGENT-GRAPH-WORKFLOW.md',
      'mcp/src/index.js',
      '[mcp_servers.ontology-atlas]',
      'codex mcp add ontology-atlas',
    ]) {
      expect(packet).toContain(line);
    }
    expect(packet).not.toMatch(/\$ATLAS|cli\/src\/index\.mjs|--verify-fallbacks/);
    expect(
      await screen.findByRole('button', { name: '연결 설정을 복사했어요' }),
    ).toBeInTheDocument();
  });

  it('uses the selected desktop vault path in the connection config', async () => {
    copyTextMock.mockResolvedValue(true);
    renderPanel({
      handle: {
        name: 'team-vault',
        rootPath: '/Users/dana/Team Vault/docs/ontology',
      } as unknown as FileSystemDirectoryHandle,
      agentConfigStatus: {
        mcpJson: true,
        codexConfig: true,
        mcpExample: true,
      },
    });

    fireEvent.click(screen.getByRole('button', { name: '연결 설정 한 번에 복사' }));

    await waitFor(() => expect(copyTextMock).toHaveBeenCalledTimes(1));
    const packet = copyTextMock.mock.calls[0]?.[0] ?? '';
    expect(packet).toContain('The ontology vault path below came from the installed desktop app');
    expect(packet).toContain('Ontology vault: `/Users/dana/Team Vault/docs/ontology`');
    expect(packet).not.toContain('<absolute path to your team-vault folder>');
  });

  // The repair awaits the handler, so a swallowed failure would show success.
  it('names the config files that failed to write and says the folder is unchanged', async () => {
    renderPanel({
      ensureAgentConfigs: vi
        .fn()
        .mockRejectedValue(new Error('Permission denied (os error 13)')),
    });

    fireEvent.click(screen.getByRole('button', { name: '빠진 연결 파일 만들기' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/\.mcp\.json, .* 파일을 쓰지 못했어요/);
    expect(alert).toHaveTextContent('폴더 안은 그대로예요');
    expect(alert).toHaveTextContent('Permission denied (os error 13)');
  });
});
