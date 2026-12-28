import { act, renderHook } from "@testing-library/react";
import { expect, it } from "vitest";

import type { GitCommitInfo } from "@/shared/lib/git/tauri-git";
import { useWorkbenchSelection } from "./use-workbench-selection";

const NEWEST = { hash: "a".repeat(40) } as GitCommitInfo;
const noop = () => undefined;

it("shows the newest commit once the last change is gone, and the change again when it is put back", () => {
  const { result, rerender } = renderHook(
    ({ hasChanges }) =>
      useWorkbenchSelection({
        vaultPath: "/repo/last-change-gone",
        history: [NEWEST],
        historyHasMore: false,
        historyShort: false,
        historyLimit: 30,
        setHistoryLimit: noop,
        setJumpHash: noop,
        hasChanges,
        hasRemoteOnly: false,
      }),
    { initialProps: { hasChanges: true } },
  );
  act(() => result.current.selectStep({ kind: "pending" }));
  rerender({ hasChanges: false });
  expect(result.current.selection).toEqual({ kind: "commit", hash: NEWEST.hash });
  rerender({ hasChanges: true });
  expect(result.current.selection).toEqual({ kind: "pending" });
});
