import { useEffect, useId, useRef, useState } from 'react';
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
  row: 'heldBoth' | 'heldNodeSignIn' | 'heldPrograms' | 'heldSignIn' | 'heldFiles';
  title: 'title' | 'titleSignIn';
  body: 'body' | 'bodyProgramSignIn' | 'bodyNodeSignIn' | 'bodyPrograms' | 'bodyProgram' | 'bodyNode' | 'bodySignIn' | 'bodyFiles';
  stays: 'stays' | 'staysPrograms';
}

/** Names only what goes: a person whose Node.js is their own must not read that it is deleted. A silent keychain counts as holding a sign-in: the press asks it. */
function wordsOf(plan: SetupPlan | null): RemovalWords {
  const { program, node, signIn } = plan?.facts.removes ?? { program: false, node: false, signIn: 'none' };
  if (signIn === 'none') {
    if (!program && !node) return { row: 'heldFiles', title: 'title', body: 'bodyFiles', stays: 'stays' };
    return { row: 'heldPrograms', title: 'title', body: !node ? 'bodyProgram' : program ? 'bodyPrograms' : 'bodyNode', stays: 'staysPrograms' };
  }
  if (program) return { row: 'heldBoth', title: 'title', body: node ? 'body' : 'bodyProgramSignIn', stays: 'stays' };
  if (node) return { row: 'heldNodeSignIn', title: 'title', body: 'bodyNodeSignIn', stays: 'stays' };
  return { row: 'heldSignIn', title: 'titleSignIn', body: 'bodySignIn', stays: 'stays' };
}

const BOX = 'grid min-w-0 gap-3 rounded-card border border-[color:var(--color-border-soft)] p-4';

/**
 * What Atlas holds of this agent, in one row with the press that asks before it removes anything.
 * What the last Remove did stands in the same place: a failure above the row, a success instead of it.
 */
export function AgentRemoval({
  plan,
  removing,
  waitsForKeychain,
  error,
  removed,
  onRemove,
}: {
  plan: SetupPlan | null;
  removing: boolean;
  waitsForKeychain: boolean;
  error: RemoveError | null;
  removed: RemovedSetup | null;
  onRemove: () => void;
}) {
  const t = useTranslations('agentSetup.remove');
  const [asking, setAsking] = useState(false);
  if (removed) return <Removed plan={plan} removed={removed} removing={removing} />;
  const words = wordsOf(plan);
  return (
    <section data-testid="agent-setup-removal" className={BOX}>
      {error ? <RemoveErrorLine error={error} /> : null}
      <div className="flex min-w-0 items-center justify-between gap-4">
        <p className="min-w-0 break-keep text-body leading-body text-[color:var(--color-text-secondary)]">{t(words.row)}</p>
        <Button variant="outline" size="sm" className="shrink-0" data-testid="agent-setup-remove" disabled={removing} onClick={() => setAsking(true)}>
          {removing ? t('removing') : t('action')}
        </Button>
      </div>
      {waitsForKeychain ? (
        <p role="status" data-testid="agent-setup-remove-waiting" className="break-keep text-body leading-prose text-[color:var(--color-text-primary)]">
          {t('waitingKeychain')}
        </p>
      ) : null}
      <RemoveDialog
        open={asking}
        words={words}
        nodeGoes={plan?.facts.removes.node ?? false}
        onCancel={() => setAsking(false)}
        onConfirm={() => {
          setAsking(false);
          onRemove();
        }}
      />
    </section>
  );
}

/** The one question before anything goes. Focus lands on neither press, so Enter or Space made without reading loses nothing. */
function RemoveDialog({ open, words, nodeGoes, onCancel, onConfirm }: { open: boolean; words: RemovalWords; nodeGoes: boolean; onCancel: () => void; onConfirm: () => void }) {
  const t = useTranslations('agentSetup.remove');
  const titleId = useId();
  const more = [
    // That body already says that these files go.
    ...(words.body === 'bodyFiles' ? [] : ['moreSettings' as const]),
    ...(nodeGoes ? ['moreNode' as const] : []),
    'moreConnector' as const,
  ];
  return (
    <Dialog open={open} onClose={onCancel} role="alertdialog" labelledBy={titleId} testId="agent-setup-remove-confirm" initialFocus="container">
      <div className="grid gap-4">
        <h2 id={titleId} className="text-title leading-title font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]">
          {t(words.title)}
        </h2>
        <div className="grid gap-2 break-keep text-body leading-prose">
          <p className="text-[color:var(--color-text-primary)]">{t(words.body)}</p>
          <p className="text-[color:var(--color-text-secondary)]">{t(words.stays)}</p>
        </div>
        <Disclosure summary={t('more')} summaryTestId="agent-setup-remove-more">
          <ul className="mt-2 grid gap-1 break-keep text-label leading-prose text-[color:var(--color-text-tertiary)]">
            {more.map((key) => (
              <li key={key}>{t(key)}</li>
            ))}
          </ul>
        </Disclosure>
        <DialogFooter>
          <Button variant="ghost" size="md" data-testid="agent-setup-remove-cancel" onClick={onCancel}>
            {t('cancel')}
          </Button>
          <Button variant="danger" size="md" data-confirm-step data-testid="agent-setup-remove-confirmed" onClick={onConfirm}>
            {t('confirm')}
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

/** Stands where the row stood until the person leaves, picks another agent or sets it up again. */
function Removed({ plan, removed, removing }: { plan: SetupPlan | null; removed: RemovedSetup; removing: boolean }) {
  const t = useTranslations('agentSetup.remove');
  const line = useRef<HTMLDivElement>(null);
  /* The pressed button is gone; focus goes to what it did, which a screen reader then reads. */
  useEffect(() => line.current?.focus({ preventScroll: true }), []);
  // Until the plan is read again it still holds the program Remove just deleted.
  const ownAnswers = !removing && plan !== null && plan.steps.length === 0 && plan.facts.program;
  return (
    <div ref={line} tabIndex={-1} role="status" data-testid="agent-setup-removed" className={`${BOX} outline-hidden`}>
      <div className="grid min-h-8 min-w-0 grid-cols-[auto_minmax(0,1fr)] content-center items-baseline gap-x-2 gap-y-0.5 break-keep text-body leading-prose">
        <Check size={ICON_SIZE.sm} aria-hidden className="self-center text-[color:var(--color-success-text-a90)]" />
        <p className="text-[color:var(--color-text-primary)]">{t('done')}</p>
        {removed.nodeKept ? (
          <p className="col-start-2 text-[color:var(--color-text-secondary)]">{t(removed.nodeKept.because === 'inUse' ? 'doneNodeInUse' : 'doneNode')}</p>
        ) : null}
        {ownAnswers ? <p className="col-start-2 text-[color:var(--color-text-secondary)]">{t('doneOwn')}</p> : null}
      </div>
    </div>
  );
}
