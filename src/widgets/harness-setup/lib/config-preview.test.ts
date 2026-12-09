import { describe, expect, it } from 'vitest';

import { configPreview, hookEntryLine, previewWindow, splitJsonLines, visibleSegments, type HookTarget } from './config-preview';

const gone: HookTarget = { label: '.claude/hooks/gone.sh', events: 'PreToolUse', hookStatus: 'missing' };

/* A settings file as a person writes it: the permission rule names the script before the hook does. */
const handWritten = [
  '{',
  '  "permissions": {',
  '    "allow": ["Bash(.claude/hooks/gone.sh:*)"]',
  '  },',
  '  "includeCoAuthoredBy": true,',
  '  "hooks": {',
  '    "PostToolUse": [',
  '      { "hooks": [{ "type": "command", "command": "bash .claude/hooks/gone.sh" }] }',
  '    ],',
  '    "PreToolUse": [',
  '      { "matcher": "Bash", "hooks": [',
  '        { "type": "command", "command": "\\"$CLAUDE_PROJECT_DIR\\"/.claude/hooks/gone.sh" },',
  '        { "type": "command", "command": ".claude/hooks/x/.claude/hooks/gone.sh" },',
  '        { "type": "command", "command": "true" }',
  '      ] }',
  '    ]',
  '  }',
  '}',
].join('\n');

describe('configPreview', () => {
  it('shows a file of several lines as written, so the hit is its line on disk', () => {
    const preview = configPreview('.claude/settings.json', handWritten, gone);
    expect(preview.reformatted).toBe(false);
    expect(preview.lines).toEqual(handWritten.split('\n'));
    expect(preview.hit).toBe(11);
  });

  it('takes the entry under the hook’s own event, not a permission rule or another event', () => {
    const lines = handWritten.split('\n');
    expect(hookEntryLine(lines, { ...gone, events: 'PostToolUse' })).toBe(7);
    expect(hookEntryLine(lines, { ...gone, events: 'Stop' })).toBeNull();
  });

  it('does not take a path that only ends with the script’s path', () => {
    const lines = handWritten.split('\n');
    expect(hookEntryLine(lines, { label: 'hooks/gone.sh', events: 'PreToolUse', hookStatus: 'missing' })).toBeNull();
    expect(hookEntryLine(lines, { label: '.claude/hooks/x/.claude/hooks/gone.sh', events: 'PreToolUse', hookStatus: 'wired' })).toBe(12);
  });

  it('matches a command that runs no script by the whole command, never a value elsewhere', () => {
    expect(hookEntryLine(handWritten.split('\n'), { label: 'true', events: 'PreToolUse', hookStatus: 'unresolved' })).toBe(13);
  });

  it('splits one-line JSON keeping every token as written, and marks it reformatted', () => {
    const text = '{"n":1e3,"big":12345678901234567890,"s":"a\\u202eb","e":{},"l":[],"hooks":{"PreToolUse":[{"hooks":[{"command":".claude/hooks/gone.sh"}]}]}}';
    const preview = configPreview('.claude/settings.json', text, gone);
    expect(preview.reformatted).toBe(true);
    expect(preview.lines.slice(0, 7)).toEqual(['{', '  "n": 1e3,', '  "big": 12345678901234567890,', '  "s": "a\\u202eb",', '  "e": {},', '  "l": [],', '  "hooks": {']);
    expect(preview.lines[preview.hit!]).toBe('            "command": ".claude/hooks/gone.sh"');
    expect(preview.lines.at(-1)).toBe('}');
  });

  it('keeps a one-line file past the size limit, and broken JSON, as written', () => {
    expect(configPreview('a.json', '{ nope', gone)).toEqual({ lines: ['{ nope'], hit: null, reformatted: false });
    const long = `{"pad":"${'x'.repeat(256 * 1024)}"}`;
    expect(configPreview('a.json', long, gone)).toMatchObject({ lines: [long], reformatted: false });
  });

  it('splits brackets that hold a comma inside a string as one token', () => {
    expect(splitJsonLines('{"a":"x,{y}","b":[1,2]}')).toEqual(['{', '  "a": "x,{y}",', '  "b": [', '    1,', '    2', '  ]', '}']);
  });
});

describe('previewWindow', () => {
  it('draws every row of a short file', () => {
    expect(previewWindow(30, 5)).toEqual({ start: 0, end: 30 });
  });

  it('centres a long file on its hit and stays inside it', () => {
    expect(previewWindow(2_000_016, 1_000_000, 400)).toEqual({ start: 999_800, end: 1_000_200 });
    expect(previewWindow(1000, 990, 400)).toEqual({ start: 600, end: 1000 });
    expect(previewWindow(1000, null, 400)).toEqual({ start: 0, end: 400 });
  });
});

describe('visibleSegments', () => {
  it('draws a bidi override and a zero-width space as their code points', () => {
    expect(visibleSegments('a‮b​').segments).toEqual([{ text: 'a' }, { codePoint: 'U+202E' }, { text: 'b' }, { codePoint: 'U+200B' }]);
    expect(visibleSegments('\tplain').segments).toEqual([{ text: '\tplain' }]);
  });

  it('cuts a very long line', () => {
    const { segments, cut } = visibleSegments('x'.repeat(5000));
    expect(cut).toBe(true);
    expect(segments).toEqual([{ text: 'x'.repeat(2000) }]);
  });
});
