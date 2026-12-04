import { describe, expect, it } from 'vitest';

import { factName, factNames, relationLabel, type RelationWords } from './relation-label';

const WORDS: RelationWords = { threshold: 'Applies when', decided_by: 'Who decides', fact: 'Fact' };

describe('relationLabel', () => {
  it('reads a relation as its message and one without a message as written', () => {
    expect(relationLabel('decided_by', WORDS)).toBe('Who decides');
    expect(relationLabel('steps', WORDS)).toBe('steps');
  });

  it('reads a fact as its name and never shows fact:', () => {
    expect(relationLabel('fact:monthly claims received', WORDS)).toBe('monthly claims received');
    expect(relationLabel('fact:v1.2 cut-off', WORDS)).toBe('v1.2 cut-off');
  });

  it('marks a fact whose name reads as a relation\'s label or raw word as a fact', () => {
    expect(relationLabel('fact:WHO DECIDES', WORDS)).toBe('Fact · WHO DECIDES');
    expect(relationLabel('fact:Who decides', WORDS)).toBe('Fact · Who decides');
    expect(relationLabel('fact:threshold', WORDS)).toBe('Fact · threshold');
    expect(relationLabel('fact:Decided by', WORDS)).toBe('Fact · Decided by');
    expect(relationLabel('fact:decided_by', WORDS)).toBe('Fact · decided_by');
  });

  it('reads a bare fact, a name the report withheld, as the word for the kind', () => {
    expect(relationLabel('fact', WORDS)).toBe('Fact');
  });
});

describe('factNames', () => {
  it('keeps the facts of a document in order and leaves its relations out', () => {
    expect(factNames([{ says: 'decided_by' }, { says: 'fact:books closed' }, { says: 'fact:threshold' }])).toEqual(['books closed', 'threshold']);
    expect(factNames([{ says: 'decided_by' }])).toEqual([]);
    expect(factName('factual')).toBeNull();
  });
});
