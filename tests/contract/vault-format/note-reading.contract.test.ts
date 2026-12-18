import { describe, expect, it } from 'vitest';

import { heldJudgement } from '@/tests/helpers/held-judgement';

import { askServeProgram } from '../../../scripts/design/look/source-text-program.mjs';
import { definitionSectionCases } from '../../fixtures/definition-section-cases.mjs';
import { excerptMarkCases } from '../../fixtures/excerpt-mark-cases.mjs';

/**
 * What Rust reads of one note, asked as the app asks it: the only reader a screen has. The cases are
 * the ones a person meets; the crates hold the rest (`vault-document`, `open-folder`).
 */

async function read(text: string) {
  const answered = await askServeProgram({ command: 'read_note_texts', texts: [text] });
  if ('error' in answered) throw new Error(answered.error);
  const [note] = answered.ok as Array<{
    frontmatter: Record<string, unknown>;
    diagnostics: Array<{ code: string; line: number; message: string }>;
    body: string;
    firstHeading: string | null;
  }>;
  return note!;
}

describe('a quoted value whose quote does not close at its end', () => {
  const codesOf = async (raw: string) => (await read(raw)).diagnostics.map((found) => found.code);

  const FLAGGED: Array<[string, string]> = [
    ['closing quote followed by text', 'display_ko: "에이전트" 목적지'],
    ['single quotes closing early', "title: 'a' b"],
    ['double quote never closed', 'title: "unclosed'],
    ['a lone quote', 'title: "'],
  ];
  for (const [name, line] of FLAGGED) {
    it(`flags ${name}`, async () => {
      expect(await codesOf(`---\n${line}\n---\n`)).toEqual(['malformed-quoted-scalar']);
    });
  }

  const CLEAN: Array<[string, string]> = [
    ['a properly quoted value', 'title: "a"'],
    ['a properly single-quoted value', "title: 'a'"],
    ['quotes inside an unquoted value', 'title: a "b" c'],
    ['an escaped quote inside a quoted value', 'title: "a \\"b\\""'],
    ['an empty quoted value', 'title: ""'],
    ['an empty value', 'title:'],
    // A wrapping pair goes whenever the last character is the same quote, so both read as written.
    ['an apostrophe inside a closed single-quoted pair', "title: 'Owner's guide'"],
    ['an inner pair inside a closed double-quoted pair', 'display_en: "He said "hi" today"'],
    ['a colon inside the quoted value', 'created_by: "agent:unknown"'],
  ];
  for (const [name, line] of CLEAN) {
    it(`accepts ${name}`, async () => {
      expect(await codesOf(`---\n${line}\n---\n`)).toEqual([]);
    });
  }

  it('names the key and offers the repaired line', async () => {
    const { frontmatter, diagnostics } = await read('---\ndisplay_ko: "에이전트" 목적지\n---\n');
    expect(frontmatter.display_ko).toBe('에이전트" 목적지');
    expect(diagnostics[0]).toEqual({
      code: 'malformed-quoted-scalar',
      line: 2,
      message:
        'Frontmatter line 2 `display_ko:` closes its quote before the end of the value, ' +
        'so the rest is read as literal text. Close the quote or remove it: `display_ko: 에이전트 목적지`',
    });
  });
});

describe('the first heading of a body', () => {
  it('is the first one outside a code block, whatever the line ends', async () => {
    for (const end of ['\n', '\r\n']) {
      expect((await read(['```', '# shell comment', '```', '# Title', ''].join(end))).firstHeading).toBe('Title');
    }
    expect((await read('```\n# hidden\n```\n')).firstHeading).toBeNull();
  });
});

describe('the words a list shows of a body', () => {
  it.each(excerptMarkCases)('keeps a name whole while dropping emphasis: %s', async (body, expected) => {
    const folder = await heldJudgement({ note: body });
    const { notes } = await folder.ask({ type: 'noteDetails', slugs: ['note'] });
    expect(notes[0]?.excerpt).toBe(expected);
  });
});

describe('the definition a body opens with', () => {
  const definitionOf = async (body: string, frontmatter = '') =>
    (await heldJudgement({ note: `---\nkind: capability\n${frontmatter}\n---\n${body}` })).row('note').definitionPreview;

  it('keeps a qualification over several lines, under a recorded title', async () => {
    expect(await definitionOf('\n# 재시도\n\n다시 읽지만 [[report|보고서]]는\n저장하지 않는다.\n\n## Excludes\nPersisting a report.', 'title: Retry\ndisplay_ko: 재시도'))
      .toBe('다시 읽지만 [[report|보고서]]는 저장하지 않는다.');
    expect(await definitionOf('Retry dispatch may write reports\n    # only with explicit approval.'))
      .toBe('Retry dispatch may write reports # only with explicit approval.');
  });
  it.each([
    '# Excludes\nPersisting a report.',
    '## Includes\nRetries.',
    '- Retries.', '+ Retries.', '* Retries.', '1. Retries.',
    '> Retries.', '```text\nRetries.\n```', '~~~\nRetries.\n~~~',
    '    Retries.', '\tRetries.', '<div>Retries.</div>',
    '| Responsibility |\n| --- |\n| Retries |',
    'Responsibility | Policy\n--- | ---\nRetries | Always',
    'Excludes\n========\nPersisting a report.',
    'Excludes\n--------\nPersisting a report.',
    '# Retry\n\n## Excludes\nPersisting a report.',
    '# Retry\n\n# Retry\nRetries.',
    '',
  ])('does not promote block content into a definition: %s', async (body) => {
    expect(await definitionOf(body, 'title: Retry')).toBeUndefined();
  });
  it.each(['## Excludes', '- Excluded', '> Quoted', '```'])('ends prose at the next block: %s', async (block) => {
    expect(await definitionOf(`Retries but never persists.\n${block}\nPersisting a report.`)).toBe('Retries but never persists.');
  });
  it.each(definitionSectionCases)('reads $name without dropping its qualification', async ({ body, expected }) => {
    expect(await definitionOf(body, 'title: Retry')).toBe(expected);
  });
  it.each(['| only with approval |', '<em>only with approval</em>', '![only with approval](policy.png)', '[approval]: policy.md'])('abstains instead of returning an unqualified prefix: %s', async (continuation) => {
    expect(await definitionOf(`Retry dispatch may write reports\n${continuation}`)).toBeUndefined();
  });
});
