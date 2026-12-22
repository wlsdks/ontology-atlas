import { Fragment, useState, type ReactNode } from 'react';
import { useFormatter, useTranslations } from 'use-intl';

import { nativeErrorMessage, parseNativeError } from '@/shared/lib/desktop-shell/native-error';
import { isSettingsRefusal } from '@/shared/lib/git/settings-refusal';
import type { FixRecord, FixVerdict, PlaceId, WorkaroundFinding, WorkaroundPlace, WorkaroundShape } from '@/shared/lib/workarounds';
import { Button, controlClass } from '@/shared/ui';

import { type FixState, verdictOf } from '../model/lens-model';

export interface FixAreaActions {
  onFix: (placeId: PlaceId, shape: WorkaroundShape) => void;
  onSendBack: (fixId: string, sentence: string) => void;
  /** Deletes the fix's worktree and branch, after the confirmation. */
  onDiscard: (fixId: string) => void;
  onRemove: (fixId: string) => void;
  /** Stops a running fix: a run without it would have no exit. */
  onStop: (fixId: string) => void;
  onSetUpAgent?: () => void;
  onOpenAgents?: () => void;
  onSeeChange?: (fixId: string) => void;
  onCheckAgain?: (fixId: string) => void;
  /** Opens the dock on a fix that runs, when the run is not this app session's. */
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
  const tFailure = useTranslations('failures');
  const shapeLabel = useShapeLabel();
  const press = <FixPress placeId={placeId} target={target} agentReady={agentReady} agent={agent} actions={actions} />;

  if (state.kind === 'none') return press;

  const fix = state.fix;
  const fixId = state.kind === 'run' ? state.run.branch : state.fix.fixId;
  const branch = state.kind === 'run' ? state.run.branch : state.fix.branch;
  const worktree = fix?.worktree ?? '';
  const seeChange = actions.onSeeChange ? (
    <button type="button" className={actionClass(false)} onClick={() => actions.onSeeChange?.(fixId)}>
      {t('result.seeChange')}
    </button>
  ) : null;

  if (state.kind === 'run') {
    const { run } = state;
    if (run.phase === 'working') {
      return (
        <Block testId="workarounds-run-working">
          <Line live>{t('run.working', { agent: run.agent, shape: shapeLabel(run.shape), branch: run.branch, minutes: run.minutes })}</Line>
          <Quiet>{t('run.meanwhile')}</Quiet>
          <Actions>
            <button type="button" className={actionClass(false)} onClick={() => actions.onStop(fixId)}>
              {t('run.stop')}
            </button>
          </Actions>
        </Block>
      );
    }
    if (run.phase === 'checking') {
      return (
        <Block testId="workarounds-run-checking">
          <Line live>{t('run.checking', { check: run.check ?? '' })}</Line>
          <LeftOut paths={run.leftOut} />
        </Block>
      );
    }
    if (run.phase === 'stopped') {
      return (
        <Block testId="workarounds-run-stopped">
          <Line>{t('result.stopped', { branch: run.branch })}</Line>
          <Actions>
            {seeChange}
            <Discard fixId={fixId} worktree={worktree} branch={branch} onDiscard={actions.onDiscard} />
          </Actions>
        </Block>
      );
    }
    if (run.phase === 'startFailed') {
      const refusal = parseNativeError(run.reason ?? '');
      return (
        <Block testId="workarounds-run-start-failed">
          <Line>
            {isSettingsRefusal(refusal.code)
              ? nativeErrorMessage(run.reason, tFailure)
              : t('result.startFailed', { agent: run.agent, reason: run.reason ?? '' })}
          </Line>
          <Actions>
            {agentReady && target ? (
              <button type="button" className={actionClass(true)} onClick={() => actions.onFix(placeId, target.shape)}>
                {t('fix')}
              </button>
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
  }

  if (fix?.state === 'merged') return <Merged fix={fix} onRemove={actions.onRemove} />;
  const verdict = verdictOf(state);
  if (fix?.state === 'worktreeGone' || verdict?.kind === 'worktreeGone') {
    return (
      <Block testId="workarounds-result-worktree-gone">
        <Line>
          <WithPath text={t('result.worktreeGone', { path: worktree, branch })} path={worktree} shown={folderName(worktree)} />
        </Line>
        {press}
      </Block>
    );
  }

  if (!verdict) {
    return (
      <Block testId="workarounds-fix-already-running">
        <Line>{t('fixAlreadyRunning')}</Line>
        {actions.onShowFix ? (
          <Actions>
            <button type="button" className={actionClass(false)} onClick={() => actions.onShowFix?.(fixId)}>
              {t('showRunningFix')}
            </button>
          </Actions>
        ) : null}
      </Block>
    );
  }
  const agentName = state.kind === 'run' ? state.run.agent : (agent?.name ?? null);
  return (
    <>
      <Verdict verdict={verdict} fixId={fixId} branch={branch} worktree={worktree} agentName={agentName} seeChange={seeChange} actions={actions} />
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
        <button type="button" data-testid="workarounds-fix-press" className={actionClass(true)} onClick={() => actions.onFix(placeId, shape)}>
          {t('fix')}
        </button>
      </Actions>
      <Quiet>{t('fixScope', { agent: agent.name, branch: fixBranch, provider: agent.provider })}</Quiet>
    </Block>
  );
}

function Verdict({
  verdict,
  fixId,
  branch,
  worktree,
  agentName,
  seeChange,
  actions,
}: {
  verdict: FixVerdict;
  fixId: string;
  branch: string;
  worktree: string;
  agentName: string | null;
  seeChange: ReactNode;
  actions: FixAreaActions;
}) {
  const t = useTranslations('topology.workarounds');
  const shapeLabel = useShapeLabel();
  const discard = <Discard fixId={fixId} worktree={worktree} branch={branch} onDiscard={actions.onDiscard} />;

  if (verdict.kind === 'fixed') {
    return (
      <Block testId="workarounds-result-fixed">
        <p className="text-body font-[var(--font-weight-strong)] text-[color:var(--map-panel-text-primary)]">{t('result.fixed', { count: verdict.before - verdict.after })}</p>
        <BeforeAfter before={verdict.before} after={verdict.after} />
        <Line>{t('result.checkHeld', { check: verdict.check })}</Line>
        <Quiet>{t('result.waitingMerge', { branch })}</Quiet>
        <Actions>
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

function Merged({ fix, onRemove }: { fix: FixRecord; onRemove: (fixId: string) => void }) {
  const t = useTranslations('topology.workarounds');
  const [asking, setAsking] = useState(false);
  const fewer = fix.verdict?.kind === 'fixed' ? fix.verdict.before - fix.verdict.after : null;
  return (
    <Block testId="workarounds-result-merged">
      {fewer !== null ? <Line>{t('result.merged', { count: fewer })}</Line> : null}
      {asking ? (
        <Confirm
          message={<WithPath text={t('result.removeConfirm', { path: fix.worktree })} path={fix.worktree} />}
          yes={t('result.removeWorktree')}
          onYes={() => onRemove(fix.fixId)}
          onNo={() => setAsking(false)}
        />
      ) : (
        <Actions>
          <button type="button" className={actionClass(false)} onClick={() => setAsking(true)}>
            {t('result.removeWorktree')}
          </button>
        </Actions>
      )}
    </Block>
  );
}

function Discard({ fixId, worktree, branch, onDiscard }: { fixId: string; worktree: string; branch: string; onDiscard: (fixId: string) => void }) {
  const t = useTranslations('topology.workarounds');
  const [asking, setAsking] = useState(false);
  if (asking) {
    return (
      <Confirm
        message={<WithPath text={t('result.discardConfirm', { path: worktree, branch })} path={worktree} />}
        yes={t('result.discardYes')}
        onYes={() => onDiscard(fixId)}
        onNo={() => setAsking(false)}
      />
    );
  }
  return (
    <button type="button" data-testid="workarounds-discard" className={actionClass(false)} onClick={() => setAsking(true)}>
      {t('result.discard')}
    </button>
  );
}

/** The confirmation a deleting press asks inside the panel, as the concept panel's delete does. */
function Confirm({ message, yes, onYes, onNo }: { message: ReactNode; yes: string; onYes: () => void; onNo: () => void }) {
  const tEdit = useTranslations('conceptPanel.edit');
  return (
    <div role="group" aria-label={yes} className="flex basis-full flex-col gap-2 rounded-[var(--chrome-radius-inner)] border border-[color:var(--map-panel-divider)] p-3">
      <p className="text-label leading-label text-[color:var(--map-panel-text-secondary)]">{message}</p>
      <div className="flex justify-end gap-2">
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
 * A sentence with a path in it: the path set in mono and allowed to break after each `/`, never at
 * a hyphen; `shown` writes it shorter (a folder's name) with the whole path on hover.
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
            <span className="whitespace-nowrap">{part}</span>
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

/** A shape's name; a lint rule turned off names its rule. */
export function useShapeLabel(): (shape: WorkaroundShape, rule?: string) => string {
  const t = useTranslations('topology.workarounds');
  return (shape, rule) => (shape === 'lintOff' ? t('shape.lintOff', { rule: rule ?? '' }) : t(`shape.${shape}`));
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
