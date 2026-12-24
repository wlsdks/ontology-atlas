import { useEffect, useRef, useState } from 'react';
import { ClipboardPaste, TriangleAlert } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useSignature } from '@/shared/lib/preferences/taught-job-preference';
import { Button, controlClass, RowDisclosure } from '@/shared/ui';
import { DisclosureMark } from '@/shared/ui/controls/row-disclosure';
import { Input } from '@/shared/ui/fields/input';
import { LastHandWriteLine } from '@/shared/ui/status/last-hand-write-line';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { listedCases, nothingLeftToAsk, openQuestions, WHO, type JobWork } from '../model/job-work';
import type { TeachFolder } from '../model/teach-folder';
import { RULES_PRESS_ID, type KeepRules } from '../model/use-keep-rules';
import type { TeachAgent } from '../model/use-teach-folder';
import { CaseField } from './CaseField';
import type { ChangeWork } from './change-work';
import { Results } from './Results';
import { RulesList } from './RulesList';
import { STRONG_TITLE, TERTIARY } from './teach-parts';

/** One job: the field for real work, the rules, and every case on screen with its result. */
export function JobView({ folder, work, agent, isListed, rules }: { folder: TeachFolder; work: JobWork; agent: TeachAgent; isListed: boolean; rules: KeepRules }) {
  const t = useTranslations('teachAi');
  const signs = useSignature(folder.rootPath);
  // The first commit is an arrival, not a change: a question already open scrolls nothing.
  const mayScroll = useRef(false);
  useEffect(() => {
    mayScroll.current = true;
  }, []);

  const change: ChangeWork = (next) => folder.update(work.id, next);
  const cases = listedCases(work);
  const isIdle = nothingLeftToAsk(work);
  const isMade = work.madeUp && cases.length > 0;
  const canKeepJob = work.jobPath === null && isIdle;
  const fieldStands = !isMade || isIdle || work.fieldOpen;
  const questions = openQuestions(work).length;
  const unread = work.rules?.notRead.length ?? 0;
  const head = !isMade ? null
    : work.run?.isFirst ? t('made.trying')
      : isIdle ? t('made.nothingLeft') : t('made.tried', { count: cases.length });
  const last = rules.last?.workId === work.id ? rules.last : null;

  return (
    <div className="flex min-w-0 flex-col" data-testid="teach-job">
      {!isListed || head || canKeepJob ? (
        <div className="flex min-w-0 items-center justify-between gap-6 pb-3">
          <div className="flex min-w-0 items-baseline gap-4">
            <h2 title={work.name} className={isListed ? 'sr-only' : cn(STRONG_TITLE, 'min-w-0 truncate')}>{work.name}</h2>
            {head ? <p className="flex-none text-body leading-body text-[color:var(--color-text-secondary)]" data-testid="teach-made">{head}</p> : null}
          </div>
          {canKeepJob ? <KeepJob work={work} signs={signs} change={change} keep={rules.keep} /> : isMade && !fieldStands ? (
            <Button size="sm" variant="outline" className="flex-none gap-1.5" onClick={() => change((now) => ({ ...now, fieldOpen: true }))} data-testid="teach-use-real">
              <ClipboardPaste size={ICON_SIZE.sm} aria-hidden />
              {t('made.useReal')}
            </Button>
          ) : null}
        </div>
      ) : <h2 className="sr-only">{work.name}</h2>}

      {fieldStands ? (
        <div className="pb-4">
          <CaseField
            work={work}
            agent={agent}
            leads={isMade || (cases.length === 0 && work.run === null)}
            takesFocus={work.fieldOpen || cases.length === 0 || (isMade && isIdle)}
            change={change}
            onRun={() => void folder.doField(work.id)}
          />
        </div>
      ) : null}

      <div className="flex h-7 min-w-0 items-center justify-between gap-6">
        <button
          type="button"
          id={RULES_PRESS_ID}
          aria-expanded={work.rulesOpen}
          aria-controls="teach-rules"
          onClick={() => change((now) => ({ ...now, rulesOpen: !now.rulesOpen }))}
          className={cn(controlClass({ shape: 'link', size: 'sm', tone: 'secondary', hoverInk: 'strong' }), 'h-7 gap-2 px-2')}
        >
          <span className="tabular-nums">{t('rules.count', { count: work.jobPath === null ? 1 : work.rules?.rules.length ?? 0 })}</span>
          <DisclosureMark open={work.rulesOpen} />
          {unread > 0 ? (
            <span className="flex items-center gap-1.5 text-[color:var(--color-status-warning)]">
              <TriangleAlert size={ICON_SIZE.sm} aria-hidden />
              {t('rules.notRead', { count: unread })}
            </span>
          ) : null}
        </button>
        {questions > 0 ? <p className={cn(TERTIARY, 'pr-2 tabular-nums')} data-testid="teach-questions">{t('ask.left', { count: questions })}</p> : null}
      </div>
      <RowDisclosure open={work.rulesOpen} id="teach-rules">
        <div className="flex flex-col gap-3 pt-1 pb-6">
          <RulesList work={work} signs={signs} change={change} keep={rules.keep} mayScroll={mayScroll} />
          {last ? (
            <LastHandWriteLine
              className="px-2"
              label={t('undo.last')}
              what={last.words}
              undoLabel={t('undo.press')}
              closeLabel={t('undo.close')}
              onUndo={() => void rules.undo(last)}
              onLetGo={rules.letGo}
            />
          ) : null}
        </div>
      </RowDisclosure>

      {cases.length > 0 ? (
        <div className={cn('flex flex-col', isMade && 'pt-1')}>
          <Results
            work={work}
            signs={signs}
            change={change}
            keep={rules.keep}
            onRedo={(caseId, note) => void folder.redoOne(work.id, caseId, note)}
            mayScroll={mayScroll}
          />
        </div>
      ) : null}
    </div>
  );
}

/** Keeps a job in which nothing was asked. The first keep of a folder asks for a name first. */
function KeepJob({ work, signs, change, keep }: { work: JobWork; signs: string | null; change: ChangeWork; keep: KeepRules['keep'] }) {
  const t = useTranslations('teachAi');
  const [asksName, setAsksName] = useState(false);
  const [isKeeping, setIsKeeping] = useState(false);
  const name = (signs ?? work.drafts[WHO] ?? '').trim();
  const press = async () => {
    if (!name) {
      setAsksName(true);
      return;
    }
    setIsKeeping(true);
    if (!await keep(work.id, { kind: 'sentence' }, name)) setIsKeeping(false);
  };
  return (
    <div className="flex flex-none items-center gap-2">
      {asksName ? (
        <Input
          autoFocus
          aria-label={t('ask.who')}
          placeholder={t('ask.whoExample')}
          value={work.drafts[WHO] ?? ''}
          onChange={(event) => {
            const { value } = event.target;
            change((now) => ({ ...now, drafts: { ...now.drafts, [WHO]: value } }));
          }}
          className="motion-swap-in w-48"
        />
      ) : null}
      <Button size="sm" busy={isKeeping} disabled={asksName && !name} onClick={() => void press()} data-testid="teach-keep-job">{t('made.keep')}</Button>
    </div>
  );
}
