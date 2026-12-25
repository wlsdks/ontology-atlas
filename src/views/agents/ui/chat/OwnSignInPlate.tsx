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

import type { ChatAgentEntry } from '../../model/chat-agents';
import { ownSignInStateOf } from '../../model/chat-state';
import { CheckDialog, DetailsDialog } from './AgentDialogs';
import { OpenChatPress, useCheckOf } from './detail-parts';
import { AgentPlate, Asking, ChatRow, NeedsRow, StateRow, type PlateHeight } from './plate';
import { RowMenu, type RowMenuItem } from './RowMenu';

const STRONG = 'text-[color:var(--color-text-primary)]';

/**
 * An agent Atlas installs, whose chats sign in for themselves: the accounts its program has in a terminal (`rows`), then its
 * chat. One setup runs under the whole plate, so the press that signs in, the menu that signs out and the press that removes
 * speak of the same thing.
 */
export function OwnSignInPlate({ entry, under, height, below, rows, onOpenChat, onChecked, onRuntimesChanged }: {
  entry: ChatAgentEntry;
  under: ReactNode;
  height: PlateHeight;
  /** One key's line stands above the accounts. */
  below: boolean;
  /** Null where no program is there to have an account, or this system's terminals are not asked. */
  rows: ReactNode | null;
  onOpenChat: (runtimeId: string) => void;
  onChecked: () => void;
  onRuntimesChanged: () => void;
}) {
  const t = useTranslations('agents');
  const tSetup = useTranslations('agentSetup');
  const { runtime, lane } = entry;
  const doctor = useCheckOf(entry);
  const { forget: forgetCheck } = doctor;
  const [removed, setRemoved] = useState<RemovedSetup | null>(null);
  /** The person went on to a sign-in, so what Sign out said is behind them. */
  const [wentOn, setWentOn] = useState(false);
  const [asking, setAsking] = useState<'signOut' | 'remove' | null>(null);
  const [reading, setReading] = useState<'details' | 'check' | null>(null);
  /** The machine's own words under a failed install. */
  const [showsRaw, setShowsRaw] = useState(false);
  const rawId = useId();
  /** The ways to sign in stand open. A page a sign-in found waiting asks again, so they open there too. */
  const [choosing, setChoosing] = useState(() => cameToSignIn(runtime.id));
  useEffect(forgetCameToSignIn, []);

  const onRemoved = useCallback(
    (next: RemovedSetup | null) => {
      setRemoved(next);
      // The check found what is gone now, and its Reconnect would bring the sign-in back.
      if (next) forgetCheck();
    },
    [forgetCheck],
  );
  /* A setup or sign-in finished here: every screen asks detection again. The person opens the chat, or goes back to theirs. */
  const onReady = () => {
    setChoosing(false);
    forgetCheck();
    onRuntimesChanged();
    announceAcpRuntimesChanged(runtime.id);
  };
  const setup = useAgentSetup(runtime.id, { onReady, onRemoved, onRemoveCutOff: forgetCheck });
  const { plan, phase, openSheet } = setup;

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

  /* A press here often takes itself away; the keyboard then stays on the row it stood in. */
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
    setWentOn(false);
    setup[what]();
  };
  const check = () => {
    setReading('check');
    onChecked();
    void doctor.scan();
  };
  const removing = phase.kind === 'removing';
  /* With both, a chat uses the one made in Atlas, and Sign out says what is left. */
  const held = plan?.facts.removes.signIn;
  const onlyComputers = plan?.facts.signIn === 'computer' && held === 'none';
  const canRemove = removesHere(plan, setup.removeError);

  const items: RowMenuItem[] = [
    { label: t('chat.check'), testId: 'agents-chat-check', onChoose: check },
    { label: t('chat.details'), testId: 'agents-chat-details', onChoose: () => setReading('details') },
    ...(signsOutHere(plan) ? [{ label: tSetup('signOut.action'), testId: 'agent-setup-sign-out', apart: true, onChoose: () => setAsking('signOut') }] : []),
  ];
  const menu = <RowMenu label={t('chat.more', { agent: entry.label })} testId="agents-chat-menu" items={items} disabled={removing} />;
  const ways = (
    <SignInWays
      inRow
      disabled={removing}
      onChoose={(way) => {
        setChoosing(false);
        setup.signIn(way);
        keepFocus();
      }}
    />
  );
  const cancel = <TextPress data-testid="agents-chat-cancel" onClick={() => choose(false)}>{tSetup('sheet.cancel')}</TextPress>;
  const openChat = <OpenChatPress entry={entry} disabled={removing} onOpenChat={onOpenChat} />;
  const setUp = (
    <Button size="sm" data-testid="agent-setup-action" data-primary-action disabled={removing} onClick={openSheet}>{tSetup('card.setUp')}</Button>
  );
  const address = plan?.chatAddress ?? null;
  const own = address ? t('accounts.chatSentence.named', { agent: entry.label, address }) : t(rows === null ? 'accounts.chatSentence.plain' : 'accounts.chatSentence.own', { agent: entry.label });

  const row = (): { says: ReactNode; press?: ReactNode; menu?: ReactNode; body?: ReactNode } => {
    if (removing) return { says: <span role="status">{tSetup(setup.signingOut ? 'signOut.doing' : 'remove.removing')}</span>, menu };
    if (choosing && (state === 'signedOut' || state === 'unconfirmed')) {
      return { says: t('chat.pickAccount'), press: cancel, body: ways };
    }
    switch (found.kind) {
      case 'asking':
        return { says: <Asking>{t(lane.reason === 'detecting' ? 'board.chat.detecting' : 'board.chat.checking')}</Asking>, menu };
      case 'signedOut':
        return {
          says: t('chat.signInOnce', { agent: entry.label }),
          press: (
            <Button size="xs" data-testid="agents-chat-sign-in" data-primary-action onClick={() => choose(true)}>{t('accounts.signIn')}</Button>
          ),
          menu,
        };
      case 'signedIn':
        return {
          says: onlyComputers ? t('accounts.chatSentence.plain', { agent: entry.label }) : own,
          press: openChat,
          menu,
          body: plan?.facts.signIn === 'computer' && held !== 'app' && !removed ? (
            <p data-testid="agent-setup-signed-in-by-computer" className="break-keep text-label leading-prose text-[color:var(--color-text-tertiary)]">{tSetup(onlyComputers ? 'signOut.computerOnly' : 'signOut.computer')}</p>
          ) : null,
        };
      case 'unconfirmed':
        return {
          says: <><span className={STRONG}>{t('chat.unconfirmed')}</span> {t('chat.next.loginUnconfirmed.body')}</>,
          press: (
            <>
              {/* The chat may well open, so signing in is offered and not urged. */}
              <TextPress data-testid="agents-chat-sign-in" onClick={() => choose(true)}>{t('accounts.signIn')}</TextPress>
              {openChat}
            </>
          ),
          menu,
        };
      case 'notFinished':
        return { says: <span role="status">{tSetup(found.oldKept ? 'signIn.oldKept' : 'signIn.notFinished')}</span>, press: cancel, body: ways };
      case 'waiting':
        return {
          says: (
            <span role="status">
              <span className={STRONG}>{t('chat.waiting')}</span> {setup.endingSignIn ? tSetup('signIn.stopping') : t('chat.waitingNext')}
            </span>
          ),
          press: (
            <>
              <TextPress data-testid="agent-setup-action" disabled={setup.endingSignIn} onClick={() => { setChoosing(true); setup.signInAgain(); }}>{tSetup('signIn.again')}</TextPress>
              <TextPress data-testid="agent-setup-cancel-sign-in" disabled={setup.endingSignIn} onClick={() => { setChoosing(false); setup.cancelSignIn(); keepFocus(); }}>{t('chat.stop')}</TextPress>
            </>
          ),
        };
      case 'toInstall':
        return { says: t(found.reason === 'needsNode' ? 'chat.needsNodeFirst' : 'chat.installFirst', { agent: entry.label }), press: setUp, menu };
      case 'installing':
        return {
          says: <InstallProgress quiet progress={found.progress} plan={plan} />,
          press: <TextPress data-testid="agent-setup-action" onClick={setup.stop}>{tSetup('progress.stop')}</TextPress>,
        };
      case 'failed':
        return {
          says: (
            <span role="alert" data-testid="agent-setup-line">
              <span className="text-[color:var(--color-status-warning)]">{t('chat.installFailed')}</span> <SetupErrorLine error={found.error} unknown={t('chat.nothingInstalled')} />
            </span>
          ),
          press: found.error.code === 'unsupported' ? null : (
            <>
              {found.error.detail ? (
                <TextPress aria-expanded={showsRaw} aria-controls={rawId} onClick={() => setShowsRaw(!showsRaw)}>{t('chat.errorDetails')}</TextPress>
              ) : null}
              <TextPress lead data-testid="agent-setup-action" onClick={setup.tryAgain}>{tSetup('error.tryAgain')}</TextPress>
            </>
          ),
          menu,
          body: found.error.detail && showsRaw ? (
            <pre id={rawId} className="whitespace-pre-wrap font-mono text-label leading-prose text-[color:var(--color-text-tertiary)] [overflow-wrap:anywhere]">{found.error.detail}</pre>
          ) : null,
        };
      case 'unsupported':
        return { says: tSetup('error.unsupported'), menu };
    }
  };

  const told = wentOn ? null : removed;
  const answer = setup.waitsForKeychain || setup.removeError || told ? (
    <div className="grid gap-2">
      {setup.waitsForKeychain ? <KeychainWaitLine /> : null}
      {setup.removeError ? <RemoveErrorLine error={setup.removeError} /> : null}
      {told ? <RemovedLine plan={plan} removed={told} removing={removing} /> : null}
    </div>
  ) : null;
  /* No program on this computer: the plate says how to get one, and its chat comes with it. */
  const nothingYet = rows === null && state === 'toInstall';
  const isHere = plan?.facts.program ?? runtime.cliPath !== null;
  const needs = plan?.facts;
  const { says, press, menu: rowMenu, body } = row();
  return (
    <AgentPlate
      runtime={runtime}
      name={entry.label}
      under={rows === null ? null : under}
      height={rows === null ? (isHere ? 'short' : 'tall') : height}
      below={below}
      data-testid={`agents-plate-${runtime.id}`}
      data-runtime-row-state={runtime.state}
      data-setup-phase={phase.kind}
      data-chat-state={state}
    >
      {rows ?? (isHere && !nothingYet ? (
        <StateRow data-testid="agents-program" title={t('chat.here')} />
      ) : (
        <StateRow tall data-testid="agents-to-install" title={t('chat.atlasInstalls')} says={t('chat.signInAfter')} press={nothingYet ? setUp : null} />
      ))}
      {nothingYet && needs ? (
        <NeedsRow
          items={[
            { name: 'Claude Code', state: t(needs.program ? 'chat.here' : 'chat.notYet'), here: needs.program },
            { name: 'Node.js', state: t(needs.runtime === 'found' ? 'chat.here' : 'chat.notYet'), here: needs.runtime === 'found' },
            { name: t('accounts.column.account'), state: t('chat.needsPlan'), here: false },
          ]}
        />
      ) : null}
      {nothingYet && !answer && !canRemove ? null : (
        <ChatRow data-testid="agents-chat-state" says={<div ref={chat} tabIndex={-1} className="outline-hidden">{says}</div>} press={nothingYet ? null : press} menu={rowMenu}>
          {answer || body ? <>{body}{answer}</> : null}
        </ChatRow>
      )}
      <DetailsDialog
        entry={entry}
        open={reading === 'details'}
        onClose={() => setReading(null)}
        remove={
          canRemove ? (
            <TextPress data-testid="agent-setup-remove" disabled={removing || state === 'installing' || state === 'waiting'} onClick={() => { setReading(null); setAsking('remove'); }}>
              {tSetup('remove.action')}
            </TextPress>
          ) : null
        }
      />
      <CheckDialog entry={entry} doctor={doctor} open={reading === 'check'} onClose={() => setReading(null)} />
      <SignOutQuestion open={asking === 'signOut'} onCancel={() => setAsking(null)} onConfirm={() => clear('signOut')} />
      <RemoveQuestion plan={plan} open={asking === 'remove'} onCancel={() => setAsking(null)} onConfirm={() => clear('remove')} />
      <AgentSetupSheet plan={plan} open={setup.sheetOpen} onInstall={setup.install} onCancel={setup.closeSheet} />
    </AgentPlate>
  );
}
