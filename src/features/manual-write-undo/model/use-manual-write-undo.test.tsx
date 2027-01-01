import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { documentDraftScope, holdEditorText } from "@/entities/docs-vault";
import { wroteInApp } from "@/shared/lib/edit-provenance/app-write-windows";
import { useUnsavedText } from "@/shared/lib/navigation/unsaved-text";

import { waitFor } from "@/tests/helpers/wait-for";
import { handEditOnItsWay, trackHandEdit, useManualWriteUndo } from "./use-manual-write-undo";

/** A body in EUC-KR: bytes that are not UTF-8. */
const NOT_UTF8 = Uint8Array.from([0x23, 0x20, 0xb0, 0xe1, 0x0a]);

function setup() {
  const files = new Map<string, string | Uint8Array<ArrayBuffer>>([["domains/a", "old"]]);
  const handleFor = (slug: string) => ({ getFile: async () => new File([files.get(slug) ?? ""], "a.md") });
  const vault = {
    handle: { name: "shop" },
    get fileHandles() {
      return new Map([...files.keys()].map((slug) => [slug, handleFor(slug)]));
    },
    saveDoc: vi.fn(async (slug: string, content: string) => { files.set(slug, content); return content; }),
    createDoc: vi.fn(async (slug: string, content: string) => { files.set(slug, content); return content; }),
    deleteDoc: vi.fn(async (slug: string) => void files.delete(slug)),
  };
  const toast = { show: vi.fn(), dismiss: vi.fn() };
  const chooseAgain = vi.fn();
  const open = (folder = "local:a") => renderHook(
    (props: { folder: string }) =>
      useManualWriteUndo({ vault: vault as never, folder: props.folder, expectRemoval: () => () => undefined, chooseAgain, toast, t: (key) => key }),
    { initialProps: { folder } },
  );
  const hook = open();
  const edit = () =>
    act(() =>
      hook.result.current.runManualWrite({
        slug: "domains/a", name: "Refund",
        write: () => vault.saveDoc("domains/a", "new"),
        message: "saved",
      }),
    );
  return { files, vault, toast, chooseAgain, hook, open, edit };
}

/** Every word about a write stands in its document's one box. */
const ABOUT = { offer: expect.stringMatching(/^document:/) };

describe("undo of a manual write from the keyboard", () => {
  it("puts back the bytes from before the last write, after its toast is gone", async () => {
    const { files, vault, toast, hook, edit } = setup();
    await edit();
    expect(files.get("domains/a")).toBe("new");

    let undid = false;
    await act(async () => {
      undid = hook.result.current.undoLastManualWrite();
    });
    expect(undid).toBe(true);
    expect(files.get("domains/a")).toBe("old");
    // Checked against the text it put there, so an edit since is never undone over.
    expect(vault.saveDoc).toHaveBeenLastCalledWith("domains/a", "old", { expectedText: "new", isEdit: false });
    expect(hook.result.current.undoLastManualWrite()).toBe(false);
    expect(toast.show, "a second press says why nothing happens").toHaveBeenLastCalledWith("manualWrite.undoNone", "info");
  });

  it("says the uid line stays when the text put back had none", async () => {
    const { files, vault, toast, hook, edit } = setup();
    await edit();
    vault.saveDoc.mockImplementation(async (slug, content) => { files.set(slug, `uid: a\n${content}`); return `uid: a\n${content}`; });
    await act(async () => { hook.result.current.undoLastManualWrite(); });
    expect(files.get("domains/a")).toBe("uid: a\nold");
    expect(toast.show).toHaveBeenLastCalledWith("manualWrite.undoneWithUid", "info", undefined, ABOUT);
  });

  it("puts both files of one write back, the last one first", async () => {
    const { files, vault, hook } = setup();
    files.set("project", "before");
    await act(() =>
      hook.result.current.runManualWrite({
        slug: "domains/b", name: "Refund",
        write: () => vault.createDoc("domains/b", "made"),
        also: { slug: "project", write: () => vault.saveDoc("project", "linked") },
        message: "created",
      }),
    );
    await act(async () => {
      hook.result.current.undoLastManualWrite();
    });
    expect(files.get("project")).toBe("before");
    expect(files.has("domains/b")).toBe(false);
  });

  it.each([
    ["the documents editor", () => holdEditorText(documentDraftScope("shop"), "domains/b")],
    ["the concept's own panel", () => renderHook(() => useUnsavedText(true)).unmount],
  ])("keeps a concept just added while words typed for it in %s are not saved, and writes neither file", async (_where, type) => {
    const { files, vault, toast, hook } = setup();
    files.set("project", "before");
    await act(() =>
      hook.result.current.runManualWrite({
        slug: "domains/b", name: "Refund",
        write: () => vault.createDoc("domains/b", "made"),
        also: { slug: "project", write: () => vault.saveDoc("project", "linked") },
        message: "created",
      }),
    );
    const release = type();
    await act(async () => void hook.result.current.undoLastManualWrite());
    expect([...files]).toEqual([["domains/a", "old"], ["project", "linked"], ["domains/b", "made"]]);
    expect(toast.show).toHaveBeenLastCalledWith("manualWrite.undoUnsaved", "warning", undefined, ABOUT);
    release();
    await act(async () => void hook.result.current.undoLastManualWrite());
    expect([...files]).toEqual([["domains/a", "old"], ["project", "before"]]);
  });

  it("says a change was only partly undone, and leaves the file it could not put back for the next Undo", async () => {
    const { files, vault, toast, hook } = setup();
    files.set("project", "before");
    await act(() =>
      hook.result.current.runManualWrite({
        slug: "domains/b", name: "Refund",
        write: () => vault.createDoc("domains/b", "made"),
        also: { slug: "project", write: () => vault.saveDoc("project", "linked") },
        message: "created",
      }),
    );
    vault.deleteDoc.mockRejectedValueOnce(new Error("busy"));
    await act(async () => void hook.result.current.undoLastManualWrite());
    expect(files.get("project")).toBe("before");
    expect(toast.show).toHaveBeenLastCalledWith("manualWrite.undoPartly", "error", undefined, ABOUT);
    await act(async () => void hook.result.current.undoLastManualWrite());
    expect(files.has("domains/b")).toBe(false);
    expect(toast.show).toHaveBeenLastCalledWith("manualWrite.undoneNewFile", "info", undefined, ABOUT);
  });

  it("writes nothing once another folder is open", async () => {
    const { files, vault, toast, hook, edit } = setup();
    await edit();
    vault.saveDoc.mockClear();
    hook.rerender({ folder: "local:b" });

    await act(async () => {
      hook.result.current.undoLastManualWrite();
    });
    expect(vault.saveDoc).not.toHaveBeenCalled();
    expect(vault.createDoc).not.toHaveBeenCalled();
    expect(vault.deleteDoc).not.toHaveBeenCalled();
    expect(files.get("domains/a")).toBe("new");
    expect(toast.show).toHaveBeenLastCalledWith("manualWrite.undoOtherFolder", "info");
  });

  it("refuses a write to a file that is not UTF-8 before it runs, so Undo never holds its text", async () => {
    const { files, vault, edit } = setup();
    files.set("domains/a", NOT_UTF8);

    await expect(edit()).rejects.toMatchObject({ code: "not-utf8" });
    expect(vault.saveDoc).not.toHaveBeenCalled();
    expect(files.get("domains/a")).toBe(NOT_UTF8);
  });

  it("leaves a file that stopped being UTF-8 after the write as it is, as changed since", async () => {
    const { files, vault, toast, hook, edit } = setup();
    await edit();
    vault.saveDoc.mockClear();
    files.set("domains/a", NOT_UTF8);

    await act(async () => {
      hook.result.current.undoLastManualWrite();
    });
    expect(vault.saveDoc).not.toHaveBeenCalled();
    expect(files.get("domains/a")).toBe(NOT_UTF8);
    expect(toast.show).toHaveBeenLastCalledWith("manualWrite.undoChanged", "error", undefined, ABOUT);
  });
});

describe("undo after another screen was looked at", () => {
  it("puts the write back", async () => {
    const { files, toast, hook, open, edit } = setup();
    await edit();
    hook.unmount();
    const back = open();

    let undid = false;
    await act(async () => {
      undid = back.result.current.undoLastManualWrite();
    });
    expect(undid).toBe(true);
    expect(files.get("domains/a")).toBe("old");
    expect(toast.show).toHaveBeenLastCalledWith("manualWrite.undone", "info", undefined, ABOUT);
  });

  it("refuses when the file changed meanwhile", async () => {
    const { files, toast, hook, open, edit } = setup();
    await edit();
    hook.unmount();
    files.set("domains/a", "edited elsewhere");
    const back = open();

    await act(async () => void back.result.current.undoLastManualWrite());
    expect(files.get("domains/a")).toBe("edited elsewhere");
    expect(toast.show).toHaveBeenLastCalledWith("manualWrite.undoChanged", "error", undefined, ABOUT);
  });

  it("refuses in another folder", async () => {
    const { files, toast, hook, open, edit } = setup();
    await edit();
    hook.unmount();
    const back = open("local:b");

    await act(async () => void back.result.current.undoLastManualWrite());
    expect(files.get("domains/a")).toBe("new");
    expect(toast.show).toHaveBeenLastCalledWith("manualWrite.undoOtherFolder", "info");
  });
});

it("puts a deleted file back at once when the screen was left before it showed the delete", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  const { files, vault, hook } = setup();
  const shown = vault.fileHandles;
  Object.defineProperty(vault, "fileHandles", { value: shown });
  shown.set("domains/a", { getFile: async () => { if (!files.has("domains/a")) throw new Error("gone"); return new File(["old"], "a.md"); } });
  await act(() => hook.result.current.runManualWrite({ slug: "domains/a", name: "Refund", message: "deleted", write: () => vault.deleteDoc("domains/a").then(() => null) }));
  hook.unmount();
  hook.result.current.undoLastManualWrite();
  for (let turn = 0; turn < 20; turn += 1) await new Promise((next) => setImmediate(next));
  vi.useRealTimers();
  expect(files.get("domains/a")).toBe("old");
});

describe("the Undo a notice offers", () => {
  it("leaves the screen before the next change is written, since only the newest change can be undone", async () => {
    const { vault, toast, hook, edit } = setup();
    toast.show.mockReturnValueOnce("notice:first");
    await edit();
    expect(toast.dismiss).not.toHaveBeenCalledWith("notice:first");

    let dismissedWhenWritten = false;
    await act(() =>
      hook.result.current.runManualWrite({
        slug: "domains/a", name: "Refund",
        write: async () => {
          dismissedWhenWritten = toast.dismiss.mock.calls.some(([id]) => id === "notice:first");
          return vault.saveDoc("domains/a", "newer");
        },
        message: "saved again",
      }),
    );
    expect(dismissedWhenWritten).toBe(true);
  });

  it("leaves the screen once its change is undone", async () => {
    const { toast, hook, edit } = setup();
    toast.show.mockReturnValueOnce("notice:first");
    await edit();

    await act(async () => {
      hook.result.current.undoLastManualWrite();
    });
    expect(toast.dismiss).toHaveBeenCalledWith("notice:first");
    expect(toast.show).toHaveBeenLastCalledWith("manualWrite.undone", "info", undefined, ABOUT);
  });
});

describe("an Undo pressed while a hand edit is on its way", () => {
  /** An edit held at its own reading, before it writes anything. */
  function held(vault: ReturnType<typeof setup>["vault"], hook: ReturnType<typeof setup>["hook"], write: () => Promise<string>) {
    let go!: () => void;
    const read = new Promise<void>((resolve) => void (go = resolve));
    const edit = trackHandEdit(read.then(() => hook.result.current.runManualWrite({ slug: "domains/a", name: "Refund", write, message: "saved again" })));
    void Promise.allSettled([edit]);
    return { go, edit };
  }

  it("waits for it and takes that one back, not the edit before", async () => {
    const { files, vault, toast, hook, edit } = setup();
    await edit();
    const next = held(vault, hook, () => vault.saveDoc("domains/a", "newer"));
    expect(handEditOnItsWay()).toBe(true);
    act(() => void expect(hook.result.current.undoLastManualWrite()).toBe(true));
    await act(async () => {
      next.go();
      await next.edit;
    });
    await waitFor(() => expect(toast.show).toHaveBeenLastCalledWith("manualWrite.undone", "info", undefined, ABOUT));
    expect(files.get("domains/a")).toBe("new");
    expect(toast.show).not.toHaveBeenCalledWith("manualWrite.undoChanged", "error", undefined, ABOUT);
    expect(handEditOnItsWay()).toBe(false);
  });

  it("takes two presses for one Undo", async () => {
    const { files, toast, hook, edit } = setup();
    await edit();
    await act(async () => {
      hook.result.current.undoLastManualWrite();
      hook.result.current.undoLastManualWrite();
    });
    expect(files.get("domains/a")).toBe("old");
    expect(toast.show.mock.calls.map(([message]) => message)).toEqual(["saved", "manualWrite.undone"]);
  });

  it("touches nothing older when that edit fails, whose own notice says so", async () => {
    const { files, vault, toast, hook, edit } = setup();
    await edit();
    const next = held(vault, hook, () => Promise.reject(new Error("disk")));
    act(() => void hook.result.current.undoLastManualWrite());
    await act(async () => {
      next.go();
      await Promise.allSettled([next.edit]);
    });
    expect(files.get("domains/a")).toBe("new");
    expect(toast.show).not.toHaveBeenCalledWith("manualWrite.undone", "info", undefined, ABOUT);
  });

  it("waits until the folder shows a file the edit just made", async () => {
    const { files, vault, toast, hook } = setup();
    const shown = Object.getOwnPropertyDescriptor(vault, "fileHandles")!.get!;
    const before = shown.call(vault) as Map<string, unknown>;
    Object.defineProperty(vault, "fileHandles", { configurable: true, get: () => before });
    await act(() => hook.result.current.runManualWrite({
      slug: "domains/b", name: "Refund", write: () => vault.createDoc("domains/b", "made"), message: "created",
    }));
    act(() => void hook.result.current.undoLastManualWrite());
    await act(async () => undefined);
    expect(toast.show).toHaveBeenLastCalledWith("created", "success", expect.anything(), ABOUT);

    Object.defineProperty(vault, "fileHandles", { configurable: true, get: shown });
    hook.rerender({ folder: "local:a" });
    await waitFor(() => expect(toast.show).toHaveBeenLastCalledWith("manualWrite.undoneNewFile", "info", undefined, ABOUT));
    expect(files.has("domains/b")).toBe(false);
  });
});

it("chooses a deleted concept again once Undo has put its document back", async () => {
  const { files, vault, chooseAgain, hook } = setup();
  await act(() => hook.result.current.runManualWrite({
    slug: "domains/a", name: "Refund", chosen: { slug: "domains/a", nodeId: "domain:a" }, write: () => vault.deleteDoc("domains/a").then(() => null), message: "deleted",
  }));
  expect(chooseAgain).not.toHaveBeenCalled();
  await act(async () => void hook.result.current.undoLastManualWrite());
  expect(files.get("domains/a")).toBe("old");
  expect(chooseAgain).toHaveBeenCalledWith({ slug: "domains/a", nodeId: "domain:a" });
});

describe("another writer's line that lands before the write returns", () => {
  /** An agent adds its line while the write waits for the folder to be read again. */
  const agentAdds = (files: ReturnType<typeof setup>["files"], slug: string) => void files.set(slug, `${String(files.get(slug))}\nagent's line`);

  it("stays, and Undo is refused", async () => {
    const { files, vault, toast, hook } = setup();
    await act(() => hook.result.current.runManualWrite({
      slug: "domains/a", name: "Refund", message: "saved",
      write: async () => {
        const text = await vault.saveDoc("domains/a", "new");
        agentAdds(files, "domains/a");
        return text;
      },
    }));
    await act(async () => void hook.result.current.undoLastManualWrite());
    expect(files.get("domains/a")).toBe("new\nagent's line");
    expect(toast.show).toHaveBeenLastCalledWith("manualWrite.undoChanged", "error", undefined, ABOUT);
  });

  it("stays in the second file of a write, and Undo leaves both files", async () => {
    const { files, vault, toast, hook } = setup();
    files.set("project", "before");
    await act(() => hook.result.current.runManualWrite({
      slug: "domains/b", name: "Refund", message: "created",
      write: () => vault.createDoc("domains/b", "made"),
      also: {
        slug: "project",
        write: async () => {
          const text = await vault.saveDoc("project", "linked");
          agentAdds(files, "project");
          return text;
        },
      },
    }));
    await act(async () => void hook.result.current.undoLastManualWrite());
    expect(files.get("project")).toBe("linked\nagent's line");
    expect(files.get("domains/b")).toBe("made");
    expect(toast.show).toHaveBeenLastCalledWith("manualWrite.undoChanged", "error", undefined, ABOUT);
  });
});

it("takes back a file whose byte order mark the write kept", async () => {
  const { files, toast, hook } = setup();
  await act(() => hook.result.current.runManualWrite({
    slug: "domains/a", name: "Refund", message: "saved",
    write: async () => { files.set("domains/a", "\uFEFFnew"); return "\uFEFFnew"; },
  }));
  await act(async () => void hook.result.current.undoLastManualWrite());
  expect(files.get("domains/a")).toBe("old");
  expect(toast.show).toHaveBeenLastCalledWith("manualWrite.undone", "info", undefined, ABOUT);
});

it("keeps only the file that changed when the second one already said it", async () => {
  const { files, vault, hook } = setup();
  files.set("project", "before");
  await act(() => hook.result.current.runManualWrite({
    slug: "domains/b", name: "Refund", message: "created",
    write: () => vault.createDoc("domains/b", "made"),
    also: { slug: "project", write: async () => false },
  }));
  files.set("project", "an agent's words");
  await act(async () => void hook.result.current.undoLastManualWrite());
  expect([...files]).toEqual([["domains/a", "old"], ["project", "an agent's words"]]);
});

it("knows a deleted file it put back for its own write, so nobody is told it changed outside", async () => {
  const { files, vault, hook } = setup();
  await act(() => hook.result.current.runManualWrite({ slug: "domains/a", name: "Refund", message: "deleted", write: () => vault.deleteDoc("domains/a").then(() => null) }));
  hook.rerender({ folder: "local:a" });
  let putBackAtMs = 0;
  vault.createDoc.mockImplementationOnce(async (slug: string, content: string) => {
    putBackAtMs = Date.now();
    files.set(slug, content);
    return content;
  });
  await act(async () => void hook.result.current.undoLastManualWrite());
  await waitFor(() => expect(files.get("domains/a")).toBe("old"));
  expect(wroteInApp("shop", putBackAtMs, "domains/a")).toBe(true);
});
