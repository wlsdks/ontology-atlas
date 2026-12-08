import { readFileSync } from 'node:fs';
import path from 'node:path';

import { createTranslator } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';

import en from '../../../../../messages/en.json';
import ja from '../../../../../messages/ja.json';
import ko from '../../../../../messages/ko.json';
import zh from '../../../../../messages/zh.json';
import type { ListedAutomation, WayPart } from '@/shared/lib/automations/automation-listing';

import { automationSentence } from './automation-sentence';
import { dayName, readPath, startPhrase, type ChainWords } from './block-words';

const GOLDEN = path.resolve(import.meta.dirname, '../../../../../src-tauri/crates/automation-flow/tests/fixtures/golden');
type Judged = Extract<ListedAutomation['answer'], { state: 'judged' }>;
const golden = (name: string) => JSON.parse(readFileSync(path.join(GOLDEN, `${name}.json`), 'utf8')) as Judged;

const catalogues = { en, ko, ja, zh } as const;
type Locale = keyof typeof catalogues;
const LOCALES = Object.keys(catalogues) as Locale[];

/** What each ready-made sentence must name in every locale, besides its parts: the person's own words and the days. */
const NAMED: Record<string, (locale: Locale) => string[]> = {
  'after-a-meeting': () => ['Pull out decisions, promises and questions', 'Meeting summary'],
  'weekly-note': (locale) => [dayName(locale, 'thursday'), 'Draft the weekly note', 'Weekly note'],
  'promise-follow-up': () => ['Write a short reminder', 'team chat', '#project'],
  'scope-answer-no': () => ['Find requests outside the agreed scope', 'Scope reply'],
  'product-team-note': (locale) => [dayName(locale, 'friday'), 'Collect what customers asked for', 'Note for the product team', 'product team chat'],
  handover: () => ['List what is still open', 'Say where it stands and whom to ask', 'deliverables/handover', 'Handover'],
};

const words = (locale: Locale, onError = vi.fn()) => createTranslator({
  locale, messages: catalogues[locale], namespace: 'automations.organization', onError,
}) as unknown as ChainWords;

/** A clause as it reads in either form, the sentence's last or one more clauses follow. */
const eitherForm = (t: ChainWords, key: string, values: Record<string, string | number>) =>
  [t(key, { ...values, end: 'yes' }), t(key, { ...values, end: 'no' })];

const containsOne = (sentence: string, forms: string[]) => forms.some((form) => sentence.includes(form));

describe('automationSentence', () => {
  const cases = LOCALES.flatMap((locale) => Object.keys(NAMED).map((name) => [locale, name] as const));

  it.each(cases)('in %s, names the start, each read, each way and each thing made or sent of %s', (locale, name) => {
    const onError = vi.fn();
    const t = words(locale, onError);
    const { automation, sentence: parts } = golden(name);
    const sentence = automationSentence(t, locale, automation, parts);

    expect(onError).not.toHaveBeenCalled();
    expect(sentence).not.toMatch(/[{}]|sentence\.|organization\./u);
    expect(sentence.startsWith(startPhrase(t, locale, parts.start!.when))).toBe(true);
    for (const { what } of parts.reads) {
      expect(containsOne(sentence, eitherForm(t, `sentence.read.${what.choice}`, { path: readPath(what) })), what.choice).toBe(true);
    }
    for (const branch of parts.branches) {
      const values = { count: 'count' in branch.test ? branch.test.count : 0, word: 'word' in branch.test ? branch.test.word : '' };
      if (branch.yes.length > 0) expect(sentence).toContain(t(`sentence.test.${branch.test.choice}`, values));
      if (branch.no.length > 0) expect(sentence).toContain(t(`sentence.testNot.${branch.test.choice}`, values));
    }
    const ways: WayPart[] = [...parts.ends, ...parts.branches.flatMap((branch) => [...branch.yes, ...branch.no])];
    for (const way of ways) {
      if (way.part === 'sent' && way.to.via === 'connection') expect(sentence).toContain(way.to.connection);
      if (way.part !== 'branch' && way.asksFirst) expect(sentence).toContain(t('sentence.asksFirst', { action: '' }).trim());
    }
    for (const named of NAMED[name]!(locale)) expect(sentence).toContain(named);
  });

  it('ends a Korean sentence on its final verb form and joins the clauses before it', () => {
    const { automation, sentence: parts } = golden('after-a-meeting');
    const sentence = automationSentence(words('ko'), 'ko', automation, parts);
    expect(sentence.endsWith('올립니다.')).toBe(true);
    expect(sentence).toContain('읽고');
    expect(sentence).not.toContain('읽습니다,');
  });

  it('words a branch with one drawn way as that way alone, with no stop', () => {
    const { automation, sentence: parts } = golden('scope-answer-no');
    const sentence = automationSentence(words('en'), 'en', automation, parts);
    expect(sentence).toContain('if something was found, asks you first, then makes the draft “Scope reply” in Deliverables');
    expect(sentence).not.toContain('stops');
  });
});
