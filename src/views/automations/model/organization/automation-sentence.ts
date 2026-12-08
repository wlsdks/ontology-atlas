import type { Automation, BranchTest, SentenceParts, WayPart } from '@/shared/lib/automations/automation-listing';

import { readPath, startPhrase, textWords, type ChainWords } from './block-words';

/**
 * The one sentence under an automation's chain, composed from the sentence parts Rust gives and
 * nothing else: its start, what it reads, each AI step, what it makes or sends on the way that
 * passes no branch, and each way of each branch. A clause is written in the form that ends the
 * sentence only when it is the last; Korean and Japanese end a sentence on a different verb form
 * than they join one with.
 */

/** A clause, written as the sentence's last or as one that more clauses follow. */
type Clause = (last: boolean) => string;

const ending = (last: boolean) => (last ? 'yes' : 'no');

/** Clauses joined as the locale joins them: two with `pair`, more with `between` and `last`. */
function joined(t: ChainWords, clauses: Clause[], last: boolean): string {
  const written = clauses.map((clause, index) => clause(last && index === clauses.length - 1));
  if (written.length <= 1) return written.join('');
  if (written.length === 2) return written.join(t('sentence.pair'));
  return `${written.slice(0, -1).join(t('sentence.between'))}${t('sentence.last')}${written.at(-1)}`;
}

/** A Markdown file named by a pick is one file per item: its own words already say "for each item". */
const writesFilePerItem = (part: WayPart) => part.part === 'made' && part.what.choice === 'markdownFile' && part.what.name.some((piece) => 'pick' in piece);

function wayClause(t: ChainWords, automation: Automation, part: WayPart): Clause {
  return (last) => {
    const end = ending(last);
    if (part.part === 'branch') return t('sentence.toBranch', { end });
    let action: string;
    if (part.part === 'sent') {
      action = part.to.via === 'service'
        ? t('sentence.sentService', { end, service: part.to.service, to: part.to.to })
        : t('sentence.sentConnection', { end, connection: part.to.connection });
    } else {
      const what = part.what;
      if (what.choice === 'deliverableDraft' || what.choice === 'wikiDraft') {
        action = t(`sentence.made.${what.choice}`, { end, title: textWords(t, automation, what.title) });
      } else if (what.choice === 'markdownFile') {
        action = writesFilePerItem(part)
          ? t('sentence.made.markdownFilePerItem', { end, folder: what.folder })
          : t('sentence.made.markdownFile', { end, folder: what.folder, name: textWords(t, automation, what.name) });
      } else {
        action = t(`sentence.made.${what.choice}`, { end });
      }
    }
    if (part.forEach !== null && !writesFilePerItem(part)) {
      action = t('sentence.forEach', { action });
    }
    return part.asksFirst ? t('sentence.asksFirst', { action }) : action;
  };
}

function testValues(test: BranchTest): Record<string, string | number> {
  return { count: 'count' in test ? test.count : 0, word: 'word' in test ? test.word : '' };
}

function branchClause(t: ChainWords, automation: Automation, branch: SentenceParts['branches'][number]): Clause {
  const way = (testKey: 'test' | 'testNot', parts: WayPart[]): Clause => (last) => t('sentence.ifWay', {
    test: t(`sentence.${testKey}.${branch.test.choice}`, testValues(branch.test)),
    actions: parts.length === 0 ? t('sentence.stops', { end: ending(last) }) : joined(t, parts.map((part) => wayClause(t, automation, part)), last),
  });
  const yes = way('test', branch.yes);
  const no = way('testNot', branch.no);
  if (branch.no.length === 0) return yes;
  if (branch.yes.length === 0) return no;
  return (last) => t('sentence.either', { yes: yes(false), no: no(last) });
}

export function automationSentence(t: ChainWords, locale: string, automation: Automation, parts: SentenceParts): string {
  const clauses: Clause[] = [
    ...parts.reads.map(({ what }): Clause => (last) => t(`sentence.read.${what.choice}`, { end: ending(last), path: readPath(what) })),
    ...parts.aiSteps.map(({ title, bot }): Clause => (last) => t('sentence.aiStep', { end: ending(last), who: bot ?? t('codingAgent'), title })),
    ...parts.ends.map((part) => wayClause(t, automation, part)),
    ...parts.branches.map((branch) => branchClause(t, automation, branch)),
  ];
  const start = parts.start ? startPhrase(t, locale, parts.start.when) : '';
  return t('sentence.whole', { start, clauses: joined(t, clauses, true) });
}
