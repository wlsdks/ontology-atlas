import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { TerminalProgram } from '@/shared/lib/work-status/tauri-work-status';

import { useTerminalName } from './StateSentence';

/** Round the whole of the middle while the agent works, and gone the moment it rests. */
export const OutsideLight = () => <span aria-hidden data-testid="work-elsewhere-light" className="outside-light"><span className="outside-glint" /></span>;

/** A terminal's window in small: its cursor blinks while the agent works, and two bars stand in its place once it rests. */
function TerminalPicture({ works }: { works: boolean }) {
  return (
    <svg aria-hidden width="60" height="42" viewBox="0 0 60 42" fill="none" strokeLinecap="round" strokeLinejoin="round" className={cn('flex-none', works ? 'text-[color:var(--outside-light)]' : 'text-[color:var(--color-text-tertiary)]')}>
      <rect x=".75" y=".75" width="58.5" height="40.5" rx="6" strokeWidth="1.5" className="fill-[color:var(--terminal-ground)] stroke-current" />
      <path d="M1.5 11.5h57" className="stroke-current" strokeOpacity=".45" />
      <g className="fill-current" fillOpacity=".7"><circle cx="8" cy="6.4" r="1.4" /><circle cx="13" cy="6.4" r="1.4" /><circle cx="18" cy="6.4" r="1.4" /></g>
      {works ? (
        <>
          <path d="m10 20 4.5 4.5L10 29" strokeWidth="1.8" className="stroke-current" />
          <rect x="20" y="20" width="5" height="9" rx=".8" className="outside-cursor fill-current" />
        </>
      ) : <path d="M26.5 20.5v11M33.5 20.5v11" strokeWidth="2.6" className="stroke-current" />}
    </svg>
  );
}

/** Stands where the terminal of a task would begin, and says where this session's is. */
export function OutsideGuide({ terminal, works }: { terminal: TerminalProgram | null; works: boolean }) {
  const t = useTranslations('workStatus.outside');
  const where = { terminal: useTerminalName()(terminal) };
  return (
    <div data-testid="work-elsewhere-guide" data-works={works || undefined} className="outside-guide -mx-4 flex items-center gap-4 rounded-card p-4">
      <TerminalPicture works={works} />
      <div className="min-w-0">
        <p className="text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{t('terminalIsThere', where)}</p>
        <p className="text-body leading-body text-[color:var(--color-text-secondary)]">{t('seeHere', where)}</p>
      </div>
    </div>
  );
}
