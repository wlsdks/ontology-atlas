import { render, renderHook, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { IntlProvider } from "use-intl";
import { expect, it, vi } from "vitest";

import en from "../../../../messages/en.json";
import { PoppedWords } from "../ui/acts/PoppedWords";
import { SwitchQuestion } from "../ui/acts/SwitchQuestion";
import { branchActs, offerOver, type SwitchOffer } from "./branch-acts";
import { useBranchActs } from "./use-branch-acts";

/** While no stash can be made, no press may lead to one, whatever the constant says today. */
vi.mock("./set-aside", () => ({ CAN_SET_ASIDE: false }));
const rust = vi.hoisted(() => ({ switchBranch: vi.fn(), createBranch: vi.fn(), makeStash: vi.fn(), returnStash: vi.fn(), dropStash: vi.fn(), restoreStash: vi.fn() }));
vi.mock("@/shared/lib/git/repository/branch-acts", () => rust);

const wrapper = ({ children }: { children: ReactNode }) => <IntlProvider locale="en" messages={en}>{children}</IntlProvider>;
const goal = { kind: "switch", to: { kind: "local", branch: "main" } } as const;
const asked = (offers: SwitchOffer) => ({ goal, seen: { branch: "feat/x", head: null }, files: [{ path: "a.ts", added: 1, removed: 0 }], total: 1, hasOpenAgent: false, offers });
const actsNow = () =>
  renderHook(
    () => useBranchActs({ vaultPath: "/work", status: null, here: [], isBusy: false, refresh: async () => {}, isOnScreen: () => true, onOpen: vi.fn(), onRefused: vi.fn(), onBegin: vi.fn(), failureLookup: (() => "") as never }),
    { wrapper },
  ).result.current;

it("offers no act that makes a stash, and an answer that asks for one does nothing", async () => {
  branchActs.of("/work");
  expect(actsNow().stash).toBeNull();
  await actsNow().go("stash");
  expect(rust.makeStash).not.toHaveBeenCalled();
  expect(rust.switchBranch).not.toHaveBeenCalled();
});

it("asks only whether to bring the files, and where they are in the way says to commit them", () => {
  const { rerender } = render(<SwitchQuestion asked={asked({ kind: "both" })} onGo={vi.fn()} onCancel={vi.fn()} onAgain={vi.fn()} onSee={vi.fn()} />, { wrapper });
  expect(screen.queryAllByRole("radio")).toEqual([]);
  expect(screen.getByRole("dialog")).not.toHaveTextContent(/stash/i);
  const offers = offerOver({ kind: "in-way", changed: ["a.ts"], new: ["b.ts"], ignored: [] }, { kind: "both" });
  expect(offers).toEqual({ kind: "nothing", files: ["a.ts", "b.ts"], because: "uncommitted" });
  rerender(<SwitchQuestion asked={asked(offers)} onGo={vi.fn()} onCancel={vi.fn()} onAgain={vi.fn()} onSee={vi.fn()} />);
  expect(screen.getByRole("dialog")).toHaveTextContent("Commit them first");
  expect(screen.getByRole("dialog")).not.toHaveTextContent(/stash/i);
  expect(screen.getAllByRole("button").map((button) => button.getAttribute("aria-label") ?? button.textContent)).toEqual(["a.ts", "b.ts", "Close"]);
});

it("offers no other stash after a Pop", () => {
  render(<PoppedWords said={{ kind: "popped", files: 2, message: "feat/x", kept: null }} acts={actsNow()} />, { wrapper });
  expect(screen.getByRole("status")).toHaveTextContent("2 files are back.");
  expect(screen.queryAllByRole("button")).toEqual([]);
});
