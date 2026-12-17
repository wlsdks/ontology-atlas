import { afterEach, describe, expect, it, vi } from "vitest";

const runtime = vi.hoisted(() => ({ invoke: null as null | ((command: string, args: unknown) => Promise<unknown>) }));

vi.mock("@/shared/lib/vault-folder/native-vault/tauri-vault-runtime", () => ({
  getTauriInvoke: () => runtime.invoke,
}));

import { judgePageWrite, wikiPagePathOf } from "./tauri-wiki-judgement";

const ROOT = "/Users/probe/Ontology Atlas/launch";
const request = { filePath: `${ROOT}/wiki/plan.md`, rawInput: { content: "x" }, toolKind: "edit" };

afterEach(() => {
  runtime.invoke = null;
});

describe("which writes are judged", () => {
  it("names a Markdown file under wiki/ and nothing else", () => {
    expect(wikiPagePathOf(`${ROOT}/wiki/plan.md`, ROOT)).toBe("wiki/plan.md");
    expect(wikiPagePathOf(`${ROOT}/wiki/deep/plan.md`, `${ROOT}/`)).toBe("wiki/deep/plan.md");
    expect(wikiPagePathOf(`${ROOT}/sources/plan.pdf`, ROOT)).toBeNull();
    expect(wikiPagePathOf(`${ROOT}/capabilities/x.md`, ROOT)).toBeNull();
    expect(wikiPagePathOf(`/elsewhere/wiki/plan.md`, ROOT)).toBeNull();
    expect(wikiPagePathOf(null, ROOT)).toBeNull();
  });
});

describe("the app's verdict on a page write", () => {
  it("asks Rust with the open folder, and sends a pass's own view only when it has one", async () => {
    const verdict = { path: "wiki/plan.md", ok: true, problems: [], text: "x", before: null };
    const invoke = vi.fn(async () => verdict);
    runtime.invoke = invoke;
    expect(await judgePageWrite(ROOT, request)).toBe(verdict);
    expect(invoke).toHaveBeenLastCalledWith("wiki_judge_page_write", { request: { rootPath: ROOT, ...request } });
    const held = { page: null, sources: ["sources/plan.pdf"] };
    await judgePageWrite(ROOT, request, held);
    expect(invoke).toHaveBeenLastCalledWith("wiki_judge_page_write", { request: { rootPath: ROOT, ...request, held } });
  });

  it("gives no verdict outside the app or when the folder cannot be read, so the caller asks", async () => {
    expect(await judgePageWrite(ROOT, request)).toBeNull();
    runtime.invoke = vi.fn(async () => Promise.reject("page-unreadable"));
    expect(await judgePageWrite(ROOT, request)).toBeNull();
  });
});
