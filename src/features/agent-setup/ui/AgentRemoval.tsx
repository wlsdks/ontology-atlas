import { useEffect, useId, useRef, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { installedProgramName, isRefusal } from '@/shared/lib/agent-chat/clearing-error';
import { useFailureSentence } from '@/shared/lib/failures/use-failure-sentence';
import { Button, Dialog, DialogFooter, Disclosure } from '@/shared/ui';
import { FailureDetails } from '@/shared/ui/status/failure-details';

import type { RemovedSetup, SetupPlan } from '../model/agent-setup';
import type { RemoveError } from '../model/remove-error';

interface RemovalWords {
  body: 'body' | 'bodyProgramSignIn' | 'bodyNodeSignIn' | 'bodyPrograms' | 'bodyProgram' | 'bodyNode' | 'bodyFiles';
  stays: 'stays' | 'staysPrograms';
}

/**
 * Names only what goes: a person whose Node.js is their own must not read that it is deleted. Null for a
 * sign-in alone, which Sign out ends.
 */
function wordsOf(plan: SetupPlan | null): RemovalWords | null {
  const { program, node, signIn } = plan?.facts.removes ?? { program: false, node: false, signIn: 'none' };
  if (signIn === 'none') {
    if (!program && !node) return { body: 'bodyFiles', stays: 'stays' };
    return { body: !node ? 'bodyProgram' : program ? 'bodyPrograms' : 'bodyNode', stays: 'staysPrograms' };
  }
  if (program) return { body: node ? 'body' : 'bodyProgramSignIn', stays: 'stays' };
  return node ? { body: 'bodyNodeSignIn', stays: 'stays' } : null;
}

/**
 * Whether Atlas keeps a sign-in it can end, also beside the computer's own, which may not be the one that chats use. A
 * silent keychain counts as holding one: the press asks it.
 */
export function signsOutHere(plan: SetupPlan | null): boolean {
  return plan !== null && plan.facts.removes.signIn !== 'none';
}

/**
 * Whether Remove has something besides the sign-in to take away. What one that failed left behind (`error`) may no
 * longer count as installed, and its sentence asks for the press again.
 */
export function removesHere(plan: SetupPlan | null, error: RemoveError | null): boolean {
  return plan !== null && (plan.facts.atlasInstalled || error !== null) && wordsOf(plan) !== null;
}

interface Question {
  open: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function SignOutQuestion(question: Question) {
  const t = useTranslations('agentSetup');
  return (
    <ConfirmDialog
      {...question}
      testId="agent-setup-sign-out"
      title={t('signOut.title')}
      body={t('remove.bodySignIn')}
      stays={t('signOut.stays')}
      confirm={t('signOut.confirm')}
    />
  );
}

export function RemoveQuestion({ plan, ...question }: Question & { plan: SetupPlan | null }) {
  const t = useTranslations('agentSetup.remove');
  const words = wordsOf(plan);
  if (!words) return null;
  const more = [
    // That body already says that these files go.
    ...(words.body === 'bodyFiles' ? [] : ['moreSettings' as const]),
    ...(plan?.facts.removes.node ? ['moreNode' as const] : []),
    'moreConnector' as const,
  ];
  return (
    <ConfirmDialog {...question} testId="agent-setup-remove" title={t('title')} body={t(words.body)} stays={t(words.stays)} confirm={t('confirm')}>
      <Disclosure summary={t('more')} summaryTestId="agent-setup-remove-more">
        <ul className="mt-2 grid gap-1 break-keep text-label leading-prose text-[color:var(--color-text-tertiary)]">
          {more.map((key) => (
            <li key={key}>{t(key)}</li>
          ))}
        </ul>
      </Disclosure>
    </ConfirmDialog>
  );
}

/** Two silent minutes would look like a hang while a password dialog stands behind the window. */
export function KeychainWaitLine() {
  return (
    <p role="status" data-testid="agent-setup-remove-waiting" className="break-keep text-body leading-prose text-[color:var(--color-text-primary)]">
      {useTranslations('agentSetup.remove')('waitingKeychain')}
    </p>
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

/** Why Remove or Sign out did not end, and what is still here. */
export function RemoveErrorLine({ error }: { error: RemoveError }) {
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

/** What the last Remove or Sign out did; it stands until the person leaves, picks another agent or sets it up again. */
export function RemovedLine({ plan, removed, removing }: { plan: SetupPlan | null; removed: RemovedSetup; removing: boolean }) {
  const t = useTranslations('agentSetup.remove');
  const tSignOut = useTranslations('agentSetup.signOut');
  const line = useRef<HTMLDivElement>(null);
  /* The pressed button is gone; focus goes to what it did, which a screen reader then reads. */
  useEffect(() => line.current?.focus({ preventScroll: true }), []);
  // Until the plan is read again it still holds the program Remove just deleted.
  const ownAnswers = !removed.signedOut && !removing && plan !== null && plan.steps.length === 0 && plan.facts.program;
  return (
    <div ref={line} tabIndex={-1} role="status" data-testid="agent-setup-removed" className="grid min-w-0 break-keep text-body leading-prose text-[color:var(--color-text-secondary)] outline-hidden">
      <p className="text-[color:var(--color-text-primary)]">{removed.signedOut ? tSignOut(SIGNED_OUT[removed.signedOut]) : t('done')}</p>
      {removed.nodeKept ? <p>{t(removed.nodeKept.because === 'inUse' ? 'doneNodeInUse' : 'doneNode')}</p> : null}
      {ownAnswers ? <p>{t('doneOwn')}</p> : null}
    </div>
  );
}
