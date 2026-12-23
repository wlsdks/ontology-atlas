import { fireEvent, render, screen } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { clearEditorDraft, documentsWithUnsavedText, readEditorDraft, writeEditorDraft } from "@/entities/docs-vault";
import { hasUnsavedText } from "@/shared/lib/navigation/unsaved-text";
import en from "../../../../messages/en.json";
import { FullDetailBodyEdit } from "./FullDetailBodyEdit";

const show = vi.hoisted(() => vi.fn());
vi.mock("@/shared/ui", async (original) => ({ ...(await original<object>()), useToast: () => ({ show }) }));
vi.mock("@/shared/lib/vault-folder/native-vault/tauri-note-texts", () => ({
  readNoteTexts: async (texts: string[]) => texts.map((text) => ({ body: text.slice(text.indexOf("\n---\n") + 5) })),
}));

const HEAD = "---\nkind: capability\n---\n\n";
const at = { vaultScope: "local:shop", slug: "capabilities/refund" };
const open = () =>
  render(
    <IntlProvider locale="en" messages={en}>
      <FullDetailBodyEdit document={{ ...at, raw: `${HEAD}Old.\n`, body: "Old.", mtime: 1, isGone: false }} onSave={() => {}} />
    </IntlProvider>,
  );
const type = (text: string) => fireEvent.change(screen.getByTestId("node-explanation-input"), { target: { value: text } });

beforeEach(() => {
  clearEditorDraft(at.vaultScope, at.slug);
  show.mockClear();
});

describe("the full detail's body", () => {
  it("keeps half-written words as the draft Documents reads, says so, and offers them on coming back", async () => {
    const first = open();
    fireEvent.click(screen.getByTestId("node-explanation-edit-button"));
    type("Half a th");
    expect(hasUnsavedText()).toBe(false);
    first.unmount();
    expect(show).toHaveBeenCalledWith(en.fullDetail.body.leftWithDraft, "info");
    expect(readEditorDraft(at.vaultScope, at.slug)?.content).toBe(`${HEAD}Half a th\n`);
    expect(documentsWithUnsavedText("shop")).toEqual([at.slug]);

    open();
    expect(await screen.findByTestId("node-explanation-waiting")).toHaveTextContent(en.docsVault.fileActions.unsaved);
    fireEvent.click(screen.getByTestId("node-explanation-discard"));
    expect(readEditorDraft(at.vaultScope, at.slug)).toBeNull();
    expect(screen.getByTestId("node-explanation-rendered")).toHaveTextContent("Old.");
  });

  it("never writes over a draft that changed the head, and says where to go on with it", async () => {
    writeEditorDraft(at.vaultScope, { slug: at.slug, content: "---\nkind: element\n---\n\nOld.\n", diskContent: `${HEAD}Old.\n`, updatedAt: 1 });
    open();
    expect(await screen.findByText(en.fullDetail.body.draftInDocuments)).toBeVisible();
    expect(screen.queryByTestId("node-explanation-edit-button")).toBeNull();
  });
});
