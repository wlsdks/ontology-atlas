import { useTranslations } from 'use-intl';

import { groupedBy } from '@/shared/lib/grouped-by';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import { AgentMark } from '@/shared/ui/marks/service-marks/agent-mark';
import { StateGlyph, waitsForPerson, type WorkRow } from '@/widgets/work-monitor';

import { plainTerminalsOf, shownPlainOf, stageTerminalOf } from '../../../model/work/task-terminals';
import type { LeftInRow } from '../../../model/work/left-to-do';
import type { DeskState } from '../../../model/work/work-desk';
import { workDesk } from '../desk';
import { WaitAge } from '../head/WaitingMark';
import type { RowStandings } from '../list/use-row-standings';
import type { TaskRow } from '../open/use-what-is-open';
import { LEFT_GLYPH } from '../left/use-left-words';
import { glyphOf, isAtRest, saysLeft } from '../row-line';
import { TaskState, type TaskSpell } from '../TaskState';
import type { useTerminalTab } from '../terminals/ProjectTabs';
import type { SplitMenuProps } from './SplitMenu';
import type { SidesMoves } from './use-sides';

/** Of the works at rest only the nearest are offered; the list has them all. */
const MOST_AT_REST = 4;
const ORDER = ['waits', 'works', 'rests'] as const;

interface SplitParts {
  row: TaskRow | null;
  rows: readonly WorkRow[];
  sides: SidesMoves;
  state: DeskState;
  standings: RowStandings;
  spellOf: (row: WorkRow) => TaskSpell;
  nameOf: (row: WorkRow) => string;
  leftOf: (task: StartedTask) => LeftInRow | null;
  terminalTab: ReturnType<typeof useTerminalTab>;
  nowMs: number;
}

/** What the menu of the title bar offers to stand beside the open work: who waits first, then the other works, the terminals of this one, and a new one. */
export function useSplitChoices({ row: open, rows, sides, state, standings, spellOf, nameOf, leftOf, terminalTab, nowMs }: SplitParts): SplitMenuProps | null {
  const t = useTranslations('workStatus.startWork');
  if (!open) return null;
  const { task } = open;
  const { other } = sides;
  const standingOf = (row: TaskRow) => (standings.waits(row) ? 'waits' : isAtRest(row.session, { of: row.task, spell: spellOf(row), stands: standings.standsOf(row) }) ? 'rests' : 'works');
  const offered = rows.filter((row): row is TaskRow => row.kind === 'task' && row.key !== task.id && row.key !== other?.task && state.takenOffAtMs[row.key] === undefined);
  const byStanding = groupedBy(offered, standingOf);
  const works = ORDER.flatMap((standing) => (standing === 'rests' ? (byStanding.get('rests') ?? []).slice(0, MOST_AT_REST) : (byStanding.get(standing) ?? [])));
  /** Since when it waits, as its row tells it. */
  const askedAtOf = (row: TaskRow) => {
    const stands = standings.standsOf(row);
    const heard = (stands?.is === 'waits' ? stands.ask : standings.asks.find((ask) => ask.task === row.key))?.askedAt;
    return heard ? Date.parse(heard) : waitsForPerson(row.session) ? (row.session.agent.ask?.sinceMs ?? null) : null;
  };
  const glyphOfRow = (row: TaskRow) => {
    if (standings.waits(row)) return 'waits';
    const stands = standings.standsOf(row);
    const came = standings.cameOf(row);
    const spell = spellOf(row);
    const glyph = came?.glyph ?? glyphOf(row.task, row.session, spell, stands);
    const left = !came?.isUnread && saysLeft(row.task, { came, glyph, stands, isReopened: spell.isReopened }) ? leftOf(row.task) : null;
    return left ? LEFT_GLYPH[left.is] : glyph;
  };
  const noteOf = (row: TaskRow) => {
    const askedAtMs = standings.waits(row) ? askedAtOf(row) : null;
    return askedAtMs !== null ? <span className="text-[color:var(--color-status-warning)]"><WaitAge sinceMs={askedAtMs} nowMs={nowMs} /></span>
      : <TaskState task={row.task} session={row.session} ask={null} chosen={false} isStopping={state.stopping.has(row.key)} isRemoving={state.removing.has(row.key)} stayedListed={false} isNotDeleted={false} endedAtMs={state.endedAtMs[row.key] ?? null} spell={spellOf(row)} stands={standings.waits(row) ? null : standings.standsOf(row)} nowMs={nowMs} />;
  };
  const standsHere = (tab: string | null) => (shownPlainOf(task, state.shown)?.id ?? null) === tab || (other?.task === task.id && other.tab === tab);
  const put = (tab: string | null) => () => sides.put('second', { task: task.id, tab });
  return {
    formOfTwo: sides.formOfTwo,
    areTwo: other !== null,
    asks: sides.splitAsks,
    tasks: works.map((row) => {
      const glyph = glyphOfRow(row);
      return { key: row.key, name: nameOf(row), icon: glyph && <StateGlyph glyph={glyph} />, note: noteOf(row), onChoose: () => sides.putRow('second', row) };
    }),
    terminals: [
      ...(stageTerminalOf(task) && !standsHere(null) ? [{ key: 'stage', name: nameOf(open), icon: task.isWithoutAgent ? null : <AgentMark tool="claudeCode" />, note: t('sides.ofThisWork'), onChoose: put(null) }] : []),
      ...plainTerminalsOf(task).filter(({ id }) => !standsHere(id)).map(({ id }) => {
        const { name, icon } = terminalTab(id, workDesk.numberOf(id));
        return { key: id, name, icon, note: t('sides.ofThisWork'), onChoose: put(id) };
      }),
    ],
    onNew: () => void sides.openTerminal(),
    onSwap: sides.swap,
    onLeave: sides.focusOpen,
  };
}
