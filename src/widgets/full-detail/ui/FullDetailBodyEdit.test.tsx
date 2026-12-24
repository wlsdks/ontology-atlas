import { act, fireEvent, render, screen } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { clearEditorDraft, documentDraftScope, documentsWithUnsavedText, readEditorDraft, writeEditorDraft } from "@/entities/docs-vault";
import { hasUnsavedText } from "@/shared/lib/navigation/unsaved-text";
import en from "../../../../messages/en.json";
import { FullDetailBodyEdit } from "./FullDetailBodyEdit";

const show = vi.hoisted(() => vi.fn());
vi.mock("@/shared/ui", async (original) => ({ ...(await original<object>()), useToast: () => ({ show }) }));
vi.mock("@/shared/lib/vault-folder/native-vault/tauri-note-texts", () => ({
  readNoteTexts: async (texts: string[]) => texts.map((text) => ({ body: text.slice(text.indexOf("\n---\n") + 5) })),
}));

const HEAD = "---\nkind: capability\n---\n\n";
const at = { vaultScope: documentDraftScope("/Users/me/shop"), slug: "capabilities/refund", title: "Refund" };
const open = (onSave: () => void | Promise<void> = () => {}, raw = `${HEAD}Old.\n`) =>
  render(
    <IntlProvider locale="en" messages={en}>
      <FullDetailBodyEdit document={{ ...at, raw, body: "Old.", mtime: 1, isGone: false }} onSave={onSave} />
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
    expect(documentsWithUnsavedText("/Users/me/shop")).toEqual([at.slug]);

    open();
    expect(await screen.findByTestId("node-explanation-waiting")).toHaveTextContent(en.vaultWidgets.documentHead.unsaved);
    fireEvent.click(screen.getByTestId("node-explanation-discard"));
    expect(readEditorDraft(at.vaultScope, at.slug)).toBeNull();
    expect(screen.getByTestId("node-explanation-rendered")).toHaveTextContent("Old.");
  });

  it("holds nothing back once kept words that ended in a blank are gone on with and saved as they stand", async () => {
    const onSave = vi.fn();
    writeEditorDraft(at.vaultScope, { slug: at.slug, content: `${HEAD}Half a thought \n`, diskContent: `${HEAD}Old.\n`, updatedAt: 1 });
    open(onSave);
    await screen.findByTestId("node-explanation-waiting");
    fireEvent.click(screen.getByTestId("node-explanation-edit-button"));
    await act(async () => fireEvent.click(screen.getByTestId("node-explanation-save")));
    expect(onSave).toHaveBeenCalledWith("Half a thought");
    expect(readEditorDraft(at.vaultScope, at.slug)).toBeNull();
  });

  it("keeps words written since a save began, though that save finishes after them", async () => {
    let finish!: () => void;
    const first = open(() => new Promise<void>((resolve) => { finish = resolve; }));
    fireEvent.click(screen.getByTestId("node-explanation-edit-button"));
    type("Saved.");
    fireEvent.click(screen.getByTestId("node-explanation-save"));
    first.unmount();
    writeEditorDraft(at.vaultScope, { slug: at.slug, content: `${HEAD}Saved. And more.\n`, diskContent: `${HEAD}Old.\n`, updatedAt: 2 });
    await act(async () => finish());
    expect(readEditorDraft(at.vaultScope, at.slug)).toMatchObject({ content: `${HEAD}Saved. And more.\n`, diskContent: `${HEAD}Saved.\n` });
  });

  it("keeps the words of a Windows file as an edit of the same file", () => {
    const view = open(() => {}, `${HEAD}Old.\n`.replaceAll("\n", "\r\n"));
    fireEvent.click(screen.getByTestId("node-explanation-edit-button"));
    type("Half");
    view.unmount();
    expect(readEditorDraft(at.vaultScope, at.slug)).toMatchObject({ content: `${HEAD}Half\n`, diskContent: `${HEAD}Old.\n` });
  });

  it("never writes over a draft that changed the head, and says where to go on with it", async () => {
    writeEditorDraft(at.vaultScope, { slug: at.slug, content: "---\nkind: element\n---\n\nOld.\n", diskContent: `${HEAD}Old.\n`, updatedAt: 1 });
    open();
    expect(await screen.findByText(en.fullDetail.body.draftInDocuments)).toBeVisible();
    expect(screen.queryByTestId("node-explanation-edit-button")).toBeNull();
  });
});
