import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useTranslations } from 'use-intl';

import { CheckCircle2, ChevronDown, RotateCcw, Stethoscope } from 'lucide-react';

import { Chip, IconButton } from '@/shared/ui/controls/controls';
import { controlClass } from '@/shared/ui/control-class';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import type { SignInWay } from '@/shared/lib/agent-chat/sign-in-way';
import { SignInWays } from '@/shared/ui/agent-dock/sign-in-ways';
import { beganDeleting, clearingErrorOf, installedProgramName, isRefusal, type ClearingError } from '@/shared/lib/agent-chat/clearing-error';
import { useKeychainWait } from '@/shared/lib/agent-chat/use-keychain-wait';
import { useLatestRef } from '@/shared/lib/use-latest-ref';
import { FailureDetails } from '@/shared/ui/status/failure-details';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';
import { formatDownloadProgress } from '@/shared/lib/locale-text/progress-format';
import {
  type AcpCheck,
  type AcpInstallProgress,
  agentInstallPlan,
  diagnoseAgent,
  formatBytes,
  installAgentCli,
  installManagedNode,
  lastInstallProgress,
  listenInstallProgress,
  nodeInstallPlan,
  repairAgentCheck,
  resetAgentConnection,
  stopSignIn,
} from '../model/acp-doctor';

/** Unknown is never drawn as ok, and a fix shows the re-measured value rather than a claim. An all-clear folds to one line; only blocked checks unfold. */
/** An id absent here has no copy, and asking for it would print the key. */
const NEXT_STEP = new Set(['cli', 'launcher', 'login', 'gate']);

/** How a browser sign-in ended. A cancel is the person's own answer, so nothing calls it a failure. */
export type SignInEnd = 'signedIn' | 'cancelled' | 'notFinished';

/** What an install pressed here rejected with, whole: the program's own words, for Details only. */
interface InstallFailure {
  code: 'install';
  detail: string;
}

/** The button sits in the row and the results go full width beneath it. */
export function useAgentDoctor(
  runtimeId: string,
  /** Without it the badge above and the diagnosis below would disagree. */
  onChanged?: () => void,
  /** Check and Reconnect as named icon buttons, for a row whose lane has no room for their words. */
  { iconOnly = false, pressSignIn, onChecked }: {
    iconOnly?: boolean;
    /** What a way chosen on the check does, where a card beside it follows the sign-in to its end; null leaves it to the check. */
    pressSignIn?: RefObject<((way: SignInWay) => void) | null>;
    /** What a check the person asked for found. */
    onChecked?: (checks: readonly AcpCheck[]) => void;
  } = {},
) {
  const t = useTranslations('acpChat.doctor');
  const tRemove = useTranslations('agentSetup.remove');
  const tSignIn = useTranslations('agentSetup.signIn');
  const [checks, setChecks] = useState<AcpCheck[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  /** Sign in was pressed on the check, and the person has not said how yet. */
  const [choosingWay, setChoosingWay] = useState(false);
  const [failed, setFailed] = useState<'check' | InstallFailure | ClearingError | null>(null);
  /* `null` draws nothing: no 0% bar for work that has not started. */
  const [progress, setProgress] = useState<AcpInstallProgress | null>(null);

  /*
   * Attaches once: re-attaching per install press misses the first event Rust emits ahead of it.
   */
  useEffect(() => {
    let alive = true;
    let stop: (() => void) | null = null;
    // The setup card draws its own run; this row follows only the check's installs.
    void listenInstallProgress(runtimeId, (next) => {
      if (alive && next.job !== 'setup') setProgress(next);
    }).then((unlisten) => {
      if (alive) stop = unlisten;
      else unlisten();
    });
    /* The sheet unmounts when closed and `done` is a single event, so the last state is fetched on mount; a value already received is newer. */
    void lastInstallProgress(runtimeId).then((last) => {
      if (alive && last && last.job !== 'setup') setProgress((current) => current ?? last);
    });
    return () => {
      alive = false;
      stop?.();
    };
  }, [runtimeId]);

  /** Counts the times the check was forgotten: an answer asked for before that is about how things were. */
  const forgotten = useRef(0);
  const onCheckedRef = useLatestRef(onChecked);
  const run = useCallback(async () => {
    const mine = forgotten.current;
    setBusy('scan');
    setFailed(null);
    // A new check clears the previous install result so it does not look just finished.
    setProgress(null);
    try {
      const found = await diagnoseAgent(runtimeId);
      if (mine === forgotten.current) {
        setChecks(found);
        onCheckedRef.current?.(found);
      }
    } catch {
      if (mine === forgotten.current) setFailed('check');
    } finally {
      if (mine === forgotten.current) setBusy(null);
    }
  }, [runtimeId, onCheckedRef]);

  const cancelled = useRef(false);
  const [ending, setEnding] = useState(false);
  const cancelSignIn = useCallback(async () => {
    cancelled.current = true;
    setEnding(true);
    try {
      await stopSignIn();
    } catch (error) {
      cancelled.current = false;
      setEnding(false);
      reportWebviewError('unhandledrejection', error);
    }
  }, []);

  const applyChange = useCallback(
    async (busyKey: string, change: () => Promise<AcpCheck[]>, failureOf: (raw: unknown) => 'check' | InstallFailure = () => 'check') => {
      setBusy(busyKey);
      setFailed(null);
      try {
        const after = await change();
        setChecks(after);
        onChanged?.();
        return after;
      } catch (raw) {
        if (!(busyKey === 'login' && cancelled.current)) setFailed(failureOf(raw));
        // It may have changed something before it stopped.
        onChanged?.();
        return null;
      } finally {
        setBusy(null);
      }
    },
    [onChanged],
  );

  const fix = useCallback(
    (checkId: string, way?: SignInWay) => {
      cancelled.current = false;
      setEnding(false);
      setChoosingWay(false);
      return applyChange(checkId, () => repairAgentCheck(runtimeId, checkId, way));
    },
    [applyChange, runtimeId],
  );
  const reset = useCallback(async () => {
    setBusy('reset');
    setFailed(null);
    try {
      setChecks(await resetAgentConnection(runtimeId));
    } catch (raw) {
      const error = clearingErrorOf(raw);
      if (beganDeleting(error)) setChecks(null);
      setFailed(error);
    } finally {
      setBusy(null);
      onChanged?.();
    }
  }, [runtimeId, onChanged]);
  const waitsForKeychain = useKeychainWait(busy === 'reset' && runtimeId === 'claude-acp');

  const signIn = useCallback(async (way: SignInWay): Promise<SignInEnd> => {
    const login = (await fix('login', way))?.find((check) => check.id === 'login');
    if (login && login.state !== 'problem') return 'signedIn';
    return cancelled.current ? 'cancelled' : 'notFinished';
  }, [fix]);

  const forget = useCallback(() => {
    forgotten.current += 1;
    setChecks(null);
    setChoosingWay(false);
    setFailed(null);
    setProgress(null);
    setBusy((current) => (current === 'scan' ? null : current));
  }, []);

  /** Asked only when the tool is missing, so a healthy tool gets no install offer. */
  const [installPlan, setInstallPlan] = useState<string | null>(null);
  const toolMissing = useMemo(
    () => (checks ?? []).some((check) => check.id === 'cli' && check.state === 'problem'),
    [checks],
  );
  useEffect(() => {
    // No synchronous setState in the effect body (a ratchet catches it); a healthy tool hides the
    // plan because the render condition also reads `toolMissing`.
    if (!toolMissing) return;
    let alive = true;
    void agentInstallPlan(runtimeId).then((plan) => {
      if (alive) setInstallPlan(plan);
    });
    return () => {
      alive = false;
    };
  }, [toolMissing, runtimeId]);

  const [nodePlan, setNodePlan] = useState<string | null>(null);
  const launcherMissing = useMemo(
    () => (checks ?? []).some((check) => check.id === 'launcher' && check.state === 'problem'),
    [checks],
  );
  useEffect(() => {
    if (!launcherMissing) return;
    let alive = true;
    void nodeInstallPlan().then((plan) => {
      if (alive) setNodePlan(plan);
    });
    return () => {
      alive = false;
    };
  }, [launcherMissing]);

  const getNode = useCallback(
    () => applyChange('node', () => installManagedNode(runtimeId), installFailureOf),
    [applyChange, runtimeId],
  );
  const install = useCallback(
    () => applyChange('install', () => installAgentCli(runtimeId), installFailureOf),
    [applyChange, runtimeId],
  );

  /** True when an earlier step is blocked; reconnect is hidden then, because rebuilding the config cannot help. */
  const prerequisiteBlocked = useMemo(
    () => (checks ?? []).some((check) => check.blocked),
    [checks],
  );

  /** One cut off partway leaves no check to stand on, and its sentence asks for this press again. */
  const reconnectCutOff = failed !== null && failed !== 'check' && failed.code !== 'install' && beganDeleting(failed);
  const reconnectOffered = reconnectCutOff || (checks !== null && !prerequisiteBlocked);

  const blocked = useMemo(
    () => (checks ?? []).filter((check) => check.state !== 'ok'),
    [checks],
  );

  const scanButton = iconOnly ? (
    <>
      <IconButton
        size="sm"
        tone="secondary"
        hoverInk="strong"
        label={busy === 'scan' ? t('scanning') : t('scan')}
        data-testid="agent-doctor-scan"
        disabled={busy !== null}
        onClick={() => void run()}
      >
        <Stethoscope size={ICON_SIZE.sm} aria-hidden />
      </IconButton>
      {reconnectOffered ? (
        <IconButton
          size="sm"
          tone="secondary"
          hoverInk="strong"
          label={busy === 'reset' ? t('resetting') : t('reset')}
          data-testid="agent-doctor-reset"
          disabled={busy !== null}
          onClick={() => void reset()}
        >
          <RotateCcw size={ICON_SIZE.sm} aria-hidden />
        </IconButton>
      ) : null}
    </>
  ) : (
    <>
    <Chip
      size="lg"
      tone="default"
      hoverInk="strong"
      hoverBorder="strong"
      data-testid="agent-doctor-scan"
      disabled={busy !== null}
      onClick={() => void run()}
      className="shrink-0 border-[color:var(--color-border-soft)]"
    >
      <Stethoscope size={ICON_SIZE.md} aria-hidden />
      {busy === 'scan' ? t('scanning') : t('scan')}
    </Chip>
    {/* Reconnect, not log out of the terminal: it rebuilds only what the app made. Offered only after check results, or it reads as a sign of trouble. */}
    {reconnectOffered ? (
      <Chip
        size="lg"
        tone="default"
        hoverInk="strong"
        hoverBorder="strong"
        data-testid="agent-doctor-reset"
        disabled={busy !== null}
        onClick={() => void reset()}
        className="ml-1.5 shrink-0 border-[color:var(--color-border-soft)]"
      >
        <RotateCcw size={ICON_SIZE.md} aria-hidden />
        {busy === 'reset' ? t('resetting') : t('reset')}
      </Chip>
    ) : null}
    </>
  );

  /**
   * Progress rules: never draw an unknown percentage (npm has no total, so its output line shows
   * instead), and record completion, since a list turning green does not say the press succeeded.
   */
  const percent =
    progress && progress.received !== null
      ? formatDownloadProgress(progress.received, progress.total)
      : null;
  const doneNow = progress?.stage === 'done';
  const installFailure = failed !== null && failed !== 'check' && failed.code === 'install' ? failed : null;
  // The sentence below says the same end once, with its reason.
  const progressRow = progress && !(installFailure && progress.stage === 'failed') ? (
    <div
      data-testid="agent-doctor-progress"
      data-job={progress.job}
      data-stage={progress.stage}
      role="status"
      aria-live="polite"
      className="mb-2 flex min-w-0 flex-col gap-1"
    >
      <p className="flex min-w-0 items-center gap-1.5 break-keep text-label leading-prose text-[color:var(--color-text-secondary)]">
        {doneNow ? (
          <CheckCircle2
            size={ICON_SIZE.sm}
            aria-hidden
            className="shrink-0 text-[color:var(--color-success-text-a90)]"
          />
        ) : null}
        <span className="min-w-0 flex-1">
          {t(`progress.${progress.job}.${progress.stage}`)}
          {/* No total (the npx adapter's size is pinned nowhere): the bytes so far, never a percentage. */}
          {!percent && progress.received !== null && progress.stage === 'downloading' ? (
            <span
              data-testid="agent-doctor-progress-bytes"
              className="ml-1.5 text-[color:var(--color-text-tertiary)]"
            >
              {formatBytes(progress.received)}
            </span>
          ) : null}
          {percent ? (
            <span className="ml-1.5 text-[color:var(--color-text-tertiary)]">
              {percent}
              {progress.total !== null ? (
                <span className="ml-1 text-[color:var(--color-text-quaternary)]">
                  {formatBytes(progress.received ?? 0)} / {formatBytes(progress.total)}
                </span>
              ) : null}
            </span>
          ) : null}
        </span>
      </p>
      {percent ? (
        <span
          data-testid="agent-doctor-progress-bar"
          aria-hidden
          className="block h-1 w-full overflow-hidden rounded-full bg-[color:var(--color-overlay-2)]"
        >
          <span
            className="block h-full rounded-full bg-[color:var(--color-indigo-brand)] transition-transform"
            style={{ transform: `translateX(${Number.parseFloat(percent) - 100}%)` }}
          />
        </span>
      ) : progress.note ? (
        /*
         * Without a percentage, the tool's own line is shown, cut to one line (npm emits hundreds).
         */
        <code
          data-testid="agent-doctor-progress-note"
          className="block min-w-0 truncate text-caption leading-caption text-[color:var(--color-text-quaternary)]"
        >
          {progress.note}
        </code>
      ) : null}
    </div>
  ) : null;

  const result =
    failed || checks || progress || waitsForKeychain ? (
      <div
        data-testid="agent-doctor"
        data-blocked={blocked.length}
        className="mt-1.5 min-w-0 border-t border-[color:var(--color-divider)] pt-2"
      >
        {progressRow}
        {waitsForKeychain ? (
          <p role="status" data-testid="agent-doctor-reset-waiting" className="mb-2 break-keep text-label leading-prose text-[color:var(--color-text-secondary)]">
            {tRemove('waitingKeychain')}
          </p>
        ) : null}
        {/* No `checks` means not measured, not fine: progress alone would render "no problems". */}
        {failed === 'check' ? (
          <p
            data-testid="agent-doctor-failure"
            className="break-keep text-label leading-prose text-[color:var(--color-status-danger)]"
          >
            {t('failed')}
          </p>
        ) : failed?.code === 'install' ? (
          <Failure sentence={t('installFailed')} detail={failed.detail} />
        ) : failed ? (
          <ResetFailure error={failed} agent={installedProgramName(runtimeId)} />
        ) : !checks ? null : blocked.length === 0 ? (
          /* All-clear is one plain sentence with no count (the check count differs per tool). */
          <details data-testid="agent-doctor-all-clear" className="group">
            <summary
              className={controlClass({
                shape: 'link',
                size: 'sm',
                tone: 'muted',
                hoverInk: 'strong',
                className: 'list-none',
              })}
            >
              {t('allClear')}
              <span className="ml-1.5 inline-flex items-center gap-1 text-[color:var(--color-text-quaternary)]">
                {t('whatWeChecked')}
                <ChevronDown
                  size={ICON_SIZE.sm}
                  aria-hidden
                  className="transition-transform group-open:rotate-180"
                />
              </span>
            </summary>
            <ul
              data-testid="agent-doctor-checked-list"
              className="mt-1.5 flex min-w-0 flex-col gap-1"
            >
              {(checks ?? []).map((check) => (
                <li
                  key={check.id}
                  className="break-keep pl-3.5 text-label leading-prose text-[color:var(--color-text-quaternary)]"
                >
                  {t(`check.${check.id}`)}
                </li>
              ))}
            </ul>
          </details>
        ) : (
          <ul data-testid="agent-doctor-checks" className="flex min-w-0 flex-col gap-1.5">
            {blocked.map((check) => (
              <li
                key={check.id}
                data-testid={`agent-doctor-check-${check.id}`}
                data-state={check.state}
                className="flex min-w-0 flex-wrap items-start gap-x-2 gap-y-1 break-keep text-label leading-prose"
              >
                <span
                  aria-hidden
                  className={`mt-[0.45em] size-1.5 shrink-0 rounded-full ${
                    check.state === 'problem'
                      ? 'bg-[color:var(--color-status-danger)]'
                      : 'bg-[color:var(--color-text-quaternary)]'
                  }`}
                />
                <span className="min-w-0 flex-1 text-[color:var(--color-text-secondary)]">
                  {t(`check.${check.id}`)}
                  <span className="ml-1.5 text-[color:var(--color-text-quaternary)]">
                    {t(`state.${check.state}`)}
                  </span>
                </span>
                {check.state === 'problem' && check.fixable ? (
                  <Chip
                    size="sm"
                    tone="accent"
                    data-testid={`agent-doctor-fix-${check.id}`}
                    disabled={busy !== null || (check.id === 'login' && choosingWay)}
                    onClick={() => {
                      if (check.id === 'login') setChoosingWay(true);
                      else void fix(check.id);
                    }}
                    className="shrink-0 border-[color:var(--color-indigo-a46)] bg-[color:var(--color-indigo-a16)] hover:bg-[color:var(--color-indigo-a24)]"
                  >
                    {check.id === 'login'
                      ? busy === check.id && !ending
                        ? t('signingIn')
                        : t('signIn')
                      : busy === check.id
                        ? t('fixing')
                        : t('fix')}
                  </Chip>
                ) : null}
                {check.id === 'login' && busy === 'login' ? (
                  <Chip
                    size="sm"
                    tone="default"
                    hoverInk="strong"
                    hoverBorder="strong"
                    data-testid="agent-doctor-cancel-sign-in"
                    disabled={ending}
                    onClick={() => void cancelSignIn()}
                    className="shrink-0 border-[color:var(--color-border-soft)]"
                  >
                    {tSignIn(ending ? 'stopping' : 'stop')}
                  </Chip>
                ) : null}
                {check.id === 'login' && check.state === 'problem' && check.fixable ? (
                  <span
                    data-testid="agent-doctor-next-login-sign-in"
                    className="w-full basis-full break-keep pl-3.5 text-label leading-prose text-[color:var(--color-text-quaternary)]"
                  >
                    {t('signInHint')}
                  </span>
                ) : null}
                {check.id === 'login' && check.state === 'problem' && check.fixable && choosingWay ? (
                  <div className="w-full basis-full pl-3.5 pt-1">
                    <SignInWays
                      disabled={busy !== null}
                      onChoose={(way) => {
                        if (pressSignIn?.current) pressSignIn.current(way);
                        else void fix('login', way);
                      }}
                    />
                  </div>
                ) : null}
                {check.id === 'cli' && check.state === 'problem' && toolMissing && installPlan ? (
                  <span
                    data-testid="agent-doctor-install-plan"
                    className="w-full basis-full min-w-0 rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)] p-2.5"
                  >
                    <span className="block break-keep text-label leading-prose text-[color:var(--color-text-tertiary)]">
                      {t('installPlanTitle')}
                    </span>
                    {/* The command overflows the pane and its path contains a space, so `break-all`; a horizontal scroll would hide what will run. */}
                    <code className="mt-1 block min-w-0 break-all whitespace-pre-wrap text-caption leading-caption text-[color:var(--color-text-secondary)]">
                      {installPlan}
                    </code>
                    <span className="mt-1.5 block break-keep text-caption leading-caption text-[color:var(--color-text-quaternary)]">
                      {t('installPlanNote')}
                    </span>
                    <span className="mt-2 block">
                      <Chip
                        size="sm"
                        tone="accent"
                        data-testid="agent-doctor-install"
                        disabled={busy !== null}
                        onClick={() => void install()}
                        className="border-[color:var(--color-indigo-a46)] bg-[color:var(--color-indigo-a16)] hover:bg-[color:var(--color-indigo-a24)]"
                      >
                        {busy === 'install' ? t('installing') : t('install')}
                      </Chip>
                    </span>
                  </span>
                ) : null}
                {check.id === 'launcher' && check.state === 'problem' && launcherMissing && nodePlan ? (
                  <span
                    data-testid="agent-doctor-node-plan"
                    className="w-full basis-full min-w-0 rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)] p-2.5"
                  >
                    <span className="block break-keep text-label leading-prose text-[color:var(--color-text-tertiary)]">
                      {t('nodePlanTitle')}
                    </span>
                    <code className="mt-1 block min-w-0 break-all whitespace-pre-wrap text-caption leading-caption text-[color:var(--color-text-secondary)]">
                      {nodePlan}
                    </code>
                    <span className="mt-1.5 block break-keep text-caption leading-caption text-[color:var(--color-text-quaternary)]">
                      {t('nodePlanNote')}
                    </span>
                    <span className="mt-2 block">
                      <Chip
                        size="sm"
                        tone="accent"
                        data-testid="agent-doctor-install-node"
                        disabled={busy !== null}
                        onClick={() => void getNode()}
                        className="border-[color:var(--color-indigo-a46)] bg-[color:var(--color-indigo-a16)] hover:bg-[color:var(--color-indigo-a24)]"
                      >
                        {busy === 'node' ? t('installingNode') : t('installNode')}
                      </Chip>
                    </span>
                  </span>
                ) : null}
                {/*
                  Where the app cannot fix it, say what the person should do, or it is a dead end.
                  Only when the app has no install path, so it never contradicts the install button.
                */}
                {check.state === 'problem' &&
                !check.fixable &&
                NEXT_STEP.has(check.id) &&
                !(check.id === 'cli' && installPlan) &&
                !(check.id === 'launcher' && nodePlan) ? (
                  <span
                    data-testid={`agent-doctor-next-${check.id}`}
                    className="w-full basis-full break-keep pl-3.5 text-label leading-prose text-[color:var(--color-text-quaternary)]"
                  >
                    {t(`next.${check.id}`)}
                  </span>
                ) : null}
              </li>
            ))}
            {(checks?.length ?? 0) > blocked.length ? (
              <li
                data-testid="agent-doctor-rest"
                className="break-keep pl-3.5 text-label leading-prose text-[color:var(--color-text-quaternary)]"
              >
                {t('restFine')}
              </li>
            ) : null}
          </ul>
        )}
      </div>
    ) : null;

  return {
    scanButton,
    /** What Reconnect ends, to stand beside it; null while it is not on screen. */
    resetNote:
      !reconnectOffered
        ? null
        : t(checks?.some((check) => check.id === 'login' && check.detail === 'app') ? 'resetNote' : 'resetNoteChats'),
    result,
    scan: run,
    scanning: busy === 'scan',
    /** The `login` fix without a scan first: the row already knows the folder is signed out. Answers how it ended. */
    signIn,
    /** Drops the last check, once what it found may no longer hold. */
    forget,
    signingIn: busy === 'login',
    /** Ends the sign-in that waits, wherever it was started; only a press may, never an automatic start. */
    cancelSignIn,
    endingSignIn: ending && busy === 'login',
    reconnecting: busy === 'reset',
  };
}

function installFailureOf(raw: unknown): InstallFailure {
  return { code: 'install', detail: raw instanceof Error ? raw.message : String(raw) };
}

function ResetFailure({ error, agent }: { error: ClearingError; agent: string }) {
  const t = useTranslations('acpChat.doctor');
  const sentence = () => {
    switch (error.code) {
      case 'busy':
        return t('resetBusy', { agent, folder: error.folder });
      case 'installing':
        return t('resetInstalling', { agent: installedProgramName(error.runtimeId) });
      case 'chatStillRunning':
        return t('resetFailedChat');
      case 'signInKept':
        return t(error.by === 'keychain' ? 'resetFailedKeychain' : 'resetFailed');
      case 'leftBehind':
      case 'failed':
      case 'unsupported':
        return t('resetFailed');
    }
  };
  return <Failure sentence={sentence()} detail={'detail' in error ? error.detail : null} code={error.code} refused={isRefusal(error)} />;
}

function Failure({ sentence, detail, code, refused = false }: { sentence: string; detail: string | null; code?: ClearingError['code']; refused?: boolean }) {
  const t = useTranslations('acpChat.trouble');
  return (
    <div className="grid min-w-0 gap-1">
      <p
        role="alert"
        data-testid="agent-doctor-failure"
        data-reset-error={code}
        className={`break-keep [overflow-wrap:anywhere] text-label leading-prose ${refused ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-status-danger)]'}`}
      >
        {sentence}
      </p>
      <FailureDetails label={t('details')} raw={detail} />
    </div>
  );
}
