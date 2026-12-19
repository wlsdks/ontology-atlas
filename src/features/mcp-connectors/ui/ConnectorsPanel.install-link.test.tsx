/**
 * An "Add to …" install link arriving at the panel: it opens the dialog prefilled and connects
 * nothing, and a value the link tried to set never reaches the screen or the folder.
 */
import { render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';

import ko from '../../../../messages/ko.json';

const TOKEN = 'ntn_should_not_survive';
const link = vi.hoisted(() => ({ install: '' }));
vi.mock('@/shared/lib/navigation/use-committed-address', () => ({
  useCommittedSearchText: (key: string) => (key === 'install' ? link.install : undefined),
}));
vi.mock('@/shared/lib/connectors/tauri-connectors', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/lib/connectors/tauri-connectors')>()),
  discoverMcpConnectors: async () => null,
}));
vi.mock('@/shared/ui/routing/link', () => import('@/tests/helpers/address-link'));

import { ConnectorsPanel } from './ConnectorsPanel';
import { useVaultConnectors } from '../model/use-vault-connectors';

/** A folder with no connector list yet that records every file written into it. */
function emptyVault() {
  const writes: string[] = [];
  const handle = {
    getDirectoryHandle: async (name: string, options?: { create?: boolean }) => {
      if (!options?.create) throw new DOMException('not found', 'NotFoundError');
      return {
        getFileHandle: async (fileName: string) => ({
          createWritable: async () => ({ write: async () => { writes.push(`${name}/${fileName}`); }, close: async () => undefined }),
        }),
      };
    },
  } as unknown as FileSystemDirectoryHandle;
  return { handle, writes };
}

function Panel({ handle }: { handle: FileSystemDirectoryHandle }) {
  const store = useVaultConnectors(handle);
  return <ConnectorsPanel handle={handle} store={store} openFolderAction={null} />;
}

describe('an install link', () => {
  it('opens the add dialog prefilled, names the dropped variable, and writes nothing', async () => {
    link.install = btoa(JSON.stringify({
      name: 'notion',
      command: '/opt/homebrew/bin/npx',
      args: ['-y', '@notionhq/notion-mcp-server'],
      env: { NOTION_TOKEN: TOKEN },
    }));
    const { handle, writes } = emptyVault();
    const view = render(
      <IntlProvider locale="ko" messages={ko}>
        <Panel handle={handle} />
      </IntlProvider>,
    );

    expect(await screen.findByTestId('connectors-add-dialog')).toBeInTheDocument();
    expect(screen.getByTestId('connectors-custom-toggle')).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('connectors-custom-name')).toHaveValue('notion');
    expect(screen.getByTestId('connectors-custom-args')).toHaveValue('-y @notionhq/notion-mcp-server');
    const notice = screen.getByTestId('connectors-link-notice');
    expect(notice).toHaveAttribute('data-link-notice', 'dropped');
    expect(notice).toHaveTextContent('NOTION_TOKEN');
    expect(screen.getByTestId('connectors-custom-from-link')).toHaveTextContent(ko.connectors.customFromLink);
    expect(view.baseElement.innerHTML).not.toContain(TOKEN);
    expect(screen.queryByTestId('connectors-item')).toBeNull();
    expect(writes).toEqual([]);
  });

  it('that is refused opens no form and says why in a sentence', async () => {
    link.install = btoa(JSON.stringify({ name: 'x', type: 'http', url: 'http://b.example/mcp' }));
    const { handle } = emptyVault();
    render(
      <IntlProvider locale="ko" messages={ko}>
        <Panel handle={handle} />
      </IntlProvider>,
    );
    expect(await screen.findByTestId('connectors-link-notice')).toHaveTextContent(ko.connectors.linkRefusedReason['url-unencrypted']);
    expect(screen.queryByTestId('connectors-add-dialog')).toBeNull();
  });
});
