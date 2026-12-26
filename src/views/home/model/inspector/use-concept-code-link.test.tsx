import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { IntlProvider } from "use-intl";
import { beforeEach, expect, it, vi } from "vitest";

import en from "../../../../../messages/en.json";
import type { ConceptCodeFolder } from "@/shared/lib/open-vault/evidence-protocol";
import { useConceptCodeLink } from "./use-concept-code-link";

const { pick, connecting, folder } = vi.hoisted(() => ({
  pick: vi.fn(),
  connecting: { connect: vi.fn(async () => null), busy: false, failed: false },
  folder: { value: null as unknown },
}));
vi.mock("@/shared/lib/project-source/tauri-concept-code-file", () => ({ pickConceptCodeFile: pick }));
vi.mock("@/entities/vault-session", () => ({ useOpenFolderManifest: () => null, heldFolderOf: () => ({ identity: { openId: 1, revision: 1 } }) }));
vi.mock("@/features/project-source-binding", () => ({ projectSlugsOfDocs: () => ["shop"] }));
vi.mock("@/shared/lib/project-source/use-connect-folder", () => ({ useConnectFolder: () => connecting }));
vi.mock("@/features/vault-ontology", () => ({
  useCodeFolders: () => folder.value,
  codeFolderOf: (folders: { usual: unknown; apart: { folder: unknown; slugs: string[] }[] }, slug: string) => folders.apart.find(({ slugs }) => slugs.includes(slug))?.folder ?? folders.usual,
}));

const READY: ConceptCodeFolder = { state: "ready", root: "/code/shop", isCompared: true };
const savePath = vi.fn(async () => undefined);

function open(slug: string) {
  const wrapper = ({ children }: { children: ReactNode }) => <IntlProvider locale="en" messages={en}>{children}</IntlProvider>;
  const options = (vaultSlug: string) => ({
    node: { kind: "capability", projectIds: ["shop"] } as never,
    target: { vaultSlug, frontmatter: {} } as never,
    vaultHandle: {} as FileSystemDirectoryHandle,
    docs: [],
    nodes: [],
    gonePath: null,
    savePath,
  });
  return renderHook(({ at }) => useConceptCodeLink(options(at)), { wrapper, initialProps: { at: slug } });
}

beforeEach(() => {
  vi.clearAllMocks();
  connecting.failed = false;
  folder.value = { answer: "code-folders", usual: { state: "unread" }, apart: [{ folder: READY, slugs: ["a"] }] };
});

it("promises a comparison only for a file a commit can hold", async () => {
  const { result } = open("a");
  for (const isCompared of [true, false]) {
    pick.mockResolvedValueOnce({ path: "x.ts", isCompared });
    await act(async () => result.current!.onPick());
  }
  const says = en.codeReader.link;
  expect(savePath.mock.calls).toEqual([says.linked, says.linkedOnly].map((words) => ["x.ts", words.replace("{path}", "x.ts")]));
});

it("opens one chooser for two presses", async () => {
  pick.mockResolvedValue(null);
  const { result } = open("a");
  await act(async () => { result.current!.onPick(); result.current!.onPick(); });
  expect(pick).toHaveBeenCalledOnce();
});

it("says a failed connection only on the concept it was pressed on", async () => {
  folder.value = { answer: "code-folders", usual: { state: "unconnected" }, apart: [] };
  const { result, rerender } = open("a");
  await act(async () => result.current!.onConnect!());
  connecting.failed = true;
  rerender({ at: "a" });
  expect(result.current!.refusal).toBe(en.codeFolder.failed);
  rerender({ at: "b" });
  expect(result.current!.refusal).toBeNull();
});
