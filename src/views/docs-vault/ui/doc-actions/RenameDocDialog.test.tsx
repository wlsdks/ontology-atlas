import { act, fireEvent, render, screen } from "@testing-library/react";
import { waitFor } from "@/tests/helpers/wait-for";
import { IntlProvider } from "use-intl";
import { describe, expect, it, vi } from "vitest";

import koMessages from "../../../../../messages/ko.json";
import { VaultConflictError } from "@/entities/vault-session";
import { RenameDocDialog } from "./RenameDocDialog";

// Stands in for Rust's editor slug, which `vault-edit`'s own tests pin.
vi.mock("@/shared/lib/vault-folder/native-vault/tauri-vault-edit", () => ({
  editorSlug: async (title: string) =>
    title.trim().toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, "").replace(/\s+/g, "-").replace(/-+/g, "-"),
}));
import type { RenameDocTarget } from "../../model/use-doc-write-actions";

const target: RenameDocTarget = {
  slug: "capabilities/mcp-tool-server",
  title: "MCP 도구 서버",
  referrerCount: 4,
};
const ko = koMessages.docsVault.renameDialog;

function renderDialog(onConfirm = vi.fn().mockResolvedValue(undefined), renamed: RenameDocTarget = target) {
  const taken = new Set(["capabilities/agent-connector-setup"]);
  render(
    <IntlProvider locale="ko" messages={koMessages}>
      <RenameDocDialog
        target={renamed}
        isTaken={(slug) => taken.has(slug)}
        onCancel={vi.fn()}
        onConfirm={onConfirm}
      />
    </IntlProvider>,
  );
  return { onConfirm, input: screen.getByTestId("docs-rename-input") as HTMLInputElement };
}

describe("RenameDocDialog", () => {
  it("starts from the current name and says how many referrers move with it", async () => {
    const { input } = renderDialog();
    expect(input.value).toBe("mcp-tool-server");
    act(() => input.focus());
    expect([input.selectionStart, input.selectionEnd], "typing replaces the old name").toEqual([0, input.value.length]);
    expect(screen.getByTestId("docs-rename-referrers")).toHaveTextContent("4개");
    await waitFor(() => expect(screen.getByTestId("docs-rename-dialog")).toHaveTextContent("capabilities/mcp-tool-server.md"));
    expect(screen.getByTestId("docs-rename-confirm")).toBeDisabled();
  });

  it("turns a typed name into the address, keeping the folder", async () => {
    const { input, onConfirm } = renderDialog();
    fireEvent.change(input, { target: { value: "MCP tool host" } });
    expect(screen.getByTestId("docs-rename-confirm")).toBeDisabled();
    await waitFor(() =>
      expect(screen.getByTestId("docs-rename-dialog")).toHaveTextContent("capabilities/mcp-tool-host.md"),
    );
    await waitFor(() => expect(screen.getByTestId("docs-rename-confirm")).toBeEnabled());
    fireEvent.click(screen.getByTestId("docs-rename-confirm"));
    await waitFor(() => expect(onConfirm).toHaveBeenCalledWith("capabilities/mcp-tool-host"));
  });

  it("refuses a taken address and a name with no letters in place, before anything is sent", async () => {
    const { input, onConfirm } = renderDialog();
    fireEvent.change(input, { target: { value: "agent-connector-setup" } });
    expect(await screen.findByRole("alert")).toHaveTextContent("capabilities/agent-connector-setup.md");
    expect(screen.getByTestId("docs-rename-confirm")).toBeDisabled();

    fireEvent.change(input, { target: { value: "!!!" } });
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(ko.errorNoLetters));
    expect(onConfirm).not.toHaveBeenCalled();
  });

  // On a disk blind to case both names are one file, so the move would clash with itself.
  it("refuses a name that changes only capitals, before anything is sent", async () => {
    const { input, onConfirm } = renderDialog(undefined, { ...target, slug: "capabilities/MCP-Tool-Server" });
    fireEvent.change(input, { target: { value: "mcp-tool-server" } });
    expect(await screen.findByRole("alert")).toHaveTextContent(ko.errorCaseOnly);
    expect(screen.getByTestId("docs-rename-confirm")).toBeDisabled();
    fireEvent.submit(input.closest("form")!);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("says a refused move in the reader's language and stays open", async () => {
    const onConfirm = vi
      .fn()
      .mockRejectedValue(new VaultConflictError("capabilities/mcp-tool-server", 1, 2));
    const { input } = renderDialog(onConfirm);
    fireEvent.change(input, { target: { value: "mcp-tool-host" } });
    await waitFor(() => expect(screen.getByTestId("docs-rename-confirm")).toBeEnabled());
    fireEvent.click(screen.getByTestId("docs-rename-confirm"));
    const failure = await screen.findByTestId("docs-rename-failure");
    expect(failure).toHaveTextContent(ko.errorConflict);
    expect(failure.textContent).not.toMatch(/Vault conflict/);
    expect(screen.getByTestId("docs-rename-dialog")).toBeInTheDocument();
  });
});
