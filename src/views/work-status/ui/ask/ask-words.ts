import { useTranslations } from 'use-intl';

import type { RunningAsk } from '@/shared/lib/work-status/signals/running-board';
import type { StepLine } from '@/shared/lib/work-status/tauri-work-status';

import type { AskAnswer } from '../../model/monitor-view';

export type AtlasAsk = Extract<RunningAsk, { kind: 'atlas' }>;
export type OutsideAsk = Extract<RunningAsk, { kind: 'outside' }>;

/** What an atlas request asks about besides a command: a path outside the folder, or a card's own target. */
export const askTarget = (ask: AtlasAsk): string | null => ask.path ?? (ask.question.kind === 'card' ? ask.question.target : null);

const WRITES: ReadonlySet<string> = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);

/** The file an outside agent waits to write, by its name; its whole path stands under the question. */
const writtenFile = (ask: OutsideAsk): string | null => {
  const step = ask.waitsFor === 'approval' ? ask.step?.step : null;
  return step && WRITES.has(step.tool) ? (step.line.words[0]?.split('/').at(-1) || null) : null;
};

const oneSpaced = (text: string) => text.split(/\s+/).filter(Boolean).join(' ');

/** Whether a command goes on past the words of its line: a second one after `&&`, a script, a word cut away. */
export const goesOn = (line: StepLine | null): boolean => line !== null && line.full !== null && oneSpaced(line.words.join(' ')) !== oneSpaced(line.full);

/** Whether an outside agent's request says more than that it waits. */
export const isQuestionKnown = (ask: RunningAsk): boolean => ask.kind === 'atlas' || Boolean(ask.question || ask.push || ask.step?.step.line.full != null || ask.waitsFor === 'approval');

/**
 * The question a request asks: the conversation card's own words, a plain push with how many
 * commits go where, or an outside agent's own question. An outside agent whose question is not
 * known says where to answer instead.
 */
export function useAskQuestion(): (ask: RunningAsk) => string {
  const t = useTranslations('workStatus');
  const card = useTranslations('acpChat.permission');
  const where = useAskWhere();
  return ask => {
    if (ask.kind === 'outside') {
      if (ask.question) return ask.question;
      if (ask.push) return t('ask.push', ask.push);
      if (ask.step?.step.line.full != null) return card('commandTitle');
      const file = writtenFile(ask);
      if (file !== null) return t('ask.changeFile', { file });
      return ask.waitsFor === 'approval' ? card('unknownTarget') : where(ask);
    }
    const { question } = ask;
    if (question.kind === 'push') return t('ask.push', { count: question.count, remote: question.remote });
    if (question.kind === 'command') return card('commandTitle');
    if (question.kind === 'outsideAccess') return card('title');
    const held = question.card;
    if (held && !held.isWhole) return t('ask.changes', { count: held.changes });
    if (held && held.files.length > 1) return t('ask.files', { count: held.files.length });
    if (question.action === 'execute') return card('commandTitle');
    if (question.action === 'read') return card('title');
    if (question.action === 'edit' || question.action === 'delete') return card('consentTitle');
    return card('unknownTarget');
  };
}

/** Where an agent started outside Atlas is answered: its own program, and the terminal when known. */
export function useAskWhere(): (ask: OutsideAsk) => string {
  const t = useTranslations('workStatus');
  return ask => {
    const tool = t(`tool.${ask.tool}`);
    return ask.terminal ? t('ask.answerIn', { tool, terminal: t(`terminal.${ask.terminal}`) }) : t('ask.answerWhere', { tool });
  };
}

/** What the last press on a request did. */
export function useAnswerSaid(): (answer: AskAnswer) => string {
  const t = useTranslations('workStatus.ask');
  const card = useTranslations('acpChat.permission');
  return ({ choice, response }) => {
    if (response === 'answeredThere') return t('answeredThere');
    if (response === 'failed') return card('answered.failed');
    return card(choice === 'allow_once' ? 'answered.allow' : 'answered.reject');
  };
}
