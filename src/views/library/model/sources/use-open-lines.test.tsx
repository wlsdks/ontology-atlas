import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { IntlProvider } from "use-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { OpenLines } from "@/shared/contract/vault";
import { invokeOf, type OperationFakes } from "@/tests/helpers/fake-operations";

const runtime = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", async (original) => ({ ...(await original<object>()), invoke: runtime.invoke }));

import { useOpenLines } from "./use-open-lines";

const answer = (name: string): OpenLines => ({
  domains: [{ domain: { slug: `domains/${name}`, name }, lines: [] }],
  documentsRead: 1,
  documentsUnreadable: 0,
});
const withRust = (vault_open_lines: OperationFakes["vault_open_lines"]) => runtime.invoke.mockImplementation(invokeOf({ vault_open_lines }));
const korean = ({ children }: { children: ReactNode }) => <IntlProvider locale="ko" messages={{}}>{children}</IntlProvider>;
const names = (domains: ReturnType<typeof useOpenLines>) => domains?.map((group) => group.domain?.name);

afterEach(() => runtime.invoke.mockReset());

describe("useOpenLines", () => {
  it("asks for the folder in the reader's language, and again when the folder changes", async () => {
    const asked: unknown[] = [];
    withRust((input) => {
      asked.push(input);
      return answer(`read-${asked.length}`);
    });
    const { result, rerender } = renderHook(({ stamp }) => useOpenLines("/vault", stamp), { initialProps: { stamp: 1 }, wrapper: korean });
    expect(result.current).toBeNull();
    await waitFor(() => expect(names(result.current)).toEqual(["read-1"]));
    rerender({ stamp: 2 });
    expect(names(result.current)).toEqual(["read-1"]);
    await waitFor(() => expect(names(result.current)).toEqual(["read-2"]));
    expect(asked[0]).toEqual({ vaultPath: "/vault", locale: "ko" });
  });

  it("never shows another folder's lines, also when that folder answers late", async () => {
    let answerOld = () => undefined as void;
    withRust(({ vaultPath }) => (vaultPath === "/old" ? new Promise((resolve) => { answerOld = () => resolve(answer("old")); }) : answer("new")));
    const { result, rerender } = renderHook(({ root }) => useOpenLines(root, 1), { initialProps: { root: "/old" }, wrapper: korean });
    rerender({ root: "/new" });
    expect(result.current).toBeNull();
    await waitFor(() => expect(names(result.current)).toEqual(["new"]));
    await act(async () => answerOld());
    expect(names(result.current)).toEqual(["new"]);
  });

  it("holds nothing when the read fails or the folder has no path, so the page goes on without it", async () => {
    withRust(() => ({ refused: { code: "vault-missing", class: "outside", retry: { kind: "ask" } } }));
    const { result } = renderHook(() => useOpenLines("/vault", 1), { wrapper: korean });
    await waitFor(() => expect(result.current).toEqual([]));
    expect(renderHook(() => useOpenLines(null, 1), { wrapper: korean }).result.current).toEqual([]);
  });
});
