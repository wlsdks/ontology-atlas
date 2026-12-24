// Opening lines come from real data in fixed slot priority, and three are never forced.
import { describe, expect, it } from 'vitest';

import type { ConceptGaps } from '@/entities/knowledge-graph';

import {
  buildFirstWords,
  nodeIntent,
  screenIntentFor,
  sentenceForIntent,
  type FirstWordsLabels,
  type FirstWordsNode,
} from './first-words';

const labels: FirstWordsLabels = {
  missingDefinition: (title) => `def:${title}`,
  missingDomain: (title) => `domain:${title}`,
  missingRelations: (title) => `rel:${title}`,
  impact: (title) => `impact:${title}`,
  codeChanged: (title, path) => `changed:${title}:${path}`,
  codeGone: (title, path) => `gone:${title}:${path}`,
  mapReview: 'map',
  emptyVault: 'empty',
  documentsOnly: (count) => `documents:${count}`,
  codeOnly: 'code',
};

function node(overrides: Partial<FirstWordsNode> & { title: string }): FirstWordsNode {
  return {
    id: `capability:${overrides.title}`,
    kind: 'capability',
    evidenceIds: [`capabilities/${overrides.title}`],
    hasOwnDocument: true,
    agentSlug: `capabilities/${overrides.title}`,
    ref: null,
    ...overrides,
  } as FirstWordsNode;
}

function facts(
  entries: Record<string, { findings?: readonly string[]; domainRef?: string | null }>,
): ConceptGaps {
  const slugsWhere = (lacks: (entry: (typeof entries)[string]) => boolean) =>
    new Set(Object.keys(entries).filter((slug) => lacks(entries[slug]!)));
  return {
    documents: new Set(Object.keys(entries)),
    definition: slugsWhere(({ findings }) => findings?.includes('definition-missing') ?? false),
    domain: slugsWhere(({ domainRef }) => domainRef === null),
  };
}

describe('buildFirstWords', () => {
  it('offers a single chip in an empty folder without naming concepts', () => {
    const chips = buildFirstWords(
      { nodes: [], conceptGaps: facts({}), focusedRef: null, documentCount: 0, hasCode: false },
      labels,
    );
    expect(chips).toHaveLength(1);
    expect(chips[0].intent.kind).toBe('empty-vault');
    expect(chips[0].text).toBe('empty');
  });

  it('offers the code of a project, not the README beside it', () => {
    const chips = buildFirstWords({ nodes: [], conceptGaps: facts({}), focusedRef: null, documentCount: 1, hasCode: true }, labels);
    expect(chips.map(({ text }) => text)).toEqual(['code']);
  });

  it('names the notes of a folder that holds only notes, instead of calling it empty', () => {
    const chips = buildFirstWords({ nodes: [], conceptGaps: facts({}), focusedRef: null, documentCount: 7, hasCode: false }, labels);
    expect(chips.map((chip) => chip.text)).toEqual(['documents:7']);
  });

  it('asks only about the concept on screen, its blank first, then what a change to it reaches', () => {
    const chips = buildFirstWords(
      {
        nodes: [node({ title: 'pay' }), node({ title: 'refund' })],
        conceptGaps: facts({
          'capabilities/pay': { findings: ['definition-missing'] },
          'capabilities/refund': { domainRef: null },
        }),
        focusedRef: 'capabilities/pay', documentCount: 0, hasCode: false,
      },
      labels,
    );
    expect(chips.map((chip) => chip.slot)).toEqual(['screen', 'screen', 'standing']);
    expect(chips.map((chip) => chip.text)).toEqual(['def:pay', 'impact:pay', 'map']);
  });

  it('creates no screen slot without a focus', () => {
    const chips = buildFirstWords(
      {
        nodes: [node({ title: 'refund' })],
        conceptGaps: facts({ 'capabilities/refund': { domainRef: null } }),
        focusedRef: null, documentCount: 0, hasCode: false,
      },
      labels,
    );
    expect(chips.map((chip) => chip.slot)).toEqual(['queue', 'standing']);
  });

  it('keeps only the standing slots in a folder with no defects', () => {
    const chips = buildFirstWords(
      {
        nodes: [node({ title: 'pay' })],
        conceptGaps: facts({ 'capabilities/pay': {} }),
        focusedRef: null, documentCount: 0, hasCode: false,
      },
      labels,
    );
    expect(chips).toHaveLength(1);
    expect(chips[0].slot).toBe('standing');
  });

  it('leads with what a change reaches when the concept on screen lacks nothing', () => {
    const chips = buildFirstWords(
      {
        nodes: [node({ title: 'pay' })],
        conceptGaps: facts({ 'capabilities/pay': {} }),
        focusedRef: 'capabilities/pay', documentCount: 0, hasCode: false,
      },
      labels,
    );
    expect(chips.map((chip) => chip.text)).toEqual(['impact:pay', 'rel:pay', 'map']);
  });

  it('does not name a derived concept without its own document', () => {
    const derived = node({ title: 'derived', hasOwnDocument: false });
    const chips = buildFirstWords(
      {
        nodes: [derived],
        conceptGaps: facts({ 'capabilities/derived': { findings: ['definition-missing'] } }),
        focusedRef: 'capabilities/derived', documentCount: 0, hasCode: false,
      },
      labels,
    );
    expect(chips).toHaveLength(1);
    expect(chips[0].intent.kind).toBe('empty-vault');
    expect(screenIntentFor(derived, facts({}))).toBeNull();
  });

  it('asks a question instead of a claim for a healthy concept', () => {
    const intent = screenIntentFor(
      node({ title: 'pay' }),
      facts({ 'capabilities/pay': {} }),
    );
    expect(intent?.kind).toBe('missing-relations');
    expect(sentenceForIntent(intent!, labels)).toBe('rel:pay');
  });

  it('asks about the cited file the screen says changed or is gone', () => {
    const ask = (moved: { path: string; gone: boolean }, findings: readonly string[] = []) =>
      sentenceForIntent(
        screenIntentFor(node({ title: 'pay' }), facts({ 'capabilities/pay': { findings } }), moved)!,
        labels,
      );
    expect(ask({ path: 'src/pay.ts', gone: false })).toBe('changed:pay:src/pay.ts');
    expect(ask({ path: 'src/pay.ts', gone: true })).toBe('gone:pay:src/pay.ts');
    expect(ask({ path: 'src/pay.ts', gone: false }, ['definition-missing'])).toBe('def:pay');
  });

  it('orders chips by name so the same folder yields the same order', () => {
    const input = {
      nodes: [node({ title: 'zulu' }), node({ title: 'alpha' })],
      conceptGaps: facts({
        'capabilities/zulu': { findings: ['definition-missing'] },
        'capabilities/alpha': { findings: ['definition-missing'] },
      }),
      focusedRef: null, documentCount: 0, hasCode: false,
    };
    expect(buildFirstWords(input, labels)[0].text).toBe('def:alpha');
    expect(buildFirstWords(input, labels)[0].text).toBe('def:alpha');
  });
});

describe('shared generator for queue rows and first chips', () => {
  it('produces the same sentence for a queue row and the first chip of an empty chat', () => {
    const target = node({ title: 'pay' });
    const conceptGaps = facts({ 'capabilities/pay': { findings: ['definition-missing'] } });
    const fromChip = buildFirstWords(
      { nodes: [target], conceptGaps, focusedRef: 'capabilities/pay', documentCount: 0, hasCode: false },
      labels,
    )[0].text;
    const fromSeam = sentenceForIntent(
      nodeIntent(target, 'missing-definition')!,
      labels,
    );
    expect(fromSeam).toBe(fromChip);
  });
});
