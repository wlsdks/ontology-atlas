import type { TicketFile } from '@/shared/contract/tickets';

import { changedMs, lastChanged } from '../place-size';
import type { StepOfTicket } from '../steps-of-ticket';
import { checkKindOf, CHECKS, outcomeOf, type CheckKind, type Outcome } from './check-outcome';

export interface CheckRow {
  kind: CheckKind;
  /** `outdated`: it ran, and the code changed after it began. */
  stands: Outcome | 'outdated';
  run: StepOfTicket;
}

export interface ChecksSinceEdit {
  edited: { file: TicketFile; atMs: number };
  rows: CheckRow[];
}

/** Whether both ran the same command. One whose whole command was never seen is known by the words it begins with. */
const isSameCommand = (one: StepOfTicket, other: StepOfTicket) => (one.command === null || other.command === null ? one.step.line.words.join(' ') === other.step.line.words.join(' ') : one.command === other.command);

/** The newest run, unless it hides another command of its kind that failed and did not run again. */
function tellingRun(runs: readonly StepOfTicket[]): StepOfTicket {
  const newest = runs[0]!;
  if (outcomeOf(newest) === 'running') return newest;
  return runs.find((run, index) => outcomeOf(run) === 'failed' && !runs.slice(0, index).some((newer) => isSameCommand(newer, run))) ?? newest;
}

/** What was checked since a file of the ticket last changed, a row for each kind of check there was; `null` where no file tells when it changed. `steps` come the newest first. O(steps + files). */
export function checksSinceEdit(files: readonly TicketFile[], steps: readonly StepOfTicket[]): ChecksSinceEdit | null {
  const file = lastChanged(files);
  if (file === null) return null;
  const atMs = changedMs(file);
  const runsOf = new Map<CheckKind, StepOfTicket[]>();
  for (const step of steps) {
    const kind = checkKindOf(step);
    if (kind) runsOf.set(kind, [...(runsOf.get(kind) ?? []), step]);
  }
  const rows = CHECKS.flatMap((kind): CheckRow[] => {
    const runs = runsOf.get(kind);
    if (!runs) return [];
    const since = runs.filter(({ step }) => step.startedAtMs >= atMs);
    if (since.length === 0) return [{ kind, stands: 'outdated', run: runs[0]! }];
    const run = tellingRun(since);
    return [{ kind, stands: outcomeOf(run), run }];
  });
  return { edited: { file, atMs }, rows };
}
