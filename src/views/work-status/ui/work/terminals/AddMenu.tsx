import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { FolderGit2, GitBranch, Globe, Play, Plus, SquareTerminal } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { menuItemForKey } from '@/shared/lib/keyboard/menu-keys';
import { newWorktreeKeyWords } from '@/shared/lib/keyboard/new-worktree-key';
import { useDismissibleMenu } from '@/shared/lib/overlays/use-dismissible-menu';
import { deadline } from '@/shared/lib/scheduling/delays';
import { terminalPlace } from '@/shared/lib/started-work/tauri-started-work-link';
import { pagesStandInAtlas } from '@/shared/lib/web-tab/tauri-web-tab';
import { newWorktreeWindow } from '@/shared/lib/work-status/new-worktree-window';
import { IconButton, Surface } from '@/shared/ui';
import { menuRow, menuRule, menuSurface } from '@/shared/ui/surfaces/menu-surface';
import { transientSurface } from '@/shared/ui/surfaces/transient-surface';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { Startable } from '../../../model/work/started-programs';
import { AgentMark } from '@/shared/ui/marks/service-marks/agent-mark';
import { startableCommand, type StartableAgent, type StartableCommand } from './use-startables';
import { newTabKeyWords } from './use-tab-keys';

const WIDTH = 296;
const WINDOW_EDGE = 12;
/** Longer than the read of a folder takes; the menu waits no longer for what it offers. */
const OPENS_WITHIN_MS = 200;

export interface AddMenuProps {
  /** As it was last read; `null` without one. */
  branch: string | null;
  /** What the folder is called where no branch is. */
  name: string;
  /** The task or the project whose folder it is. */
  place: string;
  agents: readonly StartableAgent[];
  /** The project's own folder, whose files an agent there changes; else a task's worktree. */
  isProjectFolder: boolean;
  /** Without a program, a shell alone. */
  onOpen: (program?: Startable) => void;
  /** A browser tab in the same place. */
  onBrowse: () => void;
}

/** `+` behind the tabs: what opens in the folder they stand in, whose branch and commands are read at the press. */
export function AddMenu({ branch, name, place, agents, isProjectFolder, onOpen, onBrowse }: AddMenuProps) {
  const t = useTranslations('workStatus.startWork');
  const { open, setOpen, ref } = useDismissibleMenu({ closeOnFocusAway: true });
  const button = useRef<HTMLButtonElement>(null);
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const [left, setLeft] = useState(0);
  const [now, setNow] = useState<{ branch: string | null; commands: readonly StartableCommand[] } | null>(null);
  // It mounts a frame after the press.
  useEffect(() => menu?.querySelector<HTMLElement>('[role=menuitem]')?.focus({ preventScroll: true }), [menu]);
  const press = () => {
    const at = button.current!.getBoundingClientRect().left;
    setLeft(Math.min(0, window.innerWidth - WINDOW_EDGE - WIDTH - at));
    if (open) return setOpen(false);
    const show = () => {
      cancelWait();
      setOpen(true);
    };
    const cancelWait = deadline(show, OPENS_WITHIN_MS);
    void terminalPlace(place).then((read) => {
      setNow(read && { branch: read.branch, commands: read.commands.map(startableCommand) });
      show();
    }, show);
  };
  const walk = (event: KeyboardEvent) => {
    const item = menuItemForKey(menu, event.key);
    if (!item) return;
    event.preventDefault();
    event.stopPropagation();
    item.focus();
  };
  const choose = (act: () => void) => () => {
    setOpen(false);
    act();
  };
  const { commands = [] } = now ?? {};
  const onBranch = now ? now.branch : branch;
  const stands = onBranch === null ? name : isProjectFolder ? `${name} · ${onBranch}` : onBranch;
  return (
    <div ref={ref} className="relative ml-1.5 flex-none">
      <IconButton ref={button} label={t('tabs.add')} title={t('tabs.add')} size="lg" data-testid="work-add-tab" aria-haspopup="menu" aria-expanded={open} onClick={press} className="size-(--control-h-md) rounded-card bg-[color:var(--color-overlay-2)] hover:bg-[color:var(--color-overlay-3)]">
        <Plus size={ICON_SIZE.md} aria-hidden />
      </IconButton>
      <Surface ref={setMenu} open={open} origin="top left" role="menu" aria-label={t('tabs.add')} data-testid="work-add-menu" {...transientSurface('anchored')} className={cn(menuSurface('raised'), 'absolute top-[calc(100%+10px)] z-10')} style={{ left, width: WIDTH }}>
        <div onKeyDown={walk}>
          <p data-testid="work-add-where" className="flex min-h-8 items-center gap-2.5 px-2.5 text-[color:var(--color-text-tertiary)]">
            <GitBranch size={ICON_SIZE.lg} aria-hidden className="flex-none" />
            <span title={stands} className="min-w-0 truncate font-terminal text-code leading-code">{stands}</span>
          </p>
          <Row icon={<SquareTerminal aria-hidden />} note={newTabKeyWords()} testId="work-add-terminal" onChoose={choose(() => onOpen())}>{t('terminal')}</Row>
          <Row icon={<Globe aria-hidden />} note={pagesStandInAtlas() ? undefined : t('browser.inOwnBrowser')} testId="work-add-browser" onChoose={choose(onBrowse)}>{t('browser.name')}</Row>
          {agents.length > 0 ? <div role="separator" className={menuRule('app')} /> : null}
          {agents.map((agent) => <Row key={agent.line} icon={<AgentMark tool={agent.agent!} size="control" />} note={agent.isAccountUnknown ? t('tabs.accountUnknown') : agent.isSignedOut ? t('tabs.signIn') : undefined} testId="work-add-agent" onChoose={choose(() => onOpen(agent))}>{agent.name}</Row>)}
          {isProjectFolder && agents.length > 0 ? <p data-testid="work-add-changes" className="px-2.5 pb-1.5 pl-9.5 text-label leading-label text-[color:var(--color-text-tertiary)]">{t('changesFolder')}</p> : null}
          {commands.length > 0 ? <div role="separator" className={menuRule('app')} /> : null}
          {commands.map((command) => <Row key={command.line} icon={<Play aria-hidden />} title={command.text} testId="work-add-command" onChoose={choose(() => onOpen(command))}><span className="font-terminal text-code leading-code">{command.name}</span></Row>)}
          <div role="separator" className={menuRule('app')} />
          <Row icon={<FolderGit2 aria-hidden />} note={newWorktreeKeyWords()} testId="work-add-worktree" onChoose={choose(newWorktreeWindow.open)}>{t('tabs.newWorktree')}</Row>
        </div>
      </Surface>
    </div>
  );
}

function Row({ icon, note, title, testId, onChoose, children }: { icon: ReactNode; note?: string; title?: string; testId: string; onChoose: () => void; children: ReactNode }) {
  return (
    <button type="button" role="menuitem" tabIndex={-1} title={title} data-testid={testId} onClick={onChoose} className={menuRow('app')}>
      {icon}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {note ? <span className="flex-none text-label leading-label text-[color:var(--color-text-tertiary)]">{note}</span> : null}
    </button>
  );
}
