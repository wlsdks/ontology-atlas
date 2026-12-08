import { createTranslator } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';

import en from '../../../../../messages/en.json';
import ja from '../../../../../messages/ja.json';
import ko from '../../../../../messages/ko.json';
import zh from '../../../../../messages/zh.json';
import type { Refusal } from '@/shared/lib/automations/automation-listing';

import type { ChainWords } from './block-words';
import { refusalSentence } from './refusal-words';

const catalogues = { en, ko, ja, zh } as const;

/** One refusal of every kind the judge gives (`refusal.rs`), each naming what it names. */
const EVERY_KIND: Refusal[] = [
  ...(['notUtf8', 'noFrontmatter', 'neverCloses', 'notYaml', 'notAMap', 'tooLarge', 'anchorOrAlias', 'tooDeep', 'severalDocuments'] as const)
    .map((reason): Refusal => ({ refusal: 'unreadable', reason })),
  { refusal: 'unknownKey', key: 'schedule' },
  { refusal: 'missingTitle' },
  { refusal: 'notAList', key: 'lines' },
  { refusal: 'tooManyBlocks', most: 200 },
  { refusal: 'blockNotAMap', index: 0 },
  { refusal: 'missingId', index: 2 },
  { refusal: 'malformedId', index: 1, id: 'Two Words' },
  { refusal: 'repeatedId', block: 'ask' },
  { refusal: 'unknownKind', block: 'ask', kind: null },
  { refusal: 'unknownKind', block: 'ask', kind: 'pause' },
  { refusal: 'unknownField', block: 'ask', field: 'colour' },
  { refusal: 'missingField', block: 'differs', field: 'test' },
  { refusal: 'fieldNotText', block: 'note', field: 'title' },
  { refusal: 'unknownChoice', block: 'differs', field: 'test', choice: 'maybe-empty' },
  { refusal: 'choiceForOtherFolder', block: 'merged', field: 'when', choice: 'commit-lands' },
  { refusal: 'invalidValue', block: 'friday', field: 'at' },
  { refusal: 'pickNotAllowed', block: 'page', field: 'folder' },
  { refusal: 'addressInFile', block: 'post', field: 'connection' },
  { refusal: 'addressNotPublic', block: 'get', field: 'from' },
  { refusal: 'pickWrongShape', block: 'each', field: 'over', pick: 'brief', needs: 'list' },
  { refusal: 'pickWrongShape', block: 'note', field: 'content', pick: 'ask', needs: null },
  { refusal: 'folderNotWritable', block: 'page', field: 'folder' },
  { refusal: 'malformedPick', block: 'note', field: 'content' },
  { refusal: 'notOnePick', block: 'each', field: 'over' },
  { refusal: 'malformedLine', index: 3 },
  { refusal: 'lineToUnknownBlock', index: 4, id: 'gone' },
  { refusal: 'exitNotOnBlock', block: 'record', exit: 'yes' },
  { refusal: 'repeatedLine', index: 5 },
  { refusal: 'exitUsedTwice', block: 'differs', exit: 'no' },
  { refusal: 'noStart' },
  { refusal: 'moreThanOneStart', blocks: ['due', 'arrives'] },
  { refusal: 'lineIntoStart', block: 'due' },
  { refusal: 'unreached', block: 'flag' },
  { refusal: 'cycle', block: 'draft' },
  { refusal: 'entersForEachBody', block: 'brief', forEach: 'each' },
  { refusal: 'notAnEnd', block: 'note', next: 'draft' },
  { refusal: 'destinationIsPick', block: 'post', field: 'to' },
  { refusal: 'pickNamesUnknownBlock', block: 'note', field: 'content', pick: 'gone' },
  { refusal: 'pickNotBefore', block: 'note', field: 'content', pick: 'summary' },
  { refusal: 'notAFetch', block: 'read', pick: 'note' },
  { refusal: 'missingInstruction', block: 'extract' },
  { refusal: 'sectionNoBlockOwns', heading: 'notes' },
  { refusal: 'repeatedSection', heading: 'extract' },
  { refusal: 'unclosedFence', heading: 'extract' },
];

describe('refusalSentence', () => {
  it.each(Object.keys(catalogues) as Array<keyof typeof catalogues>)('words every refusal in %s and names its block and field', (locale) => {
    const onError = vi.fn();
    const t = createTranslator({ locale, messages: catalogues[locale], namespace: 'automations.organization', onError }) as unknown as ChainWords;
    for (const refusal of EVERY_KIND) {
      const sentence = refusalSentence(t, refusal);
      expect(sentence, refusal.refusal).not.toMatch(/\{\w+\}|refusal\./u);
      if ('block' in refusal) expect(sentence, refusal.refusal).toContain(refusal.block);
      if ('field' in refusal) expect(sentence, refusal.refusal).toContain(refusal.field);
    }
    expect(onError).not.toHaveBeenCalled();
  });

  it('counts a block and a line from one', () => {
    const t = createTranslator({ locale: 'en', messages: en, namespace: 'automations.organization' }) as unknown as ChainWords;
    expect(refusalSentence(t, { refusal: 'missingId', index: 0 })).toBe('Block 1 has no id.');
  });
});
