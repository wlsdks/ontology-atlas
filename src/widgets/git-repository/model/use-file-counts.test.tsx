import { renderHook, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";

const changedFileCounts = vi.hoisted(() => vi.fn());
vi.mock("@/shared/lib/git/repository/history", () => ({ changedFileCounts }));
vi.mock("@/shared/lib/failures/report-webview-error", () => ({ reportWebviewError: vi.fn() }));

import type { GitPastCommit } from "@/shared/lib/git/repository/history";

import { useFileCounts } from "./use-file-counts";

const commits = (most: number): GitPastCommit[] =>
  Array.from({ length: most }, (_, index) => ({ hash: `h${index}`, shortHash: "", subject: "", author: "", isoTime: "", merge: false, brought: null, broughtBy: null, pullRequestTitle: null, tags: [] }));

it("counts the commits after a page whose counts fail", async () => {
  changedFileCounts.mockImplementation((_vault: string, hashes: string[]) =>
    hashes.includes("h5") ? Promise.reject(new Error("late")) : Promise.resolve(Object.fromEntries(hashes.map((hash) => [hash, 1]))));
  const { result, rerender } = renderHook(({ most }) => useFileCounts("/counted", commits(most)), { initialProps: { most: 200 } });
  await waitFor(() => expect(changedFileCounts).toHaveBeenCalledTimes(1));
  rerender({ most: 600 });
  await waitFor(() => expect(result.current.size).toBe(400));
  expect(result.current.has("h599")).toBe(true);
  expect(changedFileCounts).toHaveBeenCalledTimes(3);
});
