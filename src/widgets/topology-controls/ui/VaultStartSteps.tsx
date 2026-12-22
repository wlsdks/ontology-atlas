import { useMemo, useState } from "react";
import { useTranslations } from "use-intl";
import { OntologyMapKindGlyph } from "@/shared/ui/ontology-node/map-kind-glyph";
import { useOntologyKindLabel } from "@/entities/ontology-class";
import {
  Cable,
  CircleAlert,
  ClipboardCopy,
  FileText,
  MessageSquare,
  Plus,
  Sparkles,
} from "lucide-react";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { useDelayedVisible } from "@/shared/lib/render-timing/use-presence";
import { useCopyFeedback } from "@/shared/lib/clipboard/use-copy-feedback";
import { Chip } from "@/shared/ui";
import { controlClass } from "@/shared/ui/control-class";
import { useReachedStartStep } from "../model/start-steps-memory";
import { MapStartStage } from "./MapStartStage";

/**
 * The first steps after a folder opens, one at a time with an explanation. It blocks nothing (every
 * step can be skipped, the last one ends the card). Creation waits for success.
 */

export type StartStepId = "documents" | "agent" | "analyze" | "starter" | "manual";

export interface VaultStartStepsProps {
  /** The open folder's path, under which the step reached is kept. */
  folderRoot: string | null;
  agentConnected?: boolean;
  /** Whether an in-app agent can answer is still being read; the order of the steps waits for it. */
  agentPending?: boolean;
  /** The documents of a folder of plain notes; 0 when the folder has none, or already has concepts. */
  documentCount?: number;
  onOpenDocuments?: () => void;
  onOpenAgentConnect?: (() => void) | null;
  onSendAnalyzeToAgent?: (() => void) | null;
  analyzePrompt: string;
  /** Create skeleton documents plus the connection config in an empty folder. null when documents already exist. */
  onScaffoldStarter?: (() => Promise<boolean>) | null;
  scaffolding?: boolean;
  scaffoldFailed?: boolean;
  onCreateNode: (kind: "project" | "domain") => void;
  onFinish?: () => void;
  indexExpanded?: boolean;
  /**
   * Makes this folder an organization folder; passed only for a folder with no map, wiki or
   * organization yet, where notes may have been opened as if they were code.
   */
  onUseAsOrganization?: (() => void) | null;
  organizationBusy?: boolean;
}

const STEP_ORDER: readonly StartStepId[] = ["documents", "agent", "analyze", "starter", "manual"];

/** A line under the step's body that offers something other than the step. */
const ASIDE_CLASS = "mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-1 break-keep text-label leading-label text-[color:var(--color-text-quaternary)]";

export function VaultStartSteps({
  folderRoot,
  agentConnected = false,
  agentPending = false,
  documentCount = 0,
  onOpenDocuments,
  onOpenAgentConnect = null,
  onSendAnalyzeToAgent = null,
  analyzePrompt,
  onScaffoldStarter = null,
  scaffolding = false,
  scaffoldFailed = false,
  onCreateNode,
  onFinish,
  indexExpanded = false,
  onUseAsOrganization = null,
  organizationBusy = false,
}: VaultStartStepsProps) {
  const t = useTranslations("topology.startSteps");
  const kindLabel = useOntologyKindLabel();
  const { state: copyState, copy: copyPrompt } = useCopyFeedback();
  // Held by name: an agent found while the card is open changes the order, never the step being read.
  const [keptStep, keepStep] = useReachedStartStep(folderRoot, STEP_ORDER);
  const [movedTo, setMovedTo] = useState<StartStepId | null>(null);
  const stepId = movedTo ?? keptStep;
  const setStepId = (step: StartStepId) => {
    setMovedTo(step);
    keepStep(step);
  };
  const [acted, setActed] = useState<ReadonlySet<StartStepId>>(new Set());

  /**
   * An agent in the app comes first, one press from the first map: its analysis reads the code and
   * documents. Without one the notes already here are named first, so they are never called an empty
   * folder, and connecting an agent comes before the analysis it would run.
   */
  const steps = useMemo<StartStepId[]>(
    () => [
      ...(documentCount > 0 && !onSendAnalyzeToAgent ? (["documents"] as const) : []),
      ...(onSendAnalyzeToAgent || agentConnected ? [] : (["agent"] as const)),
      "analyze",
      onScaffoldStarter ? "starter" : "manual",
    ],
    [agentConnected, documentCount, onScaffoldStarter, onSendAnalyzeToAgent],
  );
  // A step answered while it was open leaves the list; the card goes on to the next one, never back.
  const reached = stepId === null ? 0 : steps.findIndex((step) => STEP_ORDER.indexOf(step) >= STEP_ORDER.indexOf(stepId));
  const index = reached === -1 ? steps.length - 1 : reached;

  const checkingShown = useDelayedVisible(agentPending);
  const scaffoldActive = scaffolding || scaffoldFailed;
  const current = scaffoldActive ? "starter" : steps[index];
  const isLast = index >= steps.length - 1;

  const advance = () => {
    if (isLast) {
      onFinish?.();
      return;
    }
    setStepId(steps[index + 1]);
  };

  // Atlas cannot see a connection made in a terminal, so that step and the notes only lead on.
  const currentDone = current === "agent" || current === "documents" || acted.has(current);

  const body = scaffoldFailed ? t("starter.failedBody") :
    current === "documents"
      ? t("documents.body")
      : current === "agent"
      ? t("agent.body")
      : current === "analyze"
        ? onSendAnalyzeToAgent
          ? t("analyze.bodyAgent")
          : t("analyze.bodyCopy")
        : current === "starter"
          ? t("starter.body")
          : t("manual.body");

  const title = scaffoldFailed ? t("starter.failedTitle") :
    current === "documents"
      ? t("documents.title", { count: documentCount })
      : current === "agent"
      ? t("agent.title")
      : current === "analyze"
        ? t("analyze.title")
        : current === "starter"
          ? t("starter.title")
          : t("manual.title");

  const primary = (() => {
    if (current === "documents") {
      return {
        label: t("documents.cta"),
        icon: <FileText size={ICON_SIZE.sm} aria-hidden />,
        testId: "start-step-cta-documents",
        disabled: false,
        run: () => onOpenDocuments?.(),
      };
    }
    if (current === "agent") {
      return {
        // It leaves for the MCP screen, which holds the command or file each agent needs.
        label: t("agent.cta"),
        icon: <Cable size={ICON_SIZE.sm} aria-hidden />,
        testId: "start-step-cta-agent",
        disabled: onOpenAgentConnect === null,
        run: () => {
          onOpenAgentConnect?.();
          advance();
        },
      };
    }
    if (current === "analyze") {
      if (onSendAnalyzeToAgent) {
        return {
          label: t("analyze.ctaAgent"),
          icon: <MessageSquare size={ICON_SIZE.sm} aria-hidden />,
          testId: "start-step-cta-analyze",
          disabled: false,
          run: () => {
            onSendAnalyzeToAgent();
            advance();
          },
        };
      }
      return {
        // A copy can fail on clipboard permission; failure is reported and does not advance.
        label:
          copyState === "failed"
            ? t("analyze.ctaFailed")
            : copyState === "copied"
              ? t("analyze.ctaCopied")
              : t("analyze.ctaCopy"),
        icon:
          copyState === "failed" ? (
            <CircleAlert size={ICON_SIZE.sm} aria-hidden />
          ) : (
            <ClipboardCopy size={ICON_SIZE.sm} aria-hidden />
          ),
        testId: "start-step-cta-analyze",
        disabled: false,
        /*
         * The one step that does not advance, so the person sees Copied before leaving; the
         * secondary button becomes Next.
         */
        run: () => {
          void copyPrompt(analyzePrompt).then((ok) => {
            if (ok) setActed((previous) => new Set(previous).add("analyze"));
          });
        },
      };
    }
    if (current === "starter") {
      return {
        label: scaffolding ? t("starter.ctaBusy") : scaffoldFailed ? t("starter.ctaRetry") : t("starter.cta"),
        icon: <Sparkles size={ICON_SIZE.sm} aria-hidden />,
        testId: "start-step-cta-starter",
        disabled: scaffolding,
        run: async () => {
          if (await onScaffoldStarter?.()) onFinish?.();
        },
      };
    }
    return {
      label: t("manual.cta"),
      icon: <Plus size={ICON_SIZE.sm} aria-hidden />,
      testId: "start-step-cta-manual",
      disabled: false,
      run: () => {
        onCreateNode("project");
        advance();
      },
    };
  })();

  if (agentPending && !scaffoldActive) {
    return checkingShown ? (
      <MapStartStage data-index-reserved={indexExpanded ? "true" : "false"} showArt>
        <p role="status" data-testid="start-step-checking" className="text-center text-body text-[color:var(--color-text-tertiary)]">{t("checking")}</p>
      </MapStartStage>
    ) : null;
  }

  return (
    /*
     * Centred in the window, not in what is left of it; INDEX may pass beneath the left edge. A
     * failed starter may have drawn part of a map, so the constellation does not promise one over it.
     */
    <MapStartStage data-index-reserved={indexExpanded ? "true" : "false"} showArt={!scaffoldFailed}>
      <div
        data-testid="vault-start-steps"
        data-step={current}
        data-step-index={index}
        data-step-total={steps.length}
        role="status"
        aria-label={t("title")}
        aria-live="polite"
        className="pointer-events-auto w-[min(480px,calc(100vw-2rem))] rounded-card border border-[color:var(--color-divider)] bg-[color:var(--color-panel)] px-5 py-5 shadow-[var(--shadow-elevation-1)]"
      >
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="min-w-0 break-keep text-title font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]">
            {title}
          </h2>
          {!scaffoldActive ? <span
            data-testid="start-step-progress"
            className="shrink-0 font-mono text-label tabular-nums text-[color:var(--color-text-quaternary)]"
          >
            {t("progress", { current: index + 1, total: steps.length })}
          </span> : null}
        </div>
        <p
          data-testid={scaffoldFailed ? "start-step-scaffold-error" : "start-step-body"}
          role={scaffoldFailed ? "alert" : undefined}
          className="mt-2 break-keep text-body leading-body text-[color:var(--color-text-tertiary)]"
        >
          {body}
        </p>
        {documentCount > 0 && current === "analyze" && !steps.includes("documents") ? (
          <p data-testid="start-step-documents" className={ASIDE_CLASS}>
            <span>{t("documents.title", { count: documentCount })}</span>
            <button
              type="button"
              data-testid="start-step-open-documents"
              onClick={onOpenDocuments}
              className={controlClass({ shape: "link", tone: "secondary", hoverInk: "strong" })}
            >
              {t("documents.cta")}
            </button>
          </p>
        ) : null}
        {onUseAsOrganization && index === 0 && !scaffoldActive ? (
          <p data-testid="start-step-organization" className={ASIDE_CLASS}>
            <span>{t("organizationAsk")}</span>
            <button
              type="button"
              data-testid="start-step-use-organization"
              disabled={organizationBusy}
              aria-busy={organizationBusy || undefined}
              onClick={onUseAsOrganization}
              className={controlClass({ shape: "link", tone: "secondary", hoverInk: "strong" })}
            >
              {t("organizationUse")}
            </button>
          </p>
        ) : null}
        {current === "analyze" ? (
          <ul
            data-testid="start-step-kind-preview"
            className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5"
          >
            {(["project", "domain", "capability", "element"] as const).map((kind) => (
              <li key={kind} className="flex items-center gap-1.5">
                <OntologyMapKindGlyph kind={kind} size={13} />
                <span className="text-label leading-label text-[color:var(--color-text-quaternary)]">
                  {kindLabel(kind)}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {index > 0 && !scaffoldActive ? (
            <Chip
              size="md"
              tone="secondary"
              hoverInk="strong"
              hoverSurface="lift"
              data-testid="start-step-back"
              onClick={() => setStepId(steps[index - 1])}
            >
              {t("back")}
            </Chip>
          ) : null}
          {/* An agent is one way to start, so making the first concept here never waits behind its steps. */}
          {current !== "manual" ? (
            <Chip
              size="md"
              tone="secondary"
              hoverInk="strong"
              hoverSurface="lift"
              data-testid="start-step-by-hand"
              disabled={scaffolding}
              onClick={() => onCreateNode("project")}
            >
              {t("byHand")}
            </Chip>
          ) : null}
          <span className="ml-auto flex flex-wrap items-center justify-end gap-2">
            <Chip
              size="md"
              tone="secondary"
              hoverInk="strong"
              hoverSurface="lift"
              data-testid="start-step-skip"
              disabled={scaffolding}
              onClick={scaffoldFailed ? onFinish : advance}
            >
              {currentDone ? t("next") : t("skip")}
            </Chip>
            {/*
             * One indigo fill per screen, on the current primary. The hover is hand-written because
             * the value layer's `hoverSurface` has only the neutral `lift` step.
             */}
            <Chip
              size="lg"
              tone="accent"
              data-testid={primary.testId}
              disabled={primary.disabled}
              onClick={primary.run}
              className="shrink-0 border-[color:var(--color-indigo-a46)] bg-[color:var(--color-indigo-a16)] font-[var(--font-weight-signature)] hover:bg-[color:var(--color-indigo-a24)]"
            >
              {primary.icon}
              {primary.label}
            </Chip>
          </span>
        </div>
      </div>
    </MapStartStage>
  );
}
