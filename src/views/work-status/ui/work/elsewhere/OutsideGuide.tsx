import { useState } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useFailureSentence } from '@/shared/lib/failures/use-failure-sentence';
import type { TerminalProgram } from '@/shared/lib/work-status/tauri-work-status';
import { Button } from '@/shared/ui';
import type { GoesOnHere } from '@/widgets/work-monitor';

import { goOnHere, type NotGoneOn, type WentOnIn } from '../../../model/work/go-on-here';
import { workDesk } from '../desk';
import { useTerminalName } from './StateSentence';

/** Round the whole of the middle while the agent works, and gone the moment it rests. */
export const OutsideLight = () => <span aria-hidden data-testid="work-elsewhere-light" className="outside-light"><span className="outside-glint" /></span>;

/** A terminal's window in small: its cursor blinks while the agent works, and two bars stand in its place once it rests. */
function TerminalPicture({ works }: { works: boolean }) {
  return (
    <span aria-hidden className={cn('relative flex-none', works ? 'text-[color:var(--outside-light)]' : 'text-[color:var(--color-text-tertiary)]')}>
      <svg width="60" height="42" viewBox="0 0 60 42" fill="none" strokeLinecap="round" strokeLinejoin="round">
        <rect x=".75" y=".75" width="58.5" height="40.5" rx="6" strokeWidth="1.5" className="fill-[color:var(--terminal-ground)] stroke-current" />
        <path d="M1.5 11.5h57" className="stroke-current" strokeOpacity=".45" />
        <g className="fill-current" fillOpacity=".7"><circle cx="8" cy="6.4" r="1.4" /><circle cx="13" cy="6.4" r="1.4" /><circle cx="18" cy="6.4" r="1.4" /></g>
        {works ? <path d="m10 20 4.5 4.5L10 29" strokeWidth="1.8" className="stroke-current" /> : <path d="M26.5 20.5v11M33.5 20.5v11" strokeWidth="2.6" className="stroke-current" />}
      </svg>
      {works ? <span className="outside-cursor" /> : null}
    </span>
  );
}

/** The press that goes on with an ended session here, and why it did not. */
function GoOn({ pid, project, onWentOn }: { pid: number; project: string; onWentOn: (where: WentOnIn) => void }) {
  const t = useTranslations('workStatus.outside');
  const sentenceOf = useFailureSentence();
  const [isOpening, setIsOpening] = useState(false);
  const [came, setCame] = useState<NotGoneOn | null>(null);
  const press = async () => {
    setCame(null);
    setIsOpening(true);
    let went: WentOnIn | NotGoneOn = { is: 'unknown' };
    try {
      went = await goOnHere(pid, project, workDesk);
    } finally {
      setIsOpening(false);
      // Its task on the list already took this session's place on the screen.
      if (went.is === 'failed' || went.is === 'unknown') setCame(went);
      else onWentOn(went);
    }
  };
  return (
    <>
      <Button variant="primary" data-testid="work-go-on-here" className="ml-auto flex-none" busy={isOpening} busyLabel={t('goingOn')} onClick={() => void press()}>{t('goOn')}</Button>
      {came ? <p role="alert" data-testid="work-go-on-failed" className="motion-swap-in basis-full text-body leading-body text-[color:var(--color-text-primary)] motion-reduce:[animation:none]">{came.is === 'failed' ? sentenceOf(came.failure, t('goOnUnknown')).sentence : t('goOnUnknown')}</p> : null}
    </>
  );
}

export interface OutsideGuideProps {
  terminal: TerminalProgram | null;
  stands: 'works' | 'rests' | 'ended';
  /** How its conversation can go on here once it has ended; `null` where it cannot. */
  goesOnHere: GoesOnHere | null;
  /** The folder of the project on show. */
  project: string;
  onWentOn: (where: WentOnIn) => void;
}

const SAYS_KEY = { worktree: 'sameTalk', worktreeWithoutBranch: 'noBranch', ownFolder: 'ownFolder' } as const;

/** Stands where the terminal of a task would begin, and says where this session's is. One that ended goes on here at a press. */
export function OutsideGuide({ terminal, stands, goesOnHere, project, onWentOn }: OutsideGuideProps) {
  const t = useTranslations('workStatus.outside');
  const where = { terminal: useTerminalName()(terminal) };
  const works = stands === 'works';
  const isOver = stands === 'ended' && goesOnHere !== null;
  const says = isOver ? t(SAYS_KEY[goesOnHere.in]) : t(stands === 'rests' && goesOnHere !== null ? 'endThere' : 'seeHere', where);
  return (
    <div data-testid="work-elsewhere-guide" data-works={works || undefined} className="outside-guide -mx-4 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-card p-4">
      <TerminalPicture works={works} />
      <div className="min-w-0 flex-1 basis-72">
        <p className="text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{t(stands === 'ended' ? 'endedThere' : 'terminalIsThere', where)}</p>
        {stands === 'ended' && !isOver ? null : <p className="text-body leading-body text-[color:var(--color-text-secondary)]">{says}</p>}
      </div>
      {isOver ? <GoOn pid={goesOnHere.pid} project={project} onWentOn={onWentOn} /> : null}
    </div>
  );
}
