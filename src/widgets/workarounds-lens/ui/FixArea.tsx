import { Fragment, type ReactNode } from 'react';
import { useFormatter, useTranslations } from 'use-intl';

import type { FixDeletion, FixDeletionsShown } from '@/features/workarounds-fix';
import type { FixWorktreeLoss } from '@/shared/contract/workarounds';
import { nativeErrorMessage, parseNativeError } from '@/shared/lib/desktop-shell/native-error';
import { useFailureLookup } from '@/shared/lib/failures/use-failure-sentence';
import type { TurnWait } from '@/shared/lib/git/repository/turn-wait';
import { isSettingsRefusal } from '@/shared/lib/git/settings-refusal';
import type { FixRecord, FixVerdict, PlaceId, WorkaroundFinding, WorkaroundPlace, WorkaroundShape } from '@/shared/lib/workarounds';
import { Button, controlClass } from '@/shared/ui';

import { type FixRunView, type FixState, verdictOf } from '../model/lens-model';

export interface FixAreaActions {
  onFix: (placeId: PlaceId, shape: WorkaroundShape) => void;
  /** The change of Atlas a pressed fix waits for before its worktree is made. */
  fixWaitsFor: TurnWait['behind'] | null;
  onSendBack: (fixId: string, sentence: string) => void;
  /** What the deletion of each fix came to, by its id. */
  deletions: FixDeletionsShown;
  /** Asks before the fix's worktree and branch are deleted. */
  onAskToDelete: (fixId: string) => void;
  /** The question's yes, and its no. */
  onDelete: (fixId: string) => void;
  onKeep: (fixId: string) => void;
  /** Stops a running fix: a run without it would have no exit. */
  onStop: (fixId: string) => void;
  onSetUpAgent?: () => void;
  onOpenAgents?: () => void;
  onSeeChange?: (fixId: string) => void;
  onCheckAgain?: (fixId: string) => void;
  /** Opens the dock on the fix's conversation, while it runs and after. */
  onShowFix?: (fixId: string) => void;
}

/** The ready agent's display name and the provider what it reads goes to. */
export type LensAgent = { name: string; provider: string } | null;

/** A shape row of a place: what a fix takes on and the branch it starts on. */
type FixTarget = WorkaroundPlace['shapes'][number];

/**
 * Below a place, or right under its header once a fix exists: the press that hands its most copied
 * shape to an agent, then the run and the result Atlas judged. Nothing here calls the app; every
 * press goes to the lens's owner.
 */
export function FixArea({
  placeId,
  target,
  state,
  agentReady,
  agent,
  actions,
}: {
  placeId: PlaceId;
  /** The place's most copied shape, which a fix takes on, with the branch Rust names for it. */
  target: FixTarget | null;
  state: FixState;
  agentReady: boolean;
  agent: LensAgent;
  actions: FixAreaActions;
}) {
  const t = useTranslations('topology.workarounds');
  const shapeLabel = useShapeLabel();
  const press = <FixPress placeId={placeId} target={target} agentReady={agentReady} agent={agent} actions={actions} />;

  if (state.kind === 'none') return press;

  const fix = state.fix;
  const fixId = state.kind === 'run' ? state.run.branch : state.fix.fixId;
  const branch = state.kind === 'run' ? state.run.branch : state.fix.branch;
  const worktree = fix?.worktree ?? '';
  const deletion = actions.deletions[fixId];
  const seeChange = actions.onSeeChange ? (
    <button type="button" className={actionClass(false)} onClick={() => actions.onSeeChange?.(fixId)}>
      {t('result.seeChange')}
    </button>
  ) : null;

  const openConversation = actions.onShowFix && state.kind === 'run' && state.run.hasConversation ? (
    <button type="button" data-testid="workarounds-open-conversation" className={actionClass(false)} onClick={() => actions.onShowFix?.(fixId)}>
      {t('openConversation')}
    </button>
  ) : null;

  const hasFailedToStart = state.kind === 'run' && state.run.phase === 'startFailed';
  if (deletion?.step === 'deleting' && !hasFailedToStart) {
    return (
      <Block testId="workarounds-fix-deleting">
        <Line>{t('result.deleting')}</Line>
      </Block>
    );
  }

  if (state.kind === 'run') {
    const { run } = state;
    const ofTheRun = (
      <Actions>
        {actions.onShowFix ? (
          <button type="button" className={actionClass(false)} onClick={() => actions.onShowFix?.(fixId)}>
            {t('showRunningFix')}
          </button>
        ) : null}
        <button type="button" className={actionClass(false)} onClick={() => actions.onStop(fixId)}>
          {t('run.stop')}
        </button>
      </Actions>
    );
    if (run.phase === 'working') {
      return (
        <Block testId="workarounds-run-working">
          <Line live>{t('run.working', { agent: run.agent, shape: shapeLabel(run.shape), branch: run.branch, minutes: run.minutes })}</Line>
          <Quiet>{t('run.meanwhile')}</Quiet>
          {ofTheRun}
        </Block>
      );
    }
    if (run.phase === 'checking') {
      return (
        <Block testId="workarounds-run-checking">
          <Line live>{t('run.checking', { check: run.check ?? '' })}</Line>
          <LeftOut paths={run.leftOut} />
          {ofTheRun}
        </Block>
      );
    }
    if (run.phase === 'stopped') {
      return (
        <Block testId="workarounds-run-stopped">
          <Line>{t('result.stopped', { branch: run.branch })}</Line>
          <Actions>
            {openConversation}
            {seeChange}
            <Delete fixId={fixId} branch={branch} label={t('result.discard')} actions={actions} />
          </Actions>
        </Block>
      );
    }
    if (run.phase === 'startFailed') {
      return (
        <StartFailed run={run} deletion={deletion} actions={actions}>
          {agentReady && target ? (
            <button type="button" className={actionClass(true)} onClick={() => actions.onFix(placeId, target.shape)}>
              {t('fix')}
            </button>
          ) : null}
        </StartFailed>
      );
    }
  }

  if (fix?.state === 'merged') return <Merged fix={fix} actions={actions} />;
  const verdict = verdictOf(state);
  if (fix?.state === 'worktreeGone' || verdict?.kind === 'worktreeGone') {
    return (
      <Block testId="workarounds-result-worktree-gone">
        <Line>
          {deletion?.step === 'branchKept' ? (
            t('result.branchKept', { branch })
          ) : (
            <WithPath text={t('result.worktreeGone', { path: worktree, branch })} path={worktree} shown={folderName(worktree)} />
          )}
        </Line>
        <Actions>
          <Delete fixId={fixId} branch={branch} label={t('result.deleteRest')} actions={actions} />
        </Actions>
        {press}
      </Block>
    );
  }

  if (fix?.state === 'startStopped') {
    return (
      <Block testId="workarounds-start-stopped">
        <Line>{t('result.startStopped', { branch })}</Line>
        <Actions>
          <Delete fixId={fixId} branch={branch} label={t('result.deleteRest')} actions={actions} />
        </Actions>
        {press}
      </Block>
    );
  }

  if (!verdict) {
    return (
      <Block testId="workarounds-fix-already-running">
        <Line>{t('fixAlreadyRunning')}</Line>
      </Block>
    );
  }
  const agentName = state.kind === 'run' ? state.run.agent : (agent?.name ?? null);
  return (
    <>
      <Verdict verdict={verdict} fixId={fixId} branch={branch} agentName={agentName} seeChange={seeChange} openConversation={openConversation} actions={actions} />
      {state.kind === 'run' && state.run.isTaskLost ? (
        <Block testId="workarounds-task-lost">
          <Line live>{t('result.taskLost', { agent: state.run.agent })}</Line>
        </Block>
      ) : null}
      {state.kind === 'run' ? <LeftOut paths={state.run.leftOut} /> : null}
    </>
  );
}

/** The settings paths the fix's commit left out, named once in a plain line. */
function LeftOut({ paths }: { paths: readonly string[] | undefined }) {
  const t = useTranslations('topology.workarounds');
  if (!paths?.length) return null;
  return (
    <Block testId="workarounds-left-out">
      <Line>{t('leftOut', { paths: paths.join(', ') })}</Line>
    </Block>
  );
}

/** The press, with what it does and what leaves the computer; without an agent, how to get one. */
function FixPress({
  placeId,
  target,
  agentReady,
  agent,
  actions,
}: {
  placeId: PlaceId;
  target: FixTarget | null;
  agentReady: boolean;
  agent: LensAgent;
  actions: FixAreaActions;
}) {
  const t = useTranslations('topology.workarounds');
  const git = useTranslations('atlasGit');
  if (!target) return null;
  const { shape, fixBranch } = target;
  if (!agentReady || !agent) {
    return (
      <Block testId="workarounds-fix-needs-agent">
        <Line>{t('fixNeedsAgent')}</Line>
        {actions.onSetUpAgent ? (
          <Actions>
            <button type="button" className={actionClass(false)} onClick={actions.onSetUpAgent}>
              {t('setUpAgent')}
            </button>
          </Actions>
        ) : null}
      </Block>
    );
  }
  return (
    <Block testId="workarounds-fix">
      <Actions>
        <button type="button" data-testid="workarounds-fix-press" disabled={actions.fixWaitsFor !== null} className={actionClass(true)} onClick={() => actions.onFix(placeId, shape)}>
          {t('fix')}
        </button>
      </Actions>
      {actions.fixWaitsFor !== null ? <Line live>{git('turnWait', { behind: actions.fixWaitsFor })}</Line> : null}
      <Quiet>{t('fixScope', { agent: agent.name, branch: fixBranch, provider: agent.provider })}</Quiet>
    </Block>
  );
}

function Verdict({
  verdict,
  fixId,
  branch,
  agentName,
  seeChange,
  openConversation,
  actions,
}: {
  verdict: FixVerdict;
  fixId: string;
  branch: string;
  agentName: string | null;
  seeChange: ReactNode;
  openConversation: ReactNode;
  actions: FixAreaActions;
}) {
  const t = useTranslations('topology.workarounds');
  const shapeLabel = useShapeLabel();
  const discard = <Delete fixId={fixId} branch={branch} label={t('result.discard')} actions={actions} />;

  if (verdict.kind === 'fixed') {
    return (
      <Block testId="workarounds-result-fixed">
        <p className="text-body font-[var(--font-weight-strong)] text-[color:var(--map-panel-text-primary)]">{t('result.fixed', { count: verdict.before - verdict.after })}</p>
        <BeforeAfter before={verdict.before} after={verdict.after} />
        <Line>{t('result.checkHeld', { check: verdict.check })}</Line>
        <Quiet>{t('result.waitingMerge', { branch })}</Quiet>
        <Actions>
          {openConversation}
          {seeChange}
          {discard}
        </Actions>
      </Block>
    );
  }
  if (verdict.kind === 'worktreeGone') return null;
  if (verdict.kind === 'notRun') {
    return (
      <Block testId="workarounds-result-not-run">
        <Line>{t('result.notRun', { reason: t(`result.notRunReason.${verdict.reason}`) })}</Line>
        <Actions>
          {actions.onCheckAgain ? (
            <button type="button" className={actionClass(false)} onClick={() => actions.onCheckAgain?.(fixId)}>
              {t('result.checkAgain')}
            </button>
          ) : null}
          {openConversation}
          {discard}
        </Actions>
      </Block>
    );
  }
  const sentence =
    verdict.kind === 'noCheck'
      ? t('result.noCheck')
      : verdict.kind === 'nothingRemoved'
        ? t('result.nothingRemoved')
        : verdict.kind === 'checkPassesOld'
          ? t('result.checkPassesOld', { check: verdict.check })
          : verdict.kind === 'checkFailsNew'
            ? t('result.checkFailsNew', { check: verdict.check })
            : t('result.newWorkaround', { count: verdict.count, shape: shapeLabel(verdict.first.shape, verdict.first.rule), file: verdict.first.file });
  return (
    <Block testId="workarounds-result-not-counted" kind={verdict.kind}>
      <Line>{sentence}</Line>
      <Actions>
        {agentName ? (
          <button type="button" className={actionClass(true)} onClick={() => actions.onSendBack(fixId, sentence)}>
            {t('result.sendBack', { agent: agentName })}
          </button>
        ) : null}
        {openConversation}
        {discard}
      </Actions>
    </Block>
  );
}

/** `{before} → {after}` as the catalogue orders it, with the old number struck through. */
function BeforeAfter({ before, after }: { before: number; after: number }) {
  const t = useTranslations('topology.workarounds');
  const format = useFormatter();
  const text = t('result.beforeAfter', { before, after });
  const old = format.number(before);
  const at = text.indexOf(old);
  return (
    <p data-testid="workarounds-before-after" className="font-mono text-title tabular-nums text-[color:var(--map-panel-text-primary)]">
      {at < 0 ? (
        text
      ) : (
        <>
          {text.slice(0, at)}
          <s className="text-[color:var(--map-panel-text-tertiary)]">{old}</s>
          {text.slice(at + old.length)}
        </>
      )}
    </p>
  );
}

function Merged({ fix, actions }: { fix: FixRecord; actions: FixAreaActions }) {
  const t = useTranslations('topology.workarounds');
  const fewer = fix.verdict?.kind === 'fixed' ? fix.verdict.before - fix.verdict.after : null;
  return (
    <Block testId="workarounds-result-merged">
      {fewer !== null ? <Line>{t('result.merged', { count: fewer })}</Line> : null}
      <Actions>
        <Delete fixId={fix.fixId} branch={fix.branch} label={t('result.removeWorktree')} actions={actions} />
      </Actions>
    </Block>
  );
}

/** Why no agent works, and what became of the worktree made for it. `children` starts another fix. */
function StartFailed({ run, deletion, actions, children }: { run: FixRunView; deletion: FixDeletion | undefined; actions: FixAreaActions; children: ReactNode }) {
  const t = useTranslations('topology.workarounds');
  const tFailure = useTranslations('failures');
  const sentenceOf = useFailureLookup();
  const refusal = parseNativeError(run.reason ?? '');
  const isDeleted = deletion?.step === 'deleted' || deletion?.step === 'branchKept';
  const stands = run.branch !== '' && !isDeleted;
  const why = run.reason === undefined ? undefined : sentenceOf(run.reason);
  return (
    <Block testId="workarounds-run-start-failed">
      {run.branch !== '' ? (
        <>
          <Line>{t('result.agentExited', { agent: run.agent })}</Line>
          {deletion?.step === 'looking' || deletion?.step === 'deleting' ? <Line>{t('result.deleting')}</Line> : null}
          {deletion?.step === 'deleted' ? <Line>{t('result.emptyDeleted')}</Line> : null}
          {deletion?.step === 'branchKept' ? <Line>{t('result.branchKept', { branch: run.branch })}</Line> : null}
          {deletion?.step === 'holdsWork' ? (
            <Line>
              <WithPath text={t('result.worktreeStays', { path: deletion.loss.worktree })} path={deletion.loss.worktree} shown={folderName(deletion.loss.worktree)} />
            </Line>
          ) : null}
        </>
      ) : isSettingsRefusal(refusal.code) ? (
        <Line>{nativeErrorMessage(run.reason, tFailure)}</Line>
      ) : run.reason === 'nothing-to-fix' ? (
        <Line>{t('result.nothingToFix', { agent: run.agent })}</Line>
      ) : (
        <>
          <Line>{t('result.startFailed', { agent: run.agent })}</Line>
          {why ? <Quiet>{why}</Quiet> : null}
        </>
      )}
      <Actions>
        {stands ? null : children}
        {stands && deletion?.step !== 'deleting' && deletion?.step !== 'looking' ? (
          <Delete fixId={run.branch} branch={run.branch} label={t('result.discard')} actions={actions} />
        ) : null}
        {actions.onOpenAgents ? (
          <button type="button" className={actionClass(false)} onClick={actions.onOpenAgents}>
            {t('result.openAgents')}
          </button>
        ) : null}
      </Actions>
    </Block>
  );
}

/** The press that deletes a fix's worktree and branch, its question, and why the last one did not. */
function Delete({ fixId, branch, label, actions }: { fixId: string; branch: string; label: string; actions: FixAreaActions }) {
  const t = useTranslations('topology.workarounds');
  const sentenceOf = useFailureLookup();
  const deletion = actions.deletions[fixId];
  if (deletion?.step === 'asking') {
    const { loss } = deletion;
    return (
      <Confirm
        message={<WithPath text={t(`result.confirm.${loss.stands}`, { path: loss.worktree, branch })} path={loss.worktree} shown={folderName(loss.worktree)} />}
        yes={t(`result.confirmYes.${loss.stands}`)}
        onYes={() => actions.onDelete(fixId)}
        onNo={() => actions.onKeep(fixId)}
      >
        {deletion.isChanged ? <Line>{t('result.changedSince')}</Line> : null}
        <Loss loss={loss} />
      </Confirm>
    );
  }
  if (deletion?.step === 'deleting') {
    return (
      <p role="status" data-testid="workarounds-deleting" className="basis-full text-label leading-label text-[color:var(--map-panel-text-secondary)]">
        {t('result.deleting')}
      </p>
    );
  }
  const isLooking = deletion?.step === 'looking';
  const said =
    deletion?.step === 'refused' ? (sentenceOf(deletion.code) ?? t('result.notDeleted')) : deletion?.step === 'unknown' ? t('result.deletionUnknown', { branch }) : null;
  return (
    <>
      {said ? (
        <p role="status" data-testid="workarounds-not-deleted" className="basis-full text-label leading-label text-[color:var(--map-panel-text-secondary)]">
          {said}
        </p>
      ) : null}
      <button type="button" data-testid="workarounds-discard" className={actionClass(false)} disabled={isLooking} onClick={() => actions.onAskToDelete(fixId)}>
        {isLooking ? t('result.looking') : label}
      </button>
    </>
  );
}

/** All that goes and stands nowhere else: how much of each kind, then each by name. */
function Loss({ loss }: { loss: FixWorktreeLoss }) {
  const t = useTranslations('topology.workarounds');
  const files = [
    { of: 'uncommitted', ...loss.uncommitted },
    { of: 'leftOut', ...loss.leftOut },
    { of: 'ignored', ...loss.ignored },
    { of: 'checked', ...loss.checked },
  ] as const;
  const named = [
    { of: 'commits' as const, more: loss.moreCommits, names: loss.commits.map(({ sha, subject }) => ({ id: sha, text: `${sha.slice(0, 7)} ${subject}` })) },
    ...files.map(({ of, paths, more }) => ({ of, more, names: paths.map((path) => ({ id: path, text: path })) })),
  ].filter(({ names }) => names.length > 0);
  const counts = [
    ...named.map(({ of, names, more }) => ({ of, count: names.length + more })),
    { of: 'unnamedCommits' as const, count: loss.unnamedCommits },
  ].filter(({ count }) => count > 0);
  const isInGit = loss.deleted > 0 ? <Quiet>{t('result.alreadyDeleted', { count: loss.deleted })}</Quiet> : null;
  if (counts.length === 0) {
    return (
      <>
        <Quiet>{t('result.nothingLost')}</Quiet>
        {isInGit}
      </>
    );
  }
  return (
    <>
      <ul data-testid="workarounds-loss-counts" className="flex flex-col gap-1 text-label leading-label tabular-nums text-[color:var(--map-panel-text-primary)]">
        {counts.map(({ of, count }) => (
          <li key={of}>{t(`result.loss.${of}`, { count })}</li>
        ))}
      </ul>
      {isInGit}
      <p className="text-label leading-label font-[var(--font-weight-strong)] text-[color:var(--map-panel-text-primary)]">{t('result.noWayBack')}</p>
      {named.length > 0 ? (
        // Focusable, so the keyboard can scroll a long list.
        <div tabIndex={0} role="group" aria-label={t('result.lost')} data-testid="workarounds-loss" className="flex max-h-60 flex-col gap-2 overflow-y-auto">
          {named.map(({ of, names, more }) => (
            <div key={of} className="flex flex-col gap-1">
              <Quiet>{t(`result.lossNames.${of}`)}</Quiet>
              <ul className="flex flex-col gap-0.5">
                {names.map(({ id, text }) => (
                  <li key={id} className="font-mono text-caption text-[color:var(--map-panel-text-secondary)] [font-variant-ligatures:none] [overflow-wrap:anywhere]">
                    {text}
                  </li>
                ))}
              </ul>
              {more > 0 ? <Quiet>{t('result.lossMore', { count: more })}</Quiet> : null}
            </div>
          ))}
        </div>
      ) : null}
    </>
  );
}

/** The confirmation a deleting press asks inside the panel, as the concept panel's delete does. */
function Confirm({ message, yes, onYes, onNo, children }: { message: ReactNode; yes: string; onYes: () => void; onNo: () => void; children: ReactNode }) {
  const tEdit = useTranslations('conceptPanel.edit');
  return (
    <div role="group" aria-label={yes} className="flex min-w-0 basis-full flex-col gap-2 rounded-[var(--chrome-radius-inner)] border border-[color:var(--map-panel-divider)] p-3">
      <p className="text-label leading-label text-[color:var(--map-panel-text-secondary)]">{message}</p>
      {children}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onNo} autoFocus>
          {tEdit('cancel')}
        </Button>
        <Button variant="danger" size="sm" data-confirm-step data-testid="workarounds-confirm-yes" onClick={onYes}>
          {yes}
        </Button>
      </div>
    </div>
  );
}

/**
 * A sentence with a path in it: the path set in mono and allowed to break after each `/`, and within
 * a name only where that name is wider than the line; `shown` writes it shorter (a folder's name) with
 * the whole path on hover.
 */
function WithPath({ text, path, shown = path }: { text: string; path: string; shown?: string }) {
  const at = path ? text.indexOf(path) : -1;
  if (at < 0) return <>{text}</>;
  const parts = shown.split('/');
  return (
    <>
      {text.slice(0, at)}
      <span title={path} data-testid="workarounds-path" className="font-mono [font-variant-ligatures:none]">
        {parts.map((part, index) => (
          <Fragment key={index}>
            {index > 0 ? (
              <>
                /<wbr />
              </>
            ) : null}
            <span className="inline-block max-w-full">{part}</span>
          </Fragment>
        ))}
      </span>
      {text.slice(at + path.length)}
    </>
  );
}

function folderName(path: string): string {
  return path.split('/').filter(Boolean).pop() ?? path;
}

/** One workaround's line as the file holds it, with where it is; `struck` when a fix removed it. */
export function FindingLine({ finding, base = '', struck = false }: { finding: WorkaroundFinding; base?: string; struck?: boolean }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5" data-struck={struck || undefined}>
      <code
        className={[
          'block truncate font-mono text-label [font-variant-ligatures:none]',
          struck
            ? 'text-[color:var(--map-panel-text-tertiary)] line-through decoration-[color:var(--map-panel-text-secondary)]'
            : 'text-[color:var(--map-panel-text-secondary)]',
        ].join(' ')}
        title={finding.text}
      >
        {finding.text}
      </code>
      <FilePath path={finding.file} base={base} line={finding.line} className="text-caption text-[color:var(--map-panel-text-quaternary)]" />
    </div>
  );
}

/**
 * A repository path written from the place's folder when it lies inside it; the folders give way
 * before the file's name, which stays whole. The full path is its title.
 */
export function FilePath({ path, base, line, className }: { path: string; base: string; line?: number; className?: string }) {
  const shown = base && path.startsWith(`${base}/`) ? path.slice(base.length + 1) : path;
  const slash = shown.lastIndexOf('/');
  return (
    <span title={path} className={`flex min-w-0 font-mono ${className ?? ''}`}>
      {slash >= 0 ? <span className="min-w-0 truncate">{shown.slice(0, slash + 1)}</span> : null}
      <span className="min-w-0 shrink-0 truncate">
        {shown.slice(slash + 1)}
        {line === undefined ? null : `:${line}`}
      </span>
    </span>
  );
}

export function useShapeLabel(): (shape: WorkaroundShape, rule?: string) => string {
  const t = useTranslations('topology.workarounds');
  return (shape, rule) => (rule ? t('shape.lintRuleOff', { rule }) : t(`shape.${shape}`));
}

function Block({ testId, kind, children }: { testId: string; kind?: string; children: ReactNode }) {
  return (
    <div data-testid={testId} data-kind={kind} className="flex flex-col gap-2">
      {children}
    </div>
  );
}

/** `live`: an agent is at work on this line now; the agent activity chip's dot says so. */
function Line({ live = false, children }: { live?: boolean; children: ReactNode }) {
  if (!live) return <p className="text-body text-[color:var(--map-panel-text-primary)]">{children}</p>;
  return (
    <p className="flex items-baseline gap-2 text-body text-[color:var(--map-panel-text-primary)]">
      <span
        aria-hidden
        className="motion-writing-dot size-[7px] -translate-y-px bg-[color:var(--color-indigo-accent)] [--color-source-page:var(--color-indigo-accent)]"
      />
      <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
    </p>
  );
}

function Quiet({ children }: { children: ReactNode }) {
  return <p className="text-label leading-label text-[color:var(--map-panel-text-tertiary)]">{children}</p>;
}

function Actions({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap gap-2 empty:hidden">{children}</div>;
}

/** The map inspector's filled skin (`ontology-map` `PanelFooter`): an indigo tint, not the app's cream primary. */
const FILLED_SKIN =
  'font-[var(--font-weight-emphasis)] border-[color:var(--map-panel-primary-border)] bg-[color:var(--map-panel-primary-surface)] text-[color:var(--map-panel-primary-text)] hover:border-[color:var(--map-panel-primary-border-hover)] hover:bg-[color:var(--map-panel-primary-surface-hover)]';

/** A panel action: the one filled press per state (fix, send back), quiet everywhere else. */
export function actionClass(filled: boolean): string {
  return controlClass({
    shape: 'chip',
    size: 'md',
    scope: 'panel',
    tone: 'secondary',
    hoverInk: filled ? 'none' : 'strong',
    hoverSurface: filled ? 'none' : 'lift',
    className: filled ? `shrink-0 ${FILLED_SKIN}` : 'shrink-0',
  });
}
