import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { FileText } from 'lucide-react';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { AgentProposal, ProposalChange } from '@/features/vault-agent';
import { planProposalFiles, proposalLineDiff, summarizeChangeVolume } from '@/features/vault-agent';
import { Checkbox, controlClass } from '@/shared/ui';

/**
 * The proposal card: every path that will change, one ask, and cancelling changes 0 files. A
 * collapsed diff is not rubber-stamped: header totals, field-level row summaries, the first apply
 * of a session expanded, and a warning row for a file not read this turn (a partial defence
 * against instructions planted in vault prose).
 */

export interface AgentProposalLabels {
  title: (count: number) => string;
  volume: (args: { files: number; added: number; removed: number }) => string;
  apply: (count: number) => string;
  applying: string;
  cancel: string;
  copy: string;
  copied: string;
  copying: string;
  copyFailed: string;
  selectionConflict: (path: string) => string;
  snapshot: string;
  snapshotUnavailable: string;
  applied: (sha: string) => string;
  appliedNoSnapshot: string;
  appliedWithoutReview: string;
  undoNotReady: string;
  cancelled: string;
  conflict: string;
  failed: (message: string) => string;
  partialWrites: (paths: string) => string;
  refreshFailed: (message: string) => string;
  unreadWarning: string;
  showOnMap: string;
  expandHint: string;
  readOnlyTitle: string;
}

export function AgentProposalCard({
  proposal,
  labels,
  canWrite,
  vaultIsGit,
  expandedByDefault,
  undoNotReady,
  onApply,
  onCancel,
  onCopy,
  onToggleChange,
  onToggleSnapshot,
  onFocusNode,
}: {
  proposal: AgentProposal;
  labels: AgentProposalLabels;
  canWrite: boolean;
  vaultIsGit: boolean;
  expandedByDefault: boolean;
  /** It waits here only because this conversation's undo is not ready; the card says so in one line. */
  undoNotReady: boolean;
  onApply: () => void;
  onCancel: () => void;
  onCopy: () => Promise<boolean>;
  onToggleChange: (changeId: string, selected: boolean) => void;
  onToggleSnapshot: (requested: boolean) => void;
  onFocusNode: (slug: string) => void;
}) {
  const selected = proposal.changes.filter((change) => change.selected);
  const plan = useMemo(() => planProposalFiles(proposal.changes), [proposal.changes]);
  const volume = useMemo(() => summarizeChangeVolume(plan.conflict ? [] : proposal.changes), [plan.conflict, proposal.changes]);
  const selectedFiles = new Set(selected.flatMap(change => change.files.map(file => file.path))).size;
  const copyKey = useMemo(() => ({ id: proposal.id, status: proposal.status, canWrite, changes: proposal.changes }), [proposal.id, proposal.status, canWrite, proposal.changes]);
  const [copyFeedback, setCopyFeedback] = useState<{ key: typeof copyKey; status: 'copying' | 'copied' | 'failed' } | null>(null);
  const copyRequest = useRef<symbol | null>(null);
  useLayoutEffect(() => () => { copyRequest.current = null; }, []);
  const copyStatus = copyFeedback?.key === copyKey ? copyFeedback.status : 'idle';
  const copyPending = copyFeedback?.status === 'copying';

  async function copySelection() {
    if (copyRequest.current || plan.conflict || selected.length === 0 || proposal.status !== 'pending') return;
    const request = Symbol();
    copyRequest.current = request;
    setCopyFeedback({ key: copyKey, status: 'copying' });
    let copied = false;
    try { copied = await onCopy(); } catch { copied = false; }
    if (copyRequest.current !== request) return;
    copyRequest.current = null;
    setCopyFeedback({ key: copyKey, status: copied ? 'copied' : 'failed' });
  }

  const unread = proposal.changes.filter((change) =>
    change.files.some(
      (file) =>
        file.kind === 'modify' &&
        !proposal.readNodesThisTurn.some((slug) => file.path === `${slug}.md`),
    ),
  );

  /**
   * The write is in flight, not finished: both buttons lock and only the label changes, so a
   * mid-write state is never worded as cancelled.
   */
  const busy = proposal.status === 'applying';
  const settled = proposal.status !== 'pending' && !busy;

  return (
    <section
      data-testid="agent-proposal-card"
      data-proposal-status={proposal.status}
      className="mb-3 flex flex-col gap-2.5 rounded-card border border-[color:var(--color-border-strong)] bg-[color:var(--color-elevated)] p-3"
    >
      <header className="flex flex-col gap-1">
        <p className="text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)] [word-break:keep-all]">
          {canWrite ? labels.title(selectedFiles) : labels.readOnlyTitle}
        </p>
        <p
          data-testid="agent-proposal-volume"
          className="text-label tracking-label text-[color:var(--color-text-tertiary)]"
        >
          {plan.conflict ? labels.title(selectedFiles) : labels.volume(volume)}
        </p>
      </header>

      {plan.conflict || copyStatus === 'failed' ? (
        <p role="alert" className="rounded-chip border border-[color:var(--color-amber-signal-a60)] bg-[color:var(--color-amber-signal-a16)] px-2 py-1 text-label tracking-label text-[color:var(--color-text-secondary)]">
          {plan.conflict ? labels.selectionConflict(plan.conflict.path) : labels.copyFailed}
        </p>
      ) : null}

      {undoNotReady && !settled ? (
        <p
          data-testid="agent-proposal-undo-not-ready"
          className="text-label tracking-label text-[color:var(--color-text-secondary)] [word-break:keep-all]"
        >
          {labels.undoNotReady}
        </p>
      ) : null}

      {unread.length > 0 ? (
        <p
          data-testid="agent-proposal-unread-warning"
          className="rounded-chip border border-[color:var(--color-amber-signal-a60)] bg-[color:var(--color-amber-signal-a16)] px-2 py-1 text-label tracking-label text-[color:var(--color-text-secondary)] [word-break:keep-all]"
        >
          {labels.unreadWarning}
        </p>
      ) : null}

      <ul className="flex list-none flex-col gap-1">
        {proposal.changes.map((change) => (
          <ChangeRow
            key={change.id}
            change={change}
            disabled={settled || busy}
            expandedByDefault={expandedByDefault}
            expandHint={labels.expandHint}
            onToggle={(next) => onToggleChange(change.id, next)}
          />
        ))}
      </ul>

      {canWrite && !settled ? (
        <Checkbox
          className="tracking-label"
          data-testid="agent-proposal-snapshot"
          checked={proposal.snapshotRequested}
          disabled={!vaultIsGit}
          onChange={(event) => onToggleSnapshot(event.target.checked)}
          label={<span>{vaultIsGit ? labels.snapshot : labels.snapshotUnavailable}</span>}
        />
      ) : null}

      {settled ? (
        <p
          data-testid="agent-proposal-outcome"
          className="text-label tracking-label text-[color:var(--color-text-tertiary)]"
        >
          {proposal.status === 'applied'
            ? proposal.appliedSnapshotSha
              ? labels.applied(proposal.appliedSnapshotSha)
              : proposal.appliedWithoutReview
                ? labels.appliedWithoutReview
                : labels.appliedNoSnapshot
            : proposal.status === 'conflict'
              ? labels.conflict
              : proposal.status === 'failed'
                ? labels.failed(proposal.applyErrorMessage ?? '')
                : labels.cancelled}
          {proposal.status === 'failed' && proposal.writtenPaths?.length ? (
            <> {' '}{labels.partialWrites(proposal.writtenPaths.join(', '))}</>
          ) : null}
          {proposal.status === 'failed' && proposal.refreshErrorMessage ? (
            <> {' '}{labels.refreshFailed(proposal.refreshErrorMessage)}</>
          ) : null}
          {proposal.status === 'applied' ? (
            <>
              {' '}
              <button
                type="button"
                data-testid="agent-proposal-show-on-map"
                onClick={() =>
                  onFocusNode(proposal.changes[0]?.files[0]?.path.replace(/\.md$/, '') ?? '')
                }
                className={controlClass({ hoverInk: 'strong', shape: "link", className: "underline decoration-dotted underline-offset-2" })}
              >
                {labels.showOnMap}
              </button>
            </>
          ) : null}
        </p>
      ) : (
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            data-testid="agent-proposal-cancel"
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
          {canWrite ? (
            <button
              type="button"
              data-testid="agent-proposal-apply"
              disabled={busy || !!plan.conflict || selected.length === 0}
              onClick={onApply}
              className={controlClass({
                tone: 'onAccent',
                className:
                  'tracking-label',
              })}
            >
              {proposal.status === 'applying' ? labels.applying : labels.apply(selected.length)}
            </button>
          ) : (
            <button
              type="button"
              data-testid="agent-proposal-copy"
              disabled={copyPending || !!plan.conflict || selected.length === 0}
              onClick={() => void copySelection()}
              className={controlClass({
                shape: 'chip',
                size: 'md',
                tone: 'strong',
                className:
                  'font-[var(--font-weight-emphasis)] tracking-label border-[color:var(--color-indigo-accent)] hover:bg-[color:var(--color-indigo-a16)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-accent)]',
              })}
            >
              {copyPending ? labels.copying : copyStatus === 'copied' ? labels.copied : labels.copy}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

function ChangeRow({
  change,
  disabled,
  expandedByDefault,
  expandHint,
  onToggle,
}: {
  change: ProposalChange;
  disabled: boolean;
  expandedByDefault: boolean;
  expandHint: string;
  onToggle: (selected: boolean) => void;
}) {
  const [open, setOpen] = useState(expandedByDefault);
  const diffs = useMemo(() => open ? change.files.map(file => ({ file, rows: renderDiff(file.before, file.after) })) : [], [open, change.files]);
  return (
    <li className="rounded-chip border border-[color:var(--color-divider)] bg-[color:var(--color-panel)]">
      <div className="flex items-center gap-2 px-2 py-1.5">
        {/* The file name is the label: it is the checkbox's accessible name and makes the whole row one
            24px target (WCAG 2.5.8). The expand button stays outside it, or "Details" would flip the selection. */}
        <Checkbox
          className="min-w-0 flex-1"
          data-testid={`agent-proposal-change-${change.id}`}
          checked={change.selected}
          disabled={disabled}
          onChange={(event) => onToggle(event.target.checked)}
          label={
            <>
              <FileText
                aria-hidden="true"
                size={ICON_SIZE.sm}
                className="shrink-0 text-[color:var(--color-text-quaternary)]"
              />
              <span
                className="min-w-0 flex-1 truncate text-label tracking-label text-[color:var(--color-text-secondary)]"
                title={change.summary}
              >
                {change.summary}
              </span>
            </>
          }
        />
        <button
          type="button"
          data-testid="agent-proposal-change-toggle"
          aria-expanded={open}
          onClick={() => setOpen((current) => !current)}
          className={controlClass({ hoverInk: 'strong', shape: "link", tone: "muted", className: "shrink-0 tracking-label" })}
        >
          {expandHint}
        </button>
      </div>
      {open ? (
        <div className="border-t border-[color:var(--color-divider)] px-2 py-1.5">
          {diffs.map(({ file, rows }) => (
            <div key={file.path} className="mb-1 last:mb-0">
              <p
                data-testid="agent-proposal-path"
                title={file.path}
                className="truncate text-caption text-[color:var(--color-text-quaternary)]"
              >
                {file.path}
              </p>
              <pre
                data-testid="agent-proposal-diff"
                className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-words text-caption leading-caption"
              >
                {rows}
              </pre>
            </div>
          ))}
        </div>
      ) : null}
    </li>
  );
}

/** Line-level diff. +/- is data, not a signal tone: told apart by the text hierarchy alone. */
function renderDiff(before: string | null, after: string) {
  const rows: React.ReactNode[] = [];
  let key = 0;
  for (const line of proposalLineDiff(before, after)) {
    if (line.kind === 'unchanged') continue;
    rows.push(
      <span key={key++} className={line.kind === 'removed' ? 'block text-[color:var(--color-text-quaternary)]' : 'block text-[color:var(--color-text-primary)]'}>
        {line.kind === 'removed' ? '−' : '+'} {line.text}
      </span>,
    );
  }
  return rows;
}
