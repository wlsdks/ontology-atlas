import { useId } from 'react';
import { useTranslations } from 'use-intl';

import { OPENED_FROM_REVIEW, docsVaultAddress } from '@/entities/docs-vault';
import { AnswerField, answerSendKey, passageWords } from '@/features/question-answer';
import { useOpenFolderRoot } from '@/features/vault-ontology';
import { useWorkRunElapsed } from '@/features/work-run';
import { AGENTS_CHAT_ADDRESS, DESTINATION_ADDRESS } from '@/shared/config/destinations';
import type { CitedCode } from '@/shared/contract/document-recheck';
import { useCopyFeedback } from '@/shared/lib/clipboard/use-copy-feedback';
import { cn } from '@/shared/lib/cn';
import { DrawnCheck } from '@/shared/motion/status-glyphs/DrawnCheck';
import { WorkGlyph } from '@/shared/motion/status-glyphs/WorkGlyph';
import { Button, buttonVariants, KeyMark } from '@/shared/ui';
import { controlClass } from '@/shared/ui/control-class';
import { Link } from '@/shared/ui/routing/link';
import { LastStep, LeftCommands, useUndoStopWords, type AnswerTurn } from '@/widgets/agent-talk-panel';
import type { RecheckRow } from '../../model/recheck';
import { isStanding, useCorrection } from '../../model/use-corrections';

const LINE = 'text-label [overflow-wrap:anywhere] [word-break:keep-all]';
const QUIET = 'text-[color:var(--color-text-tertiary)]';
const LINK = controlClass({ shape: 'link', size: 'md', tone: 'secondary', hoverInk: 'strong' });
const FOOT = 'mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-2';

/** The cited places as the request names them, with where a file went. */
function useCitedPlaces(row: RecheckRow, code: CitedCode | null): string[] {
  const t = useTranslations('changeBriefing.review');
  const places = (code?.places ?? []).map(({ path, start, end, pathNow }) => `${path}:L${start}-L${end}${pathNow === null ? ` ${t('askGone')}` : pathNow === path ? '' : ` ${t('askMoved', { path: pathNow })}`}`);
  return places.length > 0 ? places : row.path ? [row.path] : [];
}

function useEditByHand(docSlug: string) {
  const t = useTranslations('changeBriefing.review');
  return <Link {...docsVaultAddress({ slug: docSlug, via: OPENED_FROM_REVIEW })} data-testid="review-edit" className={LINK}>{t('editMyself')}</Link>;
}

/** A description that no longer holds, put right where it is asked about: the person says what is right, the agent writes it. */
export function Correction({ row, docSlug, code, mustCommit, onLeave }: { row: RecheckRow; docSlug: string; code: CitedCode | null; /** Still right waits until the document is committed. */ mustCommit: boolean; /** Escape. */ onLeave: () => void }) {
  const t = useTranslations('changeBriefing.review');
  const byHand = useEditByHand(docSlug);
  return <div data-testid="review-fix">
    {row.isKept ? <><p className={cn(LINE, QUIET)}>{t('fix.kept')}</p><div className={FOOT}>{byHand}</div></> : <Asked key={docSlug} row={row} docSlug={docSlug} code={code} mustCommit={mustCommit} onLeave={onLeave} />}
  </div>;
}

function Asked({ row, docSlug, code, mustCommit, onLeave }: { onLeave: () => void; row: RecheckRow; docSlug: string; code: CitedCode | null; mustCommit: boolean }) {
  const t = useTranslations('changeBriefing.review.fix');
  const id = useId();
  const rootPath = useOpenFolderRoot();
  const fix = useCorrection({ rootPath, row, slug: docSlug, cited: useCitedPlaces(row, code) });
  const byHand = useEditByHand(docSlug);
  const { state: copied, copy } = useCopyFeedback();
  const { turn, draft, agent, folder, leftCommand } = fix;
  if (turn && isStanding(turn)) return <Sent turn={turn} folder={folder} fix={fix} byHand={byHand} mustCommit={mustCommit} />;

  const canSend = fix.isFolderShown && agent !== null && folder === 'free' && !leftCommand && draft.trim() !== '';
  const says = folder !== 'free' ? t(`blocked.${folder}`) : leftCommand ? t('blocked.command') : fix.refused === null ? (agent === null ? null : t('does', { agent }))
    : t(`blocked.${fix.refused === 'running' || fix.refused === 'perhaps' ? 'command' : fix.refused}`);
  const sendKey = answerSendKey();
  return <>
    {turn ? <Caption turn={turn} /> : null}
    <p aria-hidden className="mb-1.5 text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{t('label')}</p>
    <div className="flex max-w-190">
      <AnswerField value={draft} onChange={fix.onDraft} onLeave={onLeave} onSend={() => void fix.onSend()} canSend={canSend} label={t('label')} placeholder="" size="page" focusOnMount={turn === null && draft === ''} describedBy={`${id}-says`} />
    </div>
    <div className={FOOT}>
      {agent === null && !fix.checking ? <>
        <Link {...AGENTS_CHAT_ADDRESS} data-testid="review-connect" className={buttonVariants({ variant: 'primary', size: 'sm' })}>{t('connect')}</Link>
        <Button variant="outline" size="sm" data-testid="review-copy" disabled={draft.trim() === ''} onClick={() => void copy(draft)}><span role="status">{t(copied === 'copied' ? 'copied' : copied === 'failed' ? 'copyFailed' : 'copy')}</span></Button>
      </> : <Button variant="primary" size="sm" data-testid="review-correct" aria-keyshortcuts={sendKey.aria} aria-describedby={`${id}-says`} disabled={!canSend} onClick={() => void fix.onSend()}>{t('send')}<KeyMark>{sendKey.mark}</KeyMark></Button>}
      {leftCommand && folder === 'free' ? <Button variant="outline" size="sm" data-testid="review-stop-command" onClick={leftCommand.stop}>{t('stop')}</Button> : null}
      {turn ? <SeeConversation fix={fix} /> : null}
      {byHand}
      <div id={`${id}-says`} role="status" className={cn('min-w-0 flex-1 basis-80', LINE, QUIET)}>
        {agent === null && !fix.checking ? t('blocked.noAgent') : says}
        {leftCommand && folder === 'free' ? <LeftCommands commands={leftCommand.commands} className="mt-1" /> : null}
      </div>
    </div>
  </>;
}

/** Why a correction did not go or did not finish stands in its conversation alone. */
function SeeConversation({ fix }: { fix: ReturnType<typeof useCorrection> }) {
  const t = useTranslations('changeBriefing.review.fix');
  return fix.onSeeConversation && <Link {...DESTINATION_ADDRESS.unverified} data-testid="review-fix-conversation" className={LINK} onClick={fix.onSeeConversation}>{t('conversation')}</Link>;
}

/** One line a screen reader hears change: what the turn does now, or what the document says it came to. */
function Caption({ turn }: { turn: AnswerTurn }) {
  const t = useTranslations('changeBriefing.review.fix');
  const isRunning = turn.phase !== 'settled' && turn.phase !== 'undone';
  const elapsed = useWorkRunElapsed(isRunning ? { phase: 'running', startedAt: turn.startedAt, endedAt: turn.endedAt } : null);
  const stage = turn.phase === 'settled' ? turn.outcome === 'keptOpen' || turn.outcome === 'lost' ? 'partly' : turn.outcome === 'partly' && turn.passage ? 'cut' : turn.outcome ?? 'unread'
    : turn.phase === 'stopping' || turn.phase === 'reading' ? 'writing' : turn.phase;
  return <div className="mb-2.5 space-y-1.5">
    <p role="status" data-testid="review-fix-turn" data-fix-stage={stage} className="flex items-center gap-2 text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)] [word-break:keep-all]">
      {isRunning && stage !== 'asking' ? <WorkGlyph phase="running" inControl /> : stage === 'written' ? <span className="text-[color:var(--color-status-success)]"><DrawnCheck size={14} settle /></span> : null}
      {t(`turn.${stage}`, { agent: turn.agent })}
      {isRunning ? <span className={cn('font-normal tabular-nums', QUIET)}>{elapsed}</span> : null}
    </p>
    {!isRunning && turn.said && stage !== 'written' && stage !== 'undone' ? <blockquote data-testid="review-fix-said" className={cn(LINE, 'line-clamp-4 text-[color:var(--color-text-secondary)]')}>“{turn.said}”</blockquote> : null}
  </div>;
}

/** A correction on its way or in the document: what was typed, what the document now says, and one press back. */
function Sent({ turn, folder, fix, byHand, mustCommit }: { mustCommit: boolean; turn: AnswerTurn; folder: string; fix: ReturnType<typeof useCorrection>; byHand: React.ReactNode }) {
  const t = useTranslations('changeBriefing.review.fix');
  const undoStop = useUndoStopWords()(turn.undo);
  const isRunning = turn.phase !== 'settled';
  const written = turn.passage ? passageWords(turn.passage) : null;
  const isShort = written !== turn.typed.trim();
  return <>
    <Caption turn={turn} />
    {written !== null ? <p data-testid="review-fix-passage" className="max-w-[var(--measure-prose)] text-body-lg text-[color:var(--color-text-primary)] [overflow-wrap:anywhere] [word-break:keep-all]">{written}</p> : null}
    {isShort ? <p data-testid="review-fix-typed" className={cn('mt-1.5 whitespace-pre-wrap', LINE, QUIET)}><span className="mr-2 text-[color:var(--color-text-secondary)]">{t('yours')}</span>{turn.typed}</p> : null}
    {isRunning ? <LastStep steps={turn.steps} testId="review-fix-step" /> : null}
    <div className={FOOT}>
      {turn.phase === 'asking' ? <Link {...DESTINATION_ADDRESS.forYou} className={buttonVariants({ variant: 'primary', size: 'sm' })}>{t('seeRequest')}</Link> : null}
      {isRunning ? <Button variant="outline" size="sm" data-testid="review-fix-stop" disabled={turn.phase === 'stopping' || turn.phase === 'reading'} onClick={fix.onStop}>{t('stop')}</Button> : null}
      {!isRunning && turn.undo !== 'none' ? <Button variant="outline" size="sm" data-testid="review-fix-undo" disabled={turn.undo === 'running' || folder !== 'free'} onClick={fix.onUndo}>{t(turn.undo === 'running' ? 'undoing' : 'undo')}</Button> : null}
      {isRunning ? null : <Button variant="outline" size="sm" data-testid="review-fix-done" disabled={turn.undo === 'running'} onClick={fix.onDone}>{t('done')}</Button>}
      {isRunning ? null : <SeeConversation fix={fix} />}
      {isRunning ? null : byHand}
    </div>
    {undoStop ? <p role="alert" className={cn('mt-2 text-[color:var(--color-status-warning)]', LINE)}>{undoStop}</p>
      : !isRunning && (turn.outcome === 'written' || turn.passage !== null) ? <p data-testid="review-fix-then" className={cn('mt-2', LINE, QUIET)}>{t(mustCommit ? 'thenCommit' : 'thenYou')}</p> : null}
  </>;
}
