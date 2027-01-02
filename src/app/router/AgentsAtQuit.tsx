import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { staysAfterClosing } from '@/shared/lib/desktop-shell/stays-after-closing';
import type { GoingOn } from '@/shared/lib/navigation/running-things';
import { agentsAfterQuitPreference } from '@/shared/lib/preferences/agents-after-quit-preference';
import { stepAgeOf } from '@/shared/lib/work-status/signals/step-age';
import { Button, Checkbox } from '@/shared/ui';
import { StateGlyph } from '@/shared/ui/marks/state-glyph';

const GLYPH_OF = { waits: 'waits', works: 'works', runs: 'works', rests: 'idle' } as const;

function Row({ row: { name, stands, waitsSinceMs }, nowMs }: { row: GoingOn; nowMs: number }) {
  const t = useTranslations('leaveQuestion.agents.stands');
  const age = useTranslations('leaveQuestion');
  const { key, values } = stepAgeOf(waitsSinceMs ?? nowMs, nowMs, 'quiet').text;
  return (
    <li data-stands={stands} className="flex h-8 items-center gap-2.5 px-3">
      <StateGlyph glyph={GLYPH_OF[stands]} />
      <span title={name} className="min-w-0 flex-1 truncate text-[color:var(--color-text-primary)]">{name}</span>
      <span className={cn('flex-none tabular-nums', stands === 'waits' && 'text-[color:var(--color-status-warning)]')}>{waitsSinceMs === null ? t(stands) : t('waitsSince', { age: age(key, values) })}</span>
    </li>
  );
}

/** What is at work as the person quits, and whether it goes on without Atlas. `children`: what ends whatever they choose. */
export function AgentsAtQuit({ titleId, rows, onStay, onEnd, children }: { titleId: string; rows: readonly GoingOn[]; onStay: () => void; onEnd: (goOn: boolean) => void; children?: ReactNode }) {
  const t = useTranslations('leaveQuestion.agents');
  const [isForGood, setIsForGood] = useState(false);
  const [nowMs] = useState(Date.now);
  const mainAnswer = useRef<HTMLButtonElement>(null);
  useEffect(() => mainAnswer.current?.focus(), []);
  const works = rows.some(({ stands }) => stands === 'works' || stands === 'waits');
  const end = (goOn: boolean) => {
    onEnd(goOn);
    if (isForGood) agentsAfterQuitPreference.write(goOn ? 'goOn' : 'stop');
  };
  return (
    <>
      <h2 id={titleId} className="text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{t(works ? 'stillWork' : 'stillOpen')}</h2>
      <ul className="atlas-scroll-quiet mt-4 max-h-64 overflow-y-auto rounded-card bg-[color:var(--color-overlay-1)] py-1.5 text-body leading-body text-[color:var(--color-text-secondary)]">
        {rows.map((row) => <Row key={row.key} row={row} nowMs={nowMs} />)}
      </ul>
      <div className="mt-3 grid gap-2 text-body leading-body text-[color:var(--color-text-secondary)]">
        {works ? <p>{t(staysAfterClosing() ? 'stillBody' : 'stillBodyLinux')}</p> : null}
        {children}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Checkbox label={t('dontAskAgain')} checked={isForGood} onChange={(event) => setIsForGood(event.target.checked)} className="mr-auto" />
        <Button variant="ghost" onClick={onStay}>{t('cancel')}</Button>
        <Button variant="outline" data-confirm-step onClick={() => end(false)}>{t('stopAll')}</Button>
        <Button ref={mainAnswer} variant="primary" data-confirm-step onClick={() => end(true)}>{t(works ? 'goOn' : 'leaveOpen')}</Button>
      </div>
    </>
  );
}
