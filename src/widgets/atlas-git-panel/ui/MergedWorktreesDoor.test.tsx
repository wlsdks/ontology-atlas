import { act, cleanup, render, screen } from "@testing-library/react";
import { IntlProvider, useTranslations } from "use-intl";
import { afterEach, expect, it, vi } from "vitest";
import { readWorkStatus, type WorkStatusSnapshot } from "@/shared/lib/work-status/tauri-work-status";
import { lateAfter } from "@/tests/helpers/late-read";
import en from "../../../../messages/en.json";
import { MergedWorktreesDoor } from "./MergedWorktreesDoor";

vi.mock("@/shared/lib/work-status/tauri-work-status", () => ({ readWorkStatus: vi.fn() }));
vi.mock("@/shared/ui/routing/link", () => import("@/tests/helpers/address-link"));

function Door() {
  return <MergedWorktreesDoor t={useTranslations("atlasGit")} vaultPath="/sample/repo" />;
}
const read = (...standings: string[]) =>
  vi.mocked(readWorkStatus).mockResolvedValue({ worktrees: standings.map((standing, index) => ({ standing, mainCheckout: index === 0, missing: false })) } as unknown as WorkStatusSnapshot);
const draw = () => render(<IntlProvider locale="en" messages={en}><Door /></IntlProvider>);
afterEach(() => {
  cleanup();
  vi.mocked(readWorkStatus).mockReset();
});

it("opens Monitor's Worktrees with how many merged worktrees are left", async () => {
  read("merged", "merged", "ahead", "merged");
  draw();
  const door = await screen.findByTestId("atlas-git-merged-worktrees");
  expect(door).toHaveTextContent("2 merged worktrees left. Clean up in Monitor");
  expect(door).toHaveAttribute("href", expect.stringContaining("/work-status/?view=worktrees"));
});

it.each([
  ["none is merged", () => read("base", "ahead")],
  ["the read failed", () => vi.mocked(readWorkStatus).mockRejectedValue(new Error("no runtime"))],
])("draws nothing when %s", async (_why, answer) => {
  answer();
  draw();
  // The read's answer is drawn inside this act.
  await act(async () => {});
  expect(readWorkStatus).toHaveBeenCalled();
  expect(screen.queryByTestId("atlas-git-merged-worktrees")).toBeNull();
});

it("asks again after a late read instead of settling on none", async () => {
  vi.useFakeTimers();
  try {
    read("base", "merged");
    vi.mocked(readWorkStatus).mockImplementationOnce(lateAfter(30_000));
    draw();
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    expect(screen.queryByTestId("atlas-git-merged-worktrees")).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(screen.getByTestId("atlas-git-merged-worktrees")).toHaveTextContent("1 merged worktree");
  } finally {
    vi.useRealTimers();
  }
});
