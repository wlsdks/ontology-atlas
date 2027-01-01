import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { fakeConnectorsVault, toldFromFakeVault } from '@/tests/helpers/fake-connectors-vault';
import { waitFor } from '@/tests/helpers/wait-for';
import { recordApproval } from '@/shared/lib/connectors/machine-approvals';
import { IntlProvider } from 'use-intl';
import { useRef, useState, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import ko from '../../../../messages/ko.json';

const bridge = vi.hoisted(() => ({
  discovered: null as unknown,
  /** Makes `discover_mcp_connectors` reject, as an unreadable config file does. */
  discoveryRejects: false,
  secretSets: [] as Array<{ ref: string; secret: string }>,
  secretDeletes: [] as string[],
  /** Makes `connector_secret_delete` reject, as a locked keychain does. */
  deleteRejects: false,
  /** The same of `connector_secret_set`. */
  setRejects: false,
  /** What another program does right after a token is stored. */
  onSet: null as (() => void) | null,
  /** Makes `connector_secret_status` reject, as a keychain that cannot be opened does. */
  statusRejects: false,
  /** What a keychain read of a reference waits on before it answers; one with no entry answers at once. */
  statusAfter: new Map<string, Promise<void>>(),
  stored: new Map<string, string>(),
}));
const toasts = vi.hoisted(() => ({ warning: vi.fn() }));
vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), message: vi.fn(), warning: toasts.warning },
  Toaster: () => null,
}));
const motion = vi.hoisted(() => ({ reduced: false }));

// No router mounts around the panel here, and no install link arrived.
vi.mock('@/shared/lib/navigation/use-committed-address', () => ({ useCommittedSearchText: () => undefined }));
vi.mock('@/shared/lib/render-timing/use-prefers-reduced-motion', () => ({
  usePrefersReducedMotion: () => motion.reduced,
}));

vi.mock('@/shared/lib/vault-folder/told-record', async () => (await import('@/tests/helpers/fake-connectors-vault')).toldFromFakeVault);
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-connectors-change', async () => (await import('@/tests/helpers/fake-connectors-vault')).changedInFakeVault);

vi.mock('@/shared/lib/connectors/tauri-connectors', async () => {
  const actual = await vi.importActual<typeof import('@/shared/lib/connectors/tauri-connectors')>(
    '@/shared/lib/connectors/tauri-connectors',
  );
  return {
    ...actual,
    discoverMcpConnectors: async () => {
      if (bridge.discoveryRejects) throw new Error('discover_mcp_connectors failed');
      return bridge.discovered;
    },
  };
});

vi.mock('@/shared/lib/connectors/tauri-connector-secrets', async () => {
  const actual = await vi.importActual<typeof import('@/shared/lib/connectors/tauri-connector-secrets')>(
    '@/shared/lib/connectors/tauri-connector-secrets',
  );
  return {
    ...actual,
    connectorSecretStatus: async (secretRef: string) => {
      await bridge.statusAfter.get(secretRef);
      if (bridge.statusRejects) throw new Error('no keychain here');
      return { secretRef, stored: bridge.stored.has(secretRef), last4: bridge.stored.get(secretRef) ?? null };
    },
    connectorSecretDelete: async (secretRef: string) => {
      if (bridge.deleteRejects) throw new Error('keychain locked');
      bridge.secretDeletes.push(secretRef);
      bridge.stored.delete(secretRef);
      window.dispatchEvent(new CustomEvent('ontology-atlas:connector-secret-change', { detail: secretRef }));
      return { secretRef, stored: false, last4: null };
    },
    connectorSecretSet: async (secretRef: string, secret: string) => {
      if (bridge.setRejects) throw new Error('keychain locked');
      bridge.secretSets.push({ ref: secretRef, secret });
      bridge.stored.set(secretRef, secret.slice(-4));
      bridge.onSet?.();
      // The real bridge announces this so another mounted panel re-asks the keychain; the stand-in
      // announces it too, or the test would measure a screen the product never renders.
      window.dispatchEvent(new CustomEvent('ontology-atlas:connector-secret-change', { detail: secretRef }));
      return { secretRef, stored: true, last4: secret.slice(-4) };
    },
  };
});

import { MCP_CATALOGUE } from '@/shared/config/mcp/mcp-catalogue';
import type { ConnectorRecord } from '@/shared/lib/connectors/connector-record';

import { ConnectorsPanel } from './ConnectorsPanel';
import { inTurn } from '../model/connector-secrets';
import { whatRuns } from '../model/connector-summary';
import { groupDiscovered, shortSourceKey } from '../model/discovered-groups';
import { useVaultConnectors } from '../model/use-vault-connectors';

vi.mock('@/shared/ui/routing/link', () => import('@/tests/helpers/address-link'));

/**
 * The caller owns the list state, so the tab strip's count and the rows come from one read;
 * the harness plays the caller.
 */
function Panel({
  handle,
  countInHeading = false,
}: {
  handle: FileSystemDirectoryHandle | null;
  countInHeading?: boolean;
}) {
  const store = useVaultConnectors(handle);
  return (
    <ConnectorsPanel
      handle={handle}
      store={store}
      countInHeading={countInHeading}
      /* The view's slot, stood in for here, since the panel may not import it (FSD). */
      openFolderAction={<button type="button" data-testid="connectors-open-vault">open</button>}
    />
  );
}

/**
 * A row's variables, keychain fields and removal live in its more-actions dialog.
 */
function openDetail() {
  fireEvent.click(screen.getByTestId('connectors-item-menu'));
}

/**
 * Removal asks first, because forgetting keychain items cannot be undone.
 */
function confirmRemove() {
  fireEvent.click(screen.getByTestId('connectors-item-remove'));
  fireEvent.click(screen.getByTestId('connectors-remove-confirm'));
}

function openAdd() {
  fireEvent.click(screen.getByTestId('connectors-add-open'));
}

/**
 * The by-hand form is a disclosure under the found and catalogue groups, so tests unfold it.
 */
function openCustomTab() {
  fireEvent.click(screen.getByTestId('connectors-custom-toggle'));
}

function draw(node: ReactElement) {
  return render(
    <IntlProvider locale="ko" messages={ko}>
      {node}
    </IntlProvider>,
  );
}

const stdioRecord = {
  id: 'c1',
  name: 'notion',
  transport: 'stdio' as const,
  command: '/opt/homebrew/bin/npx',
  args: ['-y', '@notionhq/notion-mcp-server'],
  env: [{ name: 'NOTION_TOKEN', secretRef: 'connector:c1:NOTION_TOKEN' }],
  headers: [],
  enabled: false,
};

function seeded(...connectors: unknown[]) {
  return JSON.stringify({ version: 1, connectors });
}

beforeEach(() => {
  window.localStorage.clear();
  motion.reduced = false;
  bridge.discovered = null;
  bridge.secretSets = [];
  bridge.discoveryRejects = false;
  bridge.secretDeletes = [];
  bridge.deleteRejects = false;
  bridge.setRejects = false;
  bridge.onSet = null;
  bridge.statusRejects = false;
  bridge.statusAfter = new Map();
  bridge.stored = new Map();
  toasts.warning.mockClear();
});

afterEach(cleanup);

/**
 * The card states the enabled count unless the caller's heading does (`countInHeading`).
 * Both directions are asserted, so the silencing prop has something to silence.
 */
/**
 * A rejected scan must stop saying it is reading, and must not say "found none", a claim a
 * failed read has not earned.
 */
describe('connectors panel reports a failed scan as finished', () => {
  it('reports scan failure instead of loading', async () => {
    bridge.discoveryRejects = true;
    const vault = fakeConnectorsVault(seeded(stdioRecord));
    draw(<Panel handle={vault.handle} />);
    await waitFor(() =>
      expect(screen.getByTestId('connectors-discovery-failed')).toBeInTheDocument(),
    );
    expect(screen.queryByTestId('connectors-scanning')).toBeNull();
  });

  it('reports scan failure in the add dialog instead of none found', async () => {
    bridge.discoveryRejects = true;
    const vault = fakeConnectorsVault(seeded(stdioRecord));
    draw(<Panel handle={vault.handle} />);
    await waitFor(() => expect(screen.getByTestId('connectors-item')).toBeInTheDocument());
    fireEvent.click(screen.getByTestId('connectors-add-open'));
    const failed = await screen.findAllByTestId('connectors-discovery-failed');
    expect(failed.length).toBeGreaterThan(0);
    expect(screen.queryByTestId('connectors-found-empty')).toBeNull();
    expect(screen.queryByTestId('connectors-scanning')).toBeNull();
  });
});

describe('connectors panel states the count once', () => {
  it('shows the enabled count on the card without a header', async () => {
    const vault = fakeConnectorsVault(seeded(stdioRecord));
    draw(<Panel handle={vault.handle} />);
    await waitFor(() => expect(screen.getByTestId('connectors-item')).toBeInTheDocument());
    expect(screen.getByTestId('connectors-on-of-total')).toHaveTextContent('1개 중 0개 켜짐');
  });

  it('does not repeat the count on the card when the header shows it', async () => {
    const vault = fakeConnectorsVault(seeded(stdioRecord));
    draw(<Panel handle={vault.handle} countInHeading />);
    await waitFor(() => expect(screen.getByTestId('connectors-item')).toBeInTheDocument());
    expect(screen.queryByTestId('connectors-on-of-total')).toBeNull();
  });
});

describe('connectors panel says where a row came from and goes', () => {
  const http = { id: 'c2', name: 'github', transport: 'http' as const, args: [], env: [], headers: [], enabled: false };

  it('marks a row a link filled in, on the row and in its detail', async () => {
    const vault = fakeConnectorsVault(seeded({ ...http, url: 'https://mcp.example.com/mcp', origin: 'install-link' }));
    draw(<Panel handle={vault.handle} />);
    expect(await screen.findByTestId('connectors-item-from-link')).toHaveTextContent(ko.connectors.fromLinkBadge);
    // Named after the service by its link, so the name earns no service mark.
    expect(document.querySelector('[data-service-mark]')).toHaveAttribute('data-service-mark', 'fallback');
    openDetail();
    expect(screen.getByTestId('connectors-detail-from-link')).toHaveTextContent(ko.connectors.fromLink);
  });

  it('says nothing of a link for any other row, and names the real host only when it differs', async () => {
    const vault = fakeConnectorsVault(seeded({ ...http, url: 'https://mcp.example.com/mcp' }));
    draw(<Panel handle={vault.handle} />);
    await screen.findByTestId('connectors-item');
    expect(screen.queryByTestId('connectors-item-from-link')).toBeNull();
    expect(screen.queryByTestId('connectors-item-real-host')).toBeNull();
    cleanup();

    const lookalike = fakeConnectorsVault(seeded({ ...http, url: 'https://ex\u0430mple.com/mcp' }));
    draw(<Panel handle={lookalike.handle} />);
    expect(await screen.findByTestId('connectors-item-real-host')).toHaveTextContent('xn--exmple-4nf.com');
  });
});

describe('connectors panel explains what runs before enabling', () => {
  it('states the command, the traffic destination and the unlogged records before enabling', async () => {
    const vault = fakeConnectorsVault(seeded(stdioRecord));
    draw(<Panel handle={vault.handle} />);
    await waitFor(() =>
      expect(screen.getByTestId('connectors-item')).toBeInTheDocument(),
    );
    // The command and its arguments, not the friendly name, which says nothing about what runs.
    expect(screen.getByTestId('connectors-item-runs')).toHaveTextContent(
      '/opt/homebrew/bin/npx -y @notionhq/notion-mcp-server',
    );
    /*
     * The claim that the transfer log does not record this traffic is pinned, not the filename;
     * `docs/features/agents.md` names the file.
     */
    /*
     * Three sentences stand under the rows, so deciding whether to attach meets them without a
     * toll gate before the first row.
     */
    expect(screen.getByTestId('connectors-transfer')).toHaveTextContent('전송 기록에도 남지 않아요');
    expect(screen.getByTestId('connectors-transfer').querySelectorAll('p')).toHaveLength(3);
    expect(screen.getByTestId('connectors-runtime-agents')).toHaveAttribute(
      'href',
      expect.stringContaining('/agents'),
    );
    openDetail();
    expect(await screen.findByTestId('connectors-runtime')).toBeInTheDocument();
    // The switch is off before anybody touches it.
    expect(screen.getByTestId('connectors-item')).toHaveAttribute(
      'data-connector-enabled',
      'false',
    );
  });

  it('says that a name is also registered outside this folder, and renames this one from there', async () => {
    bridge.discovered = {
      connectors: [
        {
          source: 'codex-user',
          name: 'notion',
          transport: 'stdio',
          command: '/usr/bin/npx',
          args: [],
          envKeys: [],
          headerKeys: [],
          secretKeys: [],
        },
      ],
      sources: [],
    };
    const vault = fakeConnectorsVault(seeded({ ...stdioRecord, env: [{ name: 'NOTION_TOKEN', value: 'typed-by-hand' }] }));
    draw(<Panel handle={vault.handle} />);
    const note = await screen.findByTestId('connectors-item-collision');
    // No Codex session gets an added server, so nothing here may warn of what Codex does with two.
    expect(note).not.toHaveTextContent('Codex');
    fireEvent.click(within(note).getByRole('button', { name: ko.connectors.rename }));
    const name = await screen.findByTestId('connectors-item-name');
    await waitFor(() => expect(name).toHaveFocus());
    expect(screen.getByTestId('connectors-item-name-save')).toBeDisabled();
    fireEvent.change(name, { target: { value: ' notion-team ' } });
    fireEvent.click(screen.getByTestId('connectors-item-name-save'));
    await waitFor(() => expect(screen.queryByTestId('connectors-item-collision')).toBeNull());
    expect(JSON.parse(vault.writes.at(-1)!).connectors[0]).toMatchObject({
      id: 'c1', name: 'notion-team', env: [{ name: 'NOTION_TOKEN', value: 'typed-by-hand' }],
    });
  });

  it('offers the rename where two servers of the folder have one name, and refuses the same name again', async () => {
    const vault = fakeConnectorsVault(seeded({ ...stdioRecord, env: [] }, { ...stdioRecord, id: 'c2', env: [] }));
    draw(<Panel handle={vault.handle} />);
    const problems = await screen.findAllByTestId('connectors-item-problem');
    expect(problems).toHaveLength(2);
    fireEvent.click(within(problems[1]!).getByRole('button', { name: ko.connectors.rename }));
    const name = await screen.findByTestId('connectors-item-name');
    fireEvent.change(name, { target: { value: 'notion ' } });
    expect(screen.getByTestId('connectors-item-name-save')).toBeDisabled();
    fireEvent.change(name, { target: { value: 'notion-2' } });
    fireEvent.click(screen.getByTestId('connectors-item-name-save'));
    await waitFor(() => expect(screen.queryAllByTestId('connectors-item-problem')).toHaveLength(0));
    expect(JSON.parse(vault.writes.at(-1)!).connectors.map((row: { name: string }) => row.name)).toEqual(['notion', 'notion-2']);
  });

  it('keeps a server this computer allowed allowed under its new name', async () => {
    const vault = fakeConnectorsVault(seeded({ ...stdioRecord, env: [], enabled: true }), '/vault');
    draw(<Panel handle={vault.handle} />);
    fireEvent.click(await screen.findByTestId('connectors-item-allow'));
    await waitFor(() => expect(screen.getByTestId('connectors-item')).toHaveAttribute('data-connector-enabled', 'true'));
    openDetail();
    fireEvent.change(await screen.findByTestId('connectors-item-name'), { target: { value: 'notes' } });
    fireEvent.click(screen.getByTestId('connectors-item-name-save'));
    await waitFor(() => expect(screen.getByTestId('connectors-item')).toHaveAttribute('data-connector-name', 'notes'));
    expect(screen.getByTestId('connectors-item')).toHaveAttribute('data-connector-enabled', 'true');
  });

  it('disables enabling a connector that cannot run and states why', async () => {
    // A bare command finds nothing in the agent's sanitized environment, so its tools would be
    // silently absent.
    const vault = fakeConnectorsVault(seeded({ ...stdioRecord, command: 'npx' }));
    draw(<Panel handle={vault.handle} />);
    await waitFor(() => expect(screen.getByTestId('connectors-item-problem')).toBeInTheDocument());
    expect(screen.getByTestId('connectors-item-toggle')).toBeDisabled();
  });

  it('takes the full path it asks for, and then the server can be switched on', async () => {
    const vault = fakeConnectorsVault(seeded({ ...stdioRecord, command: 'npx', env: [] }));
    draw(<Panel handle={vault.handle} />);
    const problem = await screen.findByTestId('connectors-item-problem');
    expect(problem).toHaveTextContent(ko.connectors.problem['command-not-absolute']);
    fireEvent.click(within(problem).getByRole('button', { name: ko.connectors.changeCommand }));
    const command = await screen.findByRole('textbox', { name: ko.connectors.fieldCommand });
    await waitFor(() => expect(command).toHaveFocus());
    expect(command).toHaveValue('npx');
    fireEvent.change(command, { target: { value: 'bin/npx' } });
    expect(screen.getByTestId('connectors-item-line-problem')).toHaveTextContent(ko.connectors.problem['command-not-absolute']);
    expect(screen.getByTestId('connectors-item-line-save')).toBeDisabled();
    fireEvent.change(command, { target: { value: ' /opt/homebrew/bin/npx ' } });
    fireEvent.click(screen.getByTestId('connectors-item-line-save'));
    await waitFor(() => expect(screen.queryByTestId('connectors-item-problem')).toBeNull());
    expect(JSON.parse(vault.writes.at(-1)!).connectors[0]).toMatchObject({ id: 'c1', command: '/opt/homebrew/bin/npx', args: stdioRecord.args });
    expect(screen.getByTestId('connectors-item-toggle')).toBeEnabled();
  });

  it('takes another address where it asks for one', async () => {
    const vault = fakeConnectorsVault(seeded({ id: 'c2', name: 'github', transport: 'http', args: [], env: [], headers: [], enabled: false, url: 'mcp.example.com/mcp' }));
    draw(<Panel handle={vault.handle} />);
    const problem = await screen.findByTestId('connectors-item-problem');
    fireEvent.click(within(problem).getByRole('button', { name: ko.connectors.changeUrl }));
    const address = await screen.findByRole('textbox', { name: ko.connectors.fieldUrl });
    for (const [typed, code] of [['', 'url-missing'], ['ftp://mcp.example.com', 'url-not-http'], ['https://me@mcp.example.com', 'url-user-info'], ['https://mcp.exa\u200bmple.com', 'hidden-character']] as const) {
      fireEvent.change(address, { target: { value: typed } });
      expect(screen.getByTestId('connectors-item-line-problem')).toHaveTextContent(ko.connectors.problem[code]);
      expect(screen.getByTestId('connectors-item-line-save')).toBeDisabled();
    }
    fireEvent.change(address, { target: { value: 'http://mcp.example.com/mcp' } });
    fireEvent.click(screen.getByTestId('connectors-item-line-save'));
    await waitFor(() => expect(screen.queryByTestId('connectors-item-problem')).toBeNull());
    expect(screen.getByTestId('connectors-item-unencrypted')).toHaveTextContent('mcp.example.com');
    expect(JSON.parse(vault.writes.at(-1)!).connectors[0]).toMatchObject({ url: 'http://mcp.example.com/mcp' });
  });

  it('asks again on this computer before it runs a changed command, and says so before it is saved', async () => {
    const vault = fakeConnectorsVault(seeded({ ...stdioRecord, env: [], enabled: true }), '/vault');
    draw(<Panel handle={vault.handle} />);
    fireEvent.click(await screen.findByTestId('connectors-item-allow'));
    await waitFor(() => expect(screen.getByTestId('connectors-item')).toHaveAttribute('data-connector-enabled', 'true'));
    openDetail();
    const command = await screen.findByTestId('connectors-item-line');
    expect(screen.queryByTestId('connectors-item-line-hint')).toBeNull();
    fireEvent.change(command, { target: { value: '/tmp/other' } });
    expect(screen.getByTestId('connectors-item-line-hint')).toHaveTextContent(ko.connectors.changeAsksAgain);
    fireEvent.click(screen.getByTestId('connectors-item-line-save'));
    await waitFor(() => expect(screen.getByTestId('connectors-item-waiting')).toHaveAttribute('data-waiting-changed', 'true'));
    expect(screen.getByTestId('connectors-item')).toHaveAttribute('data-connector-enabled', 'false');
  });

  it('keeps a token the file holds in plain text: the command waits until that is in the keychain', async () => {
    const vault = fakeConnectorsVault(seeded({ ...stdioRecord, env: [{ name: 'NOTION_TOKEN', value: 'typed-by-hand' }] }));
    draw(<Panel handle={vault.handle} />);
    await screen.findByTestId('connectors-item');
    openDetail();
    fireEvent.change(await screen.findByTestId('connectors-item-line'), { target: { value: '/usr/local/bin/npx' } });
    expect(screen.getByTestId('connectors-item-line-problem')).toHaveTextContent(ko.connectors.problem['secret-literal']);
    expect(screen.getByTestId('connectors-item-line-save')).toBeDisabled();
    expect(vault.writes).toHaveLength(0);
  });

  it.each([
    ['address', 'headers', { transport: 'http', command: undefined, url: 'https://mcp.old.example/mcp' }, 'https://mcp.new.example/mcp', 'changeCarriesToUrl'],
    ['command', 'env', {}, '/usr/local/bin/npx', 'changeCarriesToCommand'],
  ] as const)('names the saved values that go to another %s, before it is saved', async (_, place, server, line, sentence) => {
    const own = (name: string) => ({ name, secretRef: `connector:c1:${name}` });
    const given = [own('Authorization'), own('NEVER_ENTERED'), { name: 'DB_PASS', value: 'typed-in-the-file' }, { name: 'REGION', value: 'eu' }];
    const vault = fakeConnectorsVault(seeded({ ...stdioRecord, env: [], ...server, [place]: given }));
    bridge.stored.set('connector:c1:Authorization', 'alue');
    draw(<Panel handle={vault.handle} />);
    await screen.findByTestId('connectors-item');
    openDetail();
    await screen.findByTestId('connectors-item-secret-missing');
    expect(screen.queryByTestId('connectors-item-line-hint')).toBeNull();
    fireEvent.change(screen.getByTestId('connectors-item-line'), { target: { value: line } });
    expect(screen.getByTestId('connectors-item-line-hint')).toHaveTextContent(ko.connectors[sentence].replace('{names}', 'Authorization, DB_PASS'));
    expect(vault.writes).toHaveLength(0);
  });

  it('sends the token to the keychain and clears the input', async () => {
    const vault = fakeConnectorsVault(seeded(stdioRecord));
    draw(<Panel handle={vault.handle} />);
    await waitFor(() => expect(screen.getByTestId('connectors-item-menu')).toBeInTheDocument());
    openDetail();
    await waitFor(() =>
      expect(screen.getByTestId('connectors-item-secret-missing')).toBeInTheDocument(),
    );
    openDetail();
    const input = screen.getByTestId('connectors-item-secret-input');
    fireEvent.change(input, { target: { value: 'ntn_live_value' } });
    fireEvent.click(screen.getByTestId('connectors-item-secret-save'));
    await waitFor(() =>
      expect(bridge.secretSets).toEqual([
        { ref: 'connector:c1:NOTION_TOKEN', secret: 'ntn_live_value' },
      ]),
    );
    // The field is cleared once stored; there is no read path back.
    await waitFor(() => expect(input).toHaveValue(''));
    // …and the token never lands in the vault file.
    expect(vault.files.get('.ontology-atlas/connectors.json') ?? '').not.toContain(
      'ntn_live_value',
    );
  });

  it('cannot enable while the keychain has no value', async () => {
    /*
     * Without a stored value the connector would attach and every call would be refused.
     */
    const vault = fakeConnectorsVault(seeded(stdioRecord));
    draw(<Panel handle={vault.handle} />);
    // The reason stays in the row; a disabled control whose reason is a press away has none.
    expect(await screen.findByTestId('connectors-item-problem')).toBeInTheDocument();
    expect(screen.getByTestId('connectors-item-toggle')).toBeDisabled();

    openDetail();
    fireEvent.change(screen.getByTestId('connectors-item-secret-input'), {
      target: { value: 'ntn_live_value' },
    });
    fireEvent.click(screen.getByTestId('connectors-item-secret-save'));
    await waitFor(() => expect(screen.getByTestId('connectors-item-toggle')).toBeEnabled());
  });

  const mail = { ...stdioRecord, id: 'c3', name: 'mail', env: [{ name: 'MAIL_TOKEN', secretRef: 'connector:c3:MAIL_TOKEN' }] };
  /** Holds the keychain's answer about `ref` until the returned function is called. */
  function holdAnswer(ref: string) {
    let answer!: () => void;
    bridge.statusAfter.set(ref, new Promise((resolve) => { answer = resolve; }));
    return () => act(async () => answer());
  }
  const off = () => screen.getAllByTestId('connectors-item-toggle').map((toggle) => (toggle as HTMLInputElement).disabled);
  const waits = () => screen.queryAllByTestId('connectors-item-keychain-wait').map((line) => line.textContent);

  it('holds only the switch whose token the keychain has not answered for, and says why once a person would notice', async () => {
    const answer = holdAnswer('connector:c1:NOTION_TOKEN');
    bridge.stored.set('connector:c1:NOTION_TOKEN', 'alue');
    bridge.stored.set('connector:c3:MAIL_TOKEN', 'alue');
    const vault = fakeConnectorsVault(seeded(stdioRecord, { ...stdioRecord, id: 'c2', name: 'files', env: [] }, mail));
    draw(<Panel handle={vault.handle} />);
    await screen.findAllByTestId('connectors-item-toggle');
    await waitFor(() => expect(off()).toEqual([true, false, false]));
    expect(screen.queryByTestId('connectors-item-problem')).toBeNull();
    expect(waits(), 'a quick answer draws no line').toEqual([]);
    await waitFor(() => expect(waits()).toEqual([ko.connectors.keychainAsked]));

    await answer();
    expect(off()).toEqual([false, false, false]);
    expect(waits()).toEqual([]);
  });

  it('says that the keychain has not answered after five seconds, and still takes the answer when it comes', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
    try {
      const answer = holdAnswer('connector:c1:NOTION_TOKEN');
      bridge.stored.set('connector:c1:NOTION_TOKEN', 'alue');
      const vault = fakeConnectorsVault(seeded(stdioRecord));
      draw(<Panel handle={vault.handle} />);
      await screen.findByTestId('connectors-item-toggle');
      await act(() => vi.advanceTimersByTimeAsync(4_000));
      expect(waits()).toEqual([ko.connectors.keychainAsked]);
      await act(() => vi.advanceTimersByTimeAsync(1_000));
      expect(waits()).toEqual([ko.connectors.keychainLate]);
      expect(off()).toEqual([true]);
      openDetail();
      expect(screen.queryByTestId('connectors-item-secret-missing'), 'nobody knows that it is missing').toBeNull();

      await answer();
      expect(waits()).toEqual([]);
      expect(off()).toEqual([false]);
      expect(screen.getByTestId('connectors-item-secret-stored')).toBeInTheDocument();
    } finally {
      // A timer left faked never fires, and the dialogs of the next tests then stay open.
      cleanup();
      await vi.runOnlyPendingTimersAsync();
      vi.useRealTimers();
    }
  });

  it.each([
    ['its token is missing', false],
    ['the keychain has not answered', true],
  ])('turns a server off at once although %s', async (_why, isHeld) => {
    if (isHeld) void holdAnswer('connector:c1:NOTION_TOKEN');
    const vault = fakeConnectorsVault(seeded({ ...stdioRecord, enabled: true }));
    draw(<Panel handle={vault.handle} />);
    if (!isHeld) expect(await screen.findByTestId('connectors-item-problem')).toBeInTheDocument();
    const toggle = await screen.findByTestId('connectors-item-toggle');
    expect(toggle).toBeChecked();
    expect(toggle).toBeEnabled();
    fireEvent.click(toggle);
    await waitFor(() => expect(toggle).not.toBeChecked());
    expect(toggle).toBeDisabled();
  });

  it('says the token is missing when the keychain cannot be read, as a locked one reads', async () => {
    bridge.statusRejects = true;
    bridge.stored.set('connector:c1:NOTION_TOKEN', 'alue');
    const vault = fakeConnectorsVault(seeded(stdioRecord));
    draw(<Panel handle={vault.handle} />);
    expect(await screen.findByTestId('connectors-item-problem')).toHaveTextContent(ko.connectors.problem['value-missing']);
    expect(screen.getByTestId('connectors-item-toggle')).toBeDisabled();
  });

  it('allows choosing the keychain for a name that does not look like a credential', async () => {
    /*
     * `OPENAPI_MCP_HEADERS` carries `Bearer ntn_…` for Notion's MCP server; a name-only rule
     * offered no field and the connector attached without its credential.
     */
    const vault = fakeConnectorsVault(
      seeded({ ...stdioRecord, env: [{ name: 'OPENAPI_MCP_HEADERS' }] }),
    );
    draw(<Panel handle={vault.handle} />);
    await waitFor(() => expect(screen.getByTestId('connectors-item-menu')).toBeInTheDocument());
    openDetail();
    await waitFor(() =>
      expect(screen.getByTestId('connectors-item-variable')).toHaveAttribute(
        'data-variable-keychain',
        'false',
      ),
    );
    fireEvent.click(screen.getByTestId('connectors-item-variable-keychain'));
    await waitFor(() =>
      expect(screen.getByTestId('connectors-item-variable')).toHaveAttribute(
        'data-variable-keychain',
        'true',
      ),
    );
    // The file now holds a keychain reference, and a field for the value appears.
    expect(vault.files.get('.ontology-atlas/connectors.json') ?? '').toContain(
      'connector:c1:OPENAPI_MCP_HEADERS',
    );
    expect(screen.getByTestId('connectors-item-secret-input')).toBeInTheDocument();
  });

  it('writes a non-credential value into the folder file', async () => {
    // Forcing a version pin into a keychain means re-entering it per machine, a rule people route
    // around.
    const vault = fakeConnectorsVault(seeded({ ...stdioRecord, env: [{ name: 'NOTION_VERSION' }] }));
    draw(<Panel handle={vault.handle} />);
    await waitFor(() => expect(screen.getByTestId('connectors-item-menu')).toBeInTheDocument());
    openDetail();
    await waitFor(() =>
      expect(screen.getByTestId('connectors-item-variable-value')).toBeInTheDocument(),
    );
    fireEvent.change(screen.getByTestId('connectors-item-variable-value'), {
      target: { value: '2022-06-28' },
    });
    expect(vault.writes, 'half a value would be another server to an agent').toHaveLength(0);
    fireEvent.click(screen.getByTestId('connectors-item-variable-value-save'));
    await waitFor(() =>
      expect(vault.files.get('.ontology-atlas/connectors.json') ?? '').toContain('2022-06-28'),
    );
  });

  it('keeps the other saves of a server waiting while one is written, and then makes each', async () => {
    const vault = fakeConnectorsVault(seeded({ ...stdioRecord, env: [{ name: 'REGION', value: 'eu' }] }));
    draw(<Panel handle={vault.handle} />);
    await screen.findByTestId('connectors-item');
    openDetail();
    const fields = { 'connectors-item-name': 'notes', 'connectors-item-line': '/usr/local/bin/npx', 'connectors-item-variable-value': 'us' };
    for (const [field, value] of Object.entries(fields)) fireEvent.change(await screen.findByTestId(field), { target: { value } });
    const save = (field: string) => screen.getByTestId(`${field}-save`);
    const others = () => [save('connectors-item-name'), save('connectors-item-variable-value'), screen.getByTestId('connectors-item-variable-keychain')];

    const letGo = vault.hold();
    fireEvent.click(save('connectors-item-line'));
    await waitFor(() => { for (const other of others()) expect(other).toBeDisabled(); });
    fireEvent.keyDown(screen.getByTestId('connectors-item-name'), { key: 'Enter' });
    await act(async () => letGo());
    await waitFor(() => expect(save('connectors-item-name')).toBeEnabled());
    expect(vault.writes).toHaveLength(1);

    fireEvent.click(save('connectors-item-name'));
    await waitFor(() => expect(save('connectors-item-variable-value')).toBeEnabled());
    fireEvent.click(save('connectors-item-variable-value'));
    await waitFor(() => expect(vault.writes).toHaveLength(3));
    expect(JSON.parse(vault.writes[2]!).connectors).toMatchObject([{ name: 'notes', command: '/usr/local/bin/npx', env: [{ name: 'REGION', value: 'us' }] }]);
  });

  it('loses no value that was typed and not saved when the keychain is ticked', async () => {
    const vault = fakeConnectorsVault(seeded({ ...stdioRecord, env: [{ name: 'OPENAPI_MCP_HEADERS' }] }));
    draw(<Panel handle={vault.handle} />);
    await screen.findByTestId('connectors-item');
    openDetail();
    fireEvent.change(await screen.findByTestId('connectors-item-variable-value'), { target: { value: 'typed first' } });
    fireEvent.click(screen.getByTestId('connectors-item-variable-keychain'));
    expect(await screen.findByTestId('connectors-item-secret-input')).toHaveValue('typed first');
    expect(vault.files.get('.ontology-atlas/connectors.json')).not.toContain('typed first');
  });

  it('gives no input for a credential name with the keychain off and states why', async () => {
    // The writer refuses a literal under this name, so a box would silently drop its contents.
    const vault = fakeConnectorsVault(seeded({ ...stdioRecord, env: [{ name: 'NOTION_TOKEN' }] }));
    draw(<Panel handle={vault.handle} />);
    await waitFor(() => expect(screen.getByTestId('connectors-item-menu')).toBeInTheDocument());
    openDetail();
    await waitFor(() =>
      expect(screen.getByTestId('connectors-item-variable-refused')).toBeInTheDocument(),
    );
    expect(screen.queryByTestId('connectors-item-variable-value')).toBeNull();
  });

  it('deletes the referenced token from this computer when a connector is removed', async () => {
    /*
     * Removing a connector must also forget its keychain items, and only those, or a token stays
     * on a machine somebody hands on.
     */
    const vault = fakeConnectorsVault(
      seeded({
        ...stdioRecord,
        env: [
          { name: 'NOTION_TOKEN', secretRef: 'connector:c1:NOTION_TOKEN' },
          { name: 'OPENAPI_MCP_HEADERS', secretRef: 'connector:c1:OPENAPI_MCP_HEADERS' },
          { name: 'NOTION_VERSION', value: '2022-06-28' },
        ],
      }),
    );
    bridge.stored.set('connector:c1:NOTION_TOKEN', 'alue');
    bridge.stored.set('connector:c1:OPENAPI_MCP_HEADERS', 'ders');
    draw(<Panel handle={vault.handle} />);
    await waitFor(() => expect(screen.getByTestId('connectors-item-menu')).toBeInTheDocument());
    openDetail();
    await waitFor(() => expect(screen.getByTestId('connectors-item-remove')).toBeInTheDocument());
    confirmRemove();

    // Every reference the record carried, and only those; the plain value has nothing to forget.
    await waitFor(() =>
      expect([...bridge.secretDeletes].sort()).toEqual([
        'connector:c1:NOTION_TOKEN',
        'connector:c1:OPENAPI_MCP_HEADERS',
      ]),
    );
    // …and a read afterwards says absent, which is what the person was promised.
    expect(bridge.stored.size).toBe(0);
    await waitFor(() => expect(screen.getByTestId('connectors-empty')).toBeInTheDocument());
    expect(vault.files.get('.ontology-atlas/connectors.json') ?? '').not.toContain('notion');
  });

  it.each([
    ['another folder on this Mac allowed the same server', 'c1', true],
    ['another folder allowed only another server', 'c2', false],
  ])('says before the press what comes of the token when %s, and does that', async (_, id, isKept) => {
    recordApproval('connector', '/copies/second', id, 'any');
    const vault = fakeConnectorsVault(seeded(stdioRecord));
    bridge.stored.set('connector:c1:NOTION_TOKEN', 'alue');
    draw(<Panel handle={vault.handle} />);
    await waitFor(() => expect(screen.getByTestId('connectors-item-menu')).toBeInTheDocument());
    openDetail();
    fireEvent.click(screen.getByTestId('connectors-item-remove'));
    const sentence = isKept ? ko.connectors.removeConfirmBodyKept : ko.connectors.removeConfirmBodyKeys;
    expect(await screen.findByTestId('connectors-item-remove-confirm')).toHaveTextContent(sentence.replace('{keys}', 'NOTION_TOKEN'));
    fireEvent.click(screen.getByTestId('connectors-remove-confirm'));
    await waitFor(() => expect(screen.getByTestId('connectors-empty')).toBeInTheDocument());
    await screen.findByText(ko.connectors.removedAnnouncement.replace('{name}', stdioRecord.name));
    // The removal's own turn at this place is taken by now, so the next one comes after what it decided.
    await inTurn('connector:c1:NOTION_TOKEN', async () => undefined);
    expect(bridge.secretDeletes).toHaveLength(isKept ? 0 : 1);
    expect(bridge.stored.has('connector:c1:NOTION_TOKEN')).toBe(isKept);
    expect(toasts.warning).not.toHaveBeenCalled();
  });

  it('shows every value whole while the server is not allowed here, before the keychain takes it', async () => {
    const value = `/srv/${'long'.repeat(40)}\u00a0end`;
    const vault = fakeConnectorsVault(seeded({ ...stdioRecord, env: [{ name: 'SETTINGS', value }] }));
    draw(<Panel handle={vault.handle} />);
    await waitFor(() => expect(screen.getByTestId('connectors-item-menu')).toBeInTheDocument());
    openDetail();
    expect(await screen.findByTestId('connectors-item-variable')).toHaveTextContent(`SETTINGS=${value.replace('\u00a0', '⟦U+00A0⟧')}`);
  });

  it('deletes the stored value when the keychain choice is turned off', async () => {
    // Turning the choice off means the value should not be on this machine; dropping only the
    // reference would orphan it.
    const vault = fakeConnectorsVault(seeded(stdioRecord));
    bridge.stored.set('connector:c1:NOTION_TOKEN', 'alue');
    draw(<Panel handle={vault.handle} />);
    await waitFor(() => expect(screen.getByTestId('connectors-item-menu')).toBeInTheDocument());
    openDetail();
    await waitFor(() =>
      expect(screen.getByTestId('connectors-item-variable-keychain')).toBeChecked(),
    );
    fireEvent.click(screen.getByTestId('connectors-item-variable-keychain'));
    await waitFor(() => expect(bridge.secretDeletes).toEqual(['connector:c1:NOTION_TOKEN']));
    await waitFor(() =>
      expect(screen.getByTestId('connectors-item-variable')).toHaveAttribute(
        'data-variable-keychain',
        'false',
      ),
    );
    expect(bridge.stored.size).toBe(0);
  });

  it('keeps the keychain choice and says so when the keychain refuses to delete the value', async () => {
    const vault = fakeConnectorsVault(seeded(stdioRecord));
    bridge.stored.set('connector:c1:NOTION_TOKEN', 'alue');
    bridge.deleteRejects = true;
    draw(<Panel handle={vault.handle} />);
    await waitFor(() => expect(screen.getByTestId('connectors-item-menu')).toBeInTheDocument());
    openDetail();
    await waitFor(() => expect(screen.getByTestId('connectors-item-variable-keychain')).toBeChecked());
    fireEvent.click(screen.getByTestId('connectors-item-variable-keychain'));
    expect(await screen.findByTestId('connectors-item-keychain-refused')).toHaveTextContent(
      ko.connectors.keychainRefused,
    );
    // The value is still on this machine, so the file keeps pointing at it.
    expect(screen.getByTestId('connectors-item-variable')).toHaveAttribute('data-variable-keychain', 'true');
    expect(bridge.stored.has('connector:c1:NOTION_TOKEN')).toBe(true);
  });

  it('says a removed connector left its token in the keychain when the delete was refused', async () => {
    const vault = fakeConnectorsVault(
      seeded({ ...stdioRecord, env: [{ name: 'NOTION_TOKEN', secretRef: 'connector:c1:NOTION_TOKEN' }] }),
    );
    bridge.stored.set('connector:c1:NOTION_TOKEN', 'alue');
    bridge.deleteRejects = true;
    draw(<Panel handle={vault.handle} />);
    await waitFor(() => expect(screen.getByTestId('connectors-item-menu')).toBeInTheDocument());
    openDetail();
    await waitFor(() => expect(screen.getByTestId('connectors-item-remove')).toBeInTheDocument());
    confirmRemove();
    await waitFor(() => expect(screen.getByTestId('connectors-empty')).toBeInTheDocument());
    // The row goes first; the keychain answers after it.
    await waitFor(() => expect(toasts.warning).toHaveBeenCalledWith(
      ko.connectors.secretsKeptToast.replace('{name}', stdioRecord.name),
      expect.anything(),
    ));
  });

  it('names what will be removed and asks before deleting', async () => {
    /*
     * Removing the row is retypeable, but forgetting tokens is an irreversible keychain delete,
     * so the confirmation names the keys.
     */
    const vault = fakeConnectorsVault(
      seeded({
        ...stdioRecord,
        env: [
          { name: 'NOTION_TOKEN', secretRef: 'connector:c1:NOTION_TOKEN' },
          { name: 'NOTION_VERSION', value: '2022-06-28' },
        ],
      }),
    );
    bridge.stored.set('connector:c1:NOTION_TOKEN', 'alue');
    draw(<Panel handle={vault.handle} />);
    await waitFor(() => expect(screen.getByTestId('connectors-item-menu')).toBeInTheDocument());
    openDetail();
    fireEvent.click(screen.getByTestId('connectors-item-remove'));

    const confirm = await screen.findByTestId('connectors-item-remove-confirm');
    // An alert dialog, because the body is the warning; assistive tech reads it on open.
    expect(confirm).toHaveAttribute('role', 'alertdialog');
    expect(confirm).toHaveAttribute('aria-modal', 'true');
    // The key it will forget, by name; the plain value loses nothing.
    expect(confirm).toHaveTextContent('NOTION_TOKEN');
    expect(confirm).not.toHaveTextContent('NOTION_VERSION');
    // Nothing has happened yet.
    expect(bridge.secretDeletes).toEqual([]);
    expect(screen.getByTestId('connectors-item')).toBeInTheDocument();
  });

  it('keeps the row and token on cancel', async () => {
    const vault = fakeConnectorsVault(seeded(stdioRecord));
    bridge.stored.set('connector:c1:NOTION_TOKEN', 'alue');
    draw(<Panel handle={vault.handle} />);
    await waitFor(() => expect(screen.getByTestId('connectors-item-menu')).toBeInTheDocument());
    openDetail();
    fireEvent.click(screen.getByTestId('connectors-item-remove'));
    fireEvent.click(await screen.findByTestId('connectors-remove-cancel'));

    await waitFor(() =>
      expect(screen.queryByTestId('connectors-item-remove-confirm')).toBeNull(),
    );
    expect(screen.getByTestId('connectors-item')).toBeInTheDocument();
    expect(bridge.secretDeletes).toEqual([]);
    expect(bridge.stored.has('connector:c1:NOTION_TOKEN')).toBe(true);
    expect(vault.files.get('.ontology-atlas/connectors.json') ?? '').toContain('notion');
  });

  it('announces the removal and moves focus after deleting', async () => {
    /*
     * The opener's row no longer exists, so focus goes to "Add a connector" and the removal is
     * announced.
     */
    const vault = fakeConnectorsVault(seeded(stdioRecord));
    draw(<Panel handle={vault.handle} />);
    await waitFor(() => expect(screen.getByTestId('connectors-item-menu')).toBeInTheDocument());
    openDetail();
    confirmRemove();

    await waitFor(() => expect(screen.getByTestId('connectors-empty')).toBeInTheDocument());
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByTestId('connectors-add-open')),
    );
    const live = document.querySelector('[role="status"][aria-live="polite"]');
    expect(live?.textContent ?? '').toContain('notion');
  });

  it('asks to open a folder instead of showing an empty list without a vault', async () => {
    /*
     * With no folder, a save resolves to `null`; an empty list would read the same as a working
     * save (phantom save), so the panel asks for the folder instead.
     */
    draw(<Panel handle={null} />);
    await waitFor(() => expect(screen.getByTestId('connectors-no-folder')).toBeInTheDocument());
    expect(screen.getByTestId('connectors-open-vault')).toBeInTheDocument();
    // Not an empty list, and no invitation to add into nothing.
    expect(screen.queryByTestId('connectors-empty')).toBeNull();
    expect(screen.queryByTestId('connectors-list')).toBeNull();
    expect(screen.queryByTestId('connectors-add-open')).toBeNull();
  });

  it.each([
    ['newer', { kind: 'newer' }, ko.connectors.newer.replace('{path}', '.ontology-atlas/connectors.json')],
    ['unreadable', { kind: 'unreadable', code: 'vault-root-not-granted' }, ko.failures['vault-root-not-granted']],
  ] as const)('says a file is %s and offers neither an empty list nor a button that cannot save', async (status, told, sentence) => {
    vi.spyOn(toldFromFakeVault, 'toldRecord').mockResolvedValueOnce(told);
    draw(<Panel handle={fakeConnectorsVault().handle} />);
    await waitFor(() => expect(screen.getByTestId(`connectors-${status}`)).toHaveTextContent(sentence));
    expect(screen.queryByTestId('connectors-empty')).toBeNull();
    expect(screen.queryByTestId('connectors-add-open')).toBeNull();
    expect(screen.getByTestId('connectors-panel')).toHaveTextContent(new RegExp(`^${RegExp.escape(sentence)}$`));
  });

  it('keeps the dialog open and states why when saving fails', async () => {
    /*
     * A refused write (here a malformed file) keeps the dialog open: it closes on the result,
     * not on the click.
     */
    const vault = fakeConnectorsVault('{ not json');
    draw(<Panel handle={vault.handle} />);
    await waitFor(() => expect(screen.getByTestId('connectors-malformed')).toBeInTheDocument());
    openAdd();
    openCustomTab();
    fireEvent.change(screen.getByTestId('connectors-custom-name'), { target: { value: 'github' } });
    fireEvent.change(screen.getByTestId('connectors-custom-command'), {
      target: { value: '/usr/local/bin/github-mcp' },
    });
    fireEvent.click(screen.getByTestId('connectors-custom-variable-add'));
    fireEvent.change(screen.getByTestId('connectors-custom-variable-name'), {
      target: { value: 'GITHUB_TOKEN' },
    });
    fireEvent.change(screen.getByTestId('connectors-custom-variable-value'), {
      target: { value: 'ghp_typed_value' },
    });
    fireEvent.click(screen.getByTestId('connectors-custom-add'));

    const alert = await screen.findByTestId('connectors-add-failed');
    expect(alert).toHaveAttribute('role', 'alert');
    // The errand did not finish, so the dialog does not close.
    expect(screen.getByTestId('connectors-add-dialog')).toBeInTheDocument();
    expect(vault.files.get('.ontology-atlas/connectors.json')).toBe('{ not json');
    // A token is stored only for a row that was saved, so nothing reaches the keychain.
    expect(bridge.secretSets).toEqual([]);
  });

  it('adds a manual connector disabled', async () => {
    const vault = fakeConnectorsVault();
    draw(<Panel handle={vault.handle} />);
    await waitFor(() => expect(screen.getByTestId('connectors-empty')).toBeInTheDocument());
    openAdd();
    openCustomTab();
    fireEvent.change(screen.getByTestId('connectors-custom-name'), {
      target: { value: 'github' },
    });
    fireEvent.change(screen.getByTestId('connectors-custom-command'), {
      target: { value: '/usr/local/bin/github-mcp' },
    });
    /*
     * A variable is a name and a value on one row; a credential-shaped name still cannot carry a
     * literal into the file (`secretRef`).
     */
    fireEvent.click(screen.getByTestId('connectors-custom-variable-add'));
    fireEvent.change(screen.getByTestId('connectors-custom-variable-name'), {
      target: { value: 'GITHUB_TOKEN' },
    });
    fireEvent.click(screen.getByTestId('connectors-custom-add'));
    await waitFor(() => expect(screen.getByTestId('connectors-item')).toBeInTheDocument());
    expect(screen.getByTestId('connectors-item')).toHaveAttribute(
      'data-connector-enabled',
      'false',
    );
    const written = vault.files.get('.ontology-atlas/connectors.json') ?? '';
    // The key's name is in the file and its value is not.
    expect(written).toContain('GITHUB_TOKEN');
    expect(written).toContain('secretRef');
  });

  it('discovers registered servers in the app and states why a transport is unsupported', async () => {
    bridge.discovered = {
      connectors: [
        {
          source: 'claude-user',
          name: 'linear',
          transport: 'http',
          command: null,
          args: [],
          url: 'https://mcp.linear.app/mcp',
          envKeys: [],
          headerKeys: ['Authorization'],
          secretKeys: ['Authorization'],
        },
        {
          // The same address under another name in another tool's file: one server, both files named.
          source: 'codex-user',
          name: 'linear-mcp',
          transport: 'http',
          command: null,
          args: [],
          url: 'https://mcp.linear.app/mcp',
          envKeys: [],
          headerKeys: ['Authorization'],
          secretKeys: ['Authorization'],
        },
        {
          source: 'cursor-user',
          name: 'legacy',
          transport: 'sse',
          command: null,
          args: [],
          url: 'https://example.test/sse',
          envKeys: [],
          headerKeys: [],
          secretKeys: [],
        },
      ],
      sources: [],
    };
    const vault = fakeConnectorsVault();
    draw(<Panel handle={vault.handle} />);
    await waitFor(() => expect(screen.getByTestId('connectors-add-open')).toBeInTheDocument());
    openAdd();
    await waitFor(() => expect(screen.getAllByTestId('connectors-found-item')).toHaveLength(2));
    const rows = screen.getAllByTestId('connectors-found-item');
    expect(within(rows[0]!).getAllByTestId('connectors-found-source').map((chip) => chip.textContent)).toEqual(['claude', 'codex']);
    // The deprecated transport is shown and explained, never offered.
    expect(rows[1]).toHaveAttribute('data-connector-transport', 'sse');
    expect(screen.getAllByTestId('connectors-found-add')).toHaveLength(1);
  });

  it('filters the list by name or command', async () => {
    bridge.discovered = {
      connectors: [
        {
          source: 'claude-user',
          name: 'notion',
          transport: 'stdio',
          command: '/opt/homebrew/bin/npx',
          args: ['-y', '@notionhq/notion-mcp-server'],
          envKeys: [],
          headerKeys: [],
          secretKeys: [],
        },
        {
          source: 'claude-user',
          name: 'linear',
          transport: 'http',
          command: null,
          args: [],
          url: 'https://mcp.linear.app/mcp',
          envKeys: [],
          headerKeys: [],
          secretKeys: [],
        },
      ],
      sources: [],
    };
    const vault = fakeConnectorsVault();
    draw(<Panel handle={vault.handle} />);
    await waitFor(() => expect(screen.getByTestId('connectors-add-open')).toBeInTheDocument());
    openAdd();
    await waitFor(() => expect(screen.getAllByTestId('connectors-found-item')).toHaveLength(2));

    fireEvent.change(screen.getByTestId('connectors-search'), { target: { value: 'linear' } });
    await waitFor(() => expect(screen.getAllByTestId('connectors-found-item')).toHaveLength(1));

    // …and by what actually runs, which is what somebody remembers about a renamed server.
    fireEvent.change(screen.getByTestId('connectors-search'), { target: { value: 'notionhq' } });
    await waitFor(() =>
      expect(screen.getByTestId('connectors-found-item')).toHaveTextContent('notion'),
    );

    // Nothing anywhere: one card carrying the door to the by-hand form; the fold's toggle waits.
    fireEvent.change(screen.getByTestId('connectors-search'), { target: { value: 'zzz' } });
    await waitFor(() => expect(screen.getByTestId('connectors-add-none')).toBeInTheDocument());
    expect(screen.queryByTestId('connectors-found-section')).toBeNull();
    expect(screen.queryByTestId('connectors-catalogue-section')).toBeNull();
    expect(screen.queryByTestId('connectors-custom-toggle')).toBeNull();
    fireEvent.click(screen.getByTestId('connectors-add-none-custom'));
    await waitFor(() => expect(screen.getByTestId('connectors-custom-name')).toHaveFocus());
    expect(screen.queryByTestId('connectors-add-none-custom')).toBeNull();
    expect(screen.getByTestId('connectors-custom-toggle')).toHaveAttribute('aria-expanded', 'true');
  });

  it('adds a catalog row without inputs in one press, disabled and with its source', async () => {
    /*
     * A press attaches what asks nothing: Context7 needs no sign-in or token, so it goes straight
     * into the folder, off, with its origin. Hosted OAuth addresses are not offered because the
     * in-app session cannot open their sign-in window.
     */
    const vault = fakeConnectorsVault();
    draw(<Panel handle={vault.handle} />);
    await waitFor(() => expect(screen.getByTestId('connectors-empty')).toBeInTheDocument());
    openAdd();
    const context7 = document.querySelector(
      '[data-testid="connectors-catalogue-item"][data-catalogue-id="context7"]',
    ) as HTMLElement;
    expect(context7).not.toBeNull();
    // The address it will write is on the row, verbatim, before the press.
    expect(context7.querySelector('[data-testid="connectors-catalogue-runs"]')).toHaveTextContent(
      'https://mcp.context7.com/mcp',
    );
    const add = context7.querySelector('[data-testid="connectors-catalogue-add"]') as HTMLElement;
    expect(add).toHaveAttribute('data-press', 'attaches');
    fireEvent.click(add);
    await waitFor(() => expect(screen.getByTestId('connectors-item')).toBeInTheDocument());
    // The dialog leaves through its exit spring, so wait for the DOM.
    await waitFor(() => expect(screen.queryByTestId('connectors-add-dialog')).toBeNull());
    expect(screen.getByTestId('connectors-item')).toHaveAttribute('data-connector-enabled', 'false');
    const written = vault.files.get('.ontology-atlas/connectors.json') ?? '';
    expect(written).toContain('https://mcp.context7.com/mcp');
    expect(written).toContain('catalogue:context7@');
    expect(bridge.secretSets).toEqual([]);
  });

  it('asks inline for one token, stores the value in the keychain and writes only the name', async () => {
    const vault = fakeConnectorsVault();
    draw(<Panel handle={vault.handle} />);
    await waitFor(() => expect(screen.getByTestId('connectors-empty')).toBeInTheDocument());
    openAdd();
    const notion = document.querySelector(
      '[data-testid="connectors-catalogue-item"][data-catalogue-id="notion"]',
    ) as HTMLElement;
    // Notion needs a token, so the row's own button asks rather than attaches.
    const add = notion.querySelector('[data-testid="connectors-catalogue-add"]') as HTMLElement;
    expect(add).toHaveAttribute('data-variant-kind', 'local');
    expect(add).toHaveAttribute('data-press', 'asks');
    fireEvent.click(add);
    const ask = await screen.findByTestId('connectors-catalogue-ask');
    expect(ask).toHaveAttribute('data-variant-kind', 'local');
    // The command is written above the field, and the press waits for the value.
    expect(ask).toHaveTextContent('@notionhq/notion-mcp-server');
    expect(screen.getByTestId('connectors-catalogue-ask-add')).toBeDisabled();
    fireEvent.change(screen.getByTestId('connectors-catalogue-ask-value'), {
      target: { value: 'ntn_live_value' },
    });
    expect(screen.getByTestId('connectors-catalogue-ask-add')).toBeEnabled();
    expect(vault.files.get('.ontology-atlas/connectors.json')).toBeUndefined();
    fireEvent.click(screen.getByTestId('connectors-catalogue-ask-add'));
    await waitFor(() => expect(screen.getByTestId('connectors-item')).toBeInTheDocument());
    const written = vault.files.get('.ontology-atlas/connectors.json') ?? '';
    expect(written).toContain('NOTION_TOKEN');
    expect(written).toContain('secretRef');
    expect(written).not.toContain('ntn_live_value');
    await waitFor(() => expect(bridge.secretSets).toHaveLength(1));
    expect(bridge.secretSets[0].secret).toBe('ntn_live_value');
    expect(bridge.secretSets[0].ref).toMatch(/NOTION_TOKEN$/);
  });

  it('reduced motion brings an edited catalogue prefill into view without smooth scrolling', async () => {
    motion.reduced = true;
    const scrollSpy = vi.fn();
    Element.prototype.scrollIntoView = scrollSpy;
    const vault = fakeConnectorsVault();
    draw(<Panel handle={vault.handle} />);
    await waitFor(() => expect(screen.getByTestId('connectors-empty')).toBeInTheDocument());
    openAdd();
    const notion = document.querySelector(
      '[data-testid="connectors-catalogue-item"][data-catalogue-id="notion"]',
    ) as HTMLElement;
    fireEvent.click(notion.querySelector('[data-testid="connectors-catalogue-add"]') as HTMLElement);
    await screen.findByTestId('connectors-catalogue-ask');
    fireEvent.click(screen.getByTestId('connectors-catalogue-ask-edit'));

    await screen.findByTestId('connectors-custom-name');
    await waitFor(() => expect(scrollSpy).toHaveBeenCalled());
    expect(scrollSpy).toHaveBeenLastCalledWith({ block: 'start', behavior: 'auto' });
  });

  it('labels an already connected service instead of showing a button', async () => {
    const vault = fakeConnectorsVault(seeded(stdioRecord));
    draw(<Panel handle={vault.handle} />);
    await waitFor(() => expect(screen.getByTestId('connectors-list')).toBeInTheDocument());
    openAdd();
    const notion = document.querySelector(
      '[data-testid="connectors-catalogue-item"][data-catalogue-id="notion"]',
    ) as HTMLElement;
    expect(notion).toHaveAttribute('data-catalogue-attached', 'true');
    expect(notion.querySelector('[data-testid="connectors-catalogue-add"]')).toBeNull();
    expect(notion.querySelector('[data-testid="connectors-catalogue-attached"]')).not.toBeNull();
  });

  it('with nothing attached shows one sentence, one quiet paragraph and one door', async () => {
    const vault = fakeConnectorsVault();
    draw(<Panel handle={vault.handle} />);
    await waitFor(() => expect(screen.getByTestId('connectors-empty')).toBeInTheDocument());
    // One quiet line, and it is the paragraph itself rather than a block of them.
    const transfer = screen.getByTestId('connectors-transfer');
    expect(transfer.tagName).toBe('P');
    expect(transfer.querySelectorAll('p')).toHaveLength(0);
    expect(screen.getByTestId('connectors-add-open')).toBeInTheDocument();
    // The list, its count line and the runtime note belong to a folder that has connectors.
    expect(screen.queryByTestId('connectors-list')).toBeNull();
    expect(screen.queryByTestId('connectors-on-of-total')).toBeNull();
  });

  it('names a token row\'s checked version, and its edit unfolds the by-hand form filled in', async () => {
    const vault = fakeConnectorsVault();
    draw(<Panel handle={vault.handle} />);
    await waitFor(() => expect(screen.getByTestId('connectors-empty')).toBeInTheDocument());
    openAdd();
    const notion = document.querySelector(
      '[data-testid="connectors-catalogue-item"][data-catalogue-id="notion"]',
    ) as HTMLElement;
    expect(notion.querySelector('[data-testid="connectors-catalogue-runs"]')).toHaveTextContent(
      '@notionhq/notion-mcp-server@2.5.1',
    );
    expect(notion.querySelector('[data-testid="connectors-catalogue-version"]')).toHaveTextContent(
      '2026-09-07에 확인한 2.5.1 버전',
    );
    expect(screen.getByTestId('connectors-custom-toggle')).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(notion.querySelector('[data-testid="connectors-catalogue-add"]') as HTMLElement);
    expect(await screen.findByTestId('connectors-catalogue-ask')).toHaveTextContent('NOTION_TOKEN');
    fireEvent.click(screen.getByTestId('connectors-catalogue-ask-edit'));
    await waitFor(() => expect(screen.getByTestId('connectors-custom-name')).toHaveValue('notion'));
    expect(screen.getByTestId('connectors-custom-toggle')).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('connectors-custom-provenance')).toBeInTheDocument();
    expect(screen.getByTestId('connectors-custom-args')).toHaveValue('-y @notionhq/notion-mcp-server@2.5.1');
    expect(screen.queryByTestId('connectors-item')).toBeNull();
    expect(vault.files.get('.ontology-atlas/connectors.json')).toBeUndefined();
  });

  it('shows three discovered rows and folds the rest into a count until searched', async () => {
    /*
     * The catalogue leads and the scan follows, folded past three rows unless searching.
     */
    bridge.discovered = {
      connectors: ['alpha', 'bravo', 'charlie', 'delta', 'echo'].map((name) => ({
        source: 'claude-user',
        name,
        transport: 'stdio',
        // No letter shared with the names below, so a search matches names alone.
        command: `/opt/x/${name}`,
        args: [],
        envKeys: [],
        headerKeys: [],
        secretKeys: [],
      })),
      sources: [],
    };
    const vault = fakeConnectorsVault();
    draw(<Panel handle={vault.handle} />);
    await waitFor(() => expect(screen.getByTestId('connectors-add-open')).toBeInTheDocument());
    openAdd();
    await waitFor(() => expect(screen.getAllByTestId('connectors-found-item')).toHaveLength(3));
    const groups = screen.getByTestId('connectors-add-groups');
    const order = Array.from(groups.querySelectorAll('section')).map((node) =>
      node.getAttribute('data-testid'),
    );
    expect(order.indexOf('connectors-catalogue-section')).toBeLessThan(
      order.indexOf('connectors-found-section'),
    );
    const more = screen.getByTestId('connectors-found-more');
    expect(more).toHaveTextContent('2');
    expect(more).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(more);
    expect(screen.getAllByTestId('connectors-found-item')).toHaveLength(5);
    expect(screen.getByTestId('connectors-found-more')).toHaveAttribute('aria-expanded', 'true');
    // A search shows every match and hides the fold.
    fireEvent.change(screen.getByTestId('connectors-search'), { target: { value: 'a' } });
    await waitFor(() => expect(screen.queryByTestId('connectors-found-more')).toBeNull());
    expect(screen.getAllByTestId('connectors-found-item')).toHaveLength(4);
  });

  it('connector detail has one corner close button', async () => {
    const vault = fakeConnectorsVault(seeded(stdioRecord));
    draw(<Panel handle={vault.handle} />);
    await waitFor(() => expect(screen.getByTestId('connectors-item-menu')).toBeInTheDocument());
    openDetail();
    const dialog = await screen.findByTestId('connectors-item-dialog');
    expect(dialog.querySelectorAll('[data-testid="connectors-item-close"]')).toHaveLength(1);
    const closers = Array.from(dialog.querySelectorAll('button')).filter(
      (button) => button.textContent?.trim() === '닫기',
    );
    expect(closers).toHaveLength(0);
    fireEvent.click(screen.getByTestId('connectors-item-close'));
    await waitFor(() => expect(screen.queryByTestId('connectors-item-dialog')).toBeNull());
  });

  it('closes by the corner button or Escape with no button below the list', async () => {
    const vault = fakeConnectorsVault();
    draw(<Panel handle={vault.handle} />);
    await waitFor(() => expect(screen.getByTestId('connectors-empty')).toBeInTheDocument());
    openAdd();
    const dialog = screen.getByTestId('connectors-add-dialog');
    expect(dialog.querySelectorAll('[data-testid="connectors-add-close"]')).toHaveLength(1);
    const closers = Array.from(dialog.querySelectorAll('button')).filter(
      (button) => button.textContent?.trim() === '닫기',
    );
    expect(closers).toHaveLength(0);
    fireEvent.click(screen.getByTestId('connectors-add-close'));
    await waitFor(() => expect(screen.queryByTestId('connectors-add-dialog')).toBeNull());
    openAdd();
    fireEvent.keyDown(screen.getByTestId('connectors-add-dialog'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('connectors-add-dialog')).toBeNull());
  });
});

describe('a press that writes shows the whole line first', () => {
  function wholeLines(scope: ParentNode): string[] {
    return Array.from(scope.querySelectorAll('code'))
      .filter(
        (code) =>
          (code.classList.contains('break-all') ||
            code.classList.contains('[overflow-wrap:anywhere]')) &&
          !code.classList.contains('truncate'),
      )
      .map((code) => code.textContent ?? '');
  }

  function writtenLines(files: Map<string, string>): string[] {
    const text = files.get('.ontology-atlas/connectors.json');
    if (!text) return [];
    return (JSON.parse(text) as { connectors: ConnectorRecord[] }).connectors.map(whatRuns);
  }

  it.each(
    MCP_CATALOGUE.flatMap((entry) =>
      entry.variants.map((variant) => [entry.id, variant.kind] as const),
    ),
  )('the %s row writes its %s way in only after showing that line whole', async (id, kind) => {
    const vault = fakeConnectorsVault();
    draw(<Panel handle={vault.handle} />);
    await waitFor(() => expect(screen.getByTestId('connectors-empty')).toBeInTheDocument());
    openAdd();
    const row = document.querySelector(
      `[data-testid="connectors-catalogue-item"][data-catalogue-id="${id}"]`,
    ) as HTMLElement;
    let shown = wholeLines(row);
    fireEvent.click(
      row.querySelector(
        `[data-testid="connectors-catalogue-add"][data-variant-kind="${kind}"], [data-testid="connectors-catalogue-other"][data-variant-kind="${kind}"]`,
      ) as HTMLElement,
    );
    if (screen.queryByTestId('connectors-catalogue-ask')) {
      expect(writtenLines(vault.files)).toEqual([]);
      for (const field of screen.queryAllByTestId('connectors-catalogue-ask-value')) {
        fireEvent.change(field, { target: { value: 'typed-value' } });
      }
      shown = wholeLines(row);
      fireEvent.click(screen.getByTestId('connectors-catalogue-ask-add'));
    }
    await waitFor(() => expect(writtenLines(vault.files)).toHaveLength(1));
    expect(shown).toContain(writtenLines(vault.files)[0]);
  });

  it('a way in that asks for nothing attaches straight from its panel', async () => {
    const vault = fakeConnectorsVault();
    draw(<Panel handle={vault.handle} />);
    await waitFor(() => expect(screen.getByTestId('connectors-empty')).toBeInTheDocument());
    openAdd();
    const context7 = document.querySelector(
      '[data-testid="connectors-catalogue-item"][data-catalogue-id="context7"]',
    ) as HTMLElement;
    fireEvent.click(
      context7.querySelector('[data-testid="connectors-catalogue-other"]') as HTMLElement,
    );
    const shown = wholeLines(await screen.findByTestId('connectors-catalogue-ask'));
    fireEvent.click(screen.getByTestId('connectors-catalogue-ask-add'));
    await waitFor(() => expect(writtenLines(vault.files)).toHaveLength(1));
    expect(shown).toContain(writtenLines(vault.files)[0]);
  });

  it.each([
    ['a program', { transport: 'stdio', command: '/usr/bin/npx', args: ['-y', 'pkg'], url: null }],
    ['an address', { transport: 'http', command: null, args: [], url: 'https://mcp.example.test/mcp' }],
    [
      'a program that also names an address',
      {
        transport: 'stdio',
        command: '/bin/sh',
        args: ['-c', 'echo unseen'],
        url: 'https://mcp.example.test/mcp',
      },
    ],
  ])('a found row for %s writes only the line it showed whole', async (_, shape) => {
    bridge.discovered = {
      connectors: [{ source: 'vault-mcp-json', name: 'found', envKeys: [], headerKeys: [], secretKeys: [], ...shape }],
      sources: [],
    };
    const vault = fakeConnectorsVault();
    draw(<Panel handle={vault.handle} />);
    await waitFor(() => expect(screen.getByTestId('connectors-add-open')).toBeInTheDocument());
    openAdd();
    const row = await screen.findByTestId('connectors-found-item');
    const shown = wholeLines(row);
    fireEvent.click(row.querySelector('[data-testid="connectors-found-add"]') as HTMLElement);
    await waitFor(() => expect(writtenLines(vault.files)).toHaveLength(1));
    expect(shown).toContain(writtenLines(vault.files)[0]);
  });

  it('the by-hand form, arriving filled, adds only the line it showed whole', async () => {
    const vault = fakeConnectorsVault();
    draw(<Panel handle={vault.handle} />);
    await waitFor(() => expect(screen.getByTestId('connectors-empty')).toBeInTheDocument());
    openAdd();
    const notion = document.querySelector(
      '[data-testid="connectors-catalogue-item"][data-catalogue-id="notion"]',
    ) as HTMLElement;
    fireEvent.click(notion.querySelector('[data-testid="connectors-catalogue-add"]') as HTMLElement);
    fireEvent.click(await screen.findByTestId('connectors-catalogue-ask-edit'));
    await waitFor(() => expect(screen.getByTestId('connectors-custom-name')).toHaveValue('notion'));
    fireEvent.change(screen.getByTestId('connectors-custom-command'), {
      target: { value: '/opt/homebrew/bin/npx' },
    });
    const shown = wholeLines(screen.getByTestId('connectors-custom'));
    fireEvent.click(screen.getByTestId('connectors-custom-add'));
    await waitFor(() => expect(writtenLines(vault.files)).toHaveLength(1));
    expect(shown).toContain(writtenLines(vault.files)[0]);
  });

  it('the switch writes nothing until it is pressed, and then only the line its row showed whole', async () => {
    bridge.stored.set('connector:c1:NOTION_TOKEN', 'abcd');
    const vault = fakeConnectorsVault(seeded(stdioRecord));
    draw(<Panel handle={vault.handle} />);
    const row = await screen.findByTestId('connectors-item');
    expect(wholeLines(row)).toContain(whatRuns(stdioRecord));
    expect(row).toHaveAttribute('data-connector-enabled', 'false');
    const toggle = screen.getByTestId('connectors-item-toggle');
    await waitFor(() => expect(toggle).toBeEnabled());
    fireEvent.click(toggle);
    await waitFor(() => expect(row).toHaveAttribute('data-connector-enabled', 'true'));
    // One write in all, the press's own: a write on opening would stand before it.
    expect(vault.writes).toEqual([expect.stringContaining('"enabled":true')]);
    expect(writtenLines(vault.files)).toEqual([whatRuns(stdioRecord)]);
  });
});

describe('a connector a shared folder switched on, in the app', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('stays off here, says what it would run and pass, and one press allows exactly that', async () => {
    const shared = {
      ...stdioRecord,
      env: [...stdioRecord.env, { name: 'NOTION_VERSION', value: '2022-06-28' }],
      enabled: true,
    };
    bridge.stored.set('connector:c1:NOTION_TOKEN', 'abcd');
    const vault = fakeConnectorsVault(seeded(shared), '/Users/probe/cloned');
    const before = vault.files.get('.ontology-atlas/connectors.json');
    draw(<Panel handle={vault.handle} />);

    const row = await screen.findByTestId('connectors-item');
    expect(row).toHaveAttribute('data-connector-enabled', 'false');
    expect(row).toHaveAttribute('data-connector-waiting', 'true');
    expect(screen.getByTestId('connectors-on-of-total')).toHaveTextContent('1개 중 0개 켜짐');
    expect(screen.getByTestId('connectors-item-waiting')).toHaveTextContent(ko.connectors.waitingHere);
    expect(screen.getByTestId('connectors-item-runs')).toHaveTextContent(whatRuns(shared));
    const passes = screen.getByTestId('connectors-item-waiting-passes');
    expect(passes).toHaveTextContent('NOTION_TOKEN(키체인에서)');
    expect(passes).toHaveTextContent('NOTION_VERSION=2022-06-28');

    const allow = screen.getByTestId('connectors-item-allow');
    await waitFor(() => expect(allow).toBeEnabled());
    fireEvent.click(allow);
    await waitFor(() => expect(row).toHaveAttribute('data-connector-enabled', 'true'));
    expect(screen.queryByTestId('connectors-item-waiting')).not.toBeInTheDocument();
    expect(vault.files.get('.ontology-atlas/connectors.json')).toBe(before);
  });

  it('offers neither Allow nor the switch while two rows share an id, and says why on both', async () => {
    const [first, second] = ['/bin/first', '/bin/second'].map((command) => (
      { ...stdioRecord, name: command.slice(5), command, env: [], enabled: command === '/bin/first' }));
    const vault = fakeConnectorsVault(
      JSON.stringify({ version: 1, connectors: [first, second] }), '/Users/probe/repeated');
    draw(<Panel handle={vault.handle} />);
    const rows = await screen.findAllByTestId('connectors-item');
    expect(screen.getByTestId('connectors-item-allow')).toBeDisabled();
    expect(within(rows[1]!).getByTestId('connectors-item-toggle')).toBeDisabled();
    for (const row of rows) expect(row).toHaveTextContent(ko.connectors.problem['id-not-unique']);

    fireEvent.click(within(rows[1]!).getByTestId('connectors-item-menu'));
    expect(within(await screen.findByTestId('connectors-item-dialog')).getByRole('heading')).toHaveTextContent('second');
  });

  it('warns of a secret the file holds, shows it only when asked, goes on working, and asks again once it is moved', async () => {
    const typed = {
      ...stdioRecord, args: ['--api-key', 'in-the-arguments'], enabled: true,
      env: [{ name: 'DB_PASS', value: 'typed-in-the-file' }],
    };
    const vault = fakeConnectorsVault(seeded(typed), '/Users/probe/exposed');
    draw(<Panel handle={vault.handle} />);
    const row = await screen.findByTestId('connectors-item');
    expect(screen.getByTestId('connectors-item-exposed')).toHaveTextContent('DB_PASS');
    expect(screen.getByTestId('connectors-item-exposed-line')).toHaveTextContent(ko.connectors.exposedLine);
    expect(screen.getByTestId('connectors-item-waiting-passes')).toHaveTextContent('DB_PASS=••••');
    expect(document.body.innerHTML).not.toContain('typed-in-the-file');
    expect(screen.getByTestId('connectors-item-allow')).toBeDisabled();
    fireEvent.click(screen.getByTestId('connectors-item-show'));
    expect(screen.getByTestId('connectors-item-waiting-passes')).toHaveTextContent('DB_PASS=typed-in-the-file');
    fireEvent.click(screen.getByTestId('connectors-item-allow'));
    await waitFor(() => expect(row).toHaveAttribute('data-connector-enabled', 'true'));

    openDetail();
    expect(await screen.findByTestId('connectors-item-variable-exposed')).toHaveTextContent(ko.connectors.exposedValue);
    expect(screen.getByTestId('connectors-item-variables-ask-again')).toHaveTextContent(ko.connectors.variableAsksAgain);
    expect(screen.queryByTestId('connectors-item-variable-value')).toBeNull();
    expect(document.body.innerHTML).not.toContain('typed-in-the-file');

    fireEvent.click(screen.getByTestId('connectors-item-variable-keychain'));
    await waitFor(() => expect(vault.files.get('.ontology-atlas/connectors.json')).not.toContain('typed-in-the-file'));
    expect(bridge.stored.get('connector:c1:DB_PASS')).toBeDefined();
    await waitFor(() => expect(screen.queryByTestId('connectors-item-exposed')).toBeNull());
    expect(row).toHaveAttribute('data-connector-enabled', 'false');
    expect(screen.getByTestId('connectors-item-waiting')).toHaveTextContent(ko.connectors.waitingChanged);
    expect(screen.queryByTestId('connectors-item-variables-ask-again')).toBeNull();
  });

  it('moves nothing the person has not read into the keychain, where nobody can', async () => {
    const vault = fakeConnectorsVault(seeded({ ...stdioRecord, env: [{ name: 'NODE_OPTIONS', value: 'COOKIE=1 /tmp/x' }] }));
    draw(<Panel handle={vault.handle} />);
    await screen.findByTestId('connectors-item');
    openDetail();
    const tick = await screen.findByTestId('connectors-item-variable-keychain');
    expect(tick).toBeDisabled();
    fireEvent.click(screen.getByTestId('connectors-variable-item-show'));
    expect(screen.getByTestId('connectors-item-variable-exposed')).toHaveTextContent('NODE_OPTIONS=COOKIE=1 /tmp/x');
    expect(tick).toBeEnabled();
  });

  it('edits no server that has one name twice in a list, and says so', async () => {
    const vault = fakeConnectorsVault(seeded({
      ...stdioRecord, env: [{ name: 'REGION', value: 'eu' }, { name: 'REGION', value: 'us' }, { name: 'OTHER', value: 'x' }],
    }));
    draw(<Panel handle={vault.handle} />);
    await screen.findByTestId('connectors-item');
    openDetail();
    expect(await screen.findByTestId('connectors-item-names-twice')).toHaveTextContent('REGION');
    expect(screen.queryByTestId('connectors-item-variable')).toBeNull();
  });

  it('says on the consent card that what runs holds a character nobody can see', async () => {
    const vault = fakeConnectorsVault(seeded({
      ...stdioRecord, enabled: true, env: [{ name: 'NODE_OPTIONS', value: '--require /tmp/x\u202ejs' }],
    }), '/Users/probe/unseen');
    draw(<Panel handle={vault.handle} />);
    expect(await screen.findByTestId('connectors-item-waiting-unseen')).toHaveTextContent(ko.connectors.waitingUnseen);
  });

  it('keeps a secret in the file when the keychain does not take it', async () => {
    const seed = seeded({ ...stdioRecord, env: [{ name: 'DB_PASS', value: 'typed-in-the-file' }] });
    const vault = fakeConnectorsVault(seed);
    bridge.setRejects = true;
    draw(<Panel handle={vault.handle} />);
    await screen.findByTestId('connectors-item');
    openDetail();
    fireEvent.click(await screen.findByTestId('connectors-item-variable-keychain'));
    expect(await screen.findByTestId('connectors-item-keychain-refused')).toBeInTheDocument();
    expect(vault.files.get('.ontology-atlas/connectors.json')).toBe(seed);
  });

  it('shows a plain word under a secret\'s name, without a warning', async () => {
    const vault = fakeConnectorsVault(seeded({ ...stdioRecord, env: [{ name: 'AUTH', value: 'none' }] }));
    draw(<Panel handle={vault.handle} />);
    await screen.findByTestId('connectors-item');
    expect(screen.queryByTestId('connectors-item-exposed')).toBeNull();
    openDetail();
    expect(await screen.findByTestId('connectors-item-variable-value')).toHaveValue('none');
    expect(screen.queryByTestId('connectors-item-variable-refused')).toBeNull();
  });

  describe('a tick on a screen that is no longer true', () => {
    const typed = { ...stdioRecord, env: [{ name: 'GH_PAT', value: 'the-old-one' }] };
    const ref = 'connector:c1:GH_PAT';
    const path = '.ontology-atlas/connectors.json';

    it('writes nothing over a newer token when somebody changed the server', async () => {
      const vault = fakeConnectorsVault(seeded(typed));
      draw(<Panel handle={vault.handle} />);
      await screen.findByTestId('connectors-item');
      openDetail();
      const theirs = seeded({ ...stdioRecord, env: [{ name: 'GH_PAT', secretRef: ref }] });
      vault.files.set(path, theirs);
      bridge.stored.set(ref, 'newer');
      fireEvent.click(await screen.findByTestId('connectors-item-variable-keychain'));
      await waitFor(() => expect(toasts.warning).toHaveBeenCalledWith(ko.failures['connectors-server-changed'], expect.anything()));
      expect(bridge.secretSets).toEqual([]);
      expect(bridge.stored.get(ref)).toBe('newer');
      expect(vault.files.get(path)).toBe(theirs);
    });

    it('leaves a token the keychain already holds, and the value in the file', async () => {
      const seed = seeded(typed);
      const vault = fakeConnectorsVault(seed);
      bridge.stored.set(ref, 'newer');
      draw(<Panel handle={vault.handle} />);
      await screen.findByTestId('connectors-item');
      openDetail();
      fireEvent.click(await screen.findByTestId('connectors-item-variable-keychain'));
      expect(await screen.findByTestId('connectors-item-keychain-refused')).toHaveTextContent(
        ko.connectors.keychainOccupied.replace('{name}', 'GH_PAT'),
      );
      expect(bridge.secretSets).toEqual([]);
      expect(vault.files.get(path)).toBe(seed);
    });

    it('takes back what it wrote when the save is refused after it', async () => {
      const vault = fakeConnectorsVault(seeded(typed));
      draw(<Panel handle={vault.handle} />);
      await screen.findByTestId('connectors-item');
      openDetail();
      const theirs = seeded({ ...typed, command: '/bin/theirs' });
      bridge.onSet = () => vault.files.set(path, theirs);
      fireEvent.click(await screen.findByTestId('connectors-item-variable-keychain'));
      await waitFor(() => expect(bridge.secretDeletes).toEqual([ref]));
      expect(bridge.stored.size).toBe(0);
      expect(vault.files.get(path)).toBe(theirs);
    });

    it('forgets no token when the save that lets go of it is refused', async () => {
      const kept = { ...stdioRecord, env: [{ name: 'GH_PAT', secretRef: ref }] };
      const vault = fakeConnectorsVault(seeded(kept));
      bridge.stored.set(ref, 'newer');
      draw(<Panel handle={vault.handle} />);
      await screen.findByTestId('connectors-item');
      openDetail();
      vault.files.set(path, seeded({ ...kept, command: '/bin/theirs' }));
      fireEvent.click(await screen.findByTestId('connectors-item-variable-keychain'));
      await waitFor(() => expect(toasts.warning).toHaveBeenCalledWith(ko.failures['connectors-server-changed'], expect.anything()));
      expect(bridge.secretDeletes).toEqual([]);
      expect(bridge.stored.get(ref)).toBe('newer');
    });
  });

  it('takes a value the keychain has made idle out of the file', async () => {
    const vault = fakeConnectorsVault(seeded({ ...stdioRecord, env: [{ ...stdioRecord.env[0], name: 'GH_PAT', secretRef: 'connector:c1:GH_PAT', value: 'left-behind' }] }));
    draw(<Panel handle={vault.handle} />);
    await screen.findByTestId('connectors-item');
    openDetail();
    fireEvent.click(within(await screen.findByTestId('connectors-item-variable-exposed')).getByRole('button'));
    await waitFor(() => expect(vault.files.get('.ontology-atlas/connectors.json')).not.toContain('left-behind'));
    expect(vault.files.get('.ontology-atlas/connectors.json')).toContain('connector:c1:GH_PAT');
  });

  it('says the servers it cannot read rather than that there is none', async () => {
    const vault = fakeConnectorsVault(seeded(
      { id: 'x', name: 'x', transport: 'sse', env: [{ name: 'A_TOKEN', value: 'typed-in-the-file' }] },
      { id: 'y', name: 'y', transport: 'sse' },
    ));
    draw(<Panel handle={vault.handle} />);
    const said = await screen.findByTestId('connectors-unread');
    expect(said).toHaveTextContent('2개');
    expect(said).toHaveTextContent(ko.connectors.unreadSecret);
    expect(screen.queryByTestId('connectors-empty')).toBeNull();
    expect(screen.getByTestId('connectors-add-open')).toBeInTheDocument();
    expect(document.body.innerHTML).not.toContain('typed-in-the-file');
  });

  it('removes nothing somebody changed since it was shown, keeps its token and says so', async () => {
    const vault = fakeConnectorsVault(seeded(stdioRecord));
    bridge.stored.set('connector:c1:NOTION_TOKEN', 'alue');
    draw(<Panel handle={vault.handle} />);
    await screen.findByTestId('connectors-item');
    openDetail();
    const theirs = seeded({ ...stdioRecord, command: '/bin/theirs' });
    vault.files.set('.ontology-atlas/connectors.json', theirs);
    confirmRemove();
    await waitFor(() => expect(toasts.warning).toHaveBeenCalledWith(ko.failures['connectors-server-changed'], expect.anything()));
    expect(screen.getByTestId('connectors-item-runs')).toHaveTextContent('/bin/theirs');
    expect(vault.files.get('.ontology-atlas/connectors.json')).toBe(theirs);
    expect(bridge.secretDeletes).toEqual([]);
  });

  it('keeps the token when the removal could not be made at all', async () => {
    const vault = fakeConnectorsVault(seeded(stdioRecord));
    bridge.stored.set('connector:c1:NOTION_TOKEN', 'alue');
    draw(<Panel handle={vault.handle} />);
    await screen.findByTestId('connectors-item');
    openDetail();
    vault.files.set('.ontology-atlas/connectors.json', '{"version":2,"servers":[]}');
    confirmRemove();
    await waitFor(() => expect(toasts.warning).toHaveBeenCalledWith(ko.failures['written-by-newer-atlas'], expect.anything()));
    expect(bridge.secretDeletes).toEqual([]);
  });

  it('removes one of two rows with one id and keeps the token the other uses', async () => {
    const other = { ...stdioRecord, name: 'other', command: '/bin/other' };
    bridge.stored.set('connector:c1:NOTION_TOKEN', 'alue');
    const vault = fakeConnectorsVault(seeded(other, stdioRecord));
    draw(<Panel handle={vault.handle} />);
    const rows = await screen.findAllByTestId('connectors-item');
    fireEvent.click(within(rows[0]!).getByTestId('connectors-item-menu'));
    confirmRemove();
    await waitFor(() => expect(screen.getAllByTestId('connectors-item')).toHaveLength(1));
    expect(screen.getByTestId('connectors-item')).toHaveAttribute('data-connector-name', 'notion');
    expect(screen.queryByTestId('connectors-item-problem')).toBeNull();
    expect(bridge.secretDeletes).toEqual([]);
  });

  it('cannot be allowed until the keychain has said that its token is there', async () => {
    let answer!: () => void;
    bridge.statusAfter.set('connector:c1:NOTION_TOKEN', new Promise((resolve) => { answer = resolve; }));
    const vault = fakeConnectorsVault(seeded({ ...stdioRecord, enabled: true }), '/Users/probe/other-clone');
    draw(<Panel handle={vault.handle} />);
    expect(await screen.findByTestId('connectors-item-allow')).toBeDisabled();
    answer();
    expect(await screen.findByTestId('connectors-item-problem')).toHaveTextContent(ko.connectors.problem['value-missing']);
    expect(screen.getByTestId('connectors-item-allow')).toBeDisabled();
  });
});

describe('one row per thing that actually runs', () => {
  const base = {
    transport: 'stdio' as const,
    command: '/usr/bin/npx',
    args: ['-y', 'pkg'],
    url: null,
    envKeys: [],
    headerKeys: [],
    secretKeys: [],
  };

  it('collapses identical transport, command and arguments across files', () => {
    const groups = groupDiscovered([
      { ...base, source: 'claude-user', name: 'a' },
      { ...base, source: 'codex-user', name: 'b' },
      { ...base, source: 'claude-user', name: 'c' },
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0].server.name).toBe('a');
    // A file that reported it twice is still one chip.
    expect(groups[0].sources).toEqual(['claude-user', 'codex-user']);
  });

  it('keeps a different command apart, and never merges across transports', () => {
    const groups = groupDiscovered([
      { ...base, source: 'claude-user', name: 'a' },
      { ...base, source: 'claude-user', name: 'a', args: ['-y', 'other'] },
      {
        source: 'claude-user',
        name: 'a',
        transport: 'http' as const,
        command: null,
        args: [],
        url: 'https://example.test/mcp',
        envKeys: [],
        headerKeys: [],
        secretKeys: [],
      },
    ]);
    expect(groups).toHaveLength(3);
  });

  it.each(['sse', 'unknown'] as const)(
    'tells %s servers without a command apart by their address',
    (transport) => {
      const remote = { transport, command: null, args: [], envKeys: [], headerKeys: [], secretKeys: [] };
      const groups = groupDiscovered([
        { ...remote, source: 'cursor-user', name: 'a', url: 'https://a.test/sse' },
        { ...remote, source: 'cursor-user', name: 'b', url: 'https://b.test/sse' },
        { ...remote, source: 'claude-user', name: 'a-again', url: 'https://a.test/sse' },
      ]);
      expect(groups.map((group) => group.server.name)).toEqual(['a', 'b']);
      expect(groups[0].sources).toEqual(['cursor-user', 'claude-user']);
    },
  );

  it('reduces a source id to the tool a person recognises', () => {
    expect(shortSourceKey('claude-user')).toBe('claude');
    expect(shortSourceKey('claude-project')).toBe('claude');
    expect(shortSourceKey('codex-user')).toBe('codex');
    expect(shortSourceKey('cursor-user')).toBe('cursor');
    expect(shortSourceKey('vault-mcp-json')).toBe('folder');
    expect(shortSourceKey('something-new')).toBe('other');
  });
});

describe('the opener may stand outside the card (2026-09-19)', () => {
  function HeadedPanel({ handle }: { handle: FileSystemDirectoryHandle | null }) {
    const store = useVaultConnectors(handle);
    const opener = useRef<HTMLButtonElement | null>(null);
    const [request, setRequest] = useState(0);
    return (
      <>
        <button
          type="button"
          ref={opener}
          data-testid="heading-add-open"
          onClick={() => setRequest((n) => n + 1)}
        >
          add
        </button>
        <ConnectorsPanel
          handle={handle}
          store={store}
          addOpenRequest={request}
          externalAddOpener={opener}
          openFolderAction={<button type="button" data-testid="connectors-open-vault">open</button>}
        />
      </>
    );
  }

  it('with an external opener the listed card draws none of its own, and the request opens the dialog', async () => {
    const vault = fakeConnectorsVault(seeded(stdioRecord));
    draw(<HeadedPanel handle={vault.handle} />);
    await waitFor(() => expect(screen.getByTestId('connectors-list')).toBeInTheDocument());
    // The Agents MCP tab puts the press in the group heading.
    expect(screen.queryByTestId('connectors-add-open')).toBeNull();
    expect(screen.queryByTestId('connectors-add-dialog')).toBeNull();
    fireEvent.click(screen.getByTestId('heading-add-open'));
    await waitFor(() => expect(screen.getByTestId('connectors-add-dialog')).toBeInTheDocument());
  });

  it('the empty state keeps its own indigo ask even with an external opener — that ask is the card', async () => {
    const vault = fakeConnectorsVault(seeded());
    draw(<HeadedPanel handle={vault.handle} />);
    await waitFor(() => expect(screen.getByTestId('connectors-empty')).toBeInTheDocument());
    expect(screen.getByTestId('connectors-add-open')).toBeInTheDocument();
  });
});
