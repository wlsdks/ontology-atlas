import { act, cleanup, fireEvent, render as renderUi, screen, within } from "@testing-library/react";
import { answerAskedClose } from "@/shared/lib/navigation/unsaved-text";
import { waitFor } from "@/tests/helpers/wait-for";
import { IntlProvider } from "use-intl";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { docsVaultAddress } from "@/entities/docs-vault";
import { topologyMeaningEditorNodeAddress } from "@/entities/knowledge-graph";
import { VaultConflictError } from "@/entities/vault-session";
import type { AppAddress } from "@/shared/lib/navigation/app-address";
import type { ProjectSourceView } from "@/shared/lib/project-source/project-source-protocol";
import { OntologyMapDetailPanel } from "./OntologyMapDetailPanel";
import type { ConceptReview, OntologyMapDetailPanelProps } from "./detail-panel/detail-panel-props";
import enMessages from "../../../../messages/en.json";

/** The zones read their own message namespaces. */
function render(ui: React.ReactElement) {
  return renderUi(ui, {
    wrapper: ({ children }) => (
      <IntlProvider locale="en" messages={enMessages}>
        {children}
      </IntlProvider>
    ),
  });
}

// No router mounts here; the link is an anchor whose href names the address it opens.
vi.mock("@/shared/ui/routing/link", () => import("@/tests/helpers/address-link"));

beforeEach(() => {
  vi.stubGlobal("matchMedia", vi.fn(() => ({
    matches: true,
    media: "(max-width: 1512.98px)",
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })));
});

afterEach(() => vi.unstubAllGlobals());

const review = enMessages.vaultWidgets.parts.sidebar.review;

const labels = {
  kindLabel: "Domain",
  editConflictMessage: "This document changed elsewhere — check before you overwrite",
  summaryFreshnessPrefix: "Description lags membership",
  summaryFreshnessLag: "1d",
  summaryHistoryUnavailable: "History could not be compared",
  summaryHistoryCut: "The history is cut short",
  noConnections: "no relations recorded yet · relations are declared in frontmatter",
  domainLinks: (count: number) => `${count} links with this domain`,
  close: "Close",
  openFullDetail: "Full detail",
  actionsGroupLabel: "Node actions",
  actionDocument: "Document",
  actionEditRelations: "Edit relations",
  actionCreateLinked: "Create linked",
  actionCopyHandoff: "Copy handoff",
  actionAskAgent: "Ask agent",
  actionEditMenu: "Edit",
  actionMore: "More actions",
  actionRealm: "Expand realm",
  sourceHeading: "Code evidence",
  sourcePending: "Reading the analysis receipt",
  sourceKind: "Source · Git repository",
  sourceStatus: "Source verified",
  sourceMeasuredAt: "Measured today",
  sourceCurrentness: "Current source",
  sourceGap: "Connect a code folder",
  sourceGapLabel: "Next check",
  sourceAction: "Use current evidence",
  sourceWhy: "Connecting a code folder shows where each concept lives.",
  sourceBusy: "Measuring code evidence",
};

const FILLED = "--map-panel-primary-surface";
const filledControls = () =>
  [...screen.getByTestId("map-detail-panel").querySelectorAll("a, button")].filter((element) => element.className.includes(FILLED));
const noReview: ConceptReview = { raised: null, changedSinceReview: null, unverifiable: false, reviewedOn: null };

function renderPanel(
  onOpenFullDetail?: () => void,
  overrides: {
    documentAddress?: AppAddress | null;
    meaningEditAddress?: AppAddress | null;
    onCopyHandoff?: () => void;
    owner?: { id: string; title: string } | null;
    title?: string;
    definition?: string | null;
    definitionUnread?: boolean;
    review?: ConceptReview;
    waiting?: OntologyMapDetailPanelProps["waiting"];
    powered?: boolean;
    onSelectConnection?: (id: string) => void;
    onHoverConnection?: (id: string | null) => void;
    onHoverEvidence?: (slug: string | null) => void;
    showHandoff?: boolean;
    mtimeConflict?: boolean;
    kind?: string;
    projectSource?: ProjectSourceView | null;
    onProjectSourceAction?: () => void | Promise<void>;
    onAskAgent?: () => void;
    suppressPrimaryAction?: boolean;
    onEditRelations?: () => void;
    onCreateLinked?: () => void;
    onRename?: OntologyMapDetailPanelProps["onRename"];
    onSaveDescription?: OntologyMapDetailPanelProps["onSaveDescription"];
    documentLost?: boolean;
    deleteConcept?: OntologyMapDetailPanelProps["deleteConcept"];
    askedEdit?: OntologyMapDetailPanelProps["askedEdit"];
    onAskedEditTaken?: () => void;
    onEnterRealm?: () => void;
    projectSourceBusy?: boolean;
    projectSourceError?: string | null;
    projectSourceProposal?: OntologyMapDetailPanelProps["projectSourceProposal"];
    onProjectSourceConfirmProposal?: () => void | Promise<void>;
    updatedAtLabel?: string | null;
    groups?: OntologyMapDetailPanelProps["groups"];
    reach?: OntologyMapDetailPanelProps["reach"];
    projectSourceLoading?: boolean;
    untoldSummary?: "unread" | "cut" | null;
    summaryStaleness?: { behindByDays: number } | null;
  } = {},
) {
  return render(panelElement(onOpenFullDetail, overrides));
}

function panelElement(
  onOpenFullDetail: (() => void) | undefined,
  overrides: Parameters<typeof renderPanel>[1] = {},
) {
  return (
    <OntologyMapDetailPanel
      open
      nodeId="domain:views"
      title={overrides.title ?? "Views"}
      kind={overrides.kind ?? "domain"}
      owner={overrides.owner !== undefined ? overrides.owner : null}
      definition={overrides.definition !== undefined ? overrides.definition : "Views draw what the vault holds."}
      definitionUnread={overrides.definitionUnread}
      review={overrides.review}
      waiting={overrides.waiting}
      powered={overrides.powered ?? false}
      groups={overrides.groups ?? {
        contains: { rows: [], total: 0 },
        usedBy: { rows: [], total: 1 },
        dependsOn: { rows: [], total: 2 },
        belongsTo: { rows: [], total: 0 },
        related: { rows: [], total: 0 },
      }}
      reach={overrides.reach}
      updatedAtLabel={overrides.updatedAtLabel}
      handoffText="node: domains/views"
      documentAddress={
        overrides.documentAddress !== undefined
          ? overrides.documentAddress
          : docsVaultAddress({ slug: "domains/views" })
      }
      meaningEditAddress={overrides.meaningEditAddress !== undefined ? overrides.meaningEditAddress : topologyMeaningEditorNodeAddress("domain:views")}
      labels={labels}
      mtimeConflict={overrides.mtimeConflict ?? false}
      untoldSummary={overrides.untoldSummary}
      summaryStaleness={overrides.summaryStaleness}
      onSelectConnection={overrides.onSelectConnection ?? (() => {})}
      onHoverConnection={overrides.onHoverConnection}
      onHoverEvidence={overrides.onHoverEvidence}
      onCopyHandoff={overrides.onCopyHandoff ?? (() => {})}
      onAskAgent={overrides.onAskAgent}
      suppressPrimaryAction={overrides.suppressPrimaryAction}
      onEditRelations={overrides.onEditRelations}
      onCreateLinked={overrides.onCreateLinked}
      onRename={overrides.onRename}
      onSaveDescription={overrides.onSaveDescription}
      documentLost={overrides.documentLost}
      deleteConcept={overrides.deleteConcept}
      askedEdit={overrides.askedEdit}
      onAskedEditTaken={overrides.onAskedEditTaken}
      onClose={() => {}}
      onEnterRealm={overrides.onEnterRealm}
      onOpenFullDetail={onOpenFullDetail}
      projectSource={overrides.projectSource}
      projectSourceLoading={overrides.projectSourceLoading}
      onProjectSourceAction={overrides.onProjectSourceAction}
      projectSourceBusy={overrides.projectSourceBusy}
      projectSourceError={overrides.projectSourceError}
      projectSourceProposal={overrides.projectSourceProposal}
      onProjectSourceConfirmProposal={overrides.onProjectSourceConfirmProposal}
      showHandoff={overrides.showHandoff}
    />
  );
}

describe("OntologyMapDetailPanel history availability", () => {
  it("says a description older than a cut history could not be compared, and leads to Review", () => {
    renderPanel(undefined, { untoldSummary: "cut" });
    const line = screen.getByTestId("summary-history-cut");
    expect(line).toHaveTextContent(labels.summaryHistoryCut);
    expect(line).toHaveAttribute("href", "/changes/");
    expect(screen.getByTestId("map-detail-panel-judgment")).toContainElement(line);
  });

  it("shows incomplete history without a stale verdict and clears it after a completed comparison", () => {
    const props = { untoldSummary: "unread" as const, summaryStaleness: { behindByDays: 1 } };
    const { rerender } = renderPanel(undefined, props);
    expect(screen.getByTestId("summary-history-unavailable")).toHaveTextContent(labels.summaryHistoryUnavailable);
    expect(screen.queryByTestId("summary-freshness-row")).not.toBeInTheDocument();
    rerender(panelElement(undefined, { ...props, untoldSummary: null }));
    expect(screen.queryByTestId("summary-history-unavailable")).not.toBeInTheDocument();
    expect(screen.getByTestId("summary-freshness-row")).toHaveTextContent(labels.summaryFreshnessLag);
    expect(screen.getByTestId("map-detail-panel-judgment")).toContainElement(screen.getByTestId("summary-freshness-row"));
  });
});

describe("OntologyMapDetailPanel — project source receipt", () => {
  it("renders one flat, versioned receipt rail for a selected project", () => {
    const projectSource: ProjectSourceView = {
      contractVersion: 1,
      projectSlug: "views",
      status: "verified_current",
      currentness: "current",
      measuredAt: "2026-08-02T10:00:00.000Z",
      topGap: null,
      nextAction: { id: "use_current_evidence" },
      bindingCardinality: 1,
      sourceKind: null,
      handoff: "PROJECT SOURCE",
    };

    renderPanel(vi.fn(), { kind: "project", projectSource });

    const rail = screen.getByTestId("map-project-source-receipt");
    expect(rail).toHaveAttribute("data-source-status", "verified_current");
    expect(rail).toHaveAttribute("data-source-version", "1");
    expect(rail).toHaveAttribute("data-source-measured-at", "2026-08-02T10:00:00.000Z");
    expect(rail).toHaveAttribute("data-source-top-gap", "none");
    expect(rail).toHaveAttribute("data-source-action", "use_current_evidence");
    expect(rail).toHaveAttribute("data-source-currentness", "current");
    expect(rail).toHaveAttribute("data-source-cardinality", "1");
    expect(rail).toHaveAttribute("data-source-layout", "status-action-separated");
    expect(rail).toHaveAttribute("data-source-gap-visible", "false");
    expect(rail).toHaveAttribute("aria-live", "polite");
    expect(screen.getByTestId("map-project-source-heading")).toHaveTextContent(
      "Code evidence",
    );
    expect(rail).toHaveTextContent("Source verified");
    expect(screen.getByTestId("map-project-source-record")).toHaveTextContent("Measured today · Source · Git repository · Current source");
    expect(rail).not.toHaveTextContent("Connect a code folder");
    expect(screen.queryByTestId("map-project-source-gap")).not.toBeInTheDocument();
  });

  it("shows only a real top gap as the next check", () => {
    const projectSource: ProjectSourceView = {
      contractVersion: 1,
      projectSlug: "views",
      status: "not_measured",
      currentness: "unavailable",
      measuredAt: null,
      topGap: { id: "source_unbound" },
      nextAction: { id: "connect_source" },
      bindingCardinality: 0,
      sourceKind: null,
      handoff: "PROJECT SOURCE",
    };

    renderPanel(undefined, {
      kind: "project",
      projectSource,
      projectSourceError: null,
    });

    const rail = screen.getByTestId("map-project-source-receipt");
    expect(rail).toHaveAttribute("data-source-gap-visible", "true");
    expect(screen.getByTestId("map-project-source-gap")).toHaveTextContent(
      "Next check: Connect a code folder",
    );
  });

  it("a current project holds no filled control and keeps its source action quiet beside the status", () => {
    const projectSource: ProjectSourceView = {
      contractVersion: 1,
      projectSlug: "views",
      status: "verified_current",
      currentness: "current",
      measuredAt: "2026-08-02T10:00:00.000Z",
      topGap: null,
      nextAction: { id: "use_current_evidence" },
      bindingCardinality: 1,
      sourceKind: null,
      handoff: "PROJECT SOURCE",
    };

    renderPanel(vi.fn(), {
      kind: "project",
      projectSource,
      onProjectSourceAction: vi.fn(),
      onEnterRealm: vi.fn(),
    });

    expect(screen.getByTestId("map-detail-panel")).toHaveAttribute("data-panel-emphasis", "none");
    expect(filledControls()).toHaveLength(0);
    expect(screen.getByTestId("map-detail-panel-action-edit")).toBeInTheDocument();
    expect(screen.getByTestId("map-detail-panel-more-menu-trigger")).toBeInTheDocument();
    expect(screen.getByTestId("map-project-source-receipt")).toContainElement(screen.getByTestId("map-project-source-action"));
    expect(screen.getByTestId("map-detail-panel-footer")).not.toContainElement(screen.getByTestId("map-project-source-action"));
  });

  it("beside an agent a current project shows its status alone and keeps the handoff copy in the more menu", () => {
    const projectSource: ProjectSourceView = {
      contractVersion: 1,
      projectSlug: "views",
      status: "verified_current",
      currentness: "current",
      measuredAt: "2026-08-02T10:00:00.000Z",
      topGap: null,
      nextAction: { id: "use_current_evidence" },
      bindingCardinality: 1,
      sourceKind: null,
      handoff: "PROJECT SOURCE",
    };

    renderPanel(vi.fn(), {
      kind: "project",
      projectSource,
      onProjectSourceAction: vi.fn(),
      onAskAgent: vi.fn(),
      onEnterRealm: vi.fn(),
    });

    expect(screen.queryByTestId("map-project-source-action")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("map-detail-panel-more-menu-trigger"));
    expect(screen.getByTestId("map-detail-panel-action-handoff")).toBeInTheDocument();
  });

  it("puts the next action inside the remedy block next to the gap, not in the footer", () => {
    const onProjectSourceAction = vi.fn();
    const projectSource: ProjectSourceView = {
      contractVersion: 1,
      projectSlug: "views",
      status: "not_measured",
      currentness: "unavailable",
      measuredAt: null,
      topGap: { id: "source_unbound" },
      nextAction: { id: "connect_source" },
      bindingCardinality: 0,
      sourceKind: null,
      handoff: "PROJECT SOURCE",
    };

    renderPanel(vi.fn(), {
      kind: "project",
      projectSource,
      onProjectSourceAction,
    });

    const action = screen.getByTestId("map-project-source-action");
    fireEvent.click(action);
    expect(onProjectSourceAction).toHaveBeenCalledTimes(1);
    expect(action.className).toContain("--map-panel-primary-surface");
    /*
     * The remedy must share an ancestor with the receipt; jsdom cannot measure distance, so the shared
     * ancestor is pinned.
     */
    const remedy = screen.getByTestId("map-project-source-remedy");
    expect(remedy).toContainElement(action);
    expect(screen.getByTestId("map-project-source-receipt")).toContainElement(remedy);
    // The same control is never drawn in two places.
    expect(screen.getAllByTestId("map-project-source-action")).toHaveLength(1);

    expect(screen.getByTestId("map-detail-panel-open-full-detail").className).not.toContain(FILLED);
    expect(screen.getByTestId("map-detail-panel")).toHaveAttribute("data-panel-emphasis", "project-source");
  });

  it("explains why the action matters right where the gap is stated", () => {
    const projectSource: ProjectSourceView = {
      contractVersion: 1,
      projectSlug: "views",
      status: "not_measured",
      currentness: "unavailable",
      measuredAt: null,
      topGap: { id: "source_unbound" },
      nextAction: { id: "connect_source" },
      bindingCardinality: 0,
      sourceKind: null,
      handoff: "PROJECT SOURCE",
    };

    renderPanel(vi.fn(), {
      kind: "project",
      projectSource,
      onProjectSourceAction: vi.fn(),
    });

    // Diagnosis, explanation and prescription are one lump — missing any of the
    // three reverts to "a screen that diagnoses but cannot prescribe".
    expect(screen.getByTestId("map-project-source-gap")).toBeInTheDocument();
    expect(screen.getByTestId("map-project-source-why")).toHaveTextContent(
      "Connecting a code folder shows where each concept lives.",
    );
    expect(screen.getByTestId("map-project-source-remedy")).toHaveAttribute(
      "data-remedy-mode",
      "actionable",
    );
  });

  it("asks about the inferred folder so connecting is one click, with an escape next to it", () => {
    const onProjectSourceAction = vi.fn();
    const onProjectSourceConfirmProposal = vi.fn();
    const projectSource: ProjectSourceView = {
      contractVersion: 1,
      projectSlug: "views",
      status: "not_measured",
      currentness: "unavailable",
      measuredAt: null,
      topGap: { id: "source_unbound" },
      nextAction: { id: "connect_source" },
      bindingCardinality: 0,
      sourceKind: null,
      handoff: "PROJECT SOURCE",
    };

    renderPanel(vi.fn(), {
      kind: "project",
      projectSource,
      onProjectSourceAction,
      onProjectSourceConfirmProposal,
      projectSourceProposal: {
        question: "Is this the right folder?",
        rootPath: "/Users/me/dev/project",
        reason: "It is the git repository around this vault · 55 of 55 declared paths were found here",
        confirmLabel: "Connect this folder",
        pickOtherLabel: "Choose another folder",
        confidence: "high",
      },
    });

    const remedy = screen.getByTestId("map-project-source-remedy");
    expect(remedy).toHaveAttribute("data-remedy-mode", "proposed");

    // ① What it proposes — one path. ② Why it guessed that — one line.
    const proposal = screen.getByTestId("map-project-source-proposal");
    expect(proposal).toHaveAttribute("data-proposal-confidence", "high");
    expect(screen.getByTestId("map-project-source-proposal-path")).toHaveAttribute(
      "title",
      "/Users/me/dev/project",
    );
    expect(
      screen.getByTestId("map-project-source-proposal-reason"),
    ).toHaveTextContent("55 of 55 declared paths were found here");

    // ③ Confirm in one press — no folder picker in between.
    const confirm = screen.getByTestId("map-project-source-confirm");
    fireEvent.click(confirm);
    expect(onProjectSourceConfirmProposal).toHaveBeenCalledTimes(1);
    expect(onProjectSourceAction).not.toHaveBeenCalled();

    // ④ A guess can be wrong — the escape hatch is right beside it, and it is the previous picker.
    const pickOther = screen.getByTestId("map-project-source-action");
    expect(pickOther).toHaveTextContent("Choose another folder");
    fireEvent.click(pickOther);
    expect(onProjectSourceAction).toHaveBeenCalledTimes(1);

    // One indigo primary action per box — the escape hatch recedes into a quiet skin.
    expect(confirm.className).toContain("--map-panel-primary-surface");
    expect(pickOther.className).not.toContain("--map-panel-primary-surface");
  });

  it("falls back to the picker when nothing can be inferred — never a dead button", () => {
    const projectSource: ProjectSourceView = {
      contractVersion: 1,
      projectSlug: "views",
      status: "not_measured",
      currentness: "unavailable",
      measuredAt: null,
      topGap: { id: "source_unbound" },
      nextAction: { id: "connect_source" },
      bindingCardinality: 0,
      sourceKind: null,
      handoff: "PROJECT SOURCE",
    };

    renderPanel(vi.fn(), {
      kind: "project",
      projectSource,
      onProjectSourceAction: vi.fn(),
      projectSourceProposal: null,
    });

    expect(screen.getByTestId("map-project-source-remedy")).toHaveAttribute(
      "data-remedy-mode",
      "actionable",
    );
    expect(
      screen.queryByTestId("map-project-source-proposal"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId("map-project-source-confirm"),
    ).not.toBeInTheDocument();
    const action = screen.getByTestId("map-project-source-action");
    expect(action).toHaveTextContent("Use current evidence");
    expect(action.className).toContain("--map-panel-primary-surface");
  });

  it("draws no remedy where the action cannot run, and offers no download in its place", () => {
    const projectSource: ProjectSourceView = {
      contractVersion: 1,
      projectSlug: "views",
      status: "not_measured",
      currentness: "unavailable",
      measuredAt: null,
      topGap: { id: "source_unbound" },
      nextAction: { id: "connect_source" },
      bindingCardinality: 0,
      sourceKind: null,
      handoff: "PROJECT SOURCE",
    };

    renderPanel(vi.fn(), { kind: "project", projectSource });

    expect(screen.queryByTestId("map-project-source-action")).not.toBeInTheDocument();
    expect(document.querySelector('a[href*="/download"]')).toBeNull();
  });

  it("keeps the remedy block out of a healthy receipt so the box always means work", () => {
    const projectSource: ProjectSourceView = {
      contractVersion: 1,
      projectSlug: "views",
      status: "verified_current",
      currentness: "current",
      measuredAt: "2026-08-02T10:00:00.000Z",
      topGap: null,
      nextAction: { id: "use_current_evidence" },
      bindingCardinality: 1,
      sourceKind: null,
      handoff: "PROJECT SOURCE",
    };

    renderPanel(vi.fn(), {
      kind: "project",
      projectSource,
      onProjectSourceAction: vi.fn(),
    });

    expect(screen.queryByTestId("map-project-source-remedy")).not.toBeInTheDocument();
    // The action does not disappear; it stays quiet beside the status line.
    expect(screen.getAllByTestId("map-project-source-action")).toHaveLength(1);
  });

  it("ignores a source receipt for non-project kinds and preserves the old panel contract", () => {
    const projectSource: ProjectSourceView = {
      contractVersion: 1,
      projectSlug: "views",
      status: "verified_current",
      currentness: "current",
      measuredAt: "2026-08-02T10:00:00.000Z",
      topGap: null,
      nextAction: { id: "use_current_evidence" },
      bindingCardinality: 1,
      sourceKind: null,
      handoff: "PROJECT SOURCE",
    };

    renderPanel(vi.fn(), { kind: "domain", projectSource });

    expect(screen.queryByTestId("map-project-source-receipt")).not.toBeInTheDocument();
    expect(screen.getByTestId("map-detail-panel")).toHaveAttribute("data-panel-emphasis", "none");
  });

  it("keeps a next action readable but non-interactive when no callback is available", () => {
    const projectSource: ProjectSourceView = {
      contractVersion: 1,
      projectSlug: "views",
      status: "verified_current",
      currentness: "unavailable",
      measuredAt: "2026-08-02T10:00:00.000Z",
      topGap: null,
      nextAction: { id: "use_current_evidence" },
      bindingCardinality: 1,
      sourceKind: null,
      handoff: "PROJECT SOURCE",
    };

    renderPanel(undefined, { kind: "project", projectSource });

    expect(screen.queryByTestId("map-project-source-action")).not.toBeInTheDocument();
    expect(screen.getByText("Use current evidence")).toBeInTheDocument();
  });

  it("keeps concept-document age distinct from source measurement time", () => {
    const projectSource: ProjectSourceView = {
      contractVersion: 1,
      projectSlug: "views",
      status: "verified_current",
      currentness: "current",
      measuredAt: "2026-08-02T10:00:00.000Z",
      topGap: null,
      nextAction: { id: "use_current_evidence" },
      bindingCardinality: 1,
      sourceKind: null,
      handoff: "PROJECT SOURCE",
    };

    renderPanel(undefined, {
      kind: "project",
      projectSource,
      powered: true,
      updatedAtLabel: "changed 3d ago",
    });

    expect(screen.getByTestId("map-datasheet-updated-at")).toHaveTextContent("changed 3d ago");
    expect(screen.getByTestId("map-datasheet-updated-at")).not.toHaveTextContent("Measured today");
    expect(screen.getByTestId("map-project-source-receipt")).toHaveTextContent(
      "Measured today",
    );
  });

  it("keeps the previous receipt visible while busy and announces an actionable error", () => {
    const projectSource: ProjectSourceView = {
      contractVersion: 1,
      projectSlug: "views",
      status: "review_required",
      currentness: "stale",
      measuredAt: "2026-08-02T10:00:00.000Z",
      topGap: { id: "source_changed" },
      nextAction: { id: "remeasure_source" },
      bindingCardinality: 1,
      sourceKind: null,
      handoff: "PROJECT SOURCE",
    };

    renderPanel(undefined, {
      kind: "project",
      projectSource,
      onProjectSourceAction: vi.fn(),
      projectSourceBusy: true,
      projectSourceError: "Could not save the receipt. The previous binding is unchanged.",
    });

    expect(screen.getByTestId("map-project-source-receipt")).toHaveAttribute(
      "data-source-status",
      "review_required",
    );
    const action = screen.getByTestId("map-project-source-action");
    expect(action).toBeDisabled();
    expect(action).toHaveAttribute("aria-busy", "true");
    expect(action).toHaveTextContent("Measuring code evidence");
    expect(screen.getByTestId("map-project-source-error")).toHaveTextContent(
      "previous binding is unchanged",
    );
  });
});

describe("OntologyMapDetailPanel — project receipt still being read", () => {
  const gapView: ProjectSourceView = {
    contractVersion: 1,
    projectSlug: "views",
    status: "needs_evidence",
    currentness: "unavailable",
    measuredAt: null,
    topGap: { id: "receipt_missing" },
    nextAction: { id: "measure_source" },
    bindingCardinality: 1,
    sourceKind: null,
    handoff: "PROJECT SOURCE",
  };

  it("draws the project's layout from the first frame and holds the receipt's place", () => {
    renderPanel(vi.fn(), {
      kind: "project",
      projectSource: null,
      projectSourceLoading: true,
      powered: true,
      updatedAtLabel: "changed today",
    });

    const pending = screen.getByTestId("map-project-source-pending");
    expect(pending).toHaveAttribute("aria-busy", "true");
    expect(pending).toHaveAttribute("aria-live", "polite");
    expect(pending).not.toHaveAttribute("data-source-action");
    expect(screen.getByTestId("map-project-source-heading")).toHaveTextContent("Code evidence");
    expect(screen.queryByTestId("map-project-source-receipt")).not.toBeInTheDocument();
    // Everything else is already the project's.
    expect(screen.getByTestId("map-datasheet-updated-at")).toHaveTextContent("changed today");
    expect(filledControls()).toHaveLength(0);
  });

  it("says it is reading only once the read outlives a frame's worth of waiting", async () => {
    renderPanel(vi.fn(), {
      kind: "project",
      projectSource: null,
      projectSourceLoading: true,
    });

    const line = screen.getByTestId("map-project-source-pending-line");
    expect(line).toHaveAttribute("data-pending-announced", "false");
    expect(line.className).toContain("invisible");
    await waitFor(() => expect(line).toHaveAttribute("data-pending-announced", "true"));
    expect(line).toHaveTextContent("Reading the analysis receipt");
    expect(line.className).not.toContain("invisible");
  });

  it("turns the same live region into the receipt, and the gap arrives inside a disclosure", () => {
    const { rerender } = renderPanel(vi.fn(), {
      kind: "project",
      projectSource: null,
      projectSourceLoading: true,
    });
    const slot = screen.getByTestId("map-project-source-pending");

    rerender(panelElement(vi.fn(), {
      kind: "project",
      projectSource: gapView,
      projectSourceLoading: false,
      onProjectSourceAction: vi.fn(),
    }));

    const receipt = screen.getByTestId("map-project-source-receipt");
    expect(receipt).toBe(slot);
    expect(receipt).not.toHaveAttribute("aria-busy");
    expect(receipt).toHaveAttribute("data-source-action", "measure_source");
    expect(screen.queryByTestId("map-project-source-pending-line")).not.toBeInTheDocument();
    const gap = screen.getByTestId("map-project-source-gap");
    expect(gap.closest(".ai-row-disclosure")).toHaveAttribute("data-state", "open");
    expect(screen.getByTestId("map-project-source-remedy").closest(".ai-row-disclosure")).toHaveAttribute(
      "data-state",
      "open",
    );
  });

  it("keeps the plain layout where no receipt can exist (nothing is being read)", () => {
    renderPanel(vi.fn(), {
      kind: "project",
      projectSource: null,
      projectSourceLoading: false,
    });

    expect(screen.queryByTestId("map-project-source-pending")).not.toBeInTheDocument();
    expect(screen.queryByTestId("map-project-source-receipt")).not.toBeInTheDocument();
    expect(screen.getByTestId("map-detail-panel-footer")).toBeInTheDocument();
    expect(filledControls()).toHaveLength(0);
  });

  it("never holds a receipt's place for a kind that has none", () => {
    renderPanel(vi.fn(), { kind: "domain", projectSourceLoading: true });

    expect(screen.queryByTestId("map-project-source-pending")).not.toBeInTheDocument();
    expect(screen.getByTestId("map-detail-panel-footer")).toBeInTheDocument();
  });
});

describe("OntologyMapDetailPanel — installed-app evidence identity", () => {
  it("exposes the selected ontology handle and readable identity on the panel root", () => {
    renderPanel();
    const panel = screen.getByTestId("map-detail-panel");

    expect(panel).toHaveAttribute("data-selected-node-id", "domain:views");
    expect(panel).toHaveAttribute("data-selected-node-kind", "domain");
    expect(panel).toHaveAttribute("data-selected-node-title", "Views");
    expect(panel).toHaveAttribute("data-surface-role", "active-node-inspector");
    expect(panel).toHaveAttribute("data-attention-role", "supporting-detail");
  });
});

describe("OntologyMapDetailPanel: a document that does not read as a concept", () => {
  it("says the file is there and opens it, and offers no new document", () => {
    const address = docsVaultAddress({ slug: "domains/views" });
    render(React.cloneElement(panelElement(undefined, { definition: null, onSaveDescription: async () => {} }), { undocumented: true, unreadableDocument: address }));
    expect(screen.getByTestId("map-detail-panel-definition")).toHaveTextContent("Its file is in the folder, but it does not read as a concept.");
    expect(screen.getByTestId("map-detail-panel-open-unreadable")).toHaveTextContent(labels.actionDocument);
    expect(screen.queryByTestId("map-detail-panel-write-document")).toBeNull();
  });
});

describe("OntologyMapDetailPanel — full detail", () => {
  it("opens full detail from a quiet footer control", () => {
    const onOpenFullDetail = vi.fn();
    renderPanel(onOpenFullDetail);
    const control = screen.getByTestId("map-detail-panel-open-full-detail");
    expect(control.className).not.toContain(FILLED);
    fireEvent.click(control);
    expect(onOpenFullDetail).toHaveBeenCalledTimes(1);
  });

  it("hides the control when onOpenFullDetail is omitted", () => {
    renderPanel(undefined);
    expect(screen.queryByTestId("map-detail-panel-open-full-detail")).not.toBeInTheDocument();
  });
});

describe("OntologyMapDetailPanel: header", () => {
  it("reads kind, direct owner and one time fact on one meta line above the name", () => {
    renderPanel(undefined, {
      kind: "capability",
      owner: { id: "domain:orders", title: "Orders" },
      powered: true,
      updatedAtLabel: "changed today",
    });
    const meta = screen.getByTestId("map-detail-panel-meta");
    expect(meta).toHaveTextContent(/^Domain·Orders·changed today$/);
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("Views");
  });

  it("leaves a change outside the recent window off the header", () => {
    renderPanel(undefined, { powered: false, updatedAtLabel: "changed 3mo ago" });
    expect(screen.queryByTestId("map-datasheet-updated-at")).not.toBeInTheDocument();
  });

  it("prefers a confirmation that still holds over the change label", () => {
    renderPanel(undefined, {
      powered: true,
      updatedAtLabel: "changed today",
      review: { ...noReview, reviewedOn: "2026-10-02" },
    });
    expect(screen.getByTestId("map-detail-panel-reviewed-on")).toHaveTextContent(
      review.reviewedOn.replace("{date}", "2026-10-02"),
    );
    expect(screen.queryByTestId("map-datasheet-updated-at")).not.toBeInTheDocument();
  });

  it("selects the owner when it is pressed and points the map at it while hovered", () => {
    const onSelectConnection = vi.fn();
    const onHoverConnection = vi.fn();
    renderPanel(undefined, {
      kind: "element",
      owner: { id: "capability:checkout", title: "Checkout" },
      onSelectConnection,
      onHoverConnection,
    });
    const owner = screen.getByTestId("map-detail-panel-owner");
    fireEvent.pointerEnter(owner);
    expect(onHoverConnection).toHaveBeenCalledWith("capability:checkout");
    fireEvent.pointerLeave(owner);
    expect(onHoverConnection).toHaveBeenLastCalledWith(null);
    fireEvent.click(owner);
    expect(onSelectConnection).toHaveBeenCalledWith("capability:checkout");
  });

  it("draws no owner for a domain", () => {
    renderPanel();
    expect(screen.queryByTestId("map-detail-panel-owner")).not.toBeInTheDocument();
  });
});

describe("OntologyMapDetailPanel: definition", () => {
  it("shows the definition as written, with no label", () => {
    renderPanel(undefined, { definition: "Walks a shopper through checkout." });
    const definition = screen.getByTestId("map-detail-panel-definition");
    expect(definition).toHaveTextContent(/^Walks a shopper through checkout\.$/);
    expect(definition).toHaveAttribute("data-definition", "whole");
    expect(definition).not.toHaveAttribute("role");
  });

  it("reads a wikilink in the definition as its words, not its markup", () => {
    renderPanel(undefined, { definition: "This document explains [[capabilities/checkout|Checkout]], [[elements/idempotency-guard]]." });
    expect(screen.getByTestId("map-detail-panel-definition")).toHaveTextContent(/^This document explains Checkout, idempotency-guard\.$/);
  });

  it("sets a name from a backtick span apart and shows no Markdown marks", () => {
    renderPanel(undefined, { definition: "The server is `ontology-atlas-mcp`, **one** program." });
    const definition = screen.getByTestId("map-detail-panel-definition");
    expect(definition).toHaveTextContent(/^The server is ontology-atlas-mcp, one program\.$/);
    expect(definition.querySelector("code")).toHaveTextContent("ontology-atlas-mcp");
  });

  it("says nothing of a definition it could not read, rather than calling it missing", () => {
    renderPanel(undefined, { definition: null, definitionUnread: true });
    expect(screen.queryByTestId("map-detail-panel-definition")).not.toBeInTheDocument();
  });

  it("says quietly that a definition is missing, without a judgment block", () => {
    renderPanel(undefined, { definition: null });
    expect(screen.getByTestId("map-detail-panel-definition")).toHaveTextContent(
      enMessages.docsVault.frontmatterBlock.validatorIssues.definitionMissing,
    );
    expect(screen.queryByTestId("map-detail-panel-judgment")).not.toBeInTheDocument();
    expect(screen.getByTestId("map-detail-panel")).toHaveAttribute("data-panel-emphasis", "none");
  });
});

describe("OntologyMapDetailPanel: judgment and the one emphasised thing", () => {
  const reasonedGroups = (reasons: (string | undefined)[]): OntologyMapDetailPanelProps["groups"] => {
    const rows = reasons.map((reason, i) => ({
      id: `capability:need-${i}`,
      title: `need-${i}`,
      kind: "capability",
      relationType: "depends_on",
      direction: "outgoing" as const,
      ...(reason ? { reason } : {}),
    }));
    return {
      contains: { rows: [], total: 0 },
      usedBy: { rows: [], total: 0 },
      dependsOn: { rows, total: rows.length, allRows: rows },
      belongsTo: { rows: [], total: 0 },
      related: { rows: [], total: 0 },
    };
  };
  const reachOf = (count: number): OntologyMapDetailPanelProps["reach"] => ({
    needs: Array.from({ length: count }, (_, i) => ({
      id: `capability:need-${i}`,
      label: `need-${i}`,
      kind: "capability",
      line: "needs" as const,
      links: null,
      neededBy: 0,
    })),
    neededBy: [],
    other: [],
  });

  it("a calm concept holds no filled control and no judgment block", () => {
    renderPanel(vi.fn(), {
      kind: "capability",
      review: noReview,
      onAskAgent: vi.fn(),
      groups: reasonedGroups(["checkout needs it"]),
      reach: reachOf(1),
    });
    expect(screen.getByTestId("map-detail-panel")).toHaveAttribute("data-panel-emphasis", "none");
    expect(filledControls()).toHaveLength(0);
    expect(screen.queryByTestId("map-detail-panel-judgment")).not.toBeInTheDocument();
    expect(screen.getByTestId("map-detail-panel").textContent).not.toMatch(/review|checked/i);
  });

  it("says a question waits in Needs you and goes to its row", () => {
    const address = { to: "/$locale/for-you/", search: { concept: "domains/views" } } as const;
    renderPanel(undefined, { waiting: { questions: 1, address } });
    expect(screen.getByTestId("map-detail-panel-judgment")).toHaveTextContent("1 question waits for an answer");
    expect(screen.getByTestId("map-detail-panel-judgment-action")).toHaveAttribute("href", "/for-you/?concept=domains%2Fviews");
  });

  it("a question raised for a person shows its note word for word and opens the document", () => {
    const note = "The reserve ratio differs per contract, so code alone cannot settle it. Finance decides.";
    renderPanel(undefined, { kind: "capability", review: { ...noReview, raised: { note } }, documentAddress: docsVaultAddress({ slug: "payouts" }) });
    const block = screen.getByTestId("map-detail-panel-judgment");
    expect(block).toHaveAttribute("data-judgment-first", "raised");
    expect(block).toHaveTextContent(review.docChipRaised);
    expect(screen.getByTestId("map-detail-panel-judgment-note").textContent).toBe(note);
    const action = screen.getByTestId("map-detail-panel-judgment-action");
    expect(action).toHaveAttribute("href", "/docs/?slug=payouts");
    expect(action).toHaveTextContent(labels.actionDocument);
    expect(screen.getByTestId("map-detail-panel")).toHaveAttribute("data-panel-emphasis", "open-document");
    expect(filledControls()).toHaveLength(0);
  });

  it("a confirmation the file outgrew opens the document", () => {
    renderPanel(undefined, { kind: "capability", review: { ...noReview, changedSinceReview: { by: "Sam", on: "2026-10-02" } } });
    expect(screen.getByTestId("map-detail-panel-judgment")).toHaveTextContent("This document changed after Sam said it was right on Oct 2, 2026");
    expect(screen.getByTestId("map-detail-panel")).toHaveAttribute("data-panel-emphasis", "open-document");
    expect(screen.getByTestId("map-detail-panel-judgment-action")).toHaveAttribute("href", "/docs/?slug=domains%2Fviews");
  });

  it("an unreadable file is a warning with no action", () => {
    renderPanel(undefined, { kind: "capability", review: { ...noReview, unverifiable: true } });
    expect(screen.getByTestId("map-detail-panel-judgment")).toHaveTextContent(review.unverifiablePlain);
    expect(screen.queryByTestId("map-detail-panel-judgment-action")).not.toBeInTheDocument();
    expect(screen.getByTestId("map-detail-panel")).toHaveAttribute("data-panel-emphasis", "judgment");
    expect(filledControls()).toHaveLength(0);
  });

  it("connections without a reason name the count alone, with no action", () => {
    renderPanel(undefined, {
      kind: "capability",
      onAskAgent: vi.fn(),
      groups: reasonedGroups(["first is explained", undefined, undefined]),
      reach: reachOf(3),
    });
    expect(screen.getByTestId("map-detail-panel-judgment")).toHaveTextContent("2 relations have no reason written");
    expect(screen.queryByTestId("map-detail-panel-judgment-action")).not.toBeInTheDocument();
  });

  it("keeps every later fact behind one plain more control", () => {
    renderPanel(undefined, {
      kind: "capability",
      review: { ...noReview, raised: { note: "Decide the ratio." } },
      mtimeConflict: true,
    });
    const block = screen.getByTestId("map-detail-panel-judgment");
    expect(block).toHaveAttribute("data-judgment-count", "2");
    expect(block).not.toHaveTextContent(labels.editConflictMessage);
    fireEvent.click(screen.getByTestId("map-detail-panel-judgment-more"));
    expect(block.querySelector('[data-judgment-item="edit-conflict"]')).toHaveTextContent(labels.editConflictMessage);
  });

  it("a change made outside is a warning line that opens the document it is in", () => {
    renderPanel(undefined, { mtimeConflict: true });
    expect(screen.getByTestId("map-detail-panel-judgment")).toHaveAttribute("data-judgment-first", "edit-conflict");
    expect(screen.getByTestId("map-detail-panel-judgment-action")).toHaveTextContent("Document");
  });

  it("a document's one filled control is opening it, and it has no edit menu or full-detail step", () => {
    renderPanel(vi.fn(), { kind: "document", documentAddress: docsVaultAddress({ slug: "adr-002" }) });
    const open = screen.getByTestId("map-detail-panel-open-document");
    expect(open).toHaveAttribute("href", "/docs/?slug=adr-002");
    expect(screen.getByTestId("map-detail-panel")).toHaveAttribute("data-panel-emphasis", "open-document");
    expect(filledControls()).toEqual([open]);
    expect(screen.queryByTestId("map-detail-panel-edit-menu-trigger")).not.toBeInTheDocument();
    expect(screen.queryByTestId("map-detail-panel-open-full-detail")).not.toBeInTheDocument();
  });

  it("a document with a raised question fills no control, so the warning row holds the attention", () => {
    renderPanel(undefined, { kind: "document", documentAddress: docsVaultAddress({ slug: "adr-002" }), review: { ...noReview, raised: { note: null } } });
    expect(screen.getByTestId("map-detail-panel")).toHaveAttribute("data-panel-emphasis", "open-document");
    expect(filledControls()).toHaveLength(0);
  });

  it("quiets the filled action while a guided presentation owns the next step", () => {
    renderPanel(undefined, {
      kind: "capability",
      review: { ...noReview, raised: { note: null } },
      suppressPrimaryAction: true,
    });
    const panel = screen.getByTestId("map-detail-panel");
    expect(panel).toHaveAttribute("data-primary-action-suppressed", "true");
    expect(panel).toHaveAttribute("data-panel-emphasis", "judgment");
    expect(filledControls()).toHaveLength(0);
  });
});

describe("OntologyMapDetailPanel — footer menus", () => {
  it("asks the agent from the footer in one press, and only where an agent exists", () => {
    const onAskAgent = vi.fn();
    const { unmount } = renderPanel(undefined, { onAskAgent });
    const ask = screen.getByTestId("map-detail-panel-action-ask-agent");
    expect(screen.getByTestId("map-detail-panel-footer")).toContainElement(ask);
    expect(ask).toHaveAccessibleName("Ask agent");
    fireEvent.click(ask);
    expect(onAskAgent).toHaveBeenCalledTimes(1);
    unmount();

    renderPanel();
    expect(screen.queryByTestId("map-detail-panel-action-ask-agent")).not.toBeInTheDocument();
  });

  it("reveals edit actions in one anchored menu", () => {
    const onEditRelations = vi.fn();
    const onCreateLinked = vi.fn();
    renderPanel(undefined, { onEditRelations, onCreateLinked });

    fireEvent.click(screen.getByTestId("map-detail-panel-edit-menu-trigger"));
    const menu = screen.getByTestId("map-detail-panel-edit-menu");
    expect(menu).toHaveAttribute("role", "menu");
    fireEvent.click(screen.getByTestId("map-detail-panel-action-create-linked"));
    expect(onCreateLinked).toHaveBeenCalledTimes(1);
  });

  it("links the document menu item to the document href when the node has a backing doc", () => {
    renderPanel(undefined, { documentAddress: docsVaultAddress({ slug: "domains/views" }) });
    fireEvent.click(screen.getByTestId("map-detail-panel-more-menu-trigger"));
    const link = screen.getByTestId("map-detail-panel-action-document");
    expect(link.tagName).toBe("A");
    expect(link).toHaveAttribute("href", "/docs/?slug=domains%2Fviews");
  });

  it("hides the document item when the node has no document href (no dead affordance)", () => {
    renderPanel(undefined, { documentAddress: null });
    expect(screen.queryByTestId("map-detail-panel-action-document")).not.toBeInTheDocument();
  });

  it.each([
    ["edit", {}, "map-detail-panel-action-edit", labels.actionEditRelations],
    ["more", { documentAddress: null, meaningEditAddress: null }, "map-detail-panel-action-handoff", labels.actionCopyHandoff],
  ] as const)("a %s menu holding one action is that action, named by its own label, with no menu trigger", (menu, overrides, testId, label) => {
    renderPanel(undefined, overrides);
    expect(screen.queryByTestId(`map-detail-panel-${menu}-menu-trigger`)).not.toBeInTheDocument();
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(screen.getByTestId(testId)).toHaveTextContent(label);
    expect(screen.getByTestId(testId)).not.toHaveAttribute("aria-haspopup");
  });

  it("gathers two menus of one action each behind one sign, since two long names are wider than the panel", () => {
    renderPanel(undefined, { documentAddress: null });
    expect(screen.queryByTestId("map-detail-panel-action-edit")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("map-detail-panel-more-menu-trigger"));
    expect(within(screen.getByTestId("map-detail-panel-more-menu")).getAllByRole("menuitem").map((item) => item.textContent)).toEqual([labels.actionEditRelations, labels.actionCopyHandoff]);
  });

  it("links a lone edit-relations action to the studio deep link", () => {
    renderPanel();
    expect(screen.getByTestId("map-detail-panel-action-edit")).toHaveAttribute("href", "/topology/?p=domain%3Aviews&workbench=edit");
  });

  it("keeps edit-relations in place when a contextual editor callback is available", () => {
    const onEditRelations = vi.fn();
    renderPanel(undefined, { onEditRelations });
    const action = screen.getByTestId("map-detail-panel-action-edit");
    expect(action.tagName).toBe("BUTTON");
    fireEvent.click(action);
    expect(onEditRelations).toHaveBeenCalledTimes(1);
  });

  it("copies the handoff text from the more menu, and plain mode leaves it out", () => {
    const onCopyHandoff = vi.fn();
    const { unmount } = renderPanel(undefined, { onCopyHandoff });
    fireEvent.click(screen.getByTestId("map-detail-panel-more-menu-trigger"));
    fireEvent.click(screen.getByTestId("map-detail-panel-action-handoff"));
    expect(onCopyHandoff).toHaveBeenCalledWith("node: domains/views");
    unmount();
    renderPanel(undefined, { showHandoff: false });
    expect(screen.queryByTestId("map-detail-panel-action-handoff")).not.toBeInTheDocument();
  });
});

describe("OntologyMapDetailPanel: exit", () => {
  it("closing does not vanish in one frame, and the exit is reported once when it finishes", async () => {
    const onExited = vi.fn();
    const panel = (open: boolean) => (
      <OntologyMapDetailPanel
        open={open}
        onExited={onExited}
        nodeId="domain:views"
        title="Views"
        kind="domain"
        owner={null}
        definition={null}
        powered={false}
        groups={{
          contains: { rows: [], total: 0 },
          usedBy: { rows: [], total: 0 },
          dependsOn: { rows: [], total: 0 },
          belongsTo: { rows: [], total: 0 },
          related: { rows: [], total: 0 },
        }}
        handoffText="node: domains/views"
        documentAddress={null}
        meaningEditAddress={topologyMeaningEditorNodeAddress("domain:views")}
        labels={labels}
        onSelectConnection={() => {}}
        onCopyHandoff={() => {}}
        onClose={() => {}}
      />
    );

    const { rerender } = render(panel(true));
    expect(screen.getByTestId("map-detail-panel")).toBeInTheDocument();

    rerender(panel(false));
    // It is *mid*-exit — still on screen, and unpressable for that frame.
    expect(screen.getByTestId("map-detail-panel")).toBeInTheDocument();
    expect(onExited, "calling during the exit makes the positioner disappear mid-animation").not.toHaveBeenCalled();

    await waitFor(() => expect(onExited).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId("map-detail-panel")).not.toBeInTheDocument();
  });
});

describe("OntologyMapDetailPanel: the channel from row hover out to the map", () => {
  it("the highlight clears when the panel disappears, because pressing a row never delivers pointerleave", () => {
    const onHoverConnection = vi.fn();
    const onHoverEvidence = vi.fn();
    const { unmount } = renderPanel(undefined, {
      onHoverConnection,
      onHoverEvidence,
      reach: {
        needs: [{ id: "capability:cart", label: "장바구니", kind: "capability", line: "needs", links: null, neededBy: 0 }],
        neededBy: [],
        other: [],
      },
    });

    fireEvent.pointerEnter(screen.getByText("장바구니").closest("button")!);
    expect(onHoverConnection).toHaveBeenLastCalledWith("capability:cart");

    unmount();
    expect(onHoverConnection).toHaveBeenLastCalledWith(null);
    expect(onHoverEvidence).toHaveBeenLastCalledWith(null);
  });
});

describe("OntologyMapDetailPanel — changing the concept in place", () => {
  const edit = enMessages.conceptPanel.edit;
  const openEditMenuItem = (testId: string) => {
    fireEvent.click(screen.getByTestId("map-detail-panel-edit-menu-trigger"));
    fireEvent.click(screen.getByTestId(testId));
  };

  it("renames in the name's place and saves on Enter", async () => {
    const onRename = vi.fn().mockResolvedValue(undefined);
    renderPanel(undefined, { onEditRelations: vi.fn(), onRename });
    openEditMenuItem("map-detail-panel-action-rename");
    const field = screen.getByTestId("map-detail-panel-rename");
    expect(field).toHaveValue("Views");
    fireEvent.change(field, { target: { value: "Screens" } });
    fireEvent.keyDown(field, { key: "Enter" });
    await waitFor(() => expect(onRename).toHaveBeenCalledWith("Screens"));
    await waitFor(() => expect(screen.queryByTestId("map-detail-panel-rename")).not.toBeInTheDocument());
  });

  it("keeps Save lit and says it is saving while the name is written", async () => {
    let finish = () => {};
    const onRename = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    renderPanel(undefined, { onRename });
    openEditMenuItem("map-detail-panel-action-rename");
    fireEvent.change(screen.getByTestId("map-detail-panel-rename"), { target: { value: "Screens" } });
    const save = screen.getByTestId("map-detail-panel-rename-save");
    fireEvent.click(save);
    expect(save).toHaveAttribute("aria-busy", "true");
    expect(save).not.toBeDisabled();
    await waitFor(() => expect(save).toHaveTextContent(edit.saving));
    fireEvent.click(save);
    expect(onRename).toHaveBeenCalledTimes(1);
    finish();
    await waitFor(() => expect(screen.queryByTestId("map-detail-panel-rename")).not.toBeInTheDocument());
  });

  it("edits the description in one step and leaves it untouched on Escape", async () => {
    const onSaveDescription = vi.fn().mockResolvedValue(undefined);
    renderPanel(undefined, { onEditRelations: vi.fn(), onSaveDescription });
    openEditMenuItem("map-detail-panel-action-describe");
    const field = screen.getByTestId("map-detail-panel-describe");
    expect(field).toHaveValue("Views draw what the vault holds.");
    fireEvent.keyDown(field, { key: "Escape" });
    expect(onSaveDescription).not.toHaveBeenCalled();
    expect(screen.queryByTestId("map-detail-panel-describe")).not.toBeInTheDocument();
  });

  it("names what still points here before deleting", async () => {
    const onDelete = vi.fn().mockResolvedValue(undefined);
    renderPanel(undefined, {
      onEditRelations: vi.fn(),
      deleteConcept: { fileName: "views", referrers: [{ slug: "capabilities/map", title: "Map" }], left: [], onDelete },
    });
    openEditMenuItem("map-detail-panel-action-delete");
    const confirm = screen.getByTestId("map-detail-panel-delete-confirm");
    expect(confirm).toHaveTextContent("The map keeps only its file name, “views”, while this document names it.");
    expect(screen.getByTestId("map-detail-panel-delete-referrers")).toHaveTextContent("Map");
    expect(onDelete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("map-detail-panel-delete-confirm-button"));
    await waitFor(() => expect(onDelete).toHaveBeenCalledTimes(1));
    expect(edit.deleteConfirm).toBe("Delete");
  });

  it("deletes the document it asked about, and closes when that one has changed", async () => {
    const asked = vi.fn().mockRejectedValue(new VaultConflictError("capabilities/views", 1000, 2000));
    const written = vi.fn();
    const { rerender } = renderPanel(undefined, { deleteConcept: { fileName: "views", referrers: [], left: [], onDelete: asked } });
    openEditMenuItem("map-detail-panel-action-delete");
    rerender(panelElement(undefined, { deleteConcept: { fileName: "views", referrers: [], left: [], onDelete: written } }));
    fireEvent.click(screen.getByTestId("map-detail-panel-delete-confirm-button"));
    await waitFor(() => expect(screen.queryByTestId("map-detail-panel-delete-confirm")).toBeNull());
    expect(asked).toHaveBeenCalledTimes(1);
    expect(written).not.toHaveBeenCalled();
  });

  it("names what stays without its parent, instead of saying nothing points here", () => {
    renderPanel(undefined, { deleteConcept: { fileName: "views", referrers: [], left: [{ slug: "elements/card-form", title: "Card form" }], onDelete: vi.fn() } });
    openEditMenuItem("map-detail-panel-action-delete");
    const confirm = screen.getByTestId("map-detail-panel-delete-confirm");
    expect(confirm).toHaveTextContent("This concept stays on the map without its parent.Card form");
    expect(confirm).not.toHaveTextContent("No other document points here.");
  });

  it("gives the edit menu the keyboard back when the delete question is left with Escape", async () => {
    renderPanel(undefined, { onRename: vi.fn(), deleteConcept: { fileName: "views", referrers: [], left: [], onDelete: vi.fn() } });
    openEditMenuItem("map-detail-panel-action-delete");
    fireEvent.keyDown(screen.getByTestId("map-detail-panel-delete-confirm"), { key: "Escape" });
    expect(screen.queryByTestId("map-detail-panel-delete-confirm")).toBeNull();
    await waitFor(() => expect(screen.getByTestId("map-detail-panel-edit-menu-trigger")).toHaveFocus());
  });

  it("asks before Escape drops changed text, and leaves unchanged text at once", () => {
    renderPanel(undefined, { onRename: vi.fn(), onSaveDescription: vi.fn() });
    openEditMenuItem("map-detail-panel-action-describe");
    const field = screen.getByTestId("map-detail-panel-describe");
    fireEvent.change(field, { target: { value: "Half a thought" } });
    fireEvent.keyDown(field, { key: "Escape" });
    expect(screen.getByTestId("map-detail-panel-describe")).toHaveValue("Half a thought");
    act(() => answerAskedClose(true));
    expect(screen.queryByTestId("map-detail-panel-describe")).toBeNull();
  });

  it.each([
    ["description", "map-detail-panel-action-describe", "map-detail-panel-describe"],
    ["name", "map-detail-panel-action-rename", "map-detail-panel-rename"],
  ])("never saves a typed %s over a file that changed under it without a press that says so", async (what, action, testId) => {
    const save = vi.fn().mockResolvedValue(undefined);
    const props = { onRename: save, onSaveDescription: save };
    const { conflictTakeFile, conflictKeepMine, conflictBackToMine } = enMessages.vaultWidgets.editor;
    const { rerender } = renderPanel(undefined, props);
    openEditMenuItem(action);
    fireEvent.change(screen.getByTestId(testId), { target: { value: "Mine" } });
    rerender(panelElement(undefined, { ...props, ...(what === "name" ? { title: "Theirs" } : { definition: "Theirs" }) }));
    fireEvent.keyDown(screen.getByTestId(testId), { key: "Enter" });
    expect(save).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: conflictTakeFile }));
    expect(screen.getByTestId(testId)).toHaveValue("Theirs");
    fireEvent.click(screen.getByRole("button", { name: conflictBackToMine }));
    expect(screen.getByTestId(testId)).toHaveValue("Mine");
    expect(save).not.toHaveBeenCalled();
    cleanup();

    const again = renderPanel(undefined, props);
    openEditMenuItem(action);
    fireEvent.change(screen.getByTestId(testId), { target: { value: "Mine" } });
    again.rerender(panelElement(undefined, { ...props, ...(what === "name" ? { title: "Theirs" } : { definition: "Theirs" }) }));
    fireEvent.click(screen.getByRole("button", { name: conflictKeepMine }));
    await waitFor(() => expect(save.mock.calls).toEqual([["Mine"]]));
  });

  it.each([
    ["description", "map-detail-panel-action-describe", "map-detail-panel-describe"],
    ["name", "map-detail-panel-action-rename", "map-detail-panel-rename"],
  ])("says for as long as it is so that the file of a typed %s is gone, and copies it where Save stood", async (_what, action, testId) => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { clipboard: { writeText } }));
    const { gone } = enMessages.vaultWidgets.editor;
    const save = vi.fn().mockResolvedValue(undefined);
    const props = { onRename: save, onSaveDescription: save };
    const { rerender } = renderPanel(undefined, props);
    openEditMenuItem(action);
    fireEvent.change(screen.getByTestId(testId), { target: { value: "Half a thought" } });
    expect(screen.queryByText(gone.cannotSave)).toBeNull();
    rerender(panelElement(undefined, { ...props, documentLost: true }));
    expect(await screen.findByText(gone.cannotSave)).toBeVisible();
    expect(screen.queryByTestId(`${testId}-save`)).toBeNull();
    fireEvent.keyDown(screen.getByTestId(testId), { key: "Enter" });
    expect(save).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: gone.copy }));
    expect(await screen.findByRole("button", { name: gone.copied })).toBeVisible();
    expect(writeText).toHaveBeenCalledWith("Half a thought");
    expect(screen.getByTestId(testId)).toHaveValue("Half a thought");
    rerender(panelElement(undefined, { ...props, documentLost: false }));
    expect(await screen.findByTestId(`${testId}-save`)).toBeVisible();
    vi.unstubAllGlobals();
  });

  it("opens a paragraph with the caret after it and a name selected, and moves neither when the window comes back", () => {
    renderPanel(undefined, { onRename: vi.fn(), onSaveDescription: vi.fn() });
    const caretOf = (testId: string) => {
      const field = screen.getByTestId<HTMLTextAreaElement>(testId);
      const opened = [field.selectionStart, field.selectionEnd];
      field.setSelectionRange(3, 3);
      field.blur();
      field.focus();
      return { opened, length: field.value.length, back: field.selectionStart };
    };
    openEditMenuItem("map-detail-panel-action-describe");
    const paragraph = caretOf("map-detail-panel-describe");
    expect(paragraph).toEqual({ opened: [paragraph.length, paragraph.length], length: paragraph.length, back: 3 });
    fireEvent.keyDown(screen.getByTestId("map-detail-panel-describe"), { key: "Escape" });
    openEditMenuItem("map-detail-panel-action-rename");
    const name = caretOf("map-detail-panel-rename");
    expect(name).toEqual({ opened: [0, name.length], length: name.length, back: 3 });
  });

  it("opens the edit the map's menu asked for, once", () => {
    const onAskedEditTaken = vi.fn();
    const props = { onRename: vi.fn(), deleteConcept: { fileName: "views", referrers: [], left: [], onDelete: vi.fn() } };
    const { rerender } = renderPanel(undefined, { ...props, onAskedEditTaken });
    rerender(panelElement(undefined, { ...props, askedEdit: "rename", onAskedEditTaken }));
    expect(screen.getByTestId("map-detail-panel-rename")).toHaveValue("Views");
    expect(onAskedEditTaken).toHaveBeenCalledTimes(1);
    rerender(panelElement(undefined, { ...props, askedEdit: null, onAskedEditTaken }));
    expect(screen.getByTestId("map-detail-panel-rename")).toBeInTheDocument();
  });
});
