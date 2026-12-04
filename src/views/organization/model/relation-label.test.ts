import { describe, expect, it } from 'vitest';

import { factName, factNames, relationLabel, type RelationWords } from './relation-label';

const MESSAGES: Record<string, string> = { 'relations.threshold': 'Applies when', 'relations.decided_by': 'Who decides' };
const WORDS: RelationWords = { has: (key) => key in MESSAGES, word: (key) => MESSAGES[key]! };

describe('relationLabel', () => {
  it('reads a relation as its message and one without a message as written', () => {
    expect(relationLabel('decided_by', WORDS)).toBe('Who decides');
    expect(relationLabel('steps', WORDS)).toBe('steps');
  });

  it('reads a fact as its name and never shows fact:', () => {
    expect(relationLabel('fact:monthly claims received', WORDS)).toBe('monthly claims received');
    expect(relationLabel('fact:v1.2 cut-off', WORDS)).toBe('v1.2 cut-off');
  });

  it('reads a fact whose name is a relation\'s word as that name, not as the relation', () => {
    expect(relationLabel('fact:threshold', WORDS)).toBe('threshold');
  });
});

describe('factNames', () => {
  it('keeps the facts of a document in order and leaves its relations out', () => {
    expect(factNames([{ says: 'decided_by' }, { says: 'fact:books closed' }, { says: 'fact:threshold' }])).toEqual(['books closed', 'threshold']);
    expect(factNames([{ says: 'decided_by' }])).toEqual([]);
    expect(factName('factual')).toBeNull();
  });
});
