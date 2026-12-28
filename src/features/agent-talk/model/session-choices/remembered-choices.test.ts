import { beforeEach, describe, expect, it } from 'vitest';

import {
  chosenInTalk,
  keepChosenInTalk,
  rememberModel,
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

describe('what was chosen in a conversation', () => {
  const chosen = { model: 'sonnet', effort: null, hasRun: true };

  it('is kept beside what the folder has, until nothing is chosen any more', () => {
    rememberModel(FOLDER, 'claude-acp', 'opus');
    keepChosenInTalk('c-1', chosen);
    expect([chosenInTalk('c-1'), chosenInTalk('c-2'), rememberedModel(FOLDER, 'claude-acp')]).toEqual([chosen, null, 'opus']);
    keepChosenInTalk('c-1', { ...chosen, model: null });
    expect(chosenInTalk('c-1')).toBeNull();
  });

  it('is let go of for the conversation that was longest not chosen for', () => {
    const talks = Array.from({ length: 500 }, (_, at) => [`c-${at}`, 'opus', null, true]);
    window.localStorage.setItem(KEY, JSON.stringify({ v: 1, talks }));
    keepChosenInTalk('c-0', chosen);
    keepChosenInTalk('c-new', chosen);
    expect([chosenInTalk('c-0'), chosenInTalk('c-1'), chosenInTalk('c-new')]).toEqual([chosen, null, chosen]);
  });

  it('is nothing where the entry is damaged', () => {
    window.localStorage.setItem(KEY, JSON.stringify({ v: 1, talks: [['c-1', 'opus', null], ['c-2', 7, null, true], ['c-3', 'opus', null, 'yes'], ['c-4', 'opus', null, false]] }));
    expect(['c-1', 'c-2', 'c-3', 'c-4'].map(chosenInTalk)).toEqual([null, null, null, { model: 'opus', effort: null, hasRun: false }]);
  });
});
