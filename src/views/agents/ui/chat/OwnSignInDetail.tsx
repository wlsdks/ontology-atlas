import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import {
  AgentSetupSheet,
  forgetSheetRequest,
  InstallProgress,
  KeychainWaitLine,
  RemovedLine,
  RemoveErrorLine,
  RemoveQuestion,
  removesHere,
  SetupErrorLine,
  SignOutQuestion,
  signsOutHere,
  useAgentSetup,
  useSheetRequested,
  type RemovedSetup,
} from '@/features/agent-setup';
import { cameToSignIn, forgetCameToSignIn } from '@/shared/lib/agent-chat/agents-page-selection';
import { announceAcpRuntimesChanged } from '@/shared/lib/agent-chat/runtimes-changed';
import { Button } from '@/shared/ui';
import { SignInWays } from '@/shared/ui/agent-dock/sign-in-ways';
import { TextPress } from '@/shared/ui/controls/text-press';

import { ownSignInStateOf } from '../../model/chat-state';
import { AgentDetails } from './AgentDetails';
import { CheckAnswer, OpenChatPress, useCheckOf, type ChatAgentDetailProps } from './detail-parts';
import { ChatMenu } from './ChatMenu';
import { AgentSheet, AskingRow, PressLine, RowNote, SheetRow, SheetSection } from './page-parts';

/**
 * An agent Atlas installs, whose chats sign in for themselves. One setup runs under the whole page, so the
 * row that signs in, the menu that signs out and the press that removes speak of the same thing.
 */
export function OwnSignInDetail({ entry, above, onOpenChat, onRuntimesChanged, onKeepSelected }: ChatAgentDetailProps) {
  const t = useTranslations('agents');
  const tSetup = useTranslations('agentSetup');
  const { runtime, lane } = entry;
  const doctor = useCheckOf(entry);
  const { forget: forgetCheck } = doctor;
  const [removed, setRemoved] = useState<RemovedSetup | null>(null);
  /** Which press the last answer below belongs to; null for one left over from an earlier visit. */
  const [cleared, setCleared] = useState<'signOut' | 'remove' | null>(null);
  /** The person went on to a sign-in, so what Sign out said is behind them. */
  const [wentOn, setWentOn] = useState(false);
  const [asking, setAsking] = useState<'signOut' | 'remove' | null>(null);
  const [detailsChosen, setDetailsOpen] = useState<boolean | null>(null);
  /** The machine's own words under a failed install. */
  const [showsRaw, setShowsRaw] = useState(false);
  const rawId = useId();
  /** The ways to sign in stand open. A page a sign-in found waiting asks again, so they open there too. */
  const [choosing, setChoosing] = useState(() => cameToSignIn(runtime.id));
  useEffect(forgetCameToSignIn, []);

  const onRemoved = useCallback(
    (next: RemovedSetup | null) => {
      setRemoved(next);
      if (!next) return;
      // The check found what is gone now, and its Reconnect would bring the sign-in back.
      forgetCheck();
      onKeepSelected();
    },
    [onKeepSelected, forgetCheck],
  );
  const onRemoveCutOff = useCallback(() => {
    forgetCheck();
    onKeepSelected();
  }, [forgetCheck, onKeepSelected]);
  /* A setup or sign-in finished here: every screen asks detection again. The person opens the chat, or goes back to theirs. */
  const onReady = () => {
    setChoosing(false);
    forgetCheck();
    onRuntimesChanged();
    announceAcpRuntimesChanged(runtime.id);
  };
  const setup = useAgentSetup(runtime.id, { onReady, onRemoved, onRemoveCutOff });
  const { plan, phase, openSheet } = setup;
  /* A Remove that failed asks for its press again, which stands there. */
  const detailsOpen = detailsChosen ?? (setup.removeError !== null && cleared !== 'signOut');

  /* Not beside what a Remove just did or could not do. */
  const lastFailure = removed || setup.removeError ? null : plan?.lastFailure ?? null;
  /** The unfinished sign-in the person put away; the next one says so again. */
  const [putAway, setPutAway] = useState<typeof phase | null>(null);
  const found = ownSignInStateOf(phase === putAway ? { kind: 'signIn' } : phase, plan, lane, lastFailure);
  const state = found.kind;

  /* The setup found the agent ready before the list did. */
  const listIsBehind = phase.kind === 'ready' && (lane.action === 'setUp' || lane.reason === 'loginUnconfirmed');
  useEffect(() => {
    if (listIsBehind) announceAcpRuntimesChanged(runtime.id);
  }, [listIsBehind, runtime.id]);

  const sheetRequested = useSheetRequested(runtime.id);
  const settled = phase.kind !== 'checking' && lane.reason !== 'checking' && lane.reason !== 'detecting';
  useEffect(() => {
    if (!sheetRequested || !settled) return;
    forgetSheetRequest();
    if (state === 'toInstall' || state === 'failed') openSheet();
  }, [sheetRequested, settled, state, openSheet]);

  /* A press here often takes itself away; the keyboard then stays on the section it stood in. */
  const chat = useRef<HTMLDivElement>(null);
  const keepFocus = () => chat.current?.focus({ preventScroll: true });
  const choose = (open: boolean) => {
    if (open) setWentOn(true);
    else setPutAway(phase);
    setChoosing(open);
    keepFocus();
  };
  const clear = (what: 'signOut' | 'remove') => {
    setAsking(null);
    setChoosing(false);
    setCleared(what);
    setWentOn(false);
    setup[what]();
  };
  const removing = phase.kind === 'removing';
  /* With both, a chat uses the one made in Atlas, and Sign out says what is left. */
  const held = plan?.facts.removes.signIn;
  const onlyComputers = plan?.facts.signIn === 'computer' && held === 'none';
  const ways = (
    <div className="pt-1 pb-2">
      <SignInWays
        disabled={removing}
        onChoose={(way) => {
          setChoosing(false);
          setup.signIn(way);
          keepFocus();
        }}
      />
    </div>
  );
  const cancel = <TextPress data-testid="agents-chat-cancel" onClick={() => choose(false)}>{tSetup('sheet.cancel')}</TextPress>;
  const openChat = <OpenChatPress entry={entry} disabled={removing} onOpenChat={onOpenChat} />;
  const signIn = (
    <Button size="xs" className="-my-1" data-testid="agents-chat-sign-in" data-primary-action disabled={removing} onClick={() => choose(true)}>
      {t('accounts.signIn')}
    </Button>
  );
  const menu = signsOutHere(plan) ? (
    <ChatMenu label={t('chat.more', { agent: entry.label })} item={tSetup('signOut.action')} itemTestId="agent-setup-sign-out" disabled={removing} onChoose={() => setAsking('signOut')} />
  ) : null;

  const row = (): ReactNode => {
    if (removing && setup.signingOut) return <SheetRow><span role="status">{tSetup('signOut.doing')}</span></SheetRow>;
    if (choosing && (state === 'signedOut' || state === 'unconfirmed')) {
      return (
        <>
          <SheetRow press={cancel}>{t('chat.pickWay')}</SheetRow>
          {ways}
        </>
      );
    }
    switch (found.kind) {
      case 'asking':
        return <AskingRow>{t(lane.reason === 'detecting' ? 'board.chat.detecting' : 'board.chat.checking')}</AskingRow>;
      case 'signedOut':
        return <SheetRow press={<>{signIn}{menu}</>}>{t('board.chat.signIn')}</SheetRow>;
      case 'signedIn':
        return (
          <>
            <SheetRow press={<>{openChat}{menu}</>}>{t('chat.signedIn')}</SheetRow>
            {plan?.facts.signIn === 'computer' && held !== 'app' && !removed ? (
              <RowNote testId="agent-setup-signed-in-by-computer">{tSetup(onlyComputers ? 'signOut.computerOnly' : 'signOut.computer')}</RowNote>
            ) : null}
          </>
        );
      case 'unconfirmed':
        return (
          <>
            <SheetRow
              press={
                <>
                  {openChat}
                  {/* The chat may well open, so signing in is offered and not urged. */}
                  <TextPress data-testid="agents-chat-sign-in" disabled={removing} onClick={() => choose(true)}>{t('accounts.signIn')}</TextPress>
                  {menu}
                </>
              }
            >{t('board.chat.loginUnconfirmed')}</SheetRow>
            <RowNote>{t('chat.next.loginUnconfirmed.body')}</RowNote>
          </>
        );
      case 'notFinished':
        return (
          <>
            <SheetRow attention press={cancel}><span role="status">{tSetup(found.oldKept ? 'signIn.oldKept' : 'signIn.notFinished')}</span></SheetRow>
            {ways}
          </>
        );
      case 'waiting':
        return (
          <div className="pb-2">
            <SheetRow attention>
              <div role="status">
                <p>{t('chat.waiting')}</p>
                <p className="font-normal text-[color:var(--color-text-secondary)]">{setup.endingSignIn ? tSetup('signIn.stopping') : t('chat.waitingNext')}</p>
              </div>
            </SheetRow>
            <PressLine className="pt-1">
              <TextPress lead data-testid="agent-setup-action" disabled={setup.endingSignIn} onClick={() => { setChoosing(true); setup.signInAgain(); }}>{tSetup('signIn.again')}</TextPress>
              <TextPress data-testid="agent-setup-cancel-sign-in" disabled={setup.endingSignIn} onClick={() => { setChoosing(false); setup.cancelSignIn(); keepFocus(); }}>{t('chat.stop')}</TextPress>
            </PressLine>
          </div>
        );
      case 'toInstall':
        return (
          <SheetRow press={<><Button size="xs" className="-my-1" data-testid="agent-setup-action" data-primary-action disabled={removing} onClick={openSheet}>{tSetup('card.setUp')}</Button>{menu}</>}>
            {t(`board.chat.${found.reason}`)}
          </SheetRow>
        );
      case 'installing':
        return (
          <SheetRow press={<TextPress data-testid="agent-setup-action" onClick={setup.stop}>{tSetup('progress.stop')}</TextPress>}>
            <InstallProgress quiet progress={found.progress} plan={plan} />
          </SheetRow>
        );
      case 'failed':
        return (
          <div className="pb-2">
            <SheetRow attention press={menu}><span role="alert" data-testid="agent-setup-line"><SetupErrorLine error={found.error} /></span></SheetRow>
            {found.error.code === 'unsupported' ? null : (
              <PressLine className="pt-1">
                <TextPress lead data-testid="agent-setup-action" onClick={setup.tryAgain}>{tSetup('error.tryAgain')}</TextPress>
                {found.error.detail ? (
                  <TextPress aria-expanded={showsRaw} aria-controls={rawId} onClick={() => setShowsRaw(!showsRaw)}>{t('chat.errorDetails')}</TextPress>
                ) : null}
              </PressLine>
            )}
            {found.error.detail ? (
              <pre id={rawId} hidden={!showsRaw} className="mt-2 whitespace-pre-wrap font-mono text-label leading-prose text-[color:var(--color-text-tertiary)] [overflow-wrap:anywhere]">{found.error.detail}</pre>
            ) : null}
          </div>
        );
      case 'unsupported':
        return <SheetRow>{tSetup('error.unsupported')}</SheetRow>;
    }
  };

  const told = wentOn ? null : removed;
  const answer = (
    <>
      {setup.waitsForKeychain ? <KeychainWaitLine /> : null}
      {setup.removeError ? <RemoveErrorLine error={setup.removeError} /> : null}
      {told ? <RemovedLine plan={plan} removed={told} removing={removing} /> : null}
    </>
  );
  const hasAnswer = setup.waitsForKeychain || setup.removeError || told;
  /* It stays while a sign-in or an install runs, so nothing on the page moves under the eye. */
  const needsAccount = state !== 'signedIn' && state !== 'unconfirmed' && state !== 'asking' && state !== 'unsupported';
  return (
    <AgentSheet name={entry.label} above={above} note={needsAccount ? t('chat.needsAccount') : null} data-testid={`app-settings-runtime-${runtime.id}`} data-runtime-row-state={runtime.state}>
      <SheetSection title={t('accounts.chatRow')} under={t(onlyComputers ? 'chat.terminalSignIn' : 'chat.ownSignIn')} data-testid="agents-chat-state" data-setup-phase={phase.kind} data-chat-state={state}>
        <div ref={chat} tabIndex={-1} className="outline-hidden">
          {row()}
          {hasAnswer && cleared === 'signOut' ? <div className="grid gap-2 pb-2">{answer}</div> : null}
        </div>
      </SheetSection>
      <AgentDetails
        entry={entry}
        open={detailsOpen}
        onOpenChange={setDetailsOpen}
        website={runtime.website}
        check={doctor.scanButton}
        remove={
          removesHere(plan, setup.removeError) ? (
            <TextPress data-testid="agent-setup-remove" disabled={removing || state === 'installing' || state === 'waiting'} onClick={() => setAsking('remove')}>
              {tSetup(removing && !setup.signingOut ? 'remove.removing' : 'remove.action')}
            </TextPress>
          ) : null
        }
        result={<CheckAnswer doctor={doctor} />}
        after={hasAnswer && cleared !== 'signOut' ? answer : null}
      />
      <SignOutQuestion open={asking === 'signOut'} onCancel={() => setAsking(null)} onConfirm={() => clear('signOut')} />
      <RemoveQuestion plan={plan} open={asking === 'remove'} onCancel={() => setAsking(null)} onConfirm={() => clear('remove')} />
      <AgentSetupSheet plan={plan} open={setup.sheetOpen} onInstall={setup.install} onCancel={setup.closeSheet} />
    </AgentSheet>
  );
}
