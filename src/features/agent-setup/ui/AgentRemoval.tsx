import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Check } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { installedProgramName, isRefusal } from '@/shared/lib/agent-chat/clearing-error';
import { useFailureSentence } from '@/shared/lib/failures/use-failure-sentence';
import { Button, Dialog, DialogFooter, Disclosure } from '@/shared/ui';
import { FailureDetails } from '@/shared/ui/status/failure-details';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { RemovedSetup, SetupPlan } from '../model/agent-setup';
import type { RemoveError } from '../model/remove-error';

interface RemovalWords {
  row: 'heldBoth' | 'heldNodeSignIn' | 'heldPrograms' | 'heldFiles';
  body: 'body' | 'bodyProgramSignIn' | 'bodyNodeSignIn' | 'bodyPrograms' | 'bodyProgram' | 'bodyNode' | 'bodyFiles';
  stays: 'stays' | 'staysPrograms';
}

/**
 * Names only what goes: a person whose Node.js is their own must not read that it is deleted. Null for a
 * sign-in alone, which its own row ends.
 */
function wordsOf(plan: SetupPlan | null): RemovalWords | null {
  const { program, node, signIn } = plan?.facts.removes ?? { program: false, node: false, signIn: 'none' };
  if (signIn === 'none') {
    if (!program && !node) return { row: 'heldFiles', body: 'bodyFiles', stays: 'stays' };
    return { row: 'heldPrograms', body: !node ? 'bodyProgram' : program ? 'bodyPrograms' : 'bodyNode', stays: 'staysPrograms' };
  }
  if (program) return { row: 'heldBoth', body: node ? 'body' : 'bodyProgramSignIn', stays: 'stays' };
  return node ? { row: 'heldNodeSignIn', body: 'bodyNodeSignIn', stays: 'stays' } : null;
}

const BOX = 'grid min-w-0 gap-3 rounded-card border border-[color:var(--color-border-soft)] p-4';

/**
 * What Atlas holds of this agent: the sign-in with its Sign out, then what it installed with Remove; each
 * press asks first. What the last one did stands in the same place: a failure above the rows, a success instead of them.
 */
export function AgentRemoval({
  plan,
  removing,
  signingOut,
  waitsForKeychain,
  error,
  removed,
  onRemove,
  onSignOut,
}: {
  plan: SetupPlan | null;
  removing: boolean;
  /** What `removing` does is a sign-out. */
  signingOut: boolean;
  waitsForKeychain: boolean;
  error: RemoveError | null;
  removed: RemovedSetup | null;
  onRemove: () => void;
  onSignOut: () => void;
}) {
  const t = useTranslations('agentSetup.remove');
  const tSignOut = useTranslations('agentSetup.signOut');
  const [asking, setAsking] = useState<'signOut' | 'remove' | null>(null);
  if (removed) return <Removed plan={plan} removed={removed} removing={removing} />;
  const words = wordsOf(plan);
  const byComputer = plan?.facts.signIn === 'computer';
  /* Atlas's own goes also beside the computer's, which may not be the one that chats use. A silent keychain counts as holding one: the press asks it. */
  const signedIn = (plan?.facts.removes.signIn ?? 'none') !== 'none';
  const confirm = (act: () => void) => () => {
    setAsking(null);
    act();
  };
  const more = words && [
    // That body already says that these files go.
    ...(words.body === 'bodyFiles' ? [] : ['moreSettings' as const]),
    ...(plan?.facts.removes.node ? ['moreNode' as const] : []),
    'moreConnector' as const,
  ];
  return (
    <section data-testid="agent-setup-removal" className={BOX}>
      {error ? <RemoveErrorLine error={error} /> : null}
      {byComputer ? (
        <p data-testid="agent-setup-signed-in-by-computer" className="break-keep text-body leading-prose text-[color:var(--color-text-secondary)]">
          {tSignOut('computer')}
        </p>
      ) : null}
      {signedIn ? (
        <HeldRow label={tSignOut('row')}>
          <Button variant="outline" size="sm" className="shrink-0" data-testid="agent-setup-sign-out" disabled={removing} onClick={() => setAsking('signOut')}>
            {tSignOut(removing && signingOut ? 'doing' : 'action')}
          </Button>
        </HeldRow>
      ) : null}
      {words ? (
        <HeldRow label={t(words.row)}>
          <Button variant="outline" size="sm" className="shrink-0" data-testid="agent-setup-remove" disabled={removing} onClick={() => setAsking('remove')}>
            {removing && !signingOut ? t('removing') : t('action')}
          </Button>
        </HeldRow>
      ) : null}
      {waitsForKeychain ? (
        <p role="status" data-testid="agent-setup-remove-waiting" className="break-keep text-body leading-prose text-[color:var(--color-text-primary)]">
          {t('waitingKeychain')}
        </p>
      ) : null}
      {signedIn ? (
        <ConfirmDialog
          testId="agent-setup-sign-out"
          open={asking === 'signOut'}
          title={tSignOut('title')}
          body={t('bodySignIn')}
          stays={tSignOut('stays')}
          confirm={tSignOut('confirm')}
          onCancel={() => setAsking(null)}
          onConfirm={confirm(onSignOut)}
        />
      ) : null}
      {words && more ? (
        <ConfirmDialog
          testId="agent-setup-remove"
          open={asking === 'remove'}
          title={t('title')}
          body={t(words.body)}
          stays={t(words.stays)}
          confirm={t('confirm')}
          onCancel={() => setAsking(null)}
          onConfirm={confirm(onRemove)}
        >
          <Disclosure summary={t('more')} summaryTestId="agent-setup-remove-more">
            <ul className="mt-2 grid gap-1 break-keep text-label leading-prose text-[color:var(--color-text-tertiary)]">
              {more.map((key) => (
                <li key={key}>{t(key)}</li>
              ))}
            </ul>
          </Disclosure>
        </ConfirmDialog>
      ) : null}
    </section>
  );
}

function HeldRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 items-center justify-between gap-4">
      <p className="min-w-0 break-keep text-body leading-body text-[color:var(--color-text-secondary)]">{label}</p>
      {children}
    </div>
  );
}

/** The one question before anything goes. Focus lands on neither press, so Enter or Space made without reading loses nothing. */
function ConfirmDialog({ testId, open, title, body, stays, confirm, onCancel, onConfirm, children }: {
  testId: string;
  open: boolean;
  title: string;
  body: string;
  stays: string;
  confirm: string;
  onCancel: () => void;
  onConfirm: () => void;
  children?: ReactNode;
}) {
  const t = useTranslations('agentSetup.remove');
  const titleId = useId();
  return (
    <Dialog open={open} onClose={onCancel} role="alertdialog" labelledBy={titleId} testId={`${testId}-confirm`} initialFocus="container">
      <div className="grid gap-4">
        <h2 id={titleId} className="text-title leading-title font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]">
          {title}
        </h2>
        <div className="grid gap-2 break-keep text-body leading-prose">
          <p className="text-[color:var(--color-text-primary)]">{body}</p>
          <p className="text-[color:var(--color-text-secondary)]">{stays}</p>
        </div>
        {children}
        <DialogFooter>
          <Button variant="ghost" size="md" data-testid={`${testId}-cancel`} onClick={onCancel}>
            {t('cancel')}
          </Button>
          <Button variant="danger" size="md" data-confirm-step data-testid={`${testId}-confirmed`} onClick={onConfirm}>
            {confirm}
          </Button>
        </DialogFooter>
      </div>
    </Dialog>
  );
}

function RemoveErrorLine({ error }: { error: RemoveError }) {
  const t = useTranslations('agentSetup.remove');
  const tFailure = useTranslations('acpChat.trouble');
  const failureSentence = useFailureSentence();
  const sentence = () => {
    switch (error.code) {
      case 'busy':
        return t('busy', { folder: error.folder });
      case 'installing':
        return t('installing', { agent: installedProgramName(error.runtimeId) });
      case 'chatStillRunning':
        return t('failedChat');
      case 'signInKept':
        return t(error.by === 'keychain' ? 'failedKeychain' : 'failedSignIn');
      case 'leftBehind':
        return t(error.signInWent ? 'failedFiles' : 'failed');
      case 'failed':
        return failureSentence(error.detail, t('failed'), 'other-program').sentence;
      case 'unsupported':
        return t('failed');
    }
  };
  const refused = isRefusal(error);
  return (
    <div className="grid min-w-0 gap-1">
      <p
        role="alert"
        data-testid="agent-setup-remove-error"
        data-remove-error={error.code}
        className={`break-keep [overflow-wrap:anywhere] text-body leading-prose ${refused ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-danger-text)]'}`}
      >
        {sentence()}
      </p>
      <FailureDetails label={tFailure('details')} raw={'detail' in error ? error.detail : null} />
    </div>
  );
}

/** The deletion alone does not say that chats are signed out. */
const SIGNED_OUT = { done: 'done', computer: 'doneComputer', unknown: 'doneUnknown' } as const;

/** Stands where the row stood until the person leaves, picks another agent or sets it up again. */
function Removed({ plan, removed, removing }: { plan: SetupPlan | null; removed: RemovedSetup; removing: boolean }) {
  const t = useTranslations('agentSetup.remove');
  const tSignOut = useTranslations('agentSetup.signOut');
  const line = useRef<HTMLDivElement>(null);
  /* The pressed button is gone; focus goes to what it did, which a screen reader then reads. */
  useEffect(() => line.current?.focus({ preventScroll: true }), []);
  // Until the plan is read again it still holds the program Remove just deleted.
  const ownAnswers = !removed.signedOut && !removing && plan !== null && plan.steps.length === 0 && plan.facts.program;
  return (
    <div ref={line} tabIndex={-1} role="status" data-testid="agent-setup-removed" className={`${BOX} outline-hidden`}>
      <div className="grid min-h-8 min-w-0 grid-cols-[auto_minmax(0,1fr)] content-center items-baseline gap-x-2 gap-y-0.5 break-keep text-body leading-prose">
        <Check size={ICON_SIZE.sm} aria-hidden className="self-center text-[color:var(--color-success-text-a90)]" />
        <p className="text-[color:var(--color-text-primary)]">{removed.signedOut ? tSignOut(SIGNED_OUT[removed.signedOut]) : t('done')}</p>
        {removed.nodeKept ? (
          <p className="col-start-2 text-[color:var(--color-text-secondary)]">{t(removed.nodeKept.because === 'inUse' ? 'doneNodeInUse' : 'doneNode')}</p>
        ) : null}
        {ownAnswers ? <p className="col-start-2 text-[color:var(--color-text-secondary)]">{t('doneOwn')}</p> : null}
      </div>
    </div>
  );
}
