import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { useTranslations } from "use-intl";

import { useWaitedLabel } from "@/features/work-run";
import { cn } from "@/shared/lib/cn";
import { josa } from "@/shared/lib/locale-text/ko-josa";
import { useHeldValue, usePanelPresence } from "@/shared/lib/render-timing/use-presence";
import { usePrefersReducedMotion } from "@/shared/lib/render-timing/use-prefers-reduced-motion";
import { holdFor } from "@/shared/lib/scheduling/delays";
import { MOTION } from "@/shared/motion";
import { Button, Tooltip, controlClass } from "@/shared/ui";
import { RunningRing } from "@/shared/ui/agent-dock/chat-tool-row";
import type { ReaderCitation } from "@/shared/ui/citation/citation-popover";
import { DocumentBand, DocumentBandFold } from "@/widgets/docs-vault";

import { answerNews, newsSource, type AnswerBandState } from "../../model/questions/answer-band";
import { AgentDoor } from "../agent/AgentDoor";
import { AnswerSentence } from "./AnswerSentence";

export interface AnswerBandActs {
  /** Has the agent write the answer again; null where no agent can. */
  onRewrite: (() => void) | null;
  /** The app has no agent, so its page stands where the press would. */
  agentDoor: boolean;
  /** The agent is at other work, so the press waits. */
  busy: boolean;
  /** Null while the conversation stands beside the page with a Stop of its own. */
  onStop: (() => void) | null;
  onUse: () => void;
  onKeep: () => void;
  onSeeSaved: () => void;
  onSeeDraft: () => void;
  onOpenCurrent: (slug: string) => void;
}

interface Drawn extends AnswerBandActs {
  pageTitle: (slug: string) => string;
  knownOriginalPaths: ReadonlySet<string>;
  onCitationPress: (citation: ReaderCitation, button: HTMLButtonElement) => void;
}

/** Names two, then counts the rest. */
const NAMES_SHOWN = 2;
const FADE_MS = MOTION.fast.duration * 1000;

/**
 * The one band over a saved answer: what moved since it was written, the new answer on its way, the two
 * first sentences side by side and the choice between them. Every state but the choice is one height,
 * so the press that starts it moves nothing on the page.
 */
export function AnswerBand({ state, bandRef, ...drawn }: Drawn & {
  /** Keep it stable: a new `kind` is what the words cross-fade on. */
  state: AnswerBandState | null;
  bandRef?: Ref<HTMLDivElement>;
}) {
  const t = useTranslations("library");
  const shown = useHeldValue(state, state?.kind);
  const { mounted, exiting } = usePanelPresence(state !== null);
  const leaving = useLeavingState(shown);
  const hostRef = useSettledHeight(shown?.kind ?? null);
  const heldFocus = useRef(false);
  const kind = state?.kind ?? null;
  // The pressed button leaves with its state; the band takes the focus it held.
  useLayoutEffect(() => {
    const active = document.activeElement;
    if (heldFocus.current && (active === document.body || active?.closest("[inert]"))) hostRef.current?.focus({ preventScroll: true });
  }, [hostRef, kind]);
  if (!shown || !mounted) return null;
  const isTall = shown.kind === "ready";
  return (
    <DocumentBandFold exiting={exiting}>
      <div ref={bandRef} className="pt-6">
        <DocumentBand className="overflow-hidden p-0 @max-[37rem]:p-0">
          <div
            ref={hostRef}
            tabIndex={-1}
            data-testid="answer-band"
            data-state={shown.kind}
            role="group"
            aria-label={t("answers.evidence")}
            onFocus={() => { heldFocus.current = true; }}
            onBlur={(event) => { if (event.relatedTarget) heldFocus.current = false; }}
            className="grid grid-cols-1 focus-visible:outline-none"
          >
            {leaving ? (
              <div key={leaving.kind} inert aria-hidden className={cn(CELL, "opacity-0 starting:opacity-100", FADE)}>
                <BandBody state={leaving} {...drawn} />
              </div>
            ) : null}
            <div
              key={shown.kind}
              className={cn(
                CELL,
                leaving && "opacity-100 starting:opacity-0",
                isTall ? "transition-opacity delay-[var(--motion-settle)] duration-[var(--motion-base)] ease-[var(--motion-ease)] motion-reduce:transition-none" : FADE,
              )}
            >
              <BandBody state={shown} {...drawn} />
            </div>
          </div>
        </DocumentBand>
      </div>
      <p role="status" aria-live="polite" className="sr-only">{kind === "writing" ? t(`answers.band.writing.${writingKey(state)}`) : kind === "ready" ? t("answers.band.arrived") : ""}</p>
    </DocumentBandFold>
  );
}

const CELL = "col-start-1 row-start-1 min-w-0";
const FADE = "transition-opacity duration-[var(--motion-fast)] ease-[var(--motion-ease)] motion-reduce:transition-none";

function writingKey(state: AnswerBandState | null): "arrived" | "other" {
  return state?.kind === "writing" && (state.asks?.arrived.length ?? 0) > 0 ? "arrived" : "other";
}

/** The state before this one, for as long as its words take to fade. */
function useLeavingState(state: AnswerBandState | null): AnswerBandState | null {
  const [swap, setSwap] = useState<{ now: AnswerBandState | null; leaving: AnswerBandState | null }>({ now: state, leaving: null });
  if (swap.now !== state) setSwap({ now: state, leaving: swap.now?.kind === state?.kind ? swap.leaving : swap.now });
  useEffect(() => {
    if (swap.leaving === null) return;
    return holdFor(() => setSwap((current) => ({ ...current, leaving: null })), FADE_MS);
  }, [swap.leaving]);
  return swap.now === state ? swap.leaving : null;
}

/** Grows and shrinks the box from the height it last had whenever `token` changes. */
function useSettledHeight(token: string | null) {
  const reduced = usePrefersReducedMotion();
  const hostRef = useRef<HTMLDivElement>(null);
  const heightRef = useRef<number | null>(null);
  useLayoutEffect(() => {
    const host = hostRef.current;
    const from = heightRef.current;
    heightRef.current = host?.offsetHeight ?? null;
    const to = heightRef.current;
    if (!host || from === null || to === null || from === to || reduced || typeof host.animate !== "function") return;
    const run = host.animate([{ height: `${from}px` }, { height: `${to}px` }], {
      duration: MOTION.settle.duration * 1000, easing: `cubic-bezier(${MOTION.settle.ease.join(",")})`,
    });
    return () => run.cancel();
  }, [reduced, token]);
  return hostRef;
}

function BandBody({ state, ...drawn }: Drawn & { state: AnswerBandState }) {
  if (state.kind === "ready") return <ReadyBody ready={state.ready} {...drawn} />;
  return <OneRow state={state} {...drawn} />;
}

type RowState = Exclude<AnswerBandState, { kind: "ready" }>;

function OneRow({ state, ...acts }: Drawn & { state: RowState }) {
  const t = useTranslations("library");
  const { pageTitle } = acts;
  const act = <RowAct state={state} {...acts} />;
  switch (state.kind) {
    case "asks": {
      const news = answerNews(state.asks, pageTitle);
      const isMixed = news.length > 1;
      const namesOf = (names: readonly string[], shown: number) => {
        const listed = names.slice(0, shown).join(", ");
        return names.length > shown ? t("answers.band.names", { names: listed, count: names.length - shown }) : listed;
      };
      return (
        <Row sentence={t(`answers.band.asks.${isMixed ? "mixed" : news[0]!.kind}`)} act={act} titles={news.flatMap(({ names }) => names)}
          line={news.map(({ kind, names }) => isMixed ? t(`answers.band.moved.${kind}`, { names: namesOf(names, 1) }) : namesOf(names, NAMES_SHOWN)).join(" · ")} />
      );
    }
    case "writing":
      return <Row sentence={t(`answers.band.writing.${writingKey(state)}`)} line={<WrittenFor since={state.startedAt} />} act={act} isRunning />;
    case "waits": {
      const { sentences } = state.ready.draft;
      return <Row sentence={t("answers.replaced")} act={act}
        line={sentences ? t("answers.band.waitsLine", { answer: plain(sentences.after) }) : t("answers.band.waitsSame")} />;
    }
    case "failed":
      return <Row sentence={t("answers.band.failed")} line={t("answers.band.failedLine", { reason: state.reason })} act={act} failure={state.detail ?? ""} />;
    case "stopped":
      return <Row sentence={t("answers.band.stopped")} line={t("answers.band.stoppedLine")} act={act} />;
    case "replaced":
      return <Row sentence={t("answers.replaced")} line={t("answers.currentSays", { answer: state.says })} act={act} />;
  }
}

/** A sentence without its citations, where a line names an answer rather than showing its evidence. */
const plain = (sentence: string) => sentence.replace(/\s*\[\[[^\]]+\]\]/g, "").replace(/[*_`]/g, "").trim();

function WrittenFor({ since }: { since: number }) {
  const t = useTranslations("library");
  const elapsed = useWaitedLabel(since) ?? "";
  return <span className="tabular-nums">{t("answers.band.writingLine", { elapsed })}</span>;
}

/** 62px for one line of each; a reason that needs more room takes it. */
function Row({ sentence, line, titles = [], act, isRunning = false, failure }: {
  sentence: string;
  line: ReactNode;
  /** Everything the line stands for, on hover. */
  titles?: readonly string[];
  act: ReactNode;
  isRunning?: boolean;
  /** What a developer reads of a failure; the person reads the line. */
  failure?: string;
}) {
  return (
    <div className="flex min-h-15.5 items-center gap-4 px-10 @max-[37rem]:px-8 py-2">
      <div className="min-w-0 flex-1 break-keep" role={failure === undefined ? undefined : "alert"} data-failure-detail={failure || undefined}>
        <p className="flex items-center gap-2 text-body-lg leading-body text-[color:var(--color-text-primary)]">
          {isRunning ? <RunningRing /> : null}
          <span className="min-w-0">{sentence}</span>
        </p>
        <p title={titles.length > 0 ? titles.join("\n") : undefined} className={cn("text-label leading-body text-[color:var(--color-text-tertiary)]", failure === undefined && "truncate")}>
          {line}
        </p>
      </div>
      {act}
    </div>
  );
}

function RowAct({ state, onRewrite, agentDoor, busy, onStop, onSeeDraft, onOpenCurrent }: Drawn & { state: RowState }) {
  const t = useTranslations("library");
  switch (state.kind) {
    case "replaced":
      return <Act testId="answer-open-current" onPress={() => onOpenCurrent(state.slug)}>{t("answers.openCurrent")}</Act>;
    case "waits":
      return <Act testId="answer-see-draft" onPress={onSeeDraft}>{t("answers.band.seeNew")}</Act>;
    case "writing":
      return onStop ? <Act testId="answer-refresh-stop" onPress={onStop}>{t("answers.band.stop")}</Act> : null;
    case "asks":
    case "failed":
    case "stopped": {
      if (!onRewrite) return agentDoor ? <AgentDoor testId="answer-refresh-blocked-door" /> : null;
      const label = { asks: t("answers.refresh"), failed: t("answers.band.retry"), stopped: t("answers.band.again") }[state.kind];
      const press = <Act testId="answer-refresh-start" onPress={onRewrite} disabled={busy}>{label}</Act>;
      return busy ? <Tooltip content={t("answers.band.busy")}>{press}</Tooltip> : press;
    }
  }
}

function Act({ testId, onPress, disabled, children }: { testId: string; onPress: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <Button size="sm" variant="outline" data-testid={testId} disabled={disabled} onClick={onPress} className="flex-none">
      {children}
    </Button>
  );
}

function ReadyBody({ ready, onRewrite, busy, onUse, onKeep, onSeeSaved, knownOriginalPaths, onCitationPress }: Drawn & {
  ready: Extract<AnswerBandState, { kind: "ready" }>["ready"];
}) {
  const t = useTranslations("library");
  const { draft, asks, saving, error, outdated } = ready;
  const { sentences } = draft;
  const source = newsSource(asks);
  const read = source === null ? t("answers.band.rewrote.other") : t.rich(`answers.band.rewrote.${source.kind}`, {
    name: source.name,
    josa: josa(source.name, "object"),
    strong: (chunks) => <strong className="font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{chunks}</strong>,
  });
  const cited = { knownOriginalPaths, onCitationPress };
  return (
    <div className="break-keep px-10 @max-[37rem]:px-8 pt-6 pb-5">
      {sentences ? (
        <>
          <p data-testid="answer-band-read" className="text-body leading-body text-[color:var(--color-text-secondary)]">{read}</p>
          <dl className="mt-3.5 grid grid-cols-[52px_minmax(0,1fr)] gap-x-3 gap-y-3 [&_dt]:text-label [&_dt]:text-[color:var(--color-text-tertiary)]">
            <dt className="leading-body-lg">{t("answers.band.before")}</dt>
            <dd data-testid="answer-band-before" className="line-clamp-3 text-body-lg leading-body-lg text-[color:var(--color-text-tertiary)]">
              <AnswerSentence text={sentences.before} {...cited} />
            </dd>
            <dt className="leading-title">{t("answers.band.after")}</dt>
            <dd data-testid="answer-band-after" className="line-clamp-3 text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
              <AnswerSentence text={sentences.after} {...cited} />
            </dd>
          </dl>
        </>
      ) : (
        <>
          <p className="text-body-lg leading-body text-[color:var(--color-text-primary)]">{t(source?.kind === "arrived" ? "answers.band.sameNew" : "answers.band.same")}</p>
          <p data-testid="answer-band-same" className="mt-0.5 text-label leading-body text-[color:var(--color-text-tertiary)]">
            {source ? `${source.name}. ` : ""}{t("answers.band.sameLine")}
          </p>
        </>
      )}
      {error ? (
        <p role="alert" data-testid="answer-band-error" data-failure-detail={error.detail ?? undefined} className="mt-3.5 text-body leading-body text-[color:var(--color-danger-text)]">
          {error.sentence}
        </p>
      ) : null}
      <div className="mt-4.5 flex flex-wrap items-center gap-1">
        {/* What it was compared with is gone, so using it would drop words nobody has seen. */}
        {outdated && onRewrite ? (
          <Button size="sm" variant="primary" data-testid="answer-refresh-start" disabled={busy} onClick={onRewrite}>{t("answers.band.again")}</Button>
        ) : (
          <Button size="sm" variant="primary" data-testid="answer-use-new" busy={saving} disabled={outdated} onClick={onUse}>{t("answers.band.use")}</Button>
        )}
        <Button size="sm" variant="ghost" data-testid="answer-keep-saved" disabled={saving} onClick={onKeep}>{t("answers.band.keep")}</Button>
        <button
          type="button"
          data-testid="answer-see-saved"
          onClick={onSeeSaved}
          className={controlClass({ shape: "link", tone: "secondary", hoverInk: "strong", className: "ml-auto text-label underline decoration-[color:var(--color-border-strong)] underline-offset-4" })}
        >
          {t("answers.band.seeBefore")}
        </button>
      </div>
      <p className="mt-2.5 text-label leading-body text-[color:var(--color-text-tertiary)]">{t("answers.band.useNote")}</p>
    </div>
  );
}
