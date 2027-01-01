import { useEffect, useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import type { OpenTerminal } from '@/features/terminal';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import { StateGlyph } from '@/widgets/work-monitor';

import { StageLines } from './StageLines';

/** What is made for a task before its agent shows anything: what happens now, and on which branch and in which folder. */
export function BeginningTask({ task: { branch, folder }, says }: { task: Pick<StartedTask, 'branch' | 'folder'>; says: string }) {
  const t = useTranslations('workStatus.startWork');
  return (
    <div data-testid="work-beginning" className="grid max-w-full gap-3 p-5">
      <p role="status" className="flex items-center gap-2.5 text-body leading-body tabular-nums text-[color:var(--color-text-secondary)]"><StateGlyph glyph="works" />{says}</p>
      <div className="pl-6"><StageLines isQuiet lines={[{ label: t('branch'), text: branch }, { label: t('folder'), text: folder }]} /></div>
    </div>
  );
}

/** Stands over a terminal for as long as no program wrote a line in it, and lets every press and key through. */
export function WhileBlank({ terminal, children }: { terminal: OpenTerminal; children: ReactNode }) {
  const [isBlank, setIsBlank] = useState(true);
  useEffect(() => {
    const look = () => {
      if ((terminal.grid()?.lastRow ?? 0) > 0) setIsBlank(false);
    };
    look();
    return terminal.onGrid(look);
  }, [terminal]);
  return isBlank ? <div className="pointer-events-none absolute inset-0 grid place-content-center">{children}</div> : null;
}
