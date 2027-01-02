import { useEffect, useRef, useState, type ReactNode } from 'react';
import { SquareTerminal } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { CLAUDE_MODELS } from '@/features/agent-talk';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { AGENT_PROGRAMS } from '@/shared/contract/agent-programs';
import { agentOf, nextAgentPreference, type TaskAgent, taskAgentOf, USUAL_AGENT } from '@/shared/lib/started-work/task-agents';
import { scrollEdgeMask, useScrollEdges } from '@/shared/lib/overlays/use-scroll-edges';
import { useGrowingBox } from '@/shared/lib/render-timing/use-growing-box';
import { MakerMark } from '@/shared/ui/marks/service-marks/vendor-mark';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { TaskAgentMark, useTaskAgentName } from '@/widgets/work-monitor';

import { ChoicePopover } from '../ChoicePopover';
import type { StartAccount } from '../use-start-accounts';
import type { WorktreeForm } from '../use-worktree-form';
import { InTerminalAlone, NotHereYet, SetUpOnAgents } from './AboutAgent';
import { type AgentHere, AgentRows, idOfAgent, TERMINAL } from './AgentRows';
import { FindAgent } from './FindAgent';
import { ModelAndRules, UNREAD_RULES } from './ModelAndRules';
import type { AgentInstalls } from './use-agent-install';
import { useListedAgents } from './use-listed-agents';

const WIDTH = 420;
/** With less left of the window the rows stand closer, so the last choice is seen without a scroll. */
const ROOMY_HEIGHT = 480;
/** Claude Code where no list of accounts is known: Atlas then names none. */
const ANY: StartAccount = { id: 'any', name: null, canOpen: true, limits: [] };

export interface AgentChoiceProps {
  form: WorktreeForm;
  installs: AgentInstalls;
  /** The terminal of the project's folder stands under the form. */
  isOverTerminal: boolean;
  onChosen: () => void;
}

/** Who works on the task: Claude Code on one of its accounts, with its model and rules, another agent, or nobody but the person. */
export function AgentChoice({ form, installs, isOverTerminal, onChosen }: AgentChoiceProps) {
  const t = useTranslations('workStatus.startWork');
  const ofRules = useTranslations('ruleVersions');
  const nameOfAgent = useTaskAgentName();
  const { box, isMaking } = form;
  const isOnUsual = box.agent === USUAL_AGENT.command;
  const { accounts, opensOn } = form.startAccounts;
  const opens = accounts.length > 0 ? (accounts.find(({ id }) => id === (box.account ?? opensOn)) ?? null) : ANY;
  const accountName = ({ id, name }: StartAccount) => (id === ANY.id ? null : (name ?? (accounts.length > 1 ? t('start.terminalAccount') : null)));
  const picked = [
    form.lacksAccount ? t('start.chooseAccount') : opens && accountName(opens),
    CLAUDE_MODELS.find(({ id }) => id === box.model)?.name ?? null,
    box.rules?.kind === 'version' ? ofRules('rules', { number: box.rules.number }) : null,
  ].filter((word) => word !== null);
  const says = box.opensTerminalOnly ? [t('terminalOnly')] : !isOnUsual ? [nameOfAgent(box.agent)] : form.lacksAgent ? [t('start.setUp')] : [nameOfAgent(box.agent), ...picked];
  return (
    <ChoicePopover
      label={t('agent')}
      icon={<span key={says[0]} className="motion-swap-in flex flex-none">{box.opensTerminalOnly ? <SquareTerminal size={ICON_SIZE.lg} aria-hidden className="flex-none" /> : <TaskAgentMark program={box.agent} size="control" />}</span>}
      says={<span key={says[0]} className="motion-swap-in flex min-w-0 items-center gap-1.5"><span className="flex-none">{says[0]}</span>{says.length > 1 ? <span className="truncate text-[color:var(--color-text-tertiary)]">{says.slice(1).join(' · ')}</span> : null}</span>}
      title={says.join(', ')}
      testId="new-worktree-agent"
      width={WIDTH}
      isLocked={isMaking}
    >
      {(close, maxHeight) => (
        <Choices
          form={form}
          installs={installs}
          isOverTerminal={isOverTerminal}
          accounts={form.lacksAgent && isOnUsual ? [] : accounts.length > 0 ? accounts : [ANY]}
          accountName={accountName}
          opens={opens}
          maxHeight={maxHeight}
          onChosen={() => {
            close();
            onChosen();
          }}
        />
      )}
    </ChoicePopover>
  );
}

type View = { is: 'list'; /** What the person is at next: the way they came back from, or the agent that is theirs now. */ at: 'find' | 'chosen' | null } | { is: 'find' } | { is: 'about'; agent: string };

function Choices({ form, installs, isOverTerminal, accounts, accountName, opens, maxHeight, onChosen }: AgentChoiceProps & { accounts: readonly StartAccount[]; accountName: (account: StartAccount) => string | null; opens: StartAccount | null; maxHeight: number }) {
  const { box, press, savedRules, lostRules, otherAgents, taskAgents: { agents, readAgain }, edit } = form;
  const isOnUsual = box.agent === USUAL_AGENT.command;
  const nameOfAgent = useTaskAgentName();
  const words = useTranslations('workStatus.otherAgents');
  const listed = useListedAgents();
  // One that is being installed is what the person comes back for.
  const [opened, setView] = useState<View>(() => {
    const installed = agents.find(({ id, isHere }) => !isHere && installs.of(id) !== null);
    return installed ? { is: 'about', agent: installed.id } : { is: 'list', at: null };
  });
  const [wasFor, setWasFor] = useState(box.agent);
  if (wasFor !== box.agent) {
    setWasFor(box.agent);
    // An install that ended while they looked through the others chose its agent.
    if (opened.is !== 'list') setView({ is: 'list', at: 'chosen' });
  }
  const here: AgentHere[] = [
    ...otherAgents.map((agent) => ({ agent, tellsByItself: true })),
    ...agents.flatMap(({ id, isHere, tellsByItself }) => {
      const agent = isHere ? taskAgentOf(id) : null;
      return agent ? [{ agent, tellsByItself }] : [];
    }),
  ];
  const isHereNow = opened.is === 'about' && here.some(({ agent }) => agent === opened.agent);
  const view: View = isHereNow ? { is: 'list', at: 'chosen' } : opened;
  const [typed, setTyped] = useState('');
  useEffect(readAgain, [readAgain]);
  const { box: growing, words: changing } = useGrowingBox(view.is === 'about' ? `about ${view.agent} ${installs.of(view.agent)?.is === 'cameToNothing' ? 'again' : ''}` : view.is);
  const missing = [
    ...AGENT_PROGRAMS.flatMap(({ command }) => (command === USUAL_AGENT.command || otherAgents.includes(command) ? [] : [command])),
    ...agents.flatMap(({ id, isHere }) => (isHere ? [] : [taskAgentOf(id)])),
  ].filter((agent): agent is TaskAgent => agent !== null);
  const offered = savedRules?.canBeUsedHere && savedRules.versions.length > 0 ? savedRules : lostRules ? UNREAD_RULES : null;
  const rules = press.does === 'create' && !box.opensTerminalOnly && isOnUsual ? offered : null;
  const choose = (id: string) => {
    if (id === TERMINAL) return edit({ opensTerminalOnly: true });
    const agent = here.find((one) => idOfAgent(one.agent) === id)?.agent ?? USUAL_AGENT.command;
    nextAgentPreference.write(agent);
    edit({
      opensTerminalOnly: false,
      agent,
      ...(agent === USUAL_AGENT.command ? { account: id === ANY.id || id === form.startAccounts.opensOn ? null : id } : null),
      // What was told of one agent says nothing of the next.
      ...(agent === box.agent ? null : { preview: null }),
    });
  };
  const openTerminalOnly = () => {
    choose(TERMINAL);
    onChosen();
  };
  const toList = () => setView({ is: 'list', at: 'find' });
  const toFind = () => setView({ is: 'find' });
  const body = () => {
    if (view.is === 'list') {
      return (
        <Scroller maxHeight={maxHeight}>
          <AgentRows
            accounts={accounts}
            accountName={accountName}
            agents={here}
            chosen={box.opensTerminalOnly ? TERMINAL : !isOnUsual ? idOfAgent(box.agent) : accounts.length === 0 ? null : (opens?.id ?? null)}
            onChoose={choose}
            onPress={onChosen}
            otherCount={listed && listed.length + missing.length}
            onFind={toFind}
            startsAt={view.at}
          />
          {rules ? <ModelAndRules form={form} saved={rules} /> : null}
        </Scroller>
      );
    }
    if (view.is === 'find') return <FindAgent missing={missing} listed={listed ?? []} typed={typed} onType={setTyped} onBack={toList} onOpen={(agent) => setView({ is: 'about', agent })} maxHeight={maxHeight} />;
    const startable = agents.find(({ id }) => id === view.agent);
    if (startable) return <NotHereYet agent={startable} mark={<TaskAgentMark program={startable.id} size="control" />} install={installs.of(startable.id)} canInstall={isOverTerminal && form.place !== null} onInstall={() => installs.start(startable, words('installOf', { agent: startable.name }))} onBack={toFind} />;
    const known = agentOf(view.agent);
    if (known) return <SetUpOnAgents name={nameOfAgent(known.command)} runtime={known.id} mark={<TaskAgentMark program={known.command} size="control" />} onBack={toFind} />;
    const agent = listed?.find(({ id }) => id === view.agent);
    return agent ? <InTerminalAlone id={agent.id} name={agent.name} mark={<MakerMark src={agent.icon} size="control" />} onTerminal={openTerminalOnly} onBack={toFind} /> : null;
  };
  return (
    <div
      ref={growing}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || isImeComposing(event) || view.is === 'list') return;
        event.stopPropagation();
        if (view.is === 'find') toList();
        else toFind();
      }}
    >
      <div ref={changing}>{body()}</div>
    </div>
  );
}

/** All of it inside the window, with a fade where more of it is hidden. */
function Scroller({ maxHeight, children }: { maxHeight: number; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const edges = useScrollEdges(box);
  return <div ref={box} data-tight={maxHeight < ROOMY_HEIGHT || undefined} className="atlas-scroll-quiet -m-1 overflow-y-auto overscroll-contain p-1" style={{ maxHeight, ...scrollEdgeMask(edges) }}>{children}</div>;
}
