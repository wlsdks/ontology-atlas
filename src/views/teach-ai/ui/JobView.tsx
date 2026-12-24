import { useEffect, useRef } from 'react';
import { ClipboardPaste } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { showDocument } from '@/entities/docs-vault';
import { cn } from '@/shared/lib/cn';
import { useSignature } from '@/shared/lib/preferences/taught-job-preference';
import { Button, controlClass, RowDisclosure } from '@/shared/ui';
import { DisclosureMark } from '@/shared/ui/controls/row-disclosure';
import { LastHandWriteLine } from '@/shared/ui/status/last-hand-write-line';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { earlierCases, latestCases, nothingLeftToAsk, withQuestion, slugOfJob, type JobWork } from '../model/job-work';
import type { TeachFolder } from '../model/teach-folder';
import type { KeepRules } from '../model/use-keep-rules';
import type { TeachAgent } from '../model/use-teach-folder';
import { CaseField } from './CaseField';
import type { ChangeWork } from './change-work';
import { Results } from './Results';
import { RulesLine } from './RulesLine';
import { RulesList } from './RulesList';
import { STRONG_TITLE } from './teach-parts';

/** One job: the field for real work, the rules, and every case on screen with its result. */
export function JobView({ folder, work, agent, isListed, rules }: { folder: TeachFolder; work: JobWork; agent: TeachAgent; isListed: boolean; rules: KeepRules }) {
  const t = useTranslations('teachAi');
  const signs = useSignature(folder.rootPath);
  // The first commit is an arrival, not a change: a question already open scrolls nothing.
  const mayScroll = useRef(false);
  useEffect(() => {
    mayScroll.current = true;
  }, []);

  // The page itself changes with the job's file, so no notice repeats it.
  const { jobPath } = work;
  useEffect(() => (jobPath === null ? undefined : showDocument(slugOfJob(jobPath), 'follows')), [jobPath]);

  const change: ChangeWork = (next) => folder.update(work.id, next);
  const cases = latestCases(work);
  const earlier = earlierCases(work);
  const isIdle = nothingLeftToAsk(work);
  const isMade = work.madeUp && cases.length > 0;
  const fieldStands = !isMade || isIdle || work.fieldOpen;
  const head = !isMade ? null
    : work.run?.isFirst ? t('made.trying')
      : isIdle ? t('made.nothingLeft') : t('made.tried', { count: cases.length });
  const last = rules.last?.workId === work.id ? rules.last : null;
  /** Its Undo stands on the rule's own row. */
  const hasRow = work.rules?.rules.some(({ number }) => number === last?.rule) ?? false;

  const results = {
    work,
    signs,
    change,
    keep: rules.keep,
    onRedo: (caseId: number, note: string | null) => void folder.redoOne(work.id, caseId, note),
    onRedoWaiting: (caseId: number) => void folder.redoWaiting(work.id, caseId),
    mayScroll,
  };
  // A question that was open in a result that folds goes with it.
  const foldEarlier = () => change((now) => {
    const asked = earlier.some((one) => one.id === now.asked?.caseId) ? null : now.asked;
    return withQuestion({ ...now, asked, earlierOpen: !now.earlierOpen });
  });

  return (
    <div className="flex min-w-0 flex-col" data-testid="teach-job">
      {!isListed || head ? (
        <div className="flex min-w-0 items-center justify-between gap-6 pb-3">
          <div className="flex min-w-0 items-baseline gap-4">
            <h2 title={work.name} className={isListed ? 'sr-only' : cn(STRONG_TITLE, 'min-w-0 truncate')}>{work.name}</h2>
            {head ? <p className="flex-none text-body leading-body text-[color:var(--color-text-secondary)]" data-testid="teach-made">{head}</p> : null}
          </div>
          {isMade && !fieldStands ? (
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
            onSplit={(split) => folder.setSplit(work.id, split)}
            onRun={() => void folder.doField(work.id)}
          />
        </div>
      ) : null}

      <RulesLine work={work} signs={signs} change={change} rules={rules} />
      <RowDisclosure open={work.rulesOpen} id="teach-rules">
        <div className="flex flex-col gap-3 pt-1 pb-6">
          <RulesList work={work} signs={signs} change={change} keep={rules.keep} last={last?.rule ?? null} onUndo={() => last && void rules.undo(last)} mayScroll={mayScroll} />
          {last && !hasRow ? (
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
        <div className={cn('flex flex-col', isMade && 'pt-2')}>
          <Results cases={cases} {...results} />
        </div>
      ) : null}
      {earlier.length > 0 ? (
        <>
          <button
            type="button"
            aria-expanded={work.earlierOpen}
            aria-controls="teach-earlier"
            onClick={foldEarlier}
            className={cn(controlClass({ shape: 'link', size: 'sm', tone: 'secondary', hoverInk: 'strong' }), 'mt-6 h-7 self-start gap-2 px-2')}
            data-testid="teach-earlier"
          >
            <span className="tabular-nums">{t('results.earlier', { count: earlier.length })}</span>
            <DisclosureMark open={work.earlierOpen} />
          </button>
          <RowDisclosure open={work.earlierOpen} id="teach-earlier" className="pt-1">
            <Results cases={earlier} isEarlier {...results} />
          </RowDisclosure>
        </>
      ) : null}
    </div>
  );
}
