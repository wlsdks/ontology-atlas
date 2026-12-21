import type { AgentToolApproval } from '@/features/vault-agent';
import { cn } from '@/shared/lib/cn';
import { controlClass } from '@/shared/ui';

import type { ApprovalOutcome } from '../model/approval-outcome';

/**
 * The writes of a turn that wait for the person. Each row shows the exact text the decision is
 * about: the server's own preview for a tool that has one, else the arguments exactly as they will
 * be sent. Apply sends those calls and nothing else; Cancel sends none.
 */

export interface AgentToolApprovalLabels {
  title: (count: number) => string;
  reason: Record<AgentToolApproval['reason'], string>;
  shownPreview: string;
  shownArguments: string;
  apply: (count: number) => string;
  applying: string;
  cancel: string;
  applied: string;
  cancelled: string;
  failed: (count: number) => string;
  unconfirmed: (count: number) => string;
}

export function AgentToolApprovalCard({
  approval,
  outcome,
  labels,
  onApply,
  onCancel,
}: {
  approval: AgentToolApproval;
  /** What Apply left, read from `approval.failures` (`approvalOutcome`). */
  outcome: ApprovalOutcome;
  labels: AgentToolApprovalLabels;
  onApply: () => void;
  onCancel: () => void;
}) {
  const busy = approval.status === 'applying';
  const settled = approval.status !== 'pending' && !busy;
  return (
    <section
      data-testid="agent-tool-approval"
      data-approval-status={approval.status}
      className="mb-3 flex flex-col gap-2.5 rounded-card border border-[color:var(--color-border-strong)] bg-[color:var(--color-elevated)] p-3"
    >
      {/* Both lines say the writes still wait, which is false once the card is settled. */}
      {settled ? null : (
        <header className="flex flex-col gap-1">
          <p className="text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)] [word-break:keep-all]">
            {labels.title(approval.calls.length)}
          </p>
          <p
            data-testid="agent-tool-approval-reason"
            className="text-label tracking-label text-[color:var(--color-text-secondary)] [word-break:keep-all]"
          >
            {labels.reason[approval.reason]}
          </p>
        </header>
      )}

      <ul className="flex list-none flex-col gap-1">
        {approval.calls.map((call) => {
          const failure = outcome.rows.get(call.id);
          return (
            <li
              key={call.id}
              data-testid="agent-tool-approval-call"
              data-call-failed={(failure && !failure.unconfirmed) || undefined}
              data-call-unconfirmed={failure?.unconfirmed || undefined}
              data-error-code={failure?.code ?? undefined}
              className={cn(
                'rounded-chip border bg-[color:var(--color-panel)] px-2 py-1.5',
                !failure
                  ? 'border-[color:var(--color-divider)]'
                  : failure.unconfirmed
                    ? 'border-[color:var(--color-amber-source-a35)]'
                    : 'border-[color:var(--color-danger-a32)]',
              )}
            >
              <p className="flex items-baseline justify-between gap-2 text-label tracking-label">
                <code className="text-[color:var(--color-text-primary)]">{call.name}</code>
                <span className="text-[color:var(--color-text-quaternary)]">
                  {call.shownKind === 'preview' ? labels.shownPreview : labels.shownArguments}
                </span>
              </p>
              <pre
                data-testid="agent-tool-approval-shown"
                className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-words text-caption leading-caption text-[color:var(--color-text-secondary)]"
              >
                {call.shown}
              </pre>
              {failure?.reason ? (
                <p role="alert" className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-words text-caption text-[color:var(--color-text-secondary)]">
                  {failure.reason}
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>

      {settled ? (
        <div className="flex flex-col gap-1">
          <p
            data-testid="agent-tool-approval-outcome"
            className={cn(
              'flex flex-wrap gap-x-1.5 text-label tracking-label [word-break:keep-all]',
              // What Apply left undone is the card's answer; a quiet line suits only a clean end.
              approval.status === 'failed' ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-tertiary)]',
            )}
          >
            {approval.status === 'applied' ? (
              labels.applied
            ) : approval.status === 'failed' ? (
              <>
                {outcome.notWritten > 0 ? <span>{labels.failed(outcome.notWritten)}</span> : null}
                {outcome.unconfirmed > 0 ? <span>{labels.unconfirmed(outcome.unconfirmed)}</span> : null}
              </>
            ) : (
              labels.cancelled
            )}
          </p>
          {approval.status === 'failed'
            ? outcome.shared.map((reason) => (
                <p key={reason} role="alert" data-testid="agent-tool-approval-shared-reason" className="text-label tracking-label text-[color:var(--color-text-secondary)] [word-break:keep-all]">
                  {reason}
                </p>
              ))
            : null}
        </div>
      ) : (
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            data-testid="agent-tool-approval-cancel"
            disabled={busy}
            onClick={onCancel}
            className={controlClass({ hoverInk: 'strong', hoverBorder: 'strong',
              shape: 'chip',
              size: 'md',
              tone: 'secondary',
              className: 'tracking-label border-[color:var(--color-border-soft)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-accent)]',
            })}
          >
            {labels.cancel}
          </button>
          <button
            type="button"
            data-testid="agent-tool-approval-apply"
            disabled={busy}
            onClick={onApply}
            className={controlClass({ tone: 'onAccent', className: 'tracking-label' })}
          >
            {busy ? labels.applying : labels.apply(approval.calls.length)}
          </button>
        </div>
      )}
    </section>
  );
}
