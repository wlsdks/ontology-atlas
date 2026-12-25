import { useEffect, useRef, type ReactNode } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { Plug, TriangleAlert } from 'lucide-react';
import { useLocale, useTranslations } from 'use-intl';

import { docsVaultAddress } from '@/entities/docs-vault';
import { AGENTS_CHAT_ADDRESS } from '@/shared/config/destinations';
import { selectOnAgentsPage } from '@/shared/lib/agent-chat/agents-page-selection';
import { cn } from '@/shared/lib/cn';
import { josa } from '@/shared/lib/locale-text/ko-josa';
import { Button, buttonVariants, controlClass } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { slugOfJob, type Declined, type WorkRun } from '../model/job-work';
import type { TeachAgent } from '../model/use-teach-folder';
import { useSeconds } from './use-seconds';

export const TERTIARY = 'text-label leading-label text-[color:var(--color-text-tertiary)]';
/** The name of a part of the page. */
export const SECTION_WORD = 'text-body leading-label font-[var(--font-weight-emphasis)] text-[color:var(--color-text-tertiary)]';
/** What is open, and from the wide window on the rules beside it. */
export const COLUMNS = 'grid grid-cols-[minmax(0,40rem)] px-8 xl:grid-cols-[minmax(0,40rem)_15.5rem] xl:gap-x-10 xl:px-10 min-[100rem]:grid-cols-[minmax(0,45rem)_22.5rem] min-[100rem]:gap-x-12';
export const FOCUS_RING = 'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]';
/** A field on this page is cut into the plane it stands on. */
export const FIELD_GROUND = [
  '[&_textarea]:bg-[color:var(--color-overlay-recessed)] [&_input]:bg-[color:var(--color-overlay-recessed)]',
  '[&_textarea:not(:focus-visible)]:border-[color:var(--color-overlay-3)] [&_input:not(:focus-visible)]:border-[color:var(--color-overlay-3)]',
].join(' ');

/**
 * Whether something a person can see has the focus, which nothing that arrives by itself may take.
 * The page as a whole, where a change of route puts it, takes no key, so it counts as nothing.
 */
export function holdsFocus(): boolean {
  const active = document.activeElement;
  return active !== null && active !== document.body && !active.matches('main') && active.closest('[inert]') === null;
}

/** Something to look at, said in a sentence. */
export function Warning({ children, label, role, testId, className }: { children: ReactNode; /** What the mark says to one who does not see it. */ label?: string; role?: 'alert' | 'status'; testId?: string; className?: string }) {
  return (
    <p role={role} data-testid={testId} className={cn('flex min-w-0 items-start gap-3 text-body leading-body text-[color:var(--color-text-secondary)]', className)}>
      <TriangleAlert size={ICON_SIZE.md} {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })} className="mt-0.75 flex-none text-[color:var(--color-status-warning)]" />
      <span className="min-w-0 break-words">{children}</span>
    </p>
  );
}

/** Opens a job's file as text, where a person can put it right. */
export function useOpenFile(): (jobPath: string) => void {
  const navigate = useNavigate({ from: '/$locale' });
  return (jobPath) => void navigate(docsVaultAddress({ slug: slugOfJob(jobPath) }));
}

/** Files among the jobs that do not read as one, each with the press that opens it: their jobs are missing from the list. */
export function NotRead({ paths, className }: { paths: readonly string[]; className?: string }) {
  const t = useTranslations('teachAi');
  const openFile = useOpenFile();
  if (paths.length === 0) return null;
  return (
    <div data-testid="teach-not-read" className={cn(TERTIARY, 'flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-1', className)}>
      <span>{t('jobs.notRead', { count: paths.length })}</span>
      {paths.map((path) => (
        <button key={path} type="button" onClick={() => openFile(path)} className={cn(controlClass({ shape: 'link', tone: 'secondary', hoverInk: 'strong' }), 'max-w-60 truncate')}>
          {t('jobs.openOne', { file: path.slice(path.lastIndexOf('/') + 1) })}
        </button>
      ))}
    </div>
  );
}

/** Why nothing was kept, whole, where the person pressed keep. */
export function KeepFailure({ why }: { why: string }) {
  return (
    <p role="alert" data-testid="teach-keep-failed" className="motion-swap-in flex items-start gap-2 text-body leading-body text-[color:var(--color-text-primary)]">
      <TriangleAlert size={ICON_SIZE.sm} aria-hidden className="mt-1 flex-none text-[color:var(--color-status-danger)]" />
      <span className="min-w-0 break-words">{why}</span>
    </p>
  );
}

/** A second press of what began the run lands here: it stands where that press stood. */
const STOP_DEAF_MS = 600;

export function StopButton({ onStop, size = 'sm' }: { onStop: () => void; size?: 'xs' | 'sm' }) {
  const t = useTranslations('teachAi');
  const shownAt = useRef(0);
  useEffect(() => {
    shownAt.current = performance.now();
  }, []);
  const press = () => {
    if (performance.now() - shownAt.current >= STOP_DEAF_MS) onStop();
  };
  return (
    <Button size={size} variant="outline" className="flex-none" onClick={press} data-testid="teach-stop">
      <span aria-hidden className="size-[9px] bg-current" />
      {t('stop')}
    </Button>
  );
}

/** A first run that has brought no case yet, with how long it is at it. */
export function Working({ run }: { run: WorkRun }) {
  const t = useTranslations('teachAi');
  const seconds = useSeconds(run.startedAt);
  return (
    <p className="flex min-w-0 items-center gap-2.5 text-body leading-body tabular-nums text-[color:var(--color-text-tertiary)]">
      <span aria-hidden className="motion-writing-dot" />
      {run.downloadedMb !== null ? t('downloading', { mb: run.downloadedMb }) : t('first.working', { seconds })}
    </p>
  );
}

/** Why a job gets no made-up case, and what would. */
export function useDeclinedWords(): (declined: Declined) => string {
  const t = useTranslations('teachAi');
  const locale = useLocale();
  return (declined) => (declined.kind === 'refused'
    ? t('first.refused', { reason: declined.stop.why, instead: declined.stop.instead ?? '' }).trim()
    : t('first.needs', { thing: declined.thing, josa: locale === 'ko' ? josa(declined.thing, 'subject') : '' }));
}

/** Stands where the press that would send stands, while no program can take it: the page works with Claude alone. */
export function ConnectAgent({ size = 'sm', variant }: { size?: 'xs' | 'sm'; variant?: 'outline' }) {
  const t = useTranslations('teachAi');
  return (
    <Link {...AGENTS_CHAT_ADDRESS} onClick={() => selectOnAgentsPage('claude-acp')} data-testid="teach-connect-agent" className={cn(buttonVariants({ size, variant }), 'flex-none')}>
      <Plug size={ICON_SIZE.sm} aria-hidden />
      {t('first.connect')}
    </Link>
  );
}

/** Who receives the text and what is masked in it, or that no program here can. A case loses more than the words a person teaches with. */
export function useSentLine(agent: TeachAgent, text: 'teaching' | 'case'): string | null {
  const t = useTranslations('teachAi');
  if (agent.state === 'checking') return null;
  if (agent.state === 'missing') return t('first.noAgent');
  return t(text === 'teaching' ? 'first.sent' : 'sent', { agent: agent.name });
}
