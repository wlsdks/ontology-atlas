import { useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { AGENTS_CHAT_ADDRESS, DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { cn } from '@/shared/lib/cn';
import { pathName } from '@/shared/lib/path-name';
import { useCopyFeedback } from '@/shared/lib/clipboard/use-copy-feedback';
import { writeSessionListRead } from '@/shared/lib/preferences/work-status-preferences';
import { useDelayedVisible } from '@/shared/lib/render-timing/use-presence';
import { useTimeout } from '@/shared/lib/scheduling/use-timeout';
import { useViewportBelow } from '@/shared/lib/use-viewport-below';
import { setAgentSessionsRead } from '@/shared/lib/work-status/tauri-work-status';
import { SESSIONS_ASK_MS } from '@/shared/lib/work-status/use-agent-sessions';
import { Button, buttonVariants } from '@/shared/ui';
import { controlClass } from '@/shared/ui/control-class';
import { MiddleCutName } from '@/shared/ui/middle-cut-name/middle-cut-name';
import { Link } from '@/shared/ui/routing/link';

import { lastCommitOf, LEFT_ROWS, leftFilesOf, startCommand, type LeftFile, type LeftFiles } from '../../model/left-behind';
import type { Monitor } from '../../model/monitor-view';
import { sessionListLine, type UnreadableReason } from '../../model/session-list-line';
import { useAgentsHere, type AgentsHere } from '../../model/use-agents-here';
import { FolderName, ScriptName } from '../resources/ServerNames';
import { portLinesOf, serversLeftOn, type PortLine } from '../resources/port-lines';
import { useOpenFor } from '../resources/use-open-for';

const HOUR_MS = 3_600_000;
const QUIET_LINK = controlClass({ shape: 'link', tone: 'secondary', hoverInk: 'strong', className: 'flex-none text-body underline decoration-[color:var(--color-border-strong)] underline-offset-4' });

/**
 * The Sessions tab while no session is on the page: whether anyone works, how to start an agent,
 * and what the last ones left behind. It starts no reading of the files or the programs of its
 * own: both come from the reads every tab of Monitor shares.
 */
export function NobodyWorks({ monitor }: { monitor: Monitor }) {
  const t = useTranslations('workStatus');
  const agents = useAgentsHere(!monitor.reading);
  const narrow = useViewportBelow(1200);
  const reading = monitor.reading || agents === null;
  const showsBars = useDelayedVisible(reading);
  return (
    <div data-testid="monitor-nobody" aria-busy={reading} className={cn('min-h-0 flex-1 overflow-y-auto bg-[color:var(--color-panel)] pb-[var(--page-bottom-breath)] pt-[clamp(2.5rem,9vh,6rem)]', narrow ? 'px-10' : 'px-18')}>
      {reading ? (showsBars ? <ReadingBars /> : null) : (
        <>
          <Lead monitor={monitor} agents={agents} />
          {monitor.platform === 'linux' ? <p className="mt-2 max-w-prose text-body leading-body text-[color:var(--color-text-tertiary)]">{t('platform.linux')}</p> : null}
          <LastCommitLine monitor={monitor} />
          <LeftBehind monitor={monitor} narrow={narrow} />
        </>
      )}
    </div>
  );
}

function ReadingBars() {
  return (
    <div aria-hidden data-testid="monitor-list-reading" className="grid gap-4">
      {['h-7 w-96', 'h-3.5 w-80', 'h-3.5 w-64'].map(bar => <span key={bar} className={cn('max-w-full rounded-full bg-[color:var(--color-overlay-2)]', bar)} />)}
    </div>
  );
}

/** What is true of the agents here, and the one press that goes on from it. */
function Lead({ monitor, agents }: { monitor: Monitor; agents: AgentsHere }) {
  const t = useTranslations('workStatus');
  if (monitor.processesUnread) return <Said state="unreadable" title={t('idle.unreadTitle')} body={t(monitor.processesUnread === 'stopped' ? 'idle.stoppedBody' : 'idle.unreadBody')} />;
  const list = sessionListLine(monitor.sessionList);
  // A list Claude Code answered says it is here, whatever the search found.
  const answered = monitor.sessionList === 'read';
  const command = answered ? 'claude' : agents.command;
  if (agents.none && !answered) return <Said state="no-agent" title={t('noAgentHere.title')} body={t('idle.noAgentBody')}><SetUpAgent /></Said>;
  if (list.kind === 'off') {
    return (
      <Said state="off" title={t('idle.offTitle')} body={t('idle.offBody')}>
        <Button variant="primary" size="sm" data-testid="monitor-turn-on-list" onClick={() => writeSessionListRead(true)}>{t('idle.offAction')}</Button>
      </Said>
    );
  }
  if (list.kind === 'unreadable') return <Said state="unreadable" title={t('idle.unreadTitle')} body={<Unreadable reason={list.reason} />}><ReadListAgain /></Said>;
  return (
    <Said state="nobody" title={t(agents.others ? 'idle.titleOfRead' : 'idle.title')} body={t(agents.others ? 'idle.bodyOfRead' : 'idle.body')}>
      {command ? <CommandLine command={startCommand(monitor.root, command)} /> : <SetUpAgent />}
    </Said>
  );
}

function Said({ state, title, body, children }: { state: string; title: string; body: ReactNode; children?: ReactNode }) {
  return (
    <div data-testid="monitor-nobody-lead" data-state={state}>
      <h2 className="break-keep text-hero leading-hero-lg font-[var(--font-weight-signature)] tracking-[var(--tracking-display)] text-[color:var(--color-text-primary)]">{title}</h2>
      <p className="mt-2 max-w-prose break-keep text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">{body}</p>
      {children ? <div className="mt-5 flex min-w-0">{children}</div> : null}
    </div>
  );
}

function SetUpAgent() {
  const t = useTranslations('workStatus');
  return <Link {...AGENTS_CHAT_ADDRESS} data-testid="monitor-set-up-agent" className={buttonVariants({ variant: 'primary', size: 'sm' })}>{t('noAgentHere.action')}</Link>;
}

function Unreadable({ reason }: { reason: UnreadableReason }) {
  const t = useTranslations('workStatus');
  const tool = t('tool.claudeCode');
  return t('sessions.unreadable', { tool, reason: t(`sessions.reason.${reason}`, { tool }) });
}

/** Rust drops the list it holds and runs it anew for the next ask, which this screen makes within `SESSIONS_ASK_MS`. */
function ReadListAgain() {
  const t = useTranslations('workStatus');
  const tGit = useTranslations('atlasGit');
  const [asked, setAsked] = useState(false);
  useTimeout(() => setAsked(false), asked ? { after: 2 * SESSIONS_ASK_MS } : null);
  return (
    <Button variant="primary" size="sm" data-testid="monitor-read-list-again" busy={asked} busyLabel={tGit('remoteBusy')}
      onClick={() => {
        setAsked(true);
        void setAgentSessionsRead(false).then(() => setAgentSessionsRead(true));
      }}>
      {t('readAgain')}
    </Button>
  );
}

/** The part of the command that stays when it is cut in its middle: the folder's own name and the agent. */
const TAIL = /[^/]{0,40}$/;

function CommandLine({ command }: { command: string }) {
  const t = useTranslations('workStatus.idle');
  const { state, copy } = useCopyFeedback();
  const cut = command.search(TAIL);
  return (
    <div className="flex min-w-0 max-w-full items-center gap-6 rounded-card bg-[color:var(--color-canvas)] py-2 pl-4.5 pr-2">
      <code data-testid="monitor-start-command" title={command} className="flex min-w-0 whitespace-pre font-mono text-body-lg text-[color:var(--color-text-primary)]">
        <span aria-hidden className="mr-3 flex-none select-none text-[color:var(--color-text-tertiary)]">$</span>
        <span className="min-w-0 truncate">{command.slice(0, cut)}</span>
        <span className="flex-none">{command.slice(cut)}</span>
      </code>
      <Button variant="outline" size="sm" data-testid="monitor-copy-command" className="flex-none" onClick={() => void copy(command)}>
        <span aria-live="polite">{t(state === 'copied' ? 'copied' : state === 'failed' ? 'copyFailed' : 'copy')}</span>
      </Button>
    </div>
  );
}

/** Minutes, then whole hours for two days, then days. */
function useCommitAge() {
  const t = useTranslations('workStatus');
  return (elapsedMs: number) => {
    const hours = Math.floor(elapsedMs / HOUR_MS);
    if (hours >= 48) return t('idle.days', { days: Math.floor(hours / 24) });
    if (hours >= 1) return t('age.hours', { hours, minutes: 0 });
    return t('age.minutes', { minutes: Math.max(1, Math.floor(elapsedMs / 60_000)) });
  };
}

function LastCommitLine({ monitor: { worktrees, activity, nowMs } }: { monitor: Monitor }) {
  const t = useTranslations('workStatus');
  const age = useCommitAge();
  const commit = lastCommitOf(worktrees, activity);
  if (!commit) return null;
  return (
    <p data-testid="monitor-last-commit" className="mt-7 flex min-w-0 gap-3 text-body leading-body">
      <time dateTime={new Date(commit.atMs).toISOString()} className="flex-none text-[color:var(--color-text-tertiary)]">{t('idle.lastCommit', { age: t('age.ago', { age: age(nowMs - commit.atMs) }) })}</time>
      {commit.subject ? <span title={commit.subject} className="min-w-0 truncate text-[color:var(--color-text-secondary)]">{commit.subject}</span> : null}
    </p>
  );
}

function LeftBehind({ monitor, narrow }: { monitor: Monitor; narrow: boolean }) {
  const t = useTranslations('workStatus.idle');
  const files = leftFilesOf(monitor.worktrees, monitor.activity);
  const ports = monitor.load.sample?.ports;
  const servers = ports ? serversLeftOn(portLinesOf(ports, monitor.sessions)) : null;
  const showsFiles = files.count > 0 || files.elsewhere.length > 0 || files.status === 'unread';
  const showsServers = servers !== null && servers.length > 0;
  if (!showsFiles && !showsServers) {
    if (files.status !== 'read' || monitor.load.status === 'pending') return null;
    return <p data-testid="monitor-nothing-left" className={cn('max-w-prose text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]', narrow ? 'mt-10' : 'mt-14')}>{t(servers ? 'nothing' : 'noFiles')}</p>;
  }
  return (
    <div className={cn('grid grid-cols-2', narrow ? 'mt-10 gap-x-10' : 'mt-14 gap-x-18')}>
      {showsFiles ? <FilesLeft files={files} monitor={monitor} /> : null}
      {showsServers ? <ServersLeft servers={servers} monitor={monitor} /> : null}
    </div>
  );
}

function LeftList({ testId, title, count, link, children }: { testId: string; title: string; count: number | null; link: ReactNode; children: ReactNode }) {
  return (
    <section data-testid={testId} aria-label={title} className="min-w-0">
      <div className="box-content flex h-6 min-w-0 items-center gap-2.5 border-b border-[color:var(--color-divider)] pb-2.5">
        <h3 className="truncate text-body-lg leading-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{title}</h3>
        {count === null ? null : <span className="flex-none text-body tabular-nums text-[color:var(--color-text-tertiary)]">{count}</span>}
        <span className="ml-auto flex-none">{link}</span>
      </div>
      <div className="pt-1.5">{children}</div>
    </section>
  );
}

const ROW = 'flex h-8 min-w-0 items-center gap-4 text-body';
const REST = `${ROW} text-[color:var(--color-text-tertiary)]`;

function FilesLeft({ files, monitor }: { files: LeftFiles; monitor: Monitor }) {
  const t = useTranslations('workStatus');
  const more = files.count - files.rows.length;
  const moreWords = t('idle.more', { count: more });
  const elsewhere = files.elsewhere.map(({ branch, count }) => t('idle.elsewhere', { branch, count })).join(', ');
  return (
    <LeftList testId="monitor-files-left" title={t('idle.files')} count={files.status === 'read' ? files.count : null}
      link={monitor.gitOpensHere ? <Link {...DESTINATION_ADDRESS.git} data-testid="monitor-files-in-git" className={QUIET_LINK}>{t('idle.inGit')}</Link> : null}>
      {files.status === 'unread' ? <p className={REST}>{t('computer.verdict.unread')}</p> : null}
      <ul>{files.rows.map(file => <FileRow key={file.path} file={file} />)}</ul>
      {more > 0 ? <p className={REST}>{monitor.gitOpensHere ? <Link {...DESTINATION_ADDRESS.git} className={QUIET_LINK}>{moreWords}</Link> : moreWords}</p> : null}
      {elsewhere ? (
        <button type="button" data-testid="monitor-files-elsewhere" title={elsewhere} onClick={() => monitor.go.openTab('worktrees')} className={cn(QUIET_LINK, 'mt-1 block max-w-full truncate text-left')}>{elsewhere}</button>
      ) : null}
    </LeftList>
  );
}

/** Characters of a file name's end that a row too narrow for the name keeps. */
const KEPT_NAME_END = 12;

/** The folder gives way first, at its end, so every path starts at one line and the file's own name stays whole. */
function FileRow({ file: { path, change } }: { file: LeftFile }) {
  const t = useTranslations('workStatus.idle');
  const { folder } = pathName(path);
  return (
    <li data-testid="monitor-file-left" data-change={change} className={cn(ROW, 'justify-between')}>
      <span className="flex min-w-0 flex-1 font-mono text-[color:var(--color-text-secondary)]">
        {folder ? <span title={path} className="min-w-0 truncate" data-testid="monitor-file-folder">{folder}</span> : null}
        <MiddleCutName path={path} keepEnd={KEPT_NAME_END} testId="monitor-file-name" className="max-w-full flex-none" />
      </span>
      <span className="flex-none text-label text-[color:var(--color-text-tertiary)]">{t(change)}</span>
    </li>
  );
}

function ServersLeft({ servers, monitor }: { servers: readonly PortLine[]; monitor: Monitor }) {
  const t = useTranslations('workStatus.idle');
  const more = servers.length - LEFT_ROWS;
  const openResources = () => monitor.go.openTab('resources');
  return (
    <LeftList testId="monitor-servers-left" title={t('servers')} count={servers.length}
      link={<button type="button" data-testid="monitor-servers-in-resources" onClick={openResources} className={QUIET_LINK}>{t('inResources')}</button>}>
      <ul>{servers.slice(0, LEFT_ROWS).map(line => <ServerRow key={line.key} line={line} nowMs={monitor.nowMs} />)}</ul>
      {more > 0 ? <p className={REST}><button type="button" onClick={openResources} className={QUIET_LINK}>{t('more', { count: more })}</button></p> : null}
    </LeftList>
  );
}

function ServerRow({ line, nowMs }: { line: PortLine; nowMs: number }) {
  const t = useTranslations('workStatus');
  const openFor = useOpenFor();
  const { ports, script, folder, startedAtMs } = line;
  const all = ports.map(port => `:${port}`).join(' ');
  return (
    <li data-testid="monitor-server-left" className={ROW}>
      <span title={all} className="w-28 flex-none truncate font-mono tabular-nums text-[color:var(--color-text-primary)]">
        {ports.length > 2 ? <>:{ports[0]} <span className="font-sans text-[color:var(--color-text-secondary)]">{t('resources.morePorts', { count: ports.length - 1 })}</span></> : all}
      </span>
      <span className="grid min-w-0 flex-1 grid-cols-[minmax(0,max-content)_minmax(0,1fr)] items-center gap-2">
        {script ? <ScriptName script={script} className="font-mono text-[color:var(--color-text-secondary)]" /> : <span className="truncate text-[color:var(--color-text-secondary)]">{line.name ?? t(`load.tool.${line.tool}`)}</span>}
        {folder ? <FolderName folder={folder} className="text-[color:var(--color-text-tertiary)]" /> : null}
      </span>
      {startedAtMs === null ? null : <span className="flex-none text-label tabular-nums text-[color:var(--color-text-tertiary)]">{openFor(startedAtMs, nowMs)}</span>}
    </li>
  );
}
