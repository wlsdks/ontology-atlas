import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  doesStandApart,
  offeredModels,
  rememberModel,
  rememberOfferedModels,
  rememberStandsApart,
  rememberTool,
  rememberedModel,
  rememberedTool,
} from './remembered-choices';

const KEY = 'ontology-atlas:agent-choices';
const FOLDER = '/Users/probe/notes';

beforeEach(() => {
  window.localStorage.clear();
});

describe('the chat tool and model kept for a folder', () => {
  it('keeps the tool per folder and the model per folder and tool', () => {
    rememberTool(FOLDER, 'codex-acp');
    rememberModel(FOLDER, 'codex-acp', 'large');
    rememberModel(FOLDER, 'claude-acp', 'small');

    expect(rememberedTool(FOLDER)).toBe('codex-acp');
    expect(rememberedModel(FOLDER, 'codex-acp')).toBe('large');
    expect(rememberedModel(FOLDER, 'claude-acp')).toBe('small');
    expect(rememberedTool('/Users/probe/other')).toBeNull();
    expect(rememberedModel('/Users/probe/other', 'codex-acp')).toBeNull();
  });

  it('replaces the earlier choice instead of adding a second entry', () => {
    rememberTool(FOLDER, 'claude-acp');
    rememberTool(FOLDER, 'codex-acp');
    expect(rememberedTool(FOLDER)).toBe('codex-acp');
    expect(JSON.parse(window.localStorage.getItem(KEY) ?? '{}').tools).toHaveLength(1);
  });

  it('keeps nothing without a folder path, as on the web', () => {
    rememberTool(null, 'codex-acp');
    rememberModel(null, 'codex-acp', 'large');
    expect(window.localStorage.getItem(KEY)).toBeNull();
    expect(rememberedTool(null)).toBeNull();
  });

  it('reads a corrupt or foreign value as nothing kept', () => {
    for (const raw of ['{not json', '[]', '{"v":2,"tools":[["/x","a"]]}', '{"v":1,"tools":[["/x"],["/x",7]],"models":"no"}']) {
      window.localStorage.setItem(KEY, raw);
      expect(rememberedTool('/x')).toBeNull();
      expect(rememberedModel('/x', 'a')).toBeNull();
    }
  });

  it('treats a folder named like an object member as nothing but a key', () => {
    expect(rememberedTool('__proto__')).toBeNull();
    rememberTool('__proto__', 'codex-acp');
    expect(rememberedTool('__proto__')).toBe('codex-acp');
    expect(rememberedTool('constructor')).toBeNull();
  });
});

describe('the models each tool last offered', () => {
  it('keeps the list per tool and replaces it when the tool offers another', () => {
    rememberOfferedModels('codex-acp', [{ id: 'large', name: 'Large' }, { id: 'small', name: '' }]);
    expect(offeredModels('codex-acp')).toEqual([{ id: 'large', name: 'Large' }, { id: 'small', name: 'small' }]);
    expect(offeredModels('claude-acp')).toEqual([]);

    rememberOfferedModels('codex-acp', [{ id: 'small', name: 'Small' }]);
    expect(offeredModels('codex-acp')).toEqual([{ id: 'small', name: 'Small' }]);
  });

  it('keeps the folder choices beside it and forgets the list when a tool offers none', () => {
    rememberTool(FOLDER, 'codex-acp');
    rememberOfferedModels('codex-acp', [{ id: 'large', name: 'Large' }]);
    expect(rememberedTool(FOLDER)).toBe('codex-acp');

    rememberOfferedModels('codex-acp', []);
    expect(offeredModels('codex-acp')).toEqual([]);
    expect(rememberedTool(FOLDER)).toBe('codex-acp');
  });

  it('does not rewrite storage when the same list is reported again', () => {
    rememberOfferedModels('codex-acp', [{ id: 'large', name: 'Large' }]);
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    rememberOfferedModels('codex-acp', [{ id: 'large', name: 'Large' }]);
    expect(setItem).not.toHaveBeenCalled();
    setItem.mockRestore();
  });

  it('reads a malformed list as nothing offered', () => {
    window.localStorage.setItem(KEY, '{"v":1,"offered":[["codex-acp","x"],["claude-acp",[["a"],[1,2]]]]}');
    expect(offeredModels('codex-acp')).toEqual([]);
    expect(offeredModels('claude-acp')).toEqual([]);
  });
});

it('keeps which conversations stand apart, the last two hundred, beside the other choices', () => {
  rememberTool(FOLDER, 'claude-acp');
  for (let at = 0; at <= 200; at += 1) rememberStandsApart(`s${at}`);
  expect([doesStandApart('s0'), doesStandApart('s1'), doesStandApart('s200')]).toEqual([false, true, true]);
  expect(rememberedTool(FOLDER)).toBe('claude-acp');
});
