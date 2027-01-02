import { useTranslations } from 'use-intl';

import { spelledOut } from '@/features/agent-talk';

import type { Stop, WorkPart } from '../../../model/talk/line-of-work';
import { fileName } from '../../../model/talk/talk-rows';
import { useShownCommand } from './use-shown-command';

/** As much of a command as names it beside the other labels. */
const LONGEST_COMMAND = 24;

/** What one part of the work is called, on its line and to a screen reader. */
export function useWorkWords(): (part: WorkPart) => string {
  const t = useTranslations('workStatus.conversation');
  const ofChecks = useTranslations('workStatus.startWork.came.checks');
  const shownOf = useShownCommand();
  const whatOf = ({ what, about }: Exclude<Stop, { is: 'check' }>) => {
    const command = about === null ? '' : shownOf(about).shown.trim().replace(/\s+/g, ' ');
    return command === '' ? t(`line.what.${what}`) : command.length > LONGEST_COMMAND ? `${command.slice(0, LONGEST_COMMAND).trimEnd()}…` : command;
  };
  const ofFiles = (files: readonly string[], one: 'readOne' | 'changedOne', many: 'readFiles' | 'changedFiles', none: 'read' | 'changed') =>
    files.length === 0 ? t(none) : files.length === 1 ? t(`line.${one}`, { file: spelledOut(fileName(files[0]!)) }) : t(many, { count: files.length });
  const ofStop = (stop: Stop): string => {
    if (stop.is !== 'check') return t(stop.is === 'failed' ? 'line.failed' : 'line.denied', { what: whatOf(stop) });
    const { kind, outcome, tests } = stop;
    switch (outcome) {
      case 'passed': return ofChecks('passed', { names: tests === null || kind === 'typecheck' || kind === 'lint' ? ofChecks(`first.${kind}`) : ofChecks(`countOf.${kind}`, { count: tests }) });
      case 'failed': return tests === null ? ofChecks('failed', { first: ofChecks(`first.${kind}`) }) : ofChecks(`failedCount.${kind}`, { count: tests });
      case 'ran-none': return ofChecks('failedCount.none', { kind: ofChecks(`kind.${kind}`) });
      case 'not-known': return t('line.ran', { check: ofChecks(`first.${kind}`) });
    }
  };
  return (part) => {
    switch (part.is) {
      case 'looks': return ofFiles(part.files, 'readOne', 'readFiles', 'read');
      case 'edits': return ofFiles(part.files, 'changedOne', 'changedFiles', 'changed');
      case 'runs': return t('ranCommands', { count: part.count });
      case 'uses': return t('usedTools', { count: part.count });
      case 'stop': return ofStop(part.stop);
      case 'waits': return t('line.waits');
      case 'asked': {
        const { answer, what } = part.asked;
        if (answer === 'allowed' || answer === 'denied') return t(`line.${answer}`, { what: t(`line.what.${what}`) });
        return t(answer === 'answered' ? 'line.answered' : answer === 'there' ? 'answeredThere' : 'asked');
      }
    }
  };
}
