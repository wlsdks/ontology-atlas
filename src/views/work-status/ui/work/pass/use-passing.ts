import { useTranslations } from 'use-intl';

import type { AgentStanding } from '@/shared/contract/task-asks';
import { terminalAccount } from '@/shared/lib/agent-accounts/agent-accounts-link';
import { offerAndPress } from '@/shared/lib/atlas-client/act';
import { agentTerminalOf, runsAgent, type WorkRow } from '@/widgets/work-monitor';

import type { StartAccount } from '../new-worktree/use-start-accounts';
import { showTerminalOf } from '../talk/use-agent-talk';
import type { RowGlyph } from '../StateGlyph';
import { senders, whyNotPassed, type NotPassed, type Passing, type Receiver, type ReceiverIs } from './passing';

type TaskRow = Extract<WorkRow, { kind: 'task' }>;

const LONGEST_NAME = 80;
const ORDER: readonly ReceiverIs[] = ['rests', 'works', 'asks'];

export interface PassingParts {
  /** The task whose conversation is open. */
  from: TaskRow | null;
  rows: readonly WorkRow[];
  project: string;
  accounts: readonly StartAccount[];
  standings: Readonly<Record<string, AgentStanding>>;
  asks: (row: TaskRow) => boolean;
  glyphOf: (row: TaskRow) => RowGlyph | null;
  nameOf: (row: WorkRow) => string;
  agentNameOf: (row: WorkRow) => string | null;
  /** Opens a task on its agent's terminal, with the keyboard in it. */
  open: (row: TaskRow, terminal: string) => void;
}

/** Only one whose Claude Code runs and was heard: nothing else has an input line Atlas knows. */
function heardTerminalOf({ task, session }: TaskRow, standings: PassingParts['standings']): string | null {
  const terminal = agentTerminalOf(task);
  if (!terminal || !runsAgent(terminal) || (session !== null && session.agent.tool !== 'claudeCode')) return null;
  const standing = standings[terminal.id];
  return standing?.hears === 'yes' && standing.stands !== 'ended' ? terminal.id : null;
}

async function type(input: { from: string; terminal: string; id: string; intro: string; text: string; part: string | null }): Promise<NotPassed | null> {
  const pressed = await offerAndPress('talk_pass', input);
  if (pressed.kind === 'unknown') return 'unknown';
  if (pressed.kind === 'failed') return whyNotPassed(pressed.failure.code);
  const became = pressed.value[0]!;
  if (became.kind === 'not-done') return whyNotPassed(became.failure.code);
  return became.kind === 'unknown' ? 'unknown' : null;
}

/** The other tasks of the open one's project, and how an answer comes to stand in the line of one. */
export function usePassing({ from, rows, project, accounts, standings, asks, glyphOf, nameOf, agentNameOf, open }: PassingParts): Passing | null {
  const t = useTranslations('workStatus.pass');
  const ofStart = useTranslations('workStatus.startWork.start');
  if (from === null) return null;
  const accountOf = ({ task: { account } }: TaskRow) => account?.name ?? accounts.find(({ id }) => id === terminalAccount)?.name ?? ofStart('terminalAccount');
  const idOf = ({ task: { account } }: TaskRow) => account?.id ?? terminalAccount;
  const found = rows.flatMap((row): { row: TaskRow; receiver: Receiver }[] => {
    if (row.kind !== 'task' || row.key === from.key || row.task.repository !== from.task.repository) return [];
    const terminal = heardTerminalOf(row, standings);
    if (terminal === null) return [];
    const is = asks(row) ? 'asks' : standings[terminal]?.stands === 'works' ? 'works' : 'rests';
    return [{ row, receiver: {
      task: row.key, terminal, name: nameOf(row), is, glyph: glyphOf(row), account: agentNameOf(row) ?? '',
      crosses: idOf(row) === idOf(from) ? null : { from: accountOf(from), to: accountOf(row) },
    } }];
  });
  if (found.length === 0) return null;
  const receivers = ORDER.flatMap((is) => found.flatMap(({ receiver }) => (receiver.is === is ? [receiver] : [])));
  const openTask = ({ task, terminal }: Receiver) => {
    const row = found.find((one) => one.receiver.task === task)?.row;
    if (!row) return;
    showTerminalOf(terminal);
    open(row, terminal);
  };
  const name = nameOf(from).replace(/\s+/g, ' ').trim();
  const shortName = [...name].length > LONGEST_NAME ? `${[...name].slice(0, LONGEST_NAME).join('')}…` : name;
  return {
    project,
    receivers,
    openTask,
    pass: async (receiver, { id, text, part }) => {
      const why = await type({ from: from.key, terminal: receiver.terminal, id, intro: t('intro', { task: shortName }), text, part });
      if (why !== null) return why;
      senders.note(id, { task: from.key, name: shortName });
      return null;
    },
  };
}
