import type { ReactNode } from 'react';
import { Laptop, Menu } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { PortRow } from '@/shared/lib/work-status/tauri-work-status';
import { AgentMark } from '@/shared/ui/marks/service-marks/agent-mark';
import { sumOf, useProgramName, type Facts, type ProgramFacts, type Uses } from '@/widgets/work-monitor';

import { SYSTEM } from '../../model/glance';
import { Box, QUIET, rowClass, Strip } from '../frame/Box';
import { FigureHeads, Figures, isWalkedTo, MemoryBar, Name, NameAndFact, Toggle } from './cells';
import { ProgramIcon } from './program-icon';

const HEIGHTS = { least: 32, most: 45 };
const AGENTS_SHOWN = 5;
const DRAWN = 'size-4.5 text-[color:var(--color-text-secondary)]';
const PROGRAM_INK = 'var(--work-unheld-body)';
const TOGETHER_INK = 'var(--work-part-unheld)';

interface SunkRowProps {
  id: string;
  testId: string;
  lights: string;
  sign: ReactNode;
  name: string;
  /** A second fact, or the press that unfolds the row; the fact gives way on a narrow list. */
  fact?: ReactNode;
  uses: Uses | null;
  most: number;
  ink: string;
  /** Stands at the foot of what is seen of its box while that scrolls. */
  isLast?: boolean;
  onLight: (key: string | null) => void;
}

/** What is only read: its share of the memory is a bar on the scale of the heaviest. */
function SunkRow({ id, testId, lights, sign, name, fact, uses, most, ink, isLast = false, onLight }: SunkRowProps) {
  return (
    <li data-glide={id} data-testid={testId} className={cn(rowClass(), isLast && 'sticky bottom-0 z-1 rounded-b-panel bg-(--frame-canvas)')} onPointerEnter={() => onLight(lights)} onPointerLeave={() => onLight(null)} onFocus={(event) => onLight(isWalkedTo(event) ? lights : null)} onBlur={() => onLight(null)}>
      <div className="computer-columns h-full">
        <span className="grid size-5 place-items-center [grid-column:sign] [grid-row:1/-1]">{sign}</span>
        <NameAndFact>
          <Name className="text-[color:var(--color-text-secondary)]">{name}</Name>
          {typeof fact === 'string' ? <span className={cn('truncate [grid-area:fact] @max-[860px]/list:hidden', QUIET)}>{fact}</span> : fact}
        </NameAndFact>
        <Figures uses={uses} />
        {uses === null ? null : (
          <MemoryBar gb={uses.gb} most={most} ink={ink} />
        )}
      </div>
    </li>
  );
}

/** How many ports each app or program has open, by its app, else its name. */
function portsBy(rows: readonly PortRow[] | null): (program: ProgramFacts['program']) => number {
  const open = new Map<string, Set<number>>();
  for (const { app, name, ports, holder } of rows ?? []) {
    if (holder.kind === 'session') continue;
    const key = app ?? name ?? '';
    const known = open.get(key) ?? new Set<number>();
    ports.forEach((port) => known.add(port));
    open.set(key, known);
  }
  return ({ app, name }) => open.get(app ?? name)?.size ?? 0;
}

export interface SunkRowsProps {
  facts: Facts;
  /** The agents of other folders, in the order of their rows. */
  agents: Facts['agents'];
  /** The memory of the heaviest row, which has the longest bar. */
  most: number;
  /** No strip above names the columns yet. */
  needsHeads: boolean;
  /** What has a row, in its order: `SYSTEM` or the key of a program. */
  order: readonly string[];
  ports: readonly PortRow[] | null;
  areAgentsOpen: boolean;
  onAgents: () => void;
  showsAll: boolean;
  onAll: () => void;
  onLight: (key: string | null) => void;
}

/** What runs outside the sessions of this page: agents in other folders, then macOS and the programs, the heaviest first. */
export function SunkRows({ facts, agents, most, needsHeads, order, ports, areAgentsOpen, onAgents, showsAll, onAll, onLight }: SunkRowsProps) {
  const t = useTranslations('workStatus');
  const own = useTranslations('thisComputer');
  const nameOf = useProgramName();
  const portsOf = portsBy(ports);
  const lit = { most, onLight };
  const agentsNamed = areAgentsOpen ? agents : agents.slice(0, AGENTS_SHOWN);
  const agentsBeside = agents.slice(AGENTS_SHOWN);

  const standing = new Set(order);
  const byKey = new Map((facts.programs ?? []).map((program) => [program.key, program]));
  const beside = (facts.programs ?? []).filter(({ key }) => !standing.has(key));
  const others = beside.length + (facts.rest?.programs ?? 0);
  const canUnfold = showsAll || beside.length > 0;
  const hasOthers = others > 0 || canUnfold;
  // The heads name the memory already.
  const heads = needsHeads ? <FigureHeads /> : <span className="pl-2 [grid-area:lane]">{t('timeline.memory')}</span>;
  return (
    <>
      {agents.length === 0 ? null : (
        <>
          <Strip label={own('elsewhere')}>{heads}</Strip>
          <Box tone="sunk" rows={agentsNamed.length + (agentsBeside.length > 0 ? 1 : 0)} heights={HEIGHTS} label={own('elsewhere')} testId="computer-agents">
            {agentsNamed.map(({ key, agent, uses }) => (
              <SunkRow key={key} {...lit} id={`agent:${key}`} testId="computer-agent" lights="elsewhere" uses={uses} ink={PROGRAM_INK}
                sign={<AgentMark tool={agent.tool} size="control" />} name={agent.folder.join('/') || t('resources.unnamedFolder')} fact={t(`tool.${agent.tool}`)} />
            ))}
            {agentsBeside.length === 0 ? null : (
              <SunkRow {...lit} id="agents:rest" testId="computer-agents-rest" lights="elsewhere" ink={TOGETHER_INK} sign={<Menu aria-hidden className={DRAWN} strokeWidth={1.6} />}
                uses={areAgentsOpen ? null : sumOf(agentsBeside.map(({ uses }) => uses), facts)} name={areAgentsOpen ? '' : own('morePrograms', { count: agentsBeside.length })}
                fact={<Toggle testId="computer-more-agents" name={own('elsewhere')} isOpen={areAgentsOpen} onPress={onAgents} />} />
            )}
          </Box>
        </>
      )}
      <Strip label={t('resources.programs')}>{agents.length === 0 ? heads : null}</Strip>
      <Box tone="sunk" rows={order.length + (hasOthers ? 1 : 0)} heights={HEIGHTS} label={t('resources.programs')} testId="computer-programs">
        {order.map((key) => {
          if (key === SYSTEM) return <SunkRow key={key} {...lit} id="system" testId="computer-system" lights={facts.programs === null ? 'unnamed' : 'system'} uses={facts.system} ink={TOGETHER_INK} sign={<Laptop aria-hidden className={DRAWN} strokeWidth={1.6} />} name={t(facts.programs === null ? 'resources.system' : 'resources.macos')} />;
          const { program, uses } = byKey.get(key)!;
          const count = portsOf(program);
          return <SunkRow key={key} {...lit} id={`program:${key}`} testId="computer-program" lights="programs" uses={uses} ink={PROGRAM_INK} sign={<ProgramIcon program={program} />} name={nameOf(program)} fact={count === 0 ? undefined : own('glance.portCount', { count })} />;
        })}
        {hasOthers ? (
          <SunkRow {...lit} isLast id="programs:rest" testId="computer-programs-rest" lights="programs" ink={TOGETHER_INK} sign={<Menu aria-hidden className={DRAWN} strokeWidth={1.6} />}
            uses={others === 0 ? null : sumOf([...beside.map(({ uses }) => uses), facts.rest?.uses ?? null], facts)} name={others === 0 ? '' : t('resources.otherPrograms', { count: others })}
            fact={canUnfold ? <Toggle testId="computer-more-programs" name={t('resources.programs')} isOpen={showsAll} onPress={onAll} /> : undefined} />
        ) : null}
      </Box>
    </>
  );
}
