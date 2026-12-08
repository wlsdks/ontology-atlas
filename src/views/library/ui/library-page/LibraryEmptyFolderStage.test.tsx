import { render, screen } from "@testing-library/react";
import { IntlProvider, useTranslations } from "use-intl";
import { describe, expect, it, vi } from "vitest";

import koMessages from "../../../../../messages/ko.json";
import { LibraryEmptyFolderStage } from "./LibraryEmptyFolderStage";

// No router mounts here; the link is an anchor whose href names the address it opens.
vi.mock("@/shared/ui/routing/link", () => import("@/tests/helpers/address-link"));
// The copy machinery is its own feature; this stage only words what the agent check answered.
vi.mock("@/features/library", () => ({
  copyNeedsConfirm: () => false,
  dismissSourceCopy: () => undefined,
  stopSourceCopy: () => undefined,
  useSourceCopy: () => null,
  useSourceDrop: () => ({ over: false }),
  LargeCopyConfirm: () => null,
  SkippedFilesDialog: () => null,
  SourceCopyLine: () => null,
}));

const sources = {
  runDiscovery: async () => undefined,
  sourceImportFeedback: "idle",
  handleAddFiles: () => undefined,
  handleFindDocuments: () => undefined,
  handleShowFoundDocuments: () => undefined,
  found: { inFolderSummary: null, elsewhere: [] },
  fileManager: "finder",
  startCopy: () => undefined,
  copyAllRequest: () => null,
  handleHideSuggestion: () => undefined,
  handleAddCandidates: () => undefined,
  handleRevealSourcesFolder: () => undefined,
  vaultScope: "/vault",
} as unknown as Parameters<typeof LibraryEmptyFolderStage>[0]["sources"];

function Stage({ agentConnected, agentChecking, agentName }: { agentConnected: boolean; agentChecking: boolean; agentName: string | null }) {
  const t = useTranslations("library");
  return (
    <LibraryEmptyFolderStage
      t={t}
      handle={{ name: "shop-vault" } as FileSystemDirectoryHandle}
      nativeVaultRootPath="/vault"
      busy={false}
      openImport={() => undefined}
      conversationDoor={null}
      sources={sources}
      agentName={agentName}
      agentConnected={agentConnected}
      agentChecking={agentChecking}
    />
  );
}

function mount(props: Parameters<typeof Stage>[0]) {
  return render(
    <IntlProvider locale="ko" messages={koMessages}>
      <Stage {...props} />
    </IntlProvider>,
  );
}

describe("the empty Wiki's agent line", () => {
  it("makes no claim about an agent while the agent check has not answered", () => {
    mount({ agentConnected: false, agentChecking: true, agentName: null });
    expect(screen.queryByTestId("library-start-agent-note")).toBeNull();
    const body = screen.getByTestId("library-start-body");
    expect(body).toHaveAttribute("data-pending", "true");
    expect(body).toHaveAttribute("aria-hidden", "true");
  });

  it("names the connected agent once the check answers, with no no-agent line", () => {
    mount({ agentConnected: true, agentChecking: false, agentName: "Claude Agent" });
    expect(screen.queryByTestId("library-start-agent-note")).toBeNull();
    const body = screen.getByTestId("library-start-body");
    expect(body).not.toHaveAttribute("data-pending");
    expect(body).toHaveTextContent("Claude Agent");
  });

  it("says no agent is connected only after the check answers none", () => {
    mount({ agentConnected: false, agentChecking: false, agentName: null });
    expect(screen.getByTestId("library-start-agent-note")).toBeInTheDocument();
    expect(screen.getByTestId("library-start-body")).not.toHaveAttribute("aria-hidden");
  });
});
