import { useTranslations } from 'use-intl';

import { describeWikiProblem } from '@/features/library';

import type { WriteCheck } from '../chat-panel-props';

const VERDICT_ROWS = 4;

/**
 * Whether the page the agent wants to write keeps its template: a short line, or the first problems.
 * One line holds the place while the check runs; the answers stand below the card's scroll, so what
 * takes its place grows upwards and moves neither of them.
 */
export function PermissionWriteVerdict({ check }: { check: WriteCheck }) {
  const t = useTranslations('acpChat.permission');
  const libraryT = useTranslations('library');
  return (
    <div
      role="status"
      data-testid="acp-permission-page-verdict"
      data-check={check.state}
      data-ok={check.state === 'checked' ? String(check.ok) : undefined}
      className={
        check.state !== 'checked' || check.ok
          ? 'px-1 text-label leading-label text-[color:var(--color-text-tertiary)]'
          : 'rounded-chip border border-[color:var(--color-border-strong)] px-2.5 py-1.5 text-label leading-label text-[color:var(--color-text-secondary)]'
      }
    >
      {check.state === 'checking' ? (
        t('pageChecking')
      ) : check.state === 'unchecked' ? (
        t('pageUnchecked')
      ) : check.ok ? (
        t('pageFits')
      ) : (
        <>
          <p>{t('pageFails', { count: check.problems.length })}</p>
          <ul className="mt-1 flex flex-col gap-1">
            {check.problems.slice(0, VERDICT_ROWS).map((problem, index) => (
              <li key={`${problem.code}-${problem.line ?? index}`} className="flex min-w-0 flex-col">
                <span className="min-w-0 text-[color:var(--color-text-primary)]">
                  {describeWikiProblem(problem, libraryT).sentence}
                </span>
                <code className="min-w-0 break-all font-mono text-[color:var(--color-text-tertiary)]">
                  {problem.code}
                  {problem.line ? `:${problem.line}` : ''}
                </code>
              </li>
            ))}
          </ul>
          {check.problems.length > VERDICT_ROWS ? (
            <p className="mt-1 text-[color:var(--color-text-tertiary)]">
              {t('pageFailsRest', { count: check.problems.length - VERDICT_ROWS })}
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}
