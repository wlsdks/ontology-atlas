import { describe, expect, it } from 'vitest';

import { readConnectorAddress } from './connector-address';

describe('readConnectorAddress', () => {
  it('gives the host a connection opens, quietly when that is what is written', () => {
    for (const [written, host] of [
      ['https://mcp.example.com/mcp', 'mcp.example.com'],
      ['https://MCP.Example.com:443/mcp', 'mcp.example.com'],
      ['https://mcp.example.com:8443?x=@y', 'mcp.example.com:8443'],
      [' http://[::1]:3000/mcp ', '[::1]:3000'],
      ['https://xn--exmple-4nf.com/', 'xn--exmple-4nf.com'],
    ] as const) {
      expect(readConnectorAddress(written), written).toMatchObject({ host, hostDiffersFromWritten: false, hasUserInfo: false });
    }
  });

  it('says so when the written host is not the one it opens', () => {
    for (const [written, host] of [
      ['https://ex\u0430mple.com/mcp', 'xn--exmple-4nf.com'],
      ['https://mcp\uFF0Eexample.com/', 'mcp.example.com'],
      ['https://mcp%2Eexample.com/', 'mcp.example.com'],
      ['http://2130706433/', '127.0.0.1'],
      ['https:///mcp.example.com/', 'mcp.example.com'],
    ] as const) {
      expect(readConnectorAddress(written), written).toMatchObject({ host, hostDiffersFromWritten: true });
    }
  });

  it('finds a user name before the host, an empty one included, and not an @ in the path', () => {
    for (const written of ['https://a@b.example/', 'https://a:b@b.example/', 'https://@b.example/', 'https://b.example%2F@c.example/']) {
      expect(readConnectorAddress(written)?.hasUserInfo, written).toBe(true);
    }
    expect(readConnectorAddress('https://b.example/@scope/tool')?.hasUserInfo).toBe(false);
  });

  it('calls http unencrypted unless it stays on this computer', () => {
    for (const written of ['http://localhost:3000/mcp', 'http://127.0.0.1/', 'http://127.9.9.9/', 'http://[::1]/', 'https://b.example/']) {
      expect(readConnectorAddress(written)?.unencrypted, written).toBe(false);
    }
    for (const written of ['http://b.example/', 'HTTP://b.example/', 'http://127.0.0.1.b.example/', 'http://192.168.0.2/', 'http://localhost.b.example/']) {
      expect(readConnectorAddress(written)?.unencrypted, written).toBe(true);
    }
  });

  it('answers nothing for what no connection can be opened to', () => {
    for (const written of ['', 'ftp://b.example', 'https://', 'https://b example', 'b.example']) {
      expect(readConnectorAddress(written), written).toBeNull();
    }
  });
});
