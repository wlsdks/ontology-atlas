import assert from 'node:assert/strict';
import { test } from 'node:test';

import { foreignServer, listenerDirectory, pickPort } from './playwright-server-owner.mjs';

const fakeLsof = (pid, cwd) => (bin, args) => {
  if (args.includes('-t')) return pid;
  return cwd === null ? '' : `p${pid}\nfcwd\nn${cwd}`;
};

test('a free port and an unreadable owner never refuse', () => {
  assert.equal(listenerDirectory('127.0.0.1', 3100, fakeLsof('', null)), null);
  assert.equal(foreignServer('127.0.0.1', 3100, '/repo', fakeLsof('', null)), null);
  assert.equal(foreignServer('127.0.0.1', 3100, '/repo', fakeLsof('42', null)), null);
});

test('a server started from this checkout or below it is reused', () => {
  assert.equal(foreignServer('127.0.0.1', 3100, '/repo', fakeLsof('42', '/repo')), null);
  assert.equal(foreignServer('127.0.0.1', 3100, '/repo', fakeLsof('42', '/repo/app')), null);
});

test('a server from another worktree or project is refused by name', () => {
  const message = foreignServer('127.0.0.1', 3100, '/repo', fakeLsof('42', '/other/excalidraw-mcp-server'));
  assert.match(message, /\/other\/excalidraw-mcp-server/);
  assert.match(message, /PLAYWRIGHT_BASE_URL/);
  assert.ok(foreignServer('127.0.0.1', 3100, '/repo', fakeLsof('42', '/repo-2')), 'a sibling prefix is not this checkout');
});

test('asks lsof about the address Playwright connects to', () => {
  const seen = [];
  const exec = (bin, args) => { seen.push(args.join(' ')); return ''; };
  listenerDirectory('127.0.0.1', 3100, exec);
  listenerDirectory('localhost', 3100, exec);
  assert.match(seen[0], /-iTCP@127\.0\.0\.1:3100/);
  assert.match(seen[1], /-iTCP:3100/);
});

/** A fake lsof over a table of port -> serving directory. */
const servers = (table) => (bin, args) => {
  const spec = args.find((arg) => arg.startsWith('-iTCP'));
  if (spec) {
    const port = Number(spec.split(':').pop());
    return table[port] ? String(port) : '';
  }
  const pid = Number(args[args.indexOf('-p') + 1]);
  return `p${pid}\nfcwd\nn${table[pid]}`;
};

test('the default port is kept while it is free or this checkout serves it', () => {
  assert.equal(pickPort({ host: '127.0.0.1', preferred: 3110, pair: true, checkout: '/repo', exec: servers({}) }), 3110);
  const own = servers({ 3110: '/repo', 3111: '/repo' });
  assert.equal(pickPort({ host: '127.0.0.1', preferred: 3110, pair: true, checkout: '/repo', exec: own }), 3110);
});

test("another checkout's server on the default or the port above it moves the run to a free pair", () => {
  for (const table of [{ 3110: '/other' }, { 3111: '/other' }]) {
    const port = pickPort({ host: '127.0.0.1', preferred: 3110, pair: true, checkout: '/repo', exec: servers(table) });
    assert.ok(port >= 3400 && port <= 3998 && port % 2 === 0, `moved to ${port}`);
  }
  const single = pickPort({ host: '127.0.0.1', preferred: 3100, pair: false, checkout: '/repo', exec: servers({ 3101: '/other' }) });
  assert.equal(single, 3100, 'one surface ignores the port above it');
});

test('two checkouts that both lose the default start their search at different pairs', () => {
  const taken = servers({ 3110: '/other' });
  const a = pickPort({ host: '127.0.0.1', preferred: 3110, pair: true, checkout: '/repo-a', exec: taken });
  const b = pickPort({ host: '127.0.0.1', preferred: 3110, pair: true, checkout: '/repo-b', exec: taken });
  assert.notEqual(a, b);
});

test('a pair taken by another checkout is skipped for the next one', () => {
  const first = pickPort({ host: '127.0.0.1', preferred: 3110, pair: true, checkout: '/repo', exec: servers({ 3110: '/other' }) });
  const next = pickPort({ host: '127.0.0.1', preferred: 3110, pair: true, checkout: '/repo', exec: servers({ 3110: '/other', [first + 1]: '/other' }) });
  assert.equal(next, first === 3998 ? 3400 : first + 2);
});
