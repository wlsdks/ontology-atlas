import { useState, type ReactNode } from 'react';
import { TriangleAlert } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { Button, controlClass } from '@/shared/ui';
import { DisclosureMark } from '@/shared/ui/controls/row-disclosure';
import { Input } from '@/shared/ui/fields/input';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { JOB_NAME_DRAFT, openQuestions, whoKey, type JobWork } from '../model/job-work';
import { RULES_PRESS_ID, type KeepRules } from '../model/use-keep-rules';
import type { ChangeWork } from './change-work';
import { KeepFailure, TERTIARY } from './teach-parts';

/** How the job's file stands, with the one press that puts it right, and the press that opens the rules. */
export function RulesLine({ work, signs, change, rules }: { work: JobWork; signs: string | null; change: ChangeWork; rules: Pick<KeepRules, 'keep' | 'writeAgain'> }) {
  const t = useTranslations('teachAi');
  const [failure, setFailure] = useState<string | null>(null);
  const isKept = work.jobPath !== null;
  const questions = openQuestions(work).length;
  const unread = work.rules?.notRead.length ?? 0;
  return (
    <>
      <div className="flex min-h-7 min-w-0 items-center justify-between gap-6">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            id={RULES_PRESS_ID}
            aria-expanded={work.rulesOpen}
            aria-controls="teach-rules"
            onClick={() => change((now) => ({ ...now, rulesOpen: !now.rulesOpen }))}
            className={cn(controlClass({ shape: 'link', size: 'sm', tone: 'secondary', hoverInk: 'strong' }), 'h-7 flex-none gap-2 px-2')}
          >
            <span className="tabular-nums">{isKept ? t('rules.count', { count: work.rules?.rules.length ?? 0 }) : t('rules.first')}</span>
            <DisclosureMark open={work.rulesOpen} />
            {isKept && work.file === 'unreadable' ? <Warning>{t('jobs.notRead', { count: 1 })}</Warning>
              : isKept && work.file === 'there' && unread > 0 ? <Warning>{t('rules.notRead', { count: unread })}</Warning> : null}
          </button>
          {!isKept ? (
            <>
              <span className="min-w-0 truncate pl-2 text-label leading-label text-[color:var(--color-text-secondary)]" data-testid="teach-not-saved">{t('rules.notSaved')}</span>
              <KeepJob work={work} signs={signs} change={change} keep={rules.keep} onFailure={setFailure} />
            </>
          )
            : work.file === 'gone' ? (
              <>
                {/* News is said aloud, which no word inside a press is. */}
                <span role="status" className={cn(controlClass({ shape: 'link', size: 'sm' }), '-ml-2 min-w-0 cursor-auto pr-2')}><Warning>{t('rules.gone')}</Warning></span>
                <WriteAgain press={() => rules.writeAgain(work.id)} onFailure={setFailure} />
              </>
            ) : null}
        </div>
        {questions > 0 ? <p className={cn(TERTIARY, 'flex-none pr-2 tabular-nums')} data-testid="teach-questions">{t('ask.left', { count: questions })}</p> : null}
      </div>
      {failure !== null && (!isKept || work.file !== 'there') ? <div className="px-2 pt-2"><KeepFailure why={failure} /></div> : null}
    </>
  );
}

function Warning({ children }: { children: ReactNode }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-[color:var(--color-status-warning)]">
      <TriangleAlert size={ICON_SIZE.sm} aria-hidden className="flex-none" />
      <span className="min-w-0 truncate">{children}</span>
    </span>
  );
}

interface Saying {
  /** Says why nothing was kept; `null` takes it away. */
  onFailure: (why: string | null) => void;
}

function WriteAgain({ press, onFailure }: Saying & { press: () => Promise<string | null> }) {
  const t = useTranslations('teachAi');
  const [isWriting, setIsWriting] = useState(false);
  const write = async () => {
    setIsWriting(true);
    onFailure(null);
    onFailure(await press());
    setIsWriting(false);
  };
  return <Button size="xs" variant="outline" busy={isWriting} onClick={() => void write()} className="flex-none" data-testid="teach-write-again">{t('rules.saveAgain')}</Button>;
}

/** Keeps a job as it stands, questions left or not. The first keep of a folder asks for a name first. */
function KeepJob({ work, signs, change, keep, onFailure }: Saying & { work: JobWork; signs: string | null; change: ChangeWork; keep: KeepRules['keep'] }) {
  const t = useTranslations('teachAi');
  const [asksName, setAsksName] = useState(false);
  const [isKeeping, setIsKeeping] = useState(false);
  const draft = whoKey(JOB_NAME_DRAFT);
  const typed = work.drafts[draft] ?? '';
  const name = (signs ?? typed).trim();
  const press = async () => {
    if (isKeeping) return;
    if (!name) {
      setAsksName(true);
      return;
    }
    setIsKeeping(true);
    onFailure(null);
    onFailure(await keep(work.id, { kind: 'sentence' }, name));
    setIsKeeping(false);
  };
  return (
    <div className="flex flex-none items-center gap-2">
      {asksName && signs === null ? (
        <Input
          autoFocus
          size="sm"
          aria-label={t('ask.who')}
          placeholder={t('ask.whoExample')}
          value={typed}
          onChange={(event) => {
            const { value } = event.target;
            change((now) => ({ ...now, drafts: { ...now.drafts, [draft]: value } }));
          }}
          onKeyDown={(event) => {
            if (isImeComposing(event)) return;
            if (event.key === 'Enter' && name) void press();
            else if (event.key === 'Escape') {
              setAsksName(false);
              document.getElementById(RULES_PRESS_ID)?.focus({ preventScroll: true });
            } else return;
            event.preventDefault();
            event.stopPropagation();
          }}
          className="motion-swap-in w-48"
        />
      ) : null}
      <Button size="xs" variant="outline" busy={isKeeping} disabled={asksName && !name} onClick={() => void press()} data-testid="teach-keep-job">{t('made.keep')}</Button>
    </div>
  );
}
