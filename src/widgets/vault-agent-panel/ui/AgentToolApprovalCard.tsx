import { useId } from 'react';

import type { AgentToolApproval, WaitingToolCall } from '@/features/vault-agent';
import { cn } from '@/shared/lib/cn';
import { firstPress } from '@/shared/lib/first-press';
import { Button, controlClass } from '@/shared/ui';

import type { ApprovalOutcome, ApprovalRowOutcome } from '../model/approval-outcome';

/**
 * The writes of a turn that wait for the person. Each row shows the exact text the decision is
 * about: the server's own preview for a tool that has one, else the arguments exactly as they will
 * be sent. Apply sends those calls and nothing else; Cancel sends none. Once settled, the answer
 * takes the header's place and each row says what became of it instead of what will be sent.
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
  cancelled: Record<NonNullable<AgentToolApproval['wentBecause']> | 'person', string>;
  failed: (count: number) => string;
  unconfirmed: (count: number) => string;
  rowNotWritten: string;
  rowUnconfirmed: string;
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
  const failed = approval.status === 'failed';
  return (
    <section
      data-testid="agent-tool-approval"
      data-approval-status={approval.status}
      className="mb-3 flex flex-col gap-2.5 rounded-card border border-[color:var(--color-border-strong)] bg-[color:var(--color-elevated)] p-3"
    >
      {settled ? (
        // The answer comes first; the header's "waits" and "nothing is written yet" are false now.
        <div data-testid="agent-tool-approval-settled" role={failed ? 'alert' : undefined} className="flex flex-col gap-1">
          <p
            data-testid="agent-tool-approval-outcome"
            className={
              failed
                ? 'flex flex-wrap gap-x-1.5 text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)] [word-break:keep-all]'
                : 'text-label tracking-label text-[color:var(--color-text-tertiary)] [word-break:keep-all]'
            }
          >
            {failed ? (
              <>
                {outcome.notWritten > 0 ? <span>{labels.failed(outcome.notWritten)}</span> : null}
                {outcome.unconfirmed > 0 ? <span>{labels.unconfirmed(outcome.unconfirmed)}</span> : null}
              </>
            ) : approval.status === 'applied' ? (
              labels.applied
            ) : (
              labels.cancelled[approval.wentBecause ?? 'person']
            )}
          </p>
          {failed
            ? outcome.shared.map((reason) => (
                <p key={reason} data-testid="agent-tool-approval-shared-reason" className="text-label tracking-label text-[color:var(--color-text-secondary)] [word-break:keep-all]">
                  {reason}
                </p>
              ))
            : null}
        </div>
      ) : (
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
        {approval.calls.map((call) => (
          <ApprovalRow key={call.id} call={call} failure={outcome.rows.get(call.id)} settled={settled} labels={labels} />
        ))}
      </ul>

      {settled ? null : (
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            data-testid="agent-tool-approval-cancel"
            disabled={busy}
            onClick={firstPress(onCancel)}
            className={controlClass({ hoverInk: 'strong', hoverBorder: 'strong',
              shape: 'chip',
              size: 'md',
              tone: 'secondary',
              className: 'tracking-label border-[color:var(--color-border-soft)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-accent)]',
            })}
          >
            {labels.cancel}
          </button>
          <Button size="sm" data-testid="agent-tool-approval-apply" busy={busy} busyLabel={labels.applying} onClick={firstPress(onApply)}>
            {labels.apply(approval.calls.length)}
          </Button>
        </div>
      )}
    </section>
  );
}

/** One write: before the decision what will be sent, after it what became of it. */
function ApprovalRow({
  call,
  failure,
  settled,
  labels,
}: {
  call: WaitingToolCall;
  failure: ApprovalRowOutcome | undefined;
  settled: boolean;
  labels: AgentToolApprovalLabels;
}) {
  const reasonId = useId();
  return (
    <li
      data-testid="agent-tool-approval-call"
      data-call-failed={(failure && !failure.unconfirmed) || undefined}
      data-call-unconfirmed={failure?.unconfirmed || undefined}
      data-error-code={failure?.code ?? undefined}
      aria-describedby={failure?.reason ? reasonId : undefined}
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
        {!settled ? (
          <span className="text-[color:var(--color-text-quaternary)]">
            {call.shownKind === 'preview' ? labels.shownPreview : labels.shownArguments}
          </span>
        ) : failure ? (
          <span
            data-testid="agent-tool-approval-row-state"
            className={cn('shrink-0', failure.unconfirmed ? 'text-[color:var(--color-amber-source-text-a85)]' : 'text-[color:var(--color-danger-text)]')}
          >
            {failure.unconfirmed ? labels.rowUnconfirmed : labels.rowNotWritten}
          </span>
        ) : null}
      </p>
      <pre
        data-testid="agent-tool-approval-shown"
        className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-words text-caption leading-caption text-[color:var(--color-text-secondary)]"
      >
        {call.shown}
      </pre>
      {failure?.reason ? (
        <p
          id={reasonId}
          data-testid="agent-tool-approval-row-reason"
          className="mt-1.5 border-t border-[color:var(--color-divider)] pt-1.5 text-label tracking-label text-[color:var(--color-text-primary)] [word-break:keep-all]"
        >
          {failure.reason}
        </p>
      ) : null}
    </li>
  );
}
