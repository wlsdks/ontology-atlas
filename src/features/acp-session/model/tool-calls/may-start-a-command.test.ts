import { expect, it } from 'vitest';

import { mayStartACommand } from './may-start-a-command';

it.each([
  ['a shell command', { title: 'pnpm dev', toolKind: 'execute', rawInput: { command: 'pnpm dev' } }, true],
  ['a subagent, which runs commands of its own', { title: 'Check the build', toolKind: 'think' }, true],
  ['a tool of a kind the agent does not name', { title: 'Monitor', toolKind: 'other' }, true],
  ['a read', { title: 'Read notes.md', toolKind: 'read' }, false],
  ['an edit', { title: 'Edit notes.md', toolKind: 'edit' }, false],
  ['an MCP tool of Claude Code', { title: 'mcp__atlas-vault__add_concept', toolKind: 'other' }, false],
  ['an MCP tool of Codex, which calls it a command', { title: 'atlas-vault: add_concept', toolKind: 'execute', rawInput: { server: 'atlas-vault', tool: 'add_concept' } }, false],
  ['a look for tools', { title: 'ToolSearch', toolKind: 'other' }, false],
])('%s', (_name, call, may) => {
  expect(mayStartACommand(call)).toBe(may);
});
