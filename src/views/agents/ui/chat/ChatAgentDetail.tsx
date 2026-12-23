import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Check, SquareTerminal } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { useAgentDoctor } from '@/features/acp-doctor';
import { authRepairOf, isGuardedRuntime } from '@/features/acp-session';
import { AgentSetupCard, forgetSheetRequest, SETS_UP_IN_APP, type RemovedSetup, type SetupPlan } from '@/features/agent-setup';
import { announceAcpRuntimesChanged } from '@/shared/lib/agent-chat/runtimes-changed';
import { useCopyFeedback } from '@/shared/lib/clipboard/use-copy-feedback';
import { cn } from '@/shared/lib/cn';
import { Button, CompactCopyButton, Disclosure, Surface } from '@/shared/ui';
import { VendorMark } from '@/shared/ui/marks/service-marks/vendor-mark';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { McpLane } from '../../model/agent-paths';
import { chatStepsOf, nextStepOf, type ChatAgentEntry, type ChatStep } from '../../model/chat-agents';
import { ChatPress, ExternalLink, markOf, McpLaneLabel, PathMark } from '../agent-actions';

const LARGE_MARK = '[&_[data-vendor-mark]]:size-14 [&_[data-vendor-mark]]:rounded-card [&_[data-vendor-mark-ink]]:size-8';
const CARD = 'min-w-0 rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-1)]';
/** The sign-in this agent's chats use, once its plan says; null for an agent Atlas does not set up. */
type SignInUsed = SetupPlan['facts']['signIn'] | null;
const EYEBROW = 'text-label leading-label font-[var(--font-weight-emphasis)] text-[color:var(--color-text-tertiary)]';

/**
 * One agent, everything the app can do for it. The next step owns the pane: where the agent stands
 * on the way to a chat, the one thing to do now and its press; then what the agent is and its
 * other path into the folder through MCP.
 */
export function ChatAgentDetail({
  entry,
  mcpLane,
  onOpenChat,
  onOpenMcp,
  onRuntimesChanged,
  onKeepSelected,
}: {
  entry: ChatAgentEntry;
  /** The agent's MCP path when it is one of the config targets; null for any other agent. */
  mcpLane: McpLane | null;
  onOpenChat: (runtimeId: string) => void;
  onOpenMcp: () => void;
  onRuntimesChanged: () => void;
  /** Holds this agent open while the list reorders around it, as it does when Remove ends. */
  onKeepSelected: () => void;
}) {
  const t = useTranslations('agents');
  const tSetup = useTranslations('agentSetup');
  const { runtime, lane } = entry;
  const doctor = useAgentDoctor(runtime.id, announceAcpRuntimesChanged, {
    onChecked: (checks) => {
      const login = checks.find((check) => check.id === 'login')?.state;
      const listAgrees = !(login === 'problem' && runtime.state === 'ready') && !(login === 'ok' && runtime.state === 'login-needed');
      // A sign-in can lapse, or be made in a terminal, after the list was read.
      if (!listAgrees) announceAcpRuntimesChanged();
    },
  });
  const { forget: forgetCheck } = doctor;
  /* The check and reconnect belong to a runtime the app launches itself: the chat error card sends people here for them. */
  const guarded = isGuardedRuntime(runtime.id, runtime.isolated);
  const mark = markOf(runtime, entry.client);
  const repair = authRepairOf(runtime.id);
  const terminalCommand = lane.reason === 'signIn' && repair.tool === 'codex' ? repair.command : null;
  const [facts, setFacts] = useState<SetupPlan['facts'] | null>(null);
  /* Held here, not in the card: Remove changes which card stands, and leaving the agent ends it. */
  const [removed, setRemoved] = useState<RemovedSetup | null>(null);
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
  const setupProps = { runtimeId: runtime.id, removed, onRemoved, onRemoveCutOff, onFacts: setFacts };
  /* A setup or sign-in finished here: every screen asks detection again, and the chat opens. */
  const setUpReady = () => {
    forgetCheck();
    onRuntimesChanged();
    announceAcpRuntimesChanged(runtime.id);
    onOpenChat(runtime.id);
  };
  const tellFound = () => announceAcpRuntimesChanged(runtime.id);
  const setsUp = SETS_UP_IN_APP.has(runtime.id);
  /* The map asked for a setup, and this agent turned out to need none. */
  const needsNoSetup = setsUp && lane.action !== 'setUp' && lane.reason !== 'checking';
  useEffect(() => {
    if (needsNoSetup) forgetSheetRequest();
  }, [needsNoSetup]);
  /* `claude` gave no answer about the sign-in: a chat may open, and signing in must be one press away too. */
  const unconfirmed = setsUp && lane.reason === 'loginUnconfirmed';
  const nextStep = (signIn: ReactNode = null, note: ReactNode = null) => (
    <NextStepCard
      entry={entry}
      signIn={facts?.signIn ?? null}
      terminalCommand={terminalCommand}
      note={note}
      press={
        lane.action ? (
          <>
            <ChatPress
              lane={lane}
              runtimeId={runtime.id}
              agentName={entry.label}
              website={runtime.website}
              onOpenChat={onOpenChat}
              doctor={{ scan: () => void doctor.scan(), scanning: doctor.scanning }}
            />
            {signIn}
          </>
        ) : nextStepOf(lane, false) === 'noChat' && mcpLane ? (
          <Button variant="outline" size="md" onClick={onOpenMcp}>
            {t('chat.toMcp')}
          </Button>
        ) : null
      }
    />
  );
  return (
    <article
      aria-labelledby="agents-chat-detail-name"
      data-testid={`app-settings-runtime-${runtime.id}`}
      data-runtime-row-state={runtime.state}
      className="grid w-full min-w-0 content-start gap-6 px-6 py-8 xl:px-10 xl:py-10"
    >
      <header className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-4">
        {/* The name takes the width it needs, so the presses drop under it before it is cut. */}
        <div className="flex min-w-0 grow items-center gap-x-5">
          <span className={cn('flex shrink-0', LARGE_MARK)}>
            <VendorMark src={mark.icon} ink={mark.ink} />
          </span>
          <div className="grid min-w-0 flex-1 gap-1.5">
            <h2
              id="agents-chat-detail-name"
              className="break-keep [overflow-wrap:anywhere] text-display leading-display font-[var(--font-weight-signature)] tracking-[var(--tracking-display)] text-[color:var(--color-text-primary)]"
            >
              {entry.label}
            </h2>
            <p className="flex min-w-0 items-center gap-2 text-body leading-body text-[color:var(--color-text-secondary)]">
              <PathMark state={lane.state} />
              <span className="min-w-0 break-keep">{t(`board.chat.${lane.reason}`)}</span>
            </p>
          </div>
        </div>
        <div className="grid shrink-0 gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {runtime.website && lane.action !== 'installGuide' && lane.action !== 'signInGuide' ? (
              <ExternalLink href={runtime.website}>{t('chat.website')}</ExternalLink>
            ) : null}
            {/* The check's own press stands in for this one, so the pane never offers two checks. */}
            {guarded && lane.action !== 'check' ? doctor.scanButton : null}
          </div>
          {doctor.resetNote ? (
            <p data-testid="agent-doctor-reset-note" className="break-keep text-label leading-prose text-[color:var(--color-text-tertiary)]">
              {doctor.resetNote}
            </p>
          ) : null}
        </div>
      </header>

      {lane.action === 'setUp' ? (
        <AgentSetupCard
          {...setupProps}
          onReady={setUpReady}
          onFound={tellFound}
          onOpenChat={() => onOpenChat(runtime.id)}
          opensOnRequest
          removable
          className="p-6"
        />
      ) : unconfirmed ? (
        <AgentSetupCard
          {...setupProps}
          onReady={setUpReady}
          onFound={tellFound}
          removable
          className="p-6"
          inPlaceOfOffer={({ signIn, disabled, note }) =>
            nextStep(
              <Button variant="outline" size="md" data-testid="agents-chat-sign-in" disabled={disabled} onClick={signIn}>
                {tSetup('signIn.action')}
              </Button>,
              note,
            )
          }
        />
      ) : nextStep()}
      {doctor.result ? (
        <Surface open className="min-w-0">
          {doctor.result}
        </Surface>
      ) : null}
      {/* What Atlas installed stays removable wherever the setup card is not the one to offer it. */}
      {lane.action !== 'setUp' && !unconfirmed && setsUp ? <AgentSetupCard {...setupProps} removeOnly /> : null}

      {mcpLane ? (
        <div className="grid min-w-0 gap-4 grid-cols-2">
          <AgentFacts entry={entry} guarded={guarded} />
          <section aria-labelledby="agents-chat-mcp-title" className={cn(CARD, 'grid content-start gap-3 p-5')}>
            <h3 id="agents-chat-mcp-title" className={cn(EYEBROW, 'flex items-center gap-2')}>
              <SquareTerminal size={ICON_SIZE.sm} aria-hidden />
              {t('chat.mcpTitle')}
            </h3>
            <p className="flex min-w-0 items-center gap-2 text-body leading-body text-[color:var(--color-text-primary)]">
              <PathMark state={mcpLane.state} />
              <McpLaneLabel lane={mcpLane} agentName={entry.label} />
            </p>
            <p className="break-keep text-body leading-prose text-[color:var(--color-text-tertiary)]">{t('chat.mcpBody')}</p>
            <div className="pt-1">
              <Button variant="outline" size="sm" data-testid={`agents-chat-to-mcp-${entry.client?.id}`} onClick={onOpenMcp}>
                {t('chat.toMcp')}
              </Button>
            </div>
          </section>
        </div>
      ) : (
        <AgentFacts
          entry={entry}
          guarded={guarded}
          footer={
            <p className="flex min-w-0 items-start gap-2 break-keep text-body leading-prose text-[color:var(--color-text-tertiary)]">
              <SquareTerminal size={ICON_SIZE.sm} aria-hidden className="mt-1 shrink-0" />
              {t('chat.mcpNone')}
            </p>
          }
        />
      )}
    </article>
  );
}

/**
 * The step the agent stands at, written out: a vertical track of install, sign in, chat beside the
 * one thing to do now and its press. An agent the app opens no chat for gets the sentence alone.
 */
function NextStepCard({ entry, signIn, terminalCommand, note, press }: { entry: ChatAgentEntry; signIn: SignInUsed; terminalCommand: string | null; note: ReactNode; press: ReactNode }) {
  const t = useTranslations('agents.chat');
  const steps = entry.chats ? chatStepsOf(entry.lane) : null;
  const next = nextStepOf(entry.lane, terminalCommand !== null);
  return (
    <section
      aria-labelledby="agents-chat-next-title"
      data-testid="agents-chat-next"
      data-next-step={next}
      className={cn(CARD, 'grid overflow-hidden', steps && 'grid-cols-[minmax(11rem,13.5rem)_minmax(0,1fr)]')}
    >
      {steps ? (
        <div className="border-[color:var(--color-border-soft)] px-5 py-5 border-r border-b-0">
          <h3 className={cn(EYEBROW, 'pb-4')}>{t('stepsTitle')}</h3>
          <StepTrack steps={steps} signIn={signIn} />
        </div>
      ) : null}
      <div className="grid min-w-0 content-start gap-3 px-6 py-6">
        <p className={EYEBROW}>{t('nextEyebrow')}</p>
        <h3
          id="agents-chat-next-title"
          className="text-title leading-title font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]"
        >
          {t(`next.${next}.title`)}
        </h3>
        <p className="max-w-[36rem] break-keep text-body leading-prose text-[color:var(--color-text-secondary)]">
          {t(`next.${next}.body`, { agent: entry.label })}
        </p>
        {terminalCommand ? <CommandLine command={terminalCommand} /> : null}
        {note}
        {press ? <div className="flex flex-wrap items-center gap-2 pt-2">{press}</div> : null}
      </div>
    </section>
  );
}

function CommandLine({ command }: { command: string }) {
  const t = useTranslations('agents.chat');
  const { state, copy } = useCopyFeedback();
  return (
    <div
      data-testid="agents-chat-command"
      className="flex min-w-0 max-w-[36rem] items-center gap-2 rounded-chip border border-[color:var(--color-border-soft)] bg-[color:var(--color-canvas)] py-1 pr-1 pl-3"
    >
      <span className="sr-only">{t('command')}</span>
      <code className="min-w-0 flex-1 truncate font-mono text-body leading-body text-[color:var(--color-text-primary)]">
        <span aria-hidden className="text-[color:var(--color-text-quaternary)]">$ </span>
        {command}
      </code>
      <CompactCopyButton
        state={state}
        copied={state === 'copied'}
        label={t('copyCommand')}
        ariaLabel={t('copyCommandName', { command })}
        onClick={() => void copy(command)}
      />
    </div>
  );
}

/**
 * What the agent is, as detection read it: how it runs, where, through which adapter, and whether
 * the app's check guards it. Alone across the pane, its rows flow into two columns.
 */
function AgentFacts({ entry, guarded, footer }: { entry: ChatAgentEntry; guarded: boolean; footer?: ReactNode }) {
  const t = useTranslations('agents.chat.facts');
  const tChat = useTranslations('agents.chat');
  const { runtime } = entry;
  // The registry writes an SPDX name, which is the same in every language, or this one plain word.
  const licenseWords = (license: string | null) =>
    license === null ? t('none') : license.toLowerCase() === 'proprietary' ? t('proprietary') : license;
  const rows: { key: string; label: string; value: string; mono?: boolean; title?: string }[] = [
    { key: 'launch', label: t('launch'), value: t(runtime.launchKind) },
    {
      key: 'program',
      label: t('program'),
      value: runtime.cliPath ?? t('notFound'),
      mono: runtime.cliPath !== null,
      title: runtime.cliPath ?? undefined,
    },
    ...(runtime.adapterPackage ? [{ key: 'adapter', label: t('adapter'), value: runtime.adapterPackage, mono: true }] : []),
    { key: 'guard', label: t('guard'), value: guarded ? t('guardOn') : t('guardOff') },
    { key: 'license', label: t('license'), value: licenseWords(runtime.license) },
    { key: 'verified', label: t('verified'), value: runtime.verified ? t('verifiedYes') : t('verifiedNo') },
  ];
  return (
    <section aria-labelledby="agents-chat-facts-title" data-testid="agents-chat-facts" className={cn(CARD, 'grid content-start gap-3 p-5')}>
      <h3 id="agents-chat-facts-title" className={EYEBROW}>
        {tChat('factsTitle')}
      </h3>
      <dl
        className={cn(
          'grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-2.5',
          footer && 'xl:grid-cols-[auto_minmax(0,1fr)_auto_minmax(0,1fr)] xl:gap-x-8',
        )}
      >
        {rows.map((row) => (
          <div key={row.key} data-fact={row.key} className="col-span-2 grid grid-cols-subgrid items-baseline">
            <dt className="text-label leading-label text-[color:var(--color-text-tertiary)]">{row.label}</dt>
            <dd
              title={row.title}
              className={cn(
                'min-w-0 truncate text-body leading-body text-[color:var(--color-text-primary)]',
                row.mono && 'font-mono text-label leading-label',
              )}
            >
              {row.value}
            </dd>
          </div>
        ))}
      </dl>
      {runtime.description ? (
        // The registry writes this line in English for every language, so it waits behind Details.
        <Disclosure summary={tChat('details')} summaryTestId="agents-chat-details" className="mt-1">
          <p data-testid="agents-chat-description" lang="en" className="mt-2 break-keep text-body leading-prose text-[color:var(--color-text-tertiary)] max-w-[42rem]">
            {runtime.description}
          </p>
        </Disclosure>
      ) : null}
      {footer ? <div className="mt-1 border-t border-[color:var(--color-border-soft)] pt-4">{footer}</div> : null}
    </section>
  );
}

/** Install, sign in, chat, top to bottom; the stop the agent stands at drawn as a ring, a rule joining each to the next. */
function StepTrack({ steps, signIn }: { steps: readonly ChatStep[]; signIn: SignInUsed }) {
  const t = useTranslations('agents.chat');
  const tBoard = useTranslations('agents.board');
  const noteOf = (step: ChatStep) => {
    if (step.note === null) return null;
    if (step.note === 'found') return tBoard('line.found');
    if (step.note === 'signedIn') return t(signIn === 'terminal' ? 'signedInCopied' : signIn === 'computer' ? 'signedInComputer' : 'signedIn');
    return tBoard(`chat.${step.note}`);
  };
  return (
    <ol data-testid="agents-chat-steps" className="grid">
      {steps.map((step, index) => {
        const note = noteOf(step);
        const last = index === steps.length - 1;
        return (
          <li
            key={step.key}
            data-step={step.key}
            data-step-state={step.state}
            aria-current={step.state === 'current' ? 'step' : undefined}
            className={cn('relative grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-x-3', !last && 'pb-5')}
          >
            {last ? null : (
              <span
                aria-hidden
                className={cn(
                  'absolute top-7 bottom-1 left-3 w-px -translate-x-1/2',
                  step.state === 'done' ? 'bg-[color:var(--color-text-tertiary)]' : 'bg-[color:var(--color-border-strong)]',
                )}
              />
            )}
            <StepDot state={step.state} number={index + 1} />
            <span className="grid min-w-0 gap-0.5 pt-0.5">
              <span
                className={cn(
                  'text-body leading-body font-[var(--font-weight-emphasis)]',
                  step.state === 'todo' ? 'text-[color:var(--color-text-quaternary)]' : 'text-[color:var(--color-text-primary)]',
                )}
              >
                {t(`steps.${step.key}`)}
                <span className="sr-only">, {t(`stepState.${step.state}`)}</span>
              </span>
              {note ? <span className="break-keep text-label leading-label text-[color:var(--color-text-tertiary)]">{note}</span> : null}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function StepDot({ state, number }: { state: ChatStep['state']; number: number }) {
  return (
    <span
      aria-hidden
      className={cn(
        'relative flex size-6 shrink-0 items-center justify-center rounded-full border text-label leading-label tabular-nums',
        state === 'done' && 'border-transparent bg-[color:var(--color-text-secondary)] text-[color:var(--color-canvas)]',
        state === 'current' && 'border-[color:var(--color-text-primary)] bg-[color:var(--color-canvas)] text-[color:var(--color-text-primary)]',
        state === 'todo' && 'border-[color:var(--color-border-strong)] bg-[color:var(--color-canvas)] text-[color:var(--color-text-quaternary)]',
      )}
    >
      {state === 'done' ? <Check size={ICON_SIZE.sm} strokeWidth={2.5} /> : number}
    </span>
  );
}
