import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import { callMcpTool, mcpCallTimeoutMs, mcpKillGraceMs, parseMcpToolResponse } from './call-tool.mjs';

/** A server that answers `initialize`, then runs `onCall` when the tool call arrives. */
const answering = (onCall) => `
  import readline from 'node:readline';
  const answer = (message) => console.log(JSON.stringify({ jsonrpc: '2.0', ...message }));
  const rl = readline.createInterface({ input: process.stdin });
  rl.on('line', (line) => {
    const { id } = JSON.parse(line);
    if (id === 1) answer({ id, result: {} });
    if (id === 2) { ${onCall}; rl.close(); }
  });
`;

/** Runs `call(vault)` with `OATLAS_MCP_PATH` naming a fake server of this source, then restores the environment. */
async function withServer(source, call, env = {}) {
  const vault = mkdtempSync(join(tmpdir(), 'ontology-atlas-mcp-call-'));
  const server = join(vault, 'server.mjs');
  writeFileSync(server, source, 'utf-8');
  const changed = { OATLAS_MCP_PATH: server, ...env };
  const previous = Object.fromEntries(Object.keys(changed).map((key) => [key, process.env[key]]));
  Object.assign(process.env, changed);
  try {
    return await call(vault);
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    rmSync(vault, { recursive: true, force: true });
  }
}

/** The call fails and its message holds every one of `parts`. */
const failsNaming = (call, parts) => assert.rejects(call, ({ message }) => {
  for (const part of parts) assert.ok(message.includes(part), `${JSON.stringify(part)} is missing from: ${message}`);
  return true;
});

describe('one MCP call from a script', () => {
  it('passes the stated repository root and runs the server on the current Node, whatever PATH holds', async () => {
    const source = answering(`answer({ id, result: { structuredContent: {
      repoRoot: process.env.OATLAS_REPO_ROOT ?? null, node: process.execPath } } })`);
    const repoRoot = tmpdir();
    await withServer(source, async (vault) => {
      assert.deepEqual(await callMcpTool(vault, 'list_kinds', {}, { repoRoot }), { repoRoot, node: process.execPath });
    }, { OATLAS_REPO_ROOT: '/ambient-repository-root', PATH: '/no-node-here' });
  });

  it('reads the whole answer when it is still arriving after the server exits', async () => {
    // The writer starts only when the server is gone: its stdin ends with the server's life.
    const writer = `process.stdin.resume().on('end', () => process.stdout.write(
      JSON.stringify({ id: 2, result: { structuredContent: { text: 'x'.repeat(4_000_000) } } }) + '\\n'))`;
    const source = `
      import { spawn } from 'node:child_process';
      spawn(process.execPath, ['-e', ${JSON.stringify(writer)}], { stdio: ['pipe', 'inherit', 'inherit'] })
        .on('spawn', () => process.exit(0));
    `;
    await withServer(source, async (vault) => {
      assert.equal((await callMcpTool(vault, 'list_kinds')).text.length, 4_000_000);
    });
  });

  it('rejects instead of crashing when the server stops reading its input', async () => {
    // The server outlives its closed input until the fixture folder goes, so only the write can fail.
    const source = `
      import { closeSync, existsSync } from 'node:fs';
      closeSync(0);
      setInterval(() => { if (!existsSync(import.meta.filename)) process.exit(); }, 10);
    `;
    await withServer(source, (vault) => failsNaming(
      () => callMcpTool(vault, 'list_kinds', { text: 'x'.repeat(4_000_000) }),
      ['failed to write MCP request', 'list_kinds', vault, 'server.mjs'],
    ));
  });

  const retry = ['OATLAS_MCP_PATH', 'OATLAS_MCP_CALL_TIMEOUT_MS=N'];
  for (const [ending, source, parts] of [
    ['exits with a code', "process.stderr.write('server boom'); process.exitCode = 7;", (vault) => ['exited code 7', 'server boom', vault, ...retry]],
    ['dies of a signal', "process.stderr.write('server going'); process.kill(process.pid, 'SIGTERM');", (vault) => ['terminated by SIGTERM', 'server going', vault, ...retry]],
    ['never answers the call', answering("process.stderr.write('no answer')"), (vault) => ['response missing', '"id":1', 'no answer', vault, ...retry]],
    ['answers with a JSON-RPC error', answering("answer({ id, error: { code: -32602, message: 'Invalid params', data: { field: 'operation' } } })"),
      () => ['code=-32602', 'Invalid params', '{"field":"operation"}']],
  ]) {
    it(`names the tool and the cause when the server ${ending}`, () => withServer(source, (vault) => (
      failsNaming(() => callMcpTool(vault, 'query_ontology'), ['query_ontology', ...parts(vault)]))));
  }

  it('names the tool, the vault and the server entry when the server cannot start', () => withServer('', (vault) => {
    const missing = join(vault, 'gone');
    return failsNaming(() => callMcpTool(missing, 'query_ontology'), ['failed to spawn', 'query_ontology', missing, 'server.mjs', 'ENOENT']);
  }));

  // The rejection itself is half the claim: a call that waited on this child would hang here.
  it('times out a server that never answers and ignores SIGTERM, and says how to wait longer', () => withServer(`
    process.on('SIGTERM', () => {});
    process.stderr.write('silent server ready');
    process.stdin.resume();
    setInterval(() => {}, 1000);
  `, (vault) => failsNaming(
    () => callMcpTool(vault, 'list_kinds'),
    ['timed out after 500ms', 'list_kinds', vault, 'OATLAS_MCP_CALL_TIMEOUT_MS=N', 'silent server ready'],
  ), { OATLAS_MCP_CALL_TIMEOUT_MS: '500', OATLAS_MCP_CALL_KILL_GRACE_MS: '25' }));

  it('reads its two wait windows strictly', () => {
    for (const [read, name, fallback] of [
      [mcpCallTimeoutMs, 'OATLAS_MCP_CALL_TIMEOUT_MS', 15_000],
      [mcpKillGraceMs, 'OATLAS_MCP_CALL_KILL_GRACE_MS', 1_000],
    ]) {
      assert.equal(read({}), fallback);
      assert.equal(read({ [name]: '25' }), 25);
      for (const refused of ['250ms', '0']) assert.throws(() => read({ [name]: refused }), new RegExp(`${name} must be a positive integer`));
    }
  });
});

describe('the answer of an MCP call', () => {
  const text = (value) => [{ text: typeof value === 'string' ? value : JSON.stringify(value) }];

  it('is the structured copy, or the text when that is the only copy', () => {
    for (const [result, answer] of [
      [{ content: text({ b: 1, a: 2 }), structuredContent: { a: 2, b: 1 } }, { a: 2, b: 1 }],
      [{ structuredContent: { a: 1 } }, { a: 1 }],
      [{ content: text({ a: 1 }) }, { a: 1 }],
      [{ content: text({ a: 1 }), structuredContent: null }, { a: 1 }],
      [{ content: text('plain response') }, { text: 'plain response' }],
    ]) assert.deepEqual(parseMcpToolResponse({ result }), answer, JSON.stringify(result));
  });

  it('is refused, naming the tool and the place, when the two copies differ', () => {
    for (const [content, structuredContent, reason] of [
      [{ a: 'text' }, { a: 'structured' }, /mismatch \(query_ontology\) · \$\.a: parsed "text", structuredContent "structured"/],
      [{ rows: [{ count: 1 }] }, { rows: [{ count: 2 }] }, /mismatch .*\$\.rows\[0\]\.count: parsed 1, structuredContent 2/],
      [{ total: 1 }, { total: 1, extra: true }, /mismatch .*\$\.extra: parsed undefined, structuredContent true/],
      ['plain response', { a: 1 }, /not JSON \(query_ontology\): "plain response"/],
    ]) {
      assert.throws(() => parseMcpToolResponse({ result: { content: text(content), structuredContent } }, { toolName: 'query_ontology' }), reason);
    }
  });

  it('is refused with the server\'s own words when the tool failed', () => {
    assert.throws(() => parseMcpToolResponse({ result: { isError: true, content: text('bad input') } }), /bad input/);
    assert.throws(() => parseMcpToolResponse({ error: { message: 'tool exploded' } }), /mcp tool error: tool exploded/);
  });
});
