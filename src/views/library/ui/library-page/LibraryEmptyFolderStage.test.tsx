import { act, render, screen } from "@testing-library/react";
import { IntlProvider, useTranslations } from "use-intl";
import { describe, expect, it, vi } from "vitest";

import koMessages from "../../../../../messages/ko.json";
import { LibraryEmptyFolderStage } from "./LibraryEmptyFolderStage";

// No router mounts here; the link is an anchor whose href names the address it opens.
vi.mock("@/shared/ui/routing/link", () => import("@/tests/helpers/address-link"));
import type { NoteVaultPick } from "@/shared/lib/vault-folder/native-vault/note-vault-protocol";

/** What the stage handed the window drop, so a test can report a dropped note vault. */
const drop = vi.hoisted(() => ({ onNoteVault: null as ((vault: NoteVaultPick) => void) | null }));
// The copy machinery is its own feature; this stage only words what the agent check answered.
vi.mock("@/features/library", () => ({
  copyNeedsConfirm: () => false,
  dismissSourceCopy: () => undefined,
  stopSourceCopy: () => undefined,
  useSourceCopy: () => null,
  useSourceDrop: ({ onNoteVault }: { onNoteVault: (vault: NoteVaultPick) => void }) => {
    drop.onNoteVault = onNoteVault;
    return { over: false };
  },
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
  startCopy: vi.fn(),
  copyAllRequest: () => null,
  handleHideSuggestion: () => undefined,
  handleAddCandidates: () => undefined,
  handleRevealSourcesFolder: () => undefined,
  vaultScope: "/vault",
} as unknown as Parameters<typeof LibraryEmptyFolderStage>[0]["sources"];

type StageProps = {
  agentConnected: boolean;
  agentChecking: boolean;
  agentName: string | null;
  busy?: boolean;
  onNoteVault?: (vault: NoteVaultPick) => void;
};

function Stage({ agentConnected, agentChecking, agentName, busy = false, onNoteVault = () => undefined }: StageProps) {
  const t = useTranslations("library");
  return (
    <LibraryEmptyFolderStage
      t={t}
      handle={{ name: "shop-vault" } as FileSystemDirectoryHandle}
      nativeVaultRootPath="/vault"
      busy={busy}
      openImport={() => undefined}
      onNoteVault={onNoteVault}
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

describe("a note vault dropped on the empty stage", () => {
  const vault: NoteVaultPick = { vaultKey: "note-vault-1", name: "obsidian-vault" };

  it("goes to its confirm and copies nothing", () => {
    const onNoteVault = vi.fn();
    mount({ agentConnected: true, agentChecking: false, agentName: null, onNoteVault });
    act(() => drop.onNoteVault?.(vault));
    expect(onNoteVault).toHaveBeenCalledWith(vault);
    expect(sources.startCopy).not.toHaveBeenCalled();
    expect(screen.queryByTestId("library-copy-notice")).toBeNull();
  });
});
