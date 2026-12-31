import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { beforeEach, expect, it, vi } from "vitest";

import type { AgentChangesTakeBackInput, AgentChangesTakeBackShown, TakenBackAtOnce } from "@/shared/contract/agent-changes";
import { changesOf, fileOf, linesOf, requestOf, SHOP } from "@/tests/helpers/agent-changes";
import { invokeOf } from "@/tests/helpers/fake-operations";

import en from "../../../../../messages/en.json";
import { AgentsView } from "./AgentsView";

const invoke = vi.hoisted(() => ({ now: (_command: string, _input?: unknown): Promise<unknown> => Promise.reject(new Error("nothing answers")) }));
vi.mock("@tauri-apps/api/core", async (original) => ({ ...(await original<object>()), Channel: class { onmessage = () => {}; }, invoke: (command: string, input?: unknown) => invoke.now(command, input) }));
vi.mock("@/shared/lib/desktop-shell/native-invoke", () => ({ nativeInvoke: () => invoke.now }));

const PRICE = "src/price.ts";
const goes: AgentChangesTakeBackShown = {
  folders: [{
    folder: "/work/shop-tax",
    isHere: false,
    files: [
      { path: PRICE, becomes: { kind: "taken-back", shows: linesOf("const tax = 0.1;", "const tax = 0;") } },
      { path: "src/tax.ts", becomes: { kind: "removed", shows: null } },
      { path: "README.md", becomes: { kind: "stays", why: { kind: "changed-since", by: ["later"] } } },
    ],
  }],
};
const takenOnce: TakenBackAtOnce = { id: "back-1", at: "2026-12-31T02:00:00.000Z", folder: "/work/shop-tax", files: [PRICE], requests: ["first"], bringsBack: false, isTakenBack: false };

let folderCount = 0;
/** Each test has a folder of its own, since what was read of one outlives the screen. */
function shown({ shows = goes, ends = "done" }: { shows?: AgentChangesTakeBackShown; ends?: "done" | "refused" } = {}) {
  const asked: AgentChangesTakeBackInput[] = [];
  let isTaken = false;
  const first = () => requestOf("first", { files: [fileOf(PRICE, { isTakenBack: isTaken }), fileOf("src/tax.ts", { how: "added", isTakenBack: isTaken })] });
  invoke.now = invokeOf({
    agent_changes: () => changesOf([requestOf("later", { ticket: null, askedAt: "2026-12-31T03:00:00.000Z" }), first()], isTaken ? [takenOnce] : []),
    agent_changes_file: () => ({ kind: "read", shows: linesOf("const tax = 0;", "const tax = 0.1;") }),
    agent_changes_take_back: {
      offer: (input) => {
        asked.push(input);
        return { shown: shows };
      },
      press: () => {
        if (ends === "refused") return [{ kind: "not-done", failure: { code: "agent-changes-agent-works", class: "not-now", retry: { kind: "never" } } }];
        isTaken = !isTaken;
        return [{ kind: "done", did: { folder: "/work/shop-tax", files: 2, moved: [], id: "back-1" } }];
      },
    },
  });
  const onActed = vi.fn();
  render(
    <IntlProvider locale="en" timeZone="UTC" messages={en} onError={(error) => { throw error; }}>
      <AgentsView vaultPath={`${SHOP}-${(folderCount += 1)}`} top={SHOP} onActed={onActed} listSeat={null} />
    </IntlProvider>,
  );
  return { asked, onActed };
}

const list = () => screen.getByTestId("git-agents-list");
const question = () => screen.findByTestId("git-take-back-question");
const press = (name: string | RegExp, among: HTMLElement = document.body) => act(async () => void fireEvent.click(within(among).getByRole("button", { name })));

beforeEach(() => {
  Element.prototype.scrollTo ??= () => {};
});

it("opens the newest ticket with its request's lines, and groups by task and agent on a press", async () => {
  shown();
  expect((await screen.findByTestId("git-agents-facts")).textContent).toBe("2 files in 1 request · Claude Code · Show the price with tax · feat/tax");
  await waitFor(() => expect(screen.getAllByTestId("changed-lines")[0]!.textContent).toContain("const tax = 0.1;"));
  expect(within(list()).getAllByRole("button")[0]!.textContent).toBe("T-12 Prices with tax2 files");
  await press("Agents");
  expect(within(list()).getAllByRole("button")[0]!.textContent).toBe("Claude Code2 files");
});

it("shows every file with what becomes of it before anything is taken back", async () => {
  const { asked, onActed } = shown();
  await screen.findByTestId("git-agents-facts");
  await press("Undo");
  const asks = await question();
  expect(asked).toEqual([expect.objectContaining({ picked: ["first"], place: "where-it-worked" })]);
  expect(within(asks).getByRole("heading", { level: 2 }).textContent).toBe("Undo 2 files?");
  expect(within(asks).getByTestId("git-take-back-folder").textContent).toContain("In /work/shop-tax");
  expect(asks.querySelector('[data-path="src/tax.ts"]')!.textContent).toContain("Will be deleted");
  expect(asks.querySelector('[data-becomes="stays"]')!.textContent).toMatch(/README.md.*Claude Code changed the same lines again/);
  expect(onActed).not.toHaveBeenCalled();
  await act(async () => void fireEvent.click(within(asks).getByRole("checkbox")));
  expect(asked.at(-1)!.place).toBe("here");
});

it("takes back what was shown, says so, and offers the way back", async () => {
  const { asked, onActed } = shown();
  await screen.findByTestId("git-agents-facts");
  await press("Undo");
  await press("Undo", await question());
  const said = await screen.findByTestId("git-take-back-said");
  expect(said.textContent).toContain("Undid 2 files");
  expect(onActed).toHaveBeenCalledTimes(1);
  expect(within(list()).getAllByRole("button")[0]!.textContent).toContain("Undone");
  expect(screen.getByTestId<HTMLButtonElement>("git-take-back").disabled).toBe(true);
  await press("Bring back", said);
  expect(asked.at(-1)!.picked).toEqual(["back-1"]);
  expect(within(await question()).getByRole("heading", { level: 2 }).textContent).toBe("Bring 2 files back?");
});

it("says why nothing was taken back while an agent works", async () => {
  shown({ ends: "refused" });
  await screen.findByTestId("git-agents-facts");
  await press("Undo");
  await press("Undo", await question());
  const said = await screen.findByTestId("git-take-back-said");
  expect(said.textContent).toContain("Nothing was changed");
  expect(said.textContent).toContain("An agent is working in this folder");
});

it("has no press where nothing is left to take back", async () => {
  shown({ shows: { folders: [{ folder: SHOP, isHere: true, files: [{ path: PRICE, becomes: { kind: "as-it-is" } }] }] } });
  await screen.findByTestId("git-agents-facts");
  await press("Undo");
  const asks = await question();
  expect(within(asks).getByRole("heading", { level: 2 }).textContent).toBe("There is nothing to undo");
  expect(within(asks).queryByTestId("git-take-back-go")).toBeNull();
});
