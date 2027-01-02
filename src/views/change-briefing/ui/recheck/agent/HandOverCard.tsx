import { useTranslations } from 'use-intl';

import { useUnseenFailure } from '@/features/agent-talk';
import { HANDOVER_BATCH, isAnswerOfAgent, type SchedulesRunnerValue } from '@/features/library-rounds';
import type { RoundPassEntry } from '@/entities/library-round';
import { AGENTS_CHAT_ADDRESS } from '@/shared/config/destinations';
import { cn } from '@/shared/lib/cn';
import type { GitHold } from '@/shared/lib/git/tauri-recheck';
import { useGitHoldSentence } from '@/shared/lib/git/use-git-hold-sentence';
import { WorkGlyph } from '@/shared/motion/status-glyphs/WorkGlyph';
import { Button, buttonVariants } from '@/shared/ui';
import { TextPress } from '@/shared/ui/controls/text-press';
import { Link } from '@/shared/ui/routing/link';
import { CardSlot } from './CardSlot';

/** Fewer than this a person answers sooner than an agent reads them. */
const WORTH_HANDING_OVER = 3;
const SMALL = 'text-label text-[color:var(--color-text-tertiary)] [word-break:keep-all]';

type CutShort = 'stopped' | 'no-agent' | 'hold' | 'unreadable' | 'not-saved' | 'uncommitted' | 'failed';

function whyCutShort({ note, outcome, recheck }: RoundPassEntry): CutShort {
  if (note === 'stopped' || note === 'no-agent') return note;
  if (recheck?.hold) return 'hold';
  if (outcome !== 'failed') return 'uncommitted';
  if (recheck?.error === 'reply-unreadable') return 'unreadable';
  return recheck?.error?.startsWith('commit') ? 'not-saved' : 'failed';
}

/** Above the questions: one press has the agent read the next few of them first, and another press the few after. */
export function HandOverCard({ runner, waiting, hold, cutShort, readSoFar }: {
  runner: SchedulesRunnerValue;
  /** How many questions an agent has not read. */
  waiting: number;
  hold: GitHold | null;
  /** The last run of the last handover, when it did not end whole or passed something over. */
  cutShort: RoundPassEntry | null;
  /** How many the last handover read, when it ended whole and left some waiting. */
  readSoFar: number | null;
}) {
  const t = useTranslations('changeBriefing.review.handover');
  const recheck = useTranslations('changeBriefing.recheck');
  const holdWords = useGitHoldSentence();
  const unseenFailure = useUnseenFailure();
  const { handover, agent, running } = runner;
  const agentName = runner.agentLabel ?? 'Claude Code';
  if (handover) return <CardSlot shows="reading"><div data-testid="review-handover" data-state="reading" className="flex min-h-10 items-center gap-2.5 px-3 text-body">
    <WorkGlyph phase="running" />
    <p role="status" className="min-w-0 flex-1 tabular-nums text-[color:var(--color-text-primary)] [word-break:keep-all]">
      {t(handover.isStopping ? 'stopping' : 'reading', { agent: agentName })}
    </p>
    <TextPress data-testid="review-handover-stop" disabled={handover.isStopping} onClick={runner.stopHandover}>{t('stop')}</TextPress>
  </div></CardSlot>;
  const goesOn = cutShort !== null || readSoFar !== null;
  if (waiting < (goesOn ? 1 : WORTH_HANDING_OVER)) return <CardSlot shows={null}>{null}</CardSlot>;
  const next = Math.min(waiting, HANDOVER_BATCH);
  const hasReadSome = readSoFar !== null || (cutShort?.recheck?.concepts.some(isAnswerOfAgent) ?? false);
  const why = cutShort ? whyCutShort(cutShort) : null;
  const passedOver = cutShort?.recheck?.skippedUncommitted ?? 0;
  const failure = cutShort && why === 'failed' ? unseenFailure(cutShort.summary) : null;
  const hasNoAgent = agent === 'none' || agent === 'unknown';
  const state = why ?? (readSoFar === null ? 'offered' : 'more');
  return <CardSlot shows={state}><div data-testid="review-handover" data-state={state} className="space-y-3 rounded-panel bg-[color:var(--color-raised)] p-4">
    <div className="space-y-1.5">
      <p className="text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)] [word-break:keep-all]">{why ? t(`cut.${why}`) : readSoFar === null ? t('title', { count: waiting }) : t('progress', { read: readSoFar, left: waiting })}</p>
      <p className="text-body text-[color:var(--color-text-secondary)] [word-break:keep-all]">{why ? t('left', { count: waiting }) : t(readSoFar === null ? 'body' : 'more', { count: HANDOVER_BATCH })}</p>
      {failure ? <p data-testid="review-handover-why" className="text-body text-[color:var(--color-text-secondary)] [word-break:keep-all]">{failure}</p> : null}
      {passedOver > 0 ? <p className="text-body text-[color:var(--color-text-secondary)] [word-break:keep-all]">{t('passedOver', { count: passedOver })}</p> : null}
    </div>
    {hold ? <p data-testid="review-handover-held" className={SMALL}>{recheck('holdGit', { reason: holdWords(hold) })}</p>
      : hasNoAgent ? <>
        <Link {...AGENTS_CHAT_ADDRESS} data-testid="review-handover-connect" className={cn(buttonVariants({ variant: 'primary', size: 'md' }), 'w-full')}>{t('connect')}</Link>
        <p className={SMALL}>{t('noAgent')}</p>
      </> : <>
        <Button variant="primary" size="md" data-testid="review-handover-start" className="w-full" waiting={agent === 'checking' || running !== null} onClick={runner.handOver}>{t(hasReadSome ? 'again' : 'press', { agent: agentName, count: next })}</Button>
        <p className={SMALL}>{running ? t('otherRuns', { name: running.roundName }) : t('sends', { count: next, agent: agentName })}</p>
      </>}
  </div></CardSlot>;
}
