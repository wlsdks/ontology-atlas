import { describe, expect, it } from 'vitest';

import { WIKI_PAGE_TEMPLATE } from '@/shared/lib/library/wiki-page-schema';
import { parseFrontmatter } from '@/shared/lib/vault-document/parse-frontmatter';

import { declaresKind, frontmatterKeys, roundDraftProblem } from './round-draft-problem';

const DRAFT = WIKI_PAGE_TEMPLATE.replace(/sources\/<file>/g, 'sources/plan.pdf');
const withLine = (line: string) => DRAFT.replace('status: draft\n', `status: draft\n${line}\n`);

describe('what reads as a round draft', () => {
  it('accepts the template draft and nothing that could read otherwise', () => {
    expect(roundDraftProblem(DRAFT)).toBeNull();
    expect(roundDraftProblem(DRAFT.replace('\n', '\r\n'))).toBeNull();
    expect(roundDraftProblem(DRAFT.replace('status: draft', 'status: reviewed'))).toEqual({ reason: 'not-draft' });
    expect(roundDraftProblem(DRAFT.replace('status: draft', 'status: "draft"'))).toEqual({ reason: 'not-draft' });
    expect(roundDraftProblem(DRAFT.replace('status: draft\n', ''))).toEqual({ reason: 'not-draft' });
    expect(roundDraftProblem('# Plan\n')).toEqual({ reason: 'no-frontmatter' });
  });

  it('refuses a key written twice, in any case or indentation, and a kind: line', () => {
    expect(roundDraftProblem(withLine('status: reviewed'))).toEqual({ reason: 'duplicate-key', key: 'status' });
    expect(roundDraftProblem(withLine('  status: draft'))).toEqual({ reason: 'duplicate-key', key: 'status' });
    expect(roundDraftProblem(withLine('Status: reviewed'))).toEqual({ reason: 'duplicate-key', key: 'status' });
    expect(roundDraftProblem(withLine('describes: [capabilities/checkout]'))).toEqual({ reason: 'forbidden-key', key: 'describes' });
    expect(roundDraftProblem(withLine('kind: capability'))).toEqual({ reason: 'forbidden-key', key: 'kind' });
  });

  it('reads a quoted key as the readers unquote it', () => {
    expect(roundDraftProblem('---\ntitle: P\nstatus: draft\n"kind": capability\n---\n')).toEqual({ reason: 'forbidden-key', key: 'kind' });
    expect(roundDraftProblem(withLine("'kind' : capability"))).toEqual({ reason: 'forbidden-key', key: 'kind' });
    expect(roundDraftProblem(withLine('"Kind": capability'))).toEqual({ reason: 'forbidden-key', key: 'kind' });
    expect(roundDraftProblem(withLine("'status': reviewed"))).toEqual({ reason: 'duplicate-key', key: 'status' });
    expect(declaresKind('---\n"kind": capability\n---\n')).toBe(true);
  });

  it('reads every line the readers read, which only a line of --- and spaces or tabs closes', () => {
    expect(roundDraftProblem(withLine('----\nkind: capability'))).toEqual({ reason: 'forbidden-key', key: 'kind' });
    expect(roundDraftProblem('---\ntitle: P\nstatus: draft\n---\r\r\nkind: capability\n---\nbody\n'))
      .toEqual({ reason: 'forbidden-key', key: 'kind' });
    expect(declaresKind('---\ntitle: P\n---x\nkind: capability\n---\n')).toBe(true);
    expect(declaresKind('---\ntitle: P\n---x\n')).toBe(false);
  });

  it('counts every key the reader reads, on every text built from fence and key pieces', () => {
    const pieces = ['---', '--- \t', '----', '---x', '\n', '\r\n', '\r', 'kind: c', '"kind": c', "'kind' : c",
      'title: a', 'status: draft', '\uFEFF', ' ', '\t', 'uid: u', '- x', '# kind: c', '  kind: c', 'x'];
    let seed = 0x9e3779b9;
    const next = () => {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      return seed >>> 0;
    };
    const missed: string[] = [];
    for (let round = 0; round < 50_000; round += 1) {
      let text = '---\n';
      for (let count = next() % 14; count > 0; count -= 1) text += pieces[next() % pieces.length];
      if (next() % 2 === 0) text += '\n---\n';
      // A list item read as a key names no key the gate refuses or counts twice.
      const read = Object.keys(parseFrontmatter(text).frontmatter).filter((key) => !/^\s*-(\s|$)/.test(key));
      const counted = new Set((frontmatterKeys(text) ?? []).map(({ key }) => key));
      if (read.some((key) => !counted.has(key.trim().normalize('NFC').toLowerCase()))) missed.push(text);
    }
    expect(missed).toEqual([]);
  });

  it('carries the links to concepts it found unchanged, and refuses one it adds, changes or drops', () => {
    const links = 'describes:\n  - capabilities/checkout\nrelation_notes:\n  capabilities/checkout: "Facts 1-2 describe checkout."';
    const linked = withLine(links);
    const revised = linked.replace('## Summary\n', '## Summary\n\nRevised.\n');
    expect(roundDraftProblem(revised, linked)).toBeNull();
    expect(roundDraftProblem(revised.replace('  - capabilities/checkout', '- capabilities/checkout'), linked)).toBeNull();
    expect(roundDraftProblem(revised, null)).toEqual({ reason: 'forbidden-key', key: 'describes' });
    expect(roundDraftProblem(revised, DRAFT)).toEqual({ reason: 'forbidden-key', key: 'describes' });
    expect(roundDraftProblem(revised.replace('  - capabilities/checkout', '  - capabilities/checkout\n  - capabilities/login'), linked))
      .toEqual({ reason: 'forbidden-key', key: 'describes' });
    expect(roundDraftProblem(revised.replace('describe checkout.', 'say more.'), linked))
      .toEqual({ reason: 'forbidden-key', key: 'relation_notes' });
    expect(roundDraftProblem(DRAFT, linked)).toEqual({ reason: 'forbidden-key', key: 'describes' });
    expect(roundDraftProblem(withLine('Describes: [capabilities/checkout]'), withLine('Describes: [capabilities/checkout]')))
      .toEqual({ reason: 'forbidden-key', key: 'describes' });
  });
});
