import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { IntlProvider, useTranslations } from "use-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

import { sourceRow } from "@/tests/helpers/library-model-literal";

import ko from "../../../../../messages/ko.json";
import { useCompileSender } from "./use-compile-sender";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@/shared/lib/vault-folder/native-vault/tauri-vault-runtime", async (original) => ({ ...await original<object>(), getTauriInvoke: () => invoke }));

const batch = [sourceRow("sources/회의록.docx"), sourceRow("sources/b.md")];
const DIGESTS: Record<string, string> = { "sources/회의록.docx": "a".repeat(64), "sources/b.md": "b".repeat(64) };
const start = vi.fn((_request: { text: string }) => 7);

function sender(isCurrent: () => boolean) {
  const wrapper = ({ children }: { children: ReactNode }) => <IntlProvider locale="ko" messages={ko} timeZone="UTC">{children}</IntlProvider>;
  return renderHook(() => useCompileSender({
    agent: { route: "agent", runtime: null, localModel: null, start, startAside: start }, model: { wikiPages: [], hashes: new Map() },
    locale: "ko", nativeVaultRootPath: "/folder", isCurrent, t: useTranslations("library"), toast: { show: vi.fn() },
  } as unknown as Parameters<typeof useCompileSender>[0]), { wrapper });
}

async function press({ result }: ReturnType<typeof sender>) {
  const digests = await result.current.prepare(batch);
  return digests === false ? false : result.current.send(batch, false, digests);
}

afterEach(() => vi.clearAllMocks());

describe("the request that writes pages", () => {
  it("carries the digest of every source it names, though no page cites one yet", async () => {
    invoke.mockImplementation(async (_command: string, { relativePaths }: { relativePaths: string[] }) => relativePaths.map((relativePath) => ({ relativePath, sha256: DIGESTS[relativePath] })));
    expect(await press(sender(() => true))).toBe(7);
    for (const [path, sha256] of Object.entries(DIGESTS)) expect(start.mock.calls[0]![0].text).toContain(`${path}: ${sha256}`);
  });

  it("is sent without digests when the files could not be read, and not at all once the folder changed or the screen left", async () => {
    invoke.mockRejectedValue(new Error("gone"));
    expect(await press(sender(() => true))).toBe(7);
    expect(start.mock.calls[0]![0].text).not.toContain("sha256 은 여기 있어");
    expect(await press(sender(() => false))).toBe(false);
    const left = sender(() => true);
    const sent = press(left);
    left.unmount();
    expect(await sent).toBe(false);
    expect(start).toHaveBeenCalledOnce();
  });
});
