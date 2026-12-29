import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { FolderGit2, GitBranch, Play, Plus, SquareTerminal } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { menuItemForKey } from '@/shared/lib/keyboard/menu-keys';
import { newWorktreeKeyWords } from '@/shared/lib/keyboard/new-worktree-key';
import { useDismissibleMenu } from '@/shared/lib/overlays/use-dismissible-menu';
import { newWorktreeWindow } from '@/shared/lib/work-status/new-worktree-window';
import { IconButton, Surface } from '@/shared/ui';
import { menuRow, menuRule, menuSurface } from '@/shared/ui/surfaces/menu-surface';
import { transientSurface } from '@/shared/ui/surfaces/transient-surface';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { Startable } from '../../../model/work/started-programs';
import { AgentMark } from '../AgentMark';
import type { Startables } from './use-startables';
import { newTabKeyWords } from './use-tab-keys';

const WIDTH = 296;
const WINDOW_EDGE = 12;
const MOST_COMMANDS = 2;

/** `+` behind the tabs: what opens in the folder they stand in. `where` is its branch, or the folder without one. */
export function AddMenu({ where, startables, onOpen }: { where: string; startables: Startables | null; /** Without a program, a shell alone. */ onOpen: (program?: Startable) => void }) {
  const t = useTranslations('workStatus.startWork');
  const { open, setOpen, ref } = useDismissibleMenu({ closeOnFocusAway: true });
  const button = useRef<HTMLButtonElement>(null);
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const [left, setLeft] = useState(0);
  // It mounts a frame after the press.
  useEffect(() => menu?.querySelector<HTMLElement>('[role=menuitem]')?.focus({ preventScroll: true }), [menu]);
  const press = () => {
    const at = button.current!.getBoundingClientRect().left;
    setLeft(Math.min(0, window.innerWidth - WINDOW_EDGE - WIDTH - at));
    setOpen(!open);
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
  const [agents, commands] = [startables?.agents ?? [], startables?.commands?.slice(0, MOST_COMMANDS) ?? []];
  return (
    <div ref={ref} className="relative ml-1.5 flex-none">
      <IconButton ref={button} label={t('tabs.add')} title={t('tabs.add')} size="lg" data-testid="work-add-tab" aria-haspopup="menu" aria-expanded={open} onClick={press} className="size-(--control-h-md) rounded-card bg-[color:var(--color-overlay-2)] hover:bg-[color:var(--color-overlay-3)]">
        <Plus size={ICON_SIZE.md} aria-hidden />
      </IconButton>
      <Surface ref={setMenu} open={open} origin="top left" role="menu" aria-label={t('tabs.add')} data-testid="work-add-menu" {...transientSurface('anchored')} className={cn(menuSurface('raised'), 'absolute top-[calc(100%+10px)] z-10')} style={{ left, width: WIDTH }}>
        <div onKeyDown={walk}>
          <p data-testid="work-add-where" className="flex min-h-8 items-center gap-2.5 px-2.5 text-[color:var(--color-text-tertiary)]">
            <GitBranch size={ICON_SIZE.lg} aria-hidden className="flex-none" />
            <span title={where} className="min-w-0 truncate font-terminal text-code leading-code">{where}</span>
          </p>
          <Row icon={<SquareTerminal aria-hidden />} note={newTabKeyWords()} testId="work-add-terminal" onChoose={choose(() => onOpen())}>{t('terminal')}</Row>
          {agents.length > 0 ? <div role="separator" className={menuRule('app')} /> : null}
          {agents.map((agent) => <Row key={agent.line} icon={<AgentMark tool={agent.agent!} size="control" />} note={agent.isSignedOut ? t('tabs.signIn') : undefined} testId="work-add-agent" onChoose={choose(() => onOpen(agent))}>{agent.name}</Row>)}
          {commands.length > 0 ? <div role="separator" className={menuRule('app')} /> : null}
          {commands.map((command) => <Row key={command.line} icon={<Play aria-hidden />} testId="work-add-command" onChoose={choose(() => onOpen(command))}><span className="font-terminal text-code leading-code">{command.name}</span></Row>)}
          <div role="separator" className={menuRule('app')} />
          <Row icon={<FolderGit2 aria-hidden />} note={newWorktreeKeyWords()} testId="work-add-worktree" onChoose={choose(newWorktreeWindow.open)}>{t('tabs.newWorktree')}</Row>
        </div>
      </Surface>
    </div>
  );
}

function Row({ icon, note, testId, onChoose, children }: { icon: ReactNode; note?: string; testId: string; onChoose: () => void; children: ReactNode }) {
  return (
    <button type="button" role="menuitem" tabIndex={-1} data-testid={testId} onClick={onChoose} className={menuRow('app')}>
      {icon}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {note ? <span className="flex-none text-label leading-label text-[color:var(--color-text-tertiary)]">{note}</span> : null}
    </button>
  );
}
