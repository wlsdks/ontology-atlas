import { describe, expect, it } from 'vitest';

import { answererPicker, directProviderOf, type AnswererPickerLabels } from './answerer-picker';

const LABELS: AnswererPickerLabels = {
  codingAgents: 'Your coding agents',
  codingAgentsHint: 'Runs in that program',
  direct: 'Direct to a model',
  directHint: 'Atlas sends each request',
  afterTurn: (kind) => `${kind} · after this turn`,
};
const CLAUDE = { value: 'runtime:claude-acp', label: 'Claude Code' };
const ANTHROPIC = { provider: 'anthropic' as const, label: 'Anthropic', kind: 'API key' };
const LOCAL = { provider: 'local' as const, label: 'llama3.2', kind: 'Local model' };

describe('answererPicker', () => {
  it('lists coding agents, then keys and local models, each under its heading', () => {
    const picker = answererPicker({ value: CLAUDE.value, codingAgents: [CLAUDE], direct: [ANTHROPIC, LOCAL], blocked: { codingAgents: false, direct: false }, labels: LABELS });
    expect(picker.groups.map((group) => group.label)).toEqual(['Your coding agents', 'Direct to a model']);
    expect(picker.options.map((option) => [option.label, option.group, option.description])).toEqual([
      ['Claude Code', 'coding-agents', undefined],
      ['Anthropic', 'direct', 'API key'],
      ['llama3.2', 'direct', 'Local model'],
    ]);
    expect(picker.options.map((option) => directProviderOf(option.value))).toEqual([null, 'anthropic', 'local']);
  });

  it('keeps a plain list when only one kind is offered', () => {
    const picker = answererPicker({ value: CLAUDE.value, codingAgents: [CLAUDE], direct: [], blocked: { codingAgents: false, direct: false }, labels: LABELS });
    expect(picker.groups).toEqual([]);
    expect(picker.options).toEqual([{ ...CLAUDE, group: undefined, disabled: undefined }]);
  });

  it('while a turn runs, lists the blocked kind but lets only the current answerer stay picked', () => {
    const fromAgent = answererPicker({ value: CLAUDE.value, codingAgents: [CLAUDE], direct: [ANTHROPIC], blocked: { codingAgents: false, direct: true }, labels: LABELS });
    expect(fromAgent.options.map((option) => [option.label, option.disabled ?? false, option.description])).toEqual([
      ['Claude Code', false, undefined],
      ['Anthropic', true, 'API key · after this turn'],
    ]);
    const fromKey = answererPicker({ value: 'direct:anthropic', codingAgents: [CLAUDE], direct: [ANTHROPIC, LOCAL], blocked: { codingAgents: true, direct: true }, labels: LABELS });
    expect(fromKey.options.map((option) => option.disabled ?? false)).toEqual([true, false, true]);
  });
});
