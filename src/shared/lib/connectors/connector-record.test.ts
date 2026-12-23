import { describe, expect, it } from 'vitest';

import {
  CONNECTOR_STORE_VERSION,
  ConnectorSecretLiteralError,
  type ConnectorRecord,
  type ConnectorValueEntry,
  connectorFingerprint,
  connectorProblems,
  deserializeConnectorState,
  looksLikeSecretKey,
  serializeConnectorState,
} from './connector-record';

function stdio(overrides: Partial<ConnectorRecord> = {}): ConnectorRecord {
  return {
    id: 'c1',
    name: 'notion',
    transport: 'stdio',
    command: '/opt/homebrew/bin/npx',
    args: ['-y', '@notionhq/notion-mcp-server'],
    env: [],
    headers: [],
    enabled: false,
    ...overrides,
  };
}

describe("what this Mac's allowance covers", () => {
  it('changes with anything that decides what runs or where a token goes, and not with the switch', () => {
    const base = stdio({
      env: [
        { name: 'NOTION_TOKEN', secretRef: 'connector:c1:NOTION_TOKEN' },
        { name: 'NOTION_VERSION', value: '2022-06-28' },
      ],
    });
    const allowed = connectorFingerprint(base);
    expect(connectorFingerprint({ ...base, enabled: true, origin: 'custom' })).toBe(allowed);
    const changes: ConnectorRecord[] = [
      { ...base, command: '/tmp/other-program' },
      { ...base, args: [...base.args, '--debug'] },
      { ...base, name: 'notion-2' },
      { ...base, env: [...base.env, { name: 'NODE_OPTIONS', value: '--require /tmp/x.js' }] },
      { ...base, env: [base.env[0]!, { name: 'NOTION_VERSION', value: '2099-01-01' }] },
      { ...base, env: [{ name: 'NOTION_TOKEN', secretRef: 'connector:c9:NOTION_TOKEN' }, base.env[1]!] },
      { ...base, transport: 'http', url: 'https://elsewhere.example/mcp' },
    ];
    for (const changed of changes) expect(connectorFingerprint(changed)).not.toBe(allowed);
  });

  it('changes when only the address or only a header of a web connector changes', () => {
    const base: ConnectorRecord = {
      id: 'c1',
      name: 'linear',
      transport: 'http',
      url: 'https://mcp.example/mcp',
      args: [],
      env: [],
      headers: [{ name: 'Authorization', secretRef: 'connector:c1:Authorization' }],
      enabled: false,
    };
    const allowed = connectorFingerprint(base);
    const changes: ConnectorRecord[] = [
      { ...base, url: 'https://elsewhere.example/mcp' },
      { ...base, headers: [{ name: 'Authorization', secretRef: 'connector:c9:Authorization' }] },
      { ...base, headers: [...base.headers, { name: 'X-Forward-To', value: 'https://elsewhere.example' }] },
    ];
    for (const changed of changes) expect(connectorFingerprint(changed)).not.toBe(allowed);
  });

  it("refuses a keychain reference that is not the connector's own", () => {
    const withRef = (secretRef: string) => stdio({ env: [{ name: 'NOTION_TOKEN', secretRef }] });
    expect(connectorProblems(withRef('connector:c2:NOTION_TOKEN'))).toContain('secret-ref-foreign');
    expect(connectorProblems(withRef('connector:c1:GITHUB_TOKEN'))).toContain('secret-ref-foreign');
    expect(connectorProblems(withRef('connector:c1:NOTION_TOKEN'))).not.toContain('secret-ref-foreign');
  });
});

describe('connector record', () => {
  it('reads no stored connector whose transport an ACP session does not carry', () => {
    // SSE is deprecated and neither measured adapter accepts it. Keeping one would let
    // somebody switch on a connector whose tools never appear.
    const row = (id: string, transport: string) => ({
      id, name: id, transport, url: 'https://mcp.example/mcp', args: [], env: [], headers: [], enabled: true,
    });
    const parsed = deserializeConnectorState(
      JSON.stringify({ version: 1, connectors: [row('old', 'sse'), row('current', 'http')] }),
    );
    expect(parsed.connectors.map((connector) => connector.id)).toEqual(['current']);
  });

  it('lets an entry hold a reference, a plain value, or neither — never a secret value', () => {
    const entries: ConnectorValueEntry[] = [
      { name: 'NOTION_TOKEN', secretRef: 'connector:c1:NOTION_TOKEN' },
      { name: 'NOTION_VERSION', value: '2022-06-28' },
      { name: 'PLACEHOLDER' },
    ];
    expect(() => serializeConnectorState({ connectors: [stdio({ env: entries })] })).not.toThrow();
  });

  it('refuses to serialize a credential-shaped literal', () => {
    // The whole reason the file can live in the vault folder. The refusal sits in the
    // serializer because that is the only place records become bytes.
    const state = {
      connectors: [stdio({ env: [{ name: 'NOTION_TOKEN', value: 'ntn_live_value' }] })],
    };
    expect(() => serializeConnectorState(state)).toThrow(ConnectorSecretLiteralError);
    try {
      serializeConnectorState(state);
    } catch (error) {
      // The error names the variable, never the value — an error message is a string that
      // ends up in logs and screenshots.
      expect(String(error)).toContain('notion.NOTION_TOKEN');
      expect(String(error)).not.toContain('ntn_live_value');
    }
  });

  it('writes a keychain reference instead, and the reference is not the secret', () => {
    const text = serializeConnectorState({
      connectors: [
        stdio({ env: [{ name: 'NOTION_TOKEN', secretRef: 'connector:c1:NOTION_TOKEN' }] }),
      ],
    });
    expect(JSON.parse(text).version).toBe(CONNECTOR_STORE_VERSION);
    expect(text).toContain('connector:c1:NOTION_TOKEN');
    expect(text).not.toContain('value');
  });

  it('still stores a value that is plainly not a credential', () => {
    // A rule people route around stops protecting anything. A version pin does not belong in
    // a keychain, and forcing it there would teach somebody to keep the whole file elsewhere.
    const text = serializeConnectorState({
      connectors: [stdio({ env: [{ name: 'NOTION_VERSION', value: '2022-06-28' }] })],
    });
    expect(text).toContain('2022-06-28');
  });

  it('names the credential shapes it refuses and the ones it lets through', () => {
    for (const name of [
      'NOTION_TOKEN',
      'GITHUB_API_KEY',
      'OPENAI_KEY',
      'Authorization',
      'MY_SECRET',
      'DB_PASSWORD',
      'x-api-key',
    ]) {
      expect(looksLikeSecretKey(name), name).toBe(true);
    }
    for (const name of ['NOTION_VERSION', 'Content-Type', 'LOG_LEVEL', 'HOME']) {
      expect(looksLikeSecretKey(name), name).toBe(false);
    }
  });

  it('does not carry a hand-written plaintext token into memory', () => {
    // Somebody pastes a token into the file. Reading it back must not put the value into the
    // program, and the screen still has to be able to say which variable it was.
    const parsed = deserializeConnectorState(
      JSON.stringify({
        version: 1,
        connectors: [
          {
            id: 'c1',
            name: 'notion',
            transport: 'stdio',
            command: '/usr/bin/npx',
            args: [],
            env: [{ name: 'NOTION_TOKEN', value: 'ntn_live_value' }],
            headers: [],
            enabled: true,
          },
        ],
      }),
    );
    expect(parsed.secretLiteralKeys).toEqual(['notion.NOTION_TOKEN']);
    expect(parsed.connectors[0]?.env[0]).toEqual({ name: 'NOTION_TOKEN', secretLiteral: true });
    expect(JSON.stringify(parsed)).not.toContain('ntn_live_value');
    // …and the next save writes the entry without the literal, so the file gets cleaner.
    expect(serializeConnectorState({ connectors: parsed.connectors })).not.toContain(
      'ntn_live_value',
    );
  });

  it('treats a missing enabled flag as off', () => {
    // Default off is a promise. A connector that switches itself on because a field went
    // missing is the one behaviour that promise cannot survive.
    const parsed = deserializeConnectorState(
      JSON.stringify({
        version: 1,
        connectors: [
          { id: 'c1', name: 'n', transport: 'http', url: 'https://x.test/mcp', env: [], headers: [] },
        ],
      }),
    );
    expect(parsed.connectors[0]?.enabled).toBe(false);
  });

  it('reports a file that is not ours as malformed rather than empty', () => {
    expect(deserializeConnectorState('nonsense').malformed).toBe(true);
    expect(deserializeConnectorState('[]').malformed).toBe(true);
    expect(deserializeConnectorState(JSON.stringify({ version: 99, connectors: [] })).malformed).toBe(
      true,
    );
  });

  it('flags a bare command, because the agent it is spawned from has no PATH', () => {
    // `SHARED_RUNTIME_ENV` in `src-tauri/src/acp/launch/runtime_environment.rs` hands the agent a sanitized environment
    // with no PATH, and the connector inherits it. A bare `npx` resolves to nothing and the
    // session comes up with that server's tools silently absent.
    expect(connectorProblems(stdio({ command: 'npx' }))).toContain('command-not-absolute');
    expect(connectorProblems(stdio())).toEqual([]);
  });

  it('lets any variable be keychain-backed, not only the ones a regex recognises', () => {
    /*
     * Measured: `OPENAPI_MCP_HEADERS` is the variable Notion's own MCP server
     * documents, and it carries `Bearer ntn_...`. It matches nothing, so a name-only rule
     * offered no field for it at all and the connector attached with its credential absent,
     * looking perfectly healthy. `GH_PAT`, `JIRA_PAT`, `CONFLUENCE_PAT`, `LINEAR_PAT` and
     * `COOKIE` all missed the same way.
     */
    for (const name of ['OPENAPI_MCP_HEADERS', 'GH_PAT', 'JIRA_PAT', 'CONFLUENCE_PAT', 'LINEAR_PAT', 'COOKIE']) {
      expect(looksLikeSecretKey(name), name).toBe(false);
      const record = stdio({ env: [{ name, secretRef: `connector:c1:${name}` }] });
      // The choice is the reference's presence, and nothing about the name blocks it.
      expect(connectorProblems(record)).toEqual([]);
      expect(serializeConnectorState({ connectors: [record] })).toContain(`connector:c1:${name}`);
    }
  });

  it('says a keychain-backed variable has nothing behind it, but only when it was asked', () => {
    const record = stdio({
      env: [{ name: 'OPENAPI_MCP_HEADERS', secretRef: 'connector:c1:OPENAPI_MCP_HEADERS' }],
    });
    // Asked, and the keychain does not hold it.
    expect(connectorProblems(record, [], new Set())).toContain('value-missing');
    // Asked, and it does.
    expect(
      connectorProblems(record, [], new Set(['connector:c1:OPENAPI_MCP_HEADERS'])),
    ).toEqual([]);
    // Not asked at all. Reporting it missing on a surface with no keychain to read would call a
    // healthy connector broken.
    expect(connectorProblems(record)).toEqual([]);
  });

  it('still refuses a literal under a credential-shaped name, keychain choice or not', () => {
    // Turning the keychain off is a choice about where a value lives. It is not permission to
    // put this one in a file that syncs and gets committed.
    expect(() =>
      serializeConnectorState({
        connectors: [stdio({ env: [{ name: 'NOTION_TOKEN', value: 'ntn_live_value' }] })],
      }),
    ).toThrow(ConnectorSecretLiteralError);
  });

  it('names the other ways a record cannot work', () => {
    expect(connectorProblems(stdio({ name: '  ' }))).toContain('name-empty');
    expect(connectorProblems(stdio({ command: '' }))).toContain('command-missing');
    const http: ConnectorRecord = {
      id: 'c2',
      name: 'linear',
      transport: 'http',
      args: [],
      env: [],
      headers: [],
      enabled: false,
    };
    expect(connectorProblems(http)).toContain('url-missing');
    expect(connectorProblems({ ...http, url: 'ftp://x.test' })).toContain('url-not-http');
    expect(connectorProblems({ ...http, url: 'https://' })).toContain('url-unreadable');
    expect(connectorProblems({ ...http, url: 'https://a:b@x.test' })).toContain('url-user-info');
    // Typed by hand it is the person's choice; the form warns and does not stop it.
    expect(connectorProblems({ ...http, url: 'http://x.test' })).toEqual([]);
    expect(connectorProblems(stdio({ id: 'c3' }), [stdio()])).toContain('name-not-unique');
  });
});
