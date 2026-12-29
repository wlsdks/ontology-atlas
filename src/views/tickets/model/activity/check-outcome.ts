import type { StepKind } from '@/shared/contract/work-status';

import type { StepOfTicket } from '../steps-of-ticket';

/** In the order they are shown. */
export const CHECKS = ['test', 'browserTest', 'rustTest', 'typecheck', 'lint'] as const satisfies readonly StepKind[];
const TESTS: ReadonlySet<StepKind | null> = new Set<StepKind>(['test', 'browserTest', 'rustTest']);

export type CheckKind = (typeof CHECKS)[number];
export type Outcome = 'running' | 'passed' | 'failed' | 'not-known';

export const checkKindOf = ({ step }: StepOfTicket): CheckKind | null => CHECKS.find((kind) => kind === step.line.kind) ?? null;
export const isTest = ({ step }: StepOfTicket): boolean => TESTS.has(step.line.kind);

/** A command sent to the background answers at once, before it is told to run there: a check that short proves nothing. */
export const SENT_OFF_WITHIN_MS = 1_000;

/**
 * Whether the end of a command is the end of its check: no pipe, `;`, `||`, `&`, `!` or second line, which each can
 * end well after a check that failed. Quotes are not read: a mark inside them also counts, for a shell may be given it.
 */
export function endsWithItsCheck(command: string): boolean {
  const joinedByAnd = command.trim().replaceAll('&&', ' ').replace(/\d*[<>]&\d*|&>>?/g, ' ');
  return !/[|;&\r\n]|(?:^|[\s('"])!(?=\s|$)/.test(joinedByAnd);
}

/** What is known of how a step ended. `passed` is said only where nothing could hide a failure. */
export function outcomeOf(of: StepOfTicket): Outcome {
  const { step, command, place } = of;
  if (step.endedAtMs === null || place === 'behind') return 'running';
  if (step.failed) return 'failed';
  const isProof = checkKindOf(of) !== null && place === 'in-front' && step.endedAtMs - step.startedAtMs >= SENT_OFF_WITHIN_MS && command !== null && endsWithItsCheck(command);
  return isProof ? 'passed' : 'not-known';
}

/** When a step ended; `null` while it runs, in the background too. */
export const endedMs = ({ step, place }: StepOfTicket): number | null => (place === 'behind' ? null : step.endedAtMs);

/** The command as far as it is known, on one line. */
export const commandOf = ({ step, command }: StepOfTicket): string => (command ?? step.line.words.join(' ')).replace(/\s+/g, ' ').trim();
