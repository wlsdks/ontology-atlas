import { useId } from 'react';
import { useTranslations } from 'use-intl';

import { displayFolderPath } from '@/shared/lib/vault-folder/display-folder-path';
import { cn } from '@/shared/lib/cn';
import { firstPress } from '@/shared/lib/first-press';
import { Button, KeyMark } from '@/shared/ui';

import type { ForYouAskRow, ForYouRow, RequestChoice } from '../model/for-you-row';
import { FactRows, KEYED, PRIMARY, QUIET_BUTTON, StageAct, StageCard, StageHead, STAGE_LINK, StageInset, StopClock, TERTIARY, type Fact } from './stage-parts';

/** The answers a request takes on this page. */
export interface RequestAnswers {
  onAnswer: (row: ForYouAskRow, choice: RequestChoice) => void;
  /** The requests whose last answer did not go, by their key; both buttons stay. */
  failed: ReadonlySet<string>;
}

/** Marks Allow and Deny, whose keys the page reads: a held Enter presses neither and Esc leaves them. */
export const REQUEST_ANSWER = '[data-request-answer]';
/** What Enter on the row focuses. */
export const DENY = '[data-request-answer="reject_once"]';

/** What an answer does, in a command's own words: one that ran cannot be undone. */
const consequenceKeyOf = (row: ForYouAskRow) => (row.command === null ? 'then' : 'command');

/**
 * An Atlas agent stopped on a permission request: the whole command and where it runs, or the path
 * it asks for. One it can show whole is answered here; any other is answered in its conversation.
 */
export function AskStage({ row, onOpen, requests }: { row: ForYouAskRow; onOpen: (row: ForYouRow) => void; requests: RequestAnswers }) {
  const t = useTranslations('forYou');
  const { card } = row;
  const subject = row.command ?? row.path ?? (card?.files.join('\n') || row.target);
  const decide = row.isInTerminal ? t('decide.terminal') : card && !card.isWhole ? t('decide.changes', { count: card.changes }) : card && card.files.length > 1 ? t('decide.files', { count: card.files.length }) : t(`decide.${row.action}`);
  const there = row.answer === 'there';
  const does = consequenceKeyOf(row);
  const folder = row.cwd ? <span title={row.cwd} className="font-mono">{displayFolderPath(row.cwd, row.root ?? null)}</span> : t('ask.folderUnsaid');
  const runsIn = row.action === 'execute' ? folder : undefined;
  const facts: Fact[] = [
    ...(runsIn && !subject ? [{ id: 'folder', label: t('fact.folder'), value: runsIn }] : []),
    ...(card && !card.isWhole ? [{ id: 'files', label: t('fact.files'), value: t('ask.filesUnsaid') }] : []),
    ...(row.request ? [{ id: 'task', label: t('fact.task'), value: row.request }] : []),
    ...(there && !row.isInTerminal
      ? [
          { id: 'allow', label: t(card ? 'consequence.apply.when' : 'consequence.allow.when'), value: t(card ? 'consequence.apply.then' : `consequence.allow.${does}`, { agent: row.agent }) },
          { id: 'reject', label: t(card ? 'consequence.cancel.when' : 'consequence.reject.when'), value: t(card ? 'consequence.cancel.then' : `consequence.reject.${does}`, { agent: row.agent }) },
        ]
      : []),
  ];
  return (
    <StageCard
      head={
        <StageHead kind="ask" name={row.agent} detail={t('ask.where')}>
          {there ? null : (
            <button
              type="button"
              data-testid="for-you-conversation"
              onClick={() => onOpen(row)}
              className={STAGE_LINK}
            >
              {t('action.conversation')}
            </button>
          )}
          <StopClock since={row.since} />
        </StageHead>
      }
      ask={decide}
      about={subject ? (
        <StageInset label={runsIn}>
          <p className={cn('flex font-mono text-title leading-title', PRIMARY)}>
            {row.action === 'execute' ? <span aria-hidden className="mr-3 flex-none text-[color:var(--color-text-quaternary)]">$</span> : null}
            <span className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{subject}</span>
          </p>
        </StageInset>
      ) : undefined}
      foot={
        there ? (
          <StageAct
            action={
              <Button variant="primary" size="sm" className={KEYED} data-testid="for-you-action" onClick={() => onOpen(row)}>
                {t('action.conversation')}
                <KeyMark>↵</KeyMark>
              </Button>
            }
          >
            {t(row.isInTerminal ? 'askInTerminal' : card ? 'applyInCard' : row.command === null ? 'askInCard' : 'askNotWhole')}
          </StageAct>
        ) : (
          <Answers row={row} requests={requests} />
        )
      }
    >
      {facts.length ? <FactRows facts={facts} wide /> : null}
    </StageCard>
  );
}

/**
 * Allow once and Deny, each beside what it does. While Rust still reads the command the two hold
 * their room unseen, so nothing there moves when they appear.
 */
function Answers({ row, requests }: { row: ForYouAskRow; requests: RequestAnswers }) {
  const t = useTranslations('forYou');
  const card = useTranslations('agentTalk.permission');
  const id = useId();
  const does = consequenceKeyOf(row);
  const answers = [
    { choice: 'allow_once', testId: 'for-you-allow', variant: 'primary', label: card('allowOnce'), says: t(`consequence.allow.${does}`, { agent: row.agent }) },
    { choice: 'reject_once', testId: 'for-you-deny', variant: 'outline', label: card('reject'), says: t(`consequence.reject.${does}`, { agent: row.agent }) },
  ] as const;
  return (
    <div inert={row.answer !== 'here' || undefined} className={cn('grid grid-cols-[minmax(6rem,max-content)_minmax(0,1fr)] items-center gap-x-4 gap-y-3', row.answer !== 'here' && 'invisible')}>
      {answers.map(({ choice, testId, variant, label, says }) => (
        <div key={choice} className="contents">
          <Button
            variant={variant}
            size="sm"
            data-testid={testId}
            data-request-answer={choice}
            aria-describedby={`${id}-${choice}`}
            className={cn('justify-self-start', variant === 'outline' && QUIET_BUTTON)}
            // The press answers the request this button was drawn for; a double click's second press answers nothing.
            onClick={firstPress(() => requests.onAnswer(row, choice))}
          >
            {label}
          </Button>
          <p id={`${id}-${choice}`} className={cn('min-w-0 break-keep text-body leading-body', TERTIARY)}>{says}</p>
        </div>
      ))}
      {requests.failed.has(row.key) ? (
        <p role="alert" data-testid="for-you-refused" className="col-span-2 break-keep text-body leading-body text-[color:var(--color-status-warning)]">
          {card('answered.failed')}
        </p>
      ) : null}
    </div>
  );
}
