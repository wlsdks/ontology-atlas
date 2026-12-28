import { expect, test, type Page } from "@playwright/test";

import type { HandAsk, HandAtWork, HandRecord, HandStateItem, HandStateSnapshot, HandStep, PickRow } from "../../src/features/mac-hand/contract";
import { agentsOf } from "./agent-talks";
import { FIXTURE_OVERVIEW } from "./organization/organization-bridge";
import { openToday } from "./organization/organization-screen-harness";
import { fakeOperations, fakeStream } from "./fake-operations";
import { seedFirstRunSeen } from "./first-run-seed";
import { installLibraryWorkHarness, type LibraryWorkHarness } from "./library-work-harness";
import { openWikiPlace } from "./library/wiki-place";
import { openFolderFromFirstRun } from "./open-folder";

/**
 * The page side of the hand, over stand-ins for the desk and for the agent's program: no app is looked at or
 * pressed. What the desk does with an answer is proven in Rust.
 */

const REMINDERS = { id: "com.apple.reminders", name: "미리 알림" };
const NOTES = { id: "com.apple.Notes", name: "메모" };
const MAIL = { id: "com.apple.mail", name: "Mail" };
/** The conversation of the panel in the spec that runs, which its first message names. */
let conversation = "";

const nowPlus = (ms: number) => new Date(Date.now() + ms).toISOString();
const picked = (app: typeof NOTES, row: Partial<PickRow> = {}): PickRow => ({ ...app, permission: "allowed", last: null, needsOwnYes: false, ...row });
const asks = (more: Partial<HandAsk> = {}): HandAsk => ({ id: "ask-1", conversation, app: REMINDERS, agent: "Claude Code", unknownSignerPlace: null, runsCode: false, askedAt: nowPlus(0), alsoRead: null, ...more });
const step = (n: number, act: HandStep["act"], part: string, more: Partial<HandStep> = {}): HandStep => ({ n, act, part, text: null, became: "changed", what: null, ...more });
const STEPS = [
  step(1, "press", "장보기", { what: "장보기" }),
  step(2, "press", "새로운 미리 알림"),
  step(3, "write", "제목", { text: "우유", what: "우유" }),
];
const works = (more: Partial<HandAtWork> = {}): HandAtWork => ({
  conversation, app: REMINDERS, beganAt: nowPlus(-19_000), lastActAt: nowPlus(-3_000), waits: "nothing", isStopped: false, isTurnOpen: true, steps: STEPS, ...more,
});
const records = (id: string, more: Partial<HandRecord> = {}): HandRecord => ({
  id, conversation, app: REMINDERS, startedAt: nowPlus(0), tookMs: 21_000, steps: STEPS,
  ending: { kind: "shown", what: "우유", within: "장보기" }, readAt: nowPlus(0), seen: null, ...more,
});

interface Desk {
  /** What the page asked of it, in order. */
  heard: string[];
  /** Whether an answer finds the turn over, so the page has to say the line itself. */
  sends: boolean;
  /** Whether the disk takes that it is off. */
  keeps: boolean;
  tell: (item: HandStateItem) => Promise<void>;
}

/** The desk in place of Rust: its list, its questions and its answers, all kept here. */
async function installDesk(page: Page, start: Partial<HandStateSnapshot> = {}): Promise<Desk> {
  const present: HandStateSnapshot = { isOffered: true, switch: { isOn: true, isKept: true, stopped: null }, control: { isShown: true, hasKeys: false }, isListAddedTo: true, trouble: null, permission: "allowed", everyApp: { isAllowed: false, isKept: true }, picks: [], asks: [], atWork: [], records: [], ...start };
  const tell = await fakeStream(page, "hand_state", () => present);
  const desk: Desk = { heard: [], sends: false, keeps: true, tell };
  let picking = "";
  let answered = "";
  await fakeOperations(page, {
    hand_is_offered: () => present.isOffered,
    hand_app_icon: () => ({ png: null }),
    hand_apps: ({ find }) => {
      const has = ({ name }: { name: string }) => name.toLowerCase().includes(find.toLowerCase());
      const free = (app: typeof NOTES) => ({ ...app, isPicked: false, shutFor: null, runsCode: false });
      return {
        open: [free(REMINDERS), free(NOTES)].filter(has),
        others: [free(MAIL), { id: "com.apple.systempreferences", name: "시스템 설정", isPicked: false, shutFor: "system-settings" as const, runsCode: false }].filter(has),
        more: 0,
      };
    },
    hand_pick: {
      offer: ({ id }) => {
        picking = id;
        return { shown: null };
      },
      press: async () => {
        const row = picked([REMINDERS, NOTES, MAIL].find(({ id }) => id === picking)!, { permission: "unknown" });
        present.picks.push(row);
        desk.heard.push(`pick ${picking}`);
        await tell({ kind: "picked", row });
        return [{ kind: "done", did: row }];
      },
    },
    hand_unpick: {
      offer: ({ id }) => {
        picking = id;
        return { shown: null };
      },
      press: async () => {
        present.picks = present.picks.filter(({ id }) => id !== picking);
        desk.heard.push(`unpick ${picking}`);
        await tell({ kind: "unpicked", app: picking });
        return [{ kind: "done", did: null }];
      },
    },
    hand_every_app_on: {
      offer: () => ({ shown: null }),
      press: async () => {
        desk.heard.push("every app");
        await tell({ kind: "every-app-set", everyApp: { isAllowed: true, isKept: true } });
        return [{ kind: "done", did: null }];
      },
    },
    hand_every_app_off: {
      offer: () => ({ shown: null }),
      press: async () => {
        desk.heard.push("picked apps");
        await tell({ kind: "every-app-set", everyApp: { isAllowed: false, isKept: desk.keeps } });
        return [{ kind: "done", did: null }];
      },
    },
    hand_permission_ask: { offer: () => ({ shown: null }), press: () => { desk.heard.push("permission"); return [{ kind: "done", did: null }]; } },
    hand_ask_answer: {
      offer: ({ ask, answer }) => {
        answered = ask;
        desk.heard.push(`answer ${answer}`);
        return { shown: null };
      },
      press: async () => {
        await tell({ kind: "answered", ask: answered });
        return [{ kind: "done", did: { send: desk.sends } }];
      },
    },
    hand_go_on: { offer: ({ whileInFront }) => { desk.heard.push(`go on ${whileInFront}`); return { shown: null }; }, press: () => [{ kind: "done", did: { send: desk.sends } }] },
    hand_turn_off: {
      offer: () => ({ shown: null }),
      press: async () => {
        desk.heard.push("off");
        const working = present.atWork[0];
        await tell({ kind: "switched", switch: { isOn: false, isKept: desk.keeps, stopped: working ? { conversation: working.conversation, app: working.app } : null } });
        return [{ kind: "done", did: null }];
      },
    },
    hand_turn_on: {
      offer: () => ({ shown: null }),
      press: async () => {
        desk.heard.push("on");
        await tell({ kind: "switched", switch: { isOn: true, isKept: true, stopped: null } });
        return [{ kind: "done", did: null }];
      },
    },
    hand_control_set: {
      offer: ({ isShown }) => {
        present.control = { ...present.control, isShown };
        return { shown: null };
      },
      press: async () => {
        desk.heard.push(present.control.isShown ? "show" : "hide");
        await tell({ kind: "control-set", control: present.control });
        return [{ kind: "done", did: null }];
      },
    },
    hand_stop: { offer: () => ({ shown: null }), press: () => { desk.heard.push("stop"); return [{ kind: "done", did: { sent: null } }]; } },
  });
  return desk;
}

const chatOf = (page: Page) => page.getByTestId("agent-talk-panel");

async function openFolder(page: Page): Promise<LibraryWorkHarness> {
  await seedFirstRunSeen(page);
  return installLibraryWorkHarness(page, { runtimeId: "claude-acp" });
}

async function openChat(page: Page): Promise<void> {
  await openFolderFromFirstRun(page, "ko");
  await page.goto("/ko/library/?guides=off&e2e=1");
  await openWikiPlace(page);
  await page.getByTestId("moru").click();
  await expect(chatOf(page)).toHaveAttribute("data-talk-status", "ready");
}

async function request(page: Page, text: string): Promise<void> {
  await chatOf(page).getByRole("textbox").fill(text);
  await page.getByTestId("talk-send").click();
  await expect(chatOf(page)).toHaveAttribute("data-talk-status", "thinking");
  await agentsOf(page).told();
  conversation = agentsOf(page).now.id;
}

async function openApps(page: Page, locale = "ko"): Promise<void> {
  await openFolderFromFirstRun(page, locale);
  await page.goto(`/${locale}/atlas-hand/?guides=off&e2e=1`);
  await expect(page.getByTestId("mac-hand-board")).toBeVisible();
}

test.describe("the apps agents may use", () => {
  test("an app is found, picked and removed, and one that stays shut says why", async ({ page }) => {
    await openFolder(page);
    const desk = await installDesk(page);
    await openApps(page);
    await expect(page.getByTestId("mac-hand-picked")).toHaveCount(0);

    const shut = page.getByTestId("mac-hand-app-com.apple.systempreferences");
    await expect(shut).toContainText("거기서는 이 Mac의 설정이나 권한까지 바꿀 수 있어요.");
    await expect(shut.getByRole("button")).toHaveCount(0);

    await page.getByTestId("mac-hand-find").fill("메모");
    await expect(shut).toHaveCount(0);
    await page.getByRole("button", { name: "메모 추가" }).click();
    const list = page.getByTestId("mac-hand-picked");
    await expect(list).toContainText("메모");
    await expect(page.getByTestId("mac-hand-open")).toHaveCount(0);

    // macOS is asked about the app once it is on the list, so the first row does not know yet.
    await expect(list).toContainText("macOS 권한을 아직 확인하지 못했어요");
    await list.getByRole("button", { name: "메모 빼기" }).click();
    await expect(list).toHaveCount(0);
    await expect(page.getByTestId("mac-hand-open")).toContainText("메모");
    expect(desk.heard).toEqual(["pick com.apple.Notes", "unpick com.apple.Notes"]);
  });
});

test("macOS is set up first, with nothing picked, and one plain line says when that is done", async ({ page }) => {
  await openFolder(page);
  const desk = await installDesk(page, { permission: "unknown" });
  await openApps(page);
  const tile = page.getByTestId("app-nav-rail-item-atlasHand");
  await expect(tile).toHaveText("Atlas Hand");
  await expect(tile).toHaveAttribute("aria-current", "page");
  const notice = page.getByTestId("mac-hand-permission");
  await expect(notice).toContainText("macOS에서 처음 한 번만 허락하면 끝나요");
  await expect(page.getByTestId("mac-hand-picked")).toHaveCount(0);
  expect(desk.heard, "opening the screen asks macOS for nothing").toEqual([]);
  const topOf = async (id: string) => (await page.getByTestId(id).boundingBox())!.y;
  expect(await topOf("mac-hand-permission")).toBeLessThan(await topOf("mac-hand-switch-row"));
  await notice.getByRole("button", { name: "시스템 설정 열기" }).click();
  await expect.poll(() => desk.heard).toEqual(["permission"]);
  await desk.tell({ kind: "macos-says", permission: "off" });
  await expect(notice).toBeVisible();
  await desk.tell({ kind: "macos-says", permission: "allowed" });
  await expect(notice).toHaveCount(0);
  await expect(page.getByTestId("mac-hand-ready")).toHaveText("준비됐어요. macOS에서 허락돼 있어요.");
});

test("after a start it is said that macOS was not asked yet, where the hand worked before", async ({ page }) => {
  await openFolder(page);
  await installDesk(page, { permission: "unknown", records: [records("7f")] });
  await openApps(page);
  await expect(page.getByTestId("mac-hand-permission")).toContainText("전에 허락했다면 그대로 쓸 수 있어요.");
});

test("one switch allows every app and folds the list of apps, and off again the picks are there as before", async ({ page }) => {
  await openFolder(page);
  const desk = await installDesk(page, { picks: [picked(NOTES)], records: [records("7f")] });
  await openApps(page);
  const row = page.getByTestId("mac-hand-every-app-row");
  await expect(row.getByRole("radio", { name: "끔" })).toBeChecked();
  await row.getByRole("radio", { name: "켬" }).click();
  await expect(row.getByRole("radio", { name: "켬" })).toBeChecked();
  for (const gone of ["mac-hand-find", "mac-hand-picked", "mac-hand-open", "mac-hand-others"]) await expect(page.getByTestId(gone)).toHaveCount(0);
  const used = page.getByTestId("mac-hand-used");
  await expect(used).toContainText("미리 알림");
  await expect(used.getByRole("button")).toHaveCount(0);
  await expect(page.getByTestId("mac-hand-kept-picks")).toContainText("고른 앱 중 여기 보이지 않는 1개도 그대로 남아 있어요.");
  await row.getByRole("radio", { name: "끔" }).click();
  await expect(page.getByTestId("mac-hand-picked")).toContainText("메모");
  await expect(used).toHaveCount(0);
  expect(desk.heard).toEqual(["every app", "picked apps"]);
});

test("an app that needs a yes of its own stays with its press to remove it while every app is allowed", async ({ page }) => {
  await openFolder(page);
  const obsidian = { id: "md.obsidian", name: "Obsidian" };
  const desk = await installDesk(page, { everyApp: { isAllowed: true, isKept: true }, picks: [picked(NOTES), picked(obsidian, { needsOwnYes: true })] });
  await openApps(page);
  const list = page.getByTestId("mac-hand-picked");
  await expect(list).toContainText("Obsidian");
  await expect(list).not.toContainText("메모");
  await expect(page.getByTestId("mac-hand-kept-picks")).toContainText("1개");
  await page.getByTestId("mac-hand-remove-md.obsidian").click();
  await expect(list).toHaveCount(0);
  expect(desk.heard).toEqual(["unpick md.obsidian"]);
});

test("an Off for every app that this Mac did not keep is said, with a press that tries again", async ({ page }) => {
  await openFolder(page);
  const desk = await installDesk(page, { everyApp: { isAllowed: true, isKept: true } });
  await openApps(page);
  desk.keeps = false;
  const row = page.getByTestId("mac-hand-every-app-row");
  await row.getByRole("radio", { name: "끔" }).click();
  await expect(row.getByRole("radio", { name: "끔" })).toBeChecked();
  const notKept = page.getByTestId("mac-hand-every-app-not-kept");
  await expect(notKept).toContainText("꺼진 상태를 저장하지 못했어요");
  desk.keeps = true;
  await notKept.getByRole("button", { name: "다시 저장" }).click();
  await expect(notKept).toHaveCount(0);
  expect(desk.heard).toEqual(["picked apps", "picked apps"]);
});

test("Settings says how the hand stands and leads to its screen, and only where the hand is", async ({ page }) => {
  await openFolder(page);
  const desk = await installDesk(page, { permission: "unknown" });
  await openFolderFromFirstRun(page, "ko");
  await page.goto("/ko/agents/?tab=mcp&guides=off&e2e=1");
  await expect(page.getByTestId("app-nav-rail-item-atlasHand")).toBeVisible();
  await page.keyboard.press("Meta+,");
  await page.getByTestId("app-settings-nav-agents").click();
  const door = page.getByTestId("app-settings-door-atlas-hand");
  await expect(door).toContainText("아직 설정 전");
  await desk.tell({ kind: "macos-says", permission: "allowed" });
  await expect(door).toContainText("준비됨");
  await desk.tell({ kind: "switched", switch: { isOn: false, isKept: true, stopped: null } });
  await expect(door).toContainText("꺼짐");
  await door.click();
  await expect(page.getByTestId("mac-hand-board")).toBeVisible();
  await expect(page).toHaveURL(/\/atlas-hand\//);
});

test("the switch on Atlas Hand turns the hand off, says what was done last, and turns it on again", async ({ page }) => {
  await openFolder(page);
  const desk = await installDesk(page, { picks: [picked(REMINDERS)], atWork: [works({ conversation: "another" })] });
  await openApps(page);
  const row = page.getByTestId("mac-hand-switch-row");
  await expect(row).toContainText("끄면 모든 에이전트가 바로 멈추고, 다시 켤 때까지 꺼져 있어요.");
  desk.keeps = false;
  await row.getByRole("radio", { name: "끔" }).click();
  await expect(row).toContainText("Mac 제어 꺼짐");
  await expect(row).toContainText("미리 알림에서 마지막으로 ‘우유’를 적었어요.");
  await expect(page.getByTestId("mac-hand-switch-not-kept")).toContainText("꺼진 상태를 저장하지 못했어요");

  desk.keeps = true;
  await page.getByTestId("mac-hand-keep-off").click();
  await expect(page.getByTestId("mac-hand-switch-not-kept")).toHaveCount(0);
  await row.getByRole("radio", { name: "켬" }).click();
  await expect(row).toContainText("끄면 모든 에이전트가");
  expect(desk.heard).toEqual(["off", "off", "on"]);
});

test("the small control is hidden and shown from Atlas Hand without turning the hand, and its keys are named only while they work", async ({ page }) => {
  await openFolder(page);
  const desk = await installDesk(page, { picks: [picked(NOTES)] });
  await openApps(page);
  const row = page.getByTestId("mac-hand-on-screen-row");
  const control = page.getByTestId("mac-hand-on-screen");
  await expect(row).not.toContainText("command");
  await control.getByRole("radio", { name: "숨김" }).click();
  await expect(control.getByRole("radio", { name: "숨김" })).toBeChecked();
  await desk.tell({ kind: "control-set", control: { isShown: true, hasKeys: true } });
  await expect(control.getByRole("radio", { name: "표시", exact: true })).toBeChecked();
  await expect(row).toContainText("control, command");
  expect(desk.heard).toEqual(["hide"]);
});

test("a chat whose agent wanted an app says that the hand is off, and one press turns it on", async ({ page }) => {
  const harness = await openFolder(page);
  const desk = await installDesk(page, { switch: { isOn: false, isKept: true, stopped: null } });
  await openChat(page);
  await request(page, "우유를 장보기 목록에 넣어 줘");
  const off = page.getByTestId("mac-hand-off");
  await expect(off).toHaveCount(0);
  await harness.tool(page, { toolCallId: "hand-1", title: "mcp__atlas-hand__look", kind: "other", status: "failed", rawInput: {} });
  await expect(off).toContainText("Mac 제어가 꺼져 있어요");
  await expect(chatOf(page).getByRole("button", { name: "중지" })).toHaveCount(1);
  await harness.answer(page, "Mac 제어가 꺼져 있어요.");
  await off.getByRole("button", { name: "켜기" }).click();
  await expect(off).toHaveCount(0);
  await expect(chatOf(page).getByRole("textbox")).toBeFocused();
  expect(desk.heard).toEqual(["on"]);
});

test.describe("the question before an app is used", () => {
  for (const [answer, label] of [["refuse", "거절"], ["always", "계속 허용"], ["this-conversation", "이번 대화만"]] as const) {
    test(`${answer} reaches the desk, and the turn goes on by itself`, async ({ page }) => {
      const harness = await openFolder(page);
      const desk = await installDesk(page);
      await openChat(page);
      await request(page, "우유를 장보기 목록에 넣어 줘");
      await desk.tell({ kind: "asks", ask: asks() });

      const card = page.getByRole("group", { name: "미리 알림을 쓰게 할까요?" });
      // The Library asks before each write unless the person chose otherwise there.
      await expect(card).toContainText("그래서 누를 때마다 먼저 물어봐요.");
      await expect(page.getByTestId("talk-status-words")).toContainText("승인 대기 중");
      await card.getByRole("button", { name: label, exact: true }).click();
      await expect(card).toHaveCount(0);
      expect(desk.heard).toEqual([`answer ${answer}`]);
      await harness.answer(page, "그럴게요.");
      await expect(chatOf(page)).toHaveAttribute("data-talk-status", "ready");
      expect(harness.agents.asked).toHaveLength(1);
    });
  }

  test("an answer after the turn is over is sent on as Atlas's own line, a refusal is not", async ({ page }) => {
    const harness = await openFolder(page);
    const desk = await installDesk(page);
    desk.sends = true;
    await openChat(page);
    await request(page, "우유를 장보기 목록에 넣어 줘");
    await desk.tell({ kind: "asks", ask: asks() });
    await harness.answer(page, "허락을 기다릴게요.");
    await page.getByTestId("mac-hand-ask-refuse").click();
    await expect(page.getByTestId("mac-hand-ask")).toHaveCount(0);

    await desk.tell({ kind: "asks", ask: asks({ id: "ask-2" }) });
    await page.getByTestId("mac-hand-ask-this-conversation").click();
    await expect(chatOf(page).getByText("미리 알림을 써도 돼요. 이어서 해 주세요.")).toBeVisible();
    await expect(chatOf(page)).toHaveAttribute("data-talk-status", "thinking");
    expect(harness.agents.asked).toHaveLength(2);
  });

  test("a request that moves to another app is asked about once more, for this request alone", async ({ page }) => {
    await openFolder(page);
    const desk = await installDesk(page);
    await openChat(page);
    await request(page, "메모의 회의록을 메일로 보내 줘");
    await desk.tell({ kind: "asks", ask: asks({ app: MAIL, alsoRead: NOTES }) });
    const card = page.getByRole("group", { name: "Mail 앱도 함께 쓰게 할까요?" });
    await expect(card).toContainText("Claude Code가 메모를 읽은 뒤 Mail 앱에서 누르려고 해요.");
    await expect(card).toContainText("메모에서 읽은 글이 Mail 앱으로 나갈 수 있어요.");
    await expect(card.getByRole("button")).toHaveText(["거절", "이번 요청만"]);
    await card.getByRole("button", { name: "이번 요청만" }).click();
    await expect(card).toHaveCount(0);
    expect(desk.heard).toEqual(["answer this-request"]);
  });

  test("an app whose maker is not known says so, and a name that would turn the text around is written out", async ({ page }) => {
    await openFolder(page);
    const desk = await installDesk(page);
    await openChat(page);
    await request(page, "우유를 장보기 목록에 넣어 줘");
    const ask = asks({ app: { id: "net.example.notes", name: "Notes\u202Egpj" }, unknownSignerPlace: "/Users/me/Downloads/Notes.app", alsoRead: NOTES });
    await desk.tell({ kind: "asks", ask });
    const card = page.getByTestId("mac-hand-ask");
    await expect(card.getByTestId("mac-hand-ask-unknown-signer")).toContainText("net.example.notes, /Users/me/Downloads/Notes.app");
    await expect(card.getByRole("heading")).toHaveText("Notes\\u{202e}gpj 앱도 함께 쓰게 할까요?");
  });

  /* Found in the narrow talk beside a page: the longest answer filled its button from edge to edge. */
  test("the answers are whole and in reach in the narrow talk of a small, short window", async ({ page }) => {
    await page.setViewportSize({ width: 834, height: 620 });
    await openFolder(page);
    const desk = await installDesk(page);
    await openApps(page, "en");
    await page.getByTestId("moru").first().click();
    await expect(chatOf(page)).toHaveAttribute("data-talk-status", "ready");
    await request(page, "Put milk on the shopping list");
    await desk.tell({ kind: "asks", ask: asks({ app: { id: REMINDERS.id, name: "Reminders" } }) });
    const answers = page.getByTestId("mac-hand-ask").getByRole("button");
    await expect(answers).toHaveCount(3);
    for (const answer of await answers.all()) {
      await expect(answer).toBeInViewport({ ratio: 1 });
      expect(await answer.evaluate((button) => button.scrollWidth <= button.clientWidth)).toBe(true);
    }
  });
});

test("the strip says how to allow the hand once, and what to do where macOS allows other apps only", async ({ page }) => {
  await openFolder(page);
  const desk = await installDesk(page);
  await openChat(page);
  await request(page, "우유를 장보기 목록에 넣어 줘");
  const strip = page.getByTestId("mac-hand-strip");
  const steps = page.getByTestId("mac-hand-permission-steps").getByRole("listitem");
  await desk.tell({ kind: "works", atWork: works({ waits: "permission", steps: [] }) });
  await expect(steps).toHaveCount(3);
  await expect(steps.nth(1)).toContainText("‘최근 요청’에서 Atlas Hand를 고르세요");
  await expect(strip).toContainText("앱을 추가할 때마다 여기로 다시 와야 해요");
  await strip.getByTestId("mac-hand-permission-ask").click();
  await expect.poll(() => desk.heard).toEqual(["permission"]);

  await desk.tell({ kind: "works", atWork: works({ waits: "app-permission", steps: [] }) });
  await expect(strip).toContainText("macOS에서 미리 알림을 아직 허락하지 않았어요");
  await expect(steps).toHaveCount(0);
  await expect(strip.getByTestId("mac-hand-permission-ask")).toBeVisible();
});

test("work that waits for the person's yes says so, without the ring of a hand at work", async ({ page }) => {
  await openFolder(page);
  const desk = await installDesk(page);
  await openChat(page);
  await request(page, "우유를 장보기 목록에 넣어 줘");
  await desk.tell({ kind: "works", atWork: works({ waits: "person" }) });
  const atWork = page.getByTestId("mac-hand-at-work");
  await expect(atWork).toHaveAccessibleName("미리 알림에 대한 답을 기다려요, 대화 열기");
  await expect(atWork.locator(".hand-ring")).toHaveCount(0);
  await desk.tell({ kind: "works", atWork: works() });
  await expect(atWork.locator(".hand-ring")).toHaveCount(1);
});

test("an app the hand was stopped in says so with no running time, and one press lets it go on", async ({ page }) => {
  const harness = await openFolder(page);
  const desk = await installDesk(page);
  desk.sends = true;
  await openChat(page);
  await request(page, "우유를 장보기 목록에 넣어 줘");
  await desk.tell({ kind: "works", atWork: works({ isStopped: true }) });
  const strip = page.getByTestId("mac-hand-strip");
  await expect(strip).toContainText("미리 알림에서 멈췄어요");
  await expect(strip).toContainText("‘이어서 하기’를 누르거나 메시지를 보내면 다시 이어서 해요.");
  await expect(strip).not.toContainText("초째");
  await expect(strip.locator(".hand-ring")).toHaveCount(0);
  await expect(page.getByTestId("mac-hand-at-work")).toHaveAccessibleName("미리 알림에서 멈췄어요, 대화 열기");
  await strip.getByTestId("mac-hand-go-on").click();
  await expect.poll(() => desk.heard).toEqual(["go on false"]);
  await desk.tell({ kind: "works", atWork: works() });
  await expect(strip.getByTestId("mac-hand-go-on")).toHaveCount(0);
  await expect(strip).toContainText(/\d+초째/);
  // The agent was told to wait for a message, and hears one once its turn is over.
  await harness.answer(page, "멈췄어요.");
  await expect(page.getByTestId("talk-transcript")).toContainText("이어서 해 주세요.");
});

test("the strip shows the app at work, and its Stop ends both the hand and the turn", async ({ page }) => {
  const harness = await openFolder(page);
  const desk = await installDesk(page);
  await openChat(page);
  await request(page, "우유를 장보기 목록에 넣어 줘");
  const rows = page.getByTestId("talk-transcript").locator('[data-talk-entry="tool"]');
  await harness.tool(page, { toolCallId: "hand-1", title: "mcp__atlas-hand__look", kind: "other", status: "completed", rawInput: {} });
  await harness.tool(page, { toolCallId: "hand-2", title: "mcp__atlas-hand__look", kind: "other", status: "failed", rawInput: {} });
  await expect(rows).toHaveText([/^앱 화면 보기/, /^앱 화면 보기.*실패/]);
  await desk.tell({ kind: "works", atWork: works() });
  // The steps tell what the calls did; one that failed is told by its row alone.
  await expect(rows).toHaveText([/^앱 화면 보기.*실패/]);

  const strip = page.getByTestId("mac-hand-strip");
  await expect(strip).toContainText("미리 알림에서 작업 중");
  // The line of the empty box stood over the strip's Stop.
  await chatOf(page).getByRole("textbox").focus();
  await expect(page.getByTestId("talk-hint")).toHaveCount(0);
  await expect(strip).toContainText(/\d+초째, 마지막 동작 \d+초 전/);
  const transcript = page.getByTestId("talk-transcript");
  await expect(transcript.getByTestId("mac-hand-steps").getByRole("listitem")).toHaveText(["1‘장보기’를 눌렀어요‘장보기’가 보여요", "2‘새로운 미리 알림’을 눌렀어요화면이 바뀌었어요", "3‘우유’를 적었어요‘우유’가 보여요"]);
  await expect(transcript).not.toContainText("생각하는 중");
  // One Stop on screen, the strip's.
  await expect(chatOf(page).getByRole("button", { name: "중지" })).toHaveCount(1);
  await page.getByTestId("mac-hand-stop").click();
  await expect(chatOf(page)).toHaveAttribute("data-talk-status", "ready");
  expect(desk.heard).toEqual(["stop"]);
});

test("the app at work stands on the rail of every screen, and a press opens its hidden conversation", async ({ page }) => {
  await openFolder(page);
  const desk = await installDesk(page);
  await openChat(page);
  await request(page, "우유를 장보기 목록에 넣어 줘");
  const strip = page.getByTestId("mac-hand-strip");
  const atWork = page.getByTestId("mac-hand-at-work");
  await expect(atWork).toHaveCount(0);
  await desk.tell({ kind: "works", atWork: works() });
  await expect(atWork).toHaveAccessibleName("미리 알림에서 작업 중, 대화 열기");

  // Hidden on its own screen.
  await page.keyboard.press("Meta+j");
  await expect(strip).toBeHidden();
  await atWork.click();
  await expect(strip).toBeVisible();
  await expect(strip).toBeInViewport({ ratio: 1 });

  // Left hidden, and asked for from another screen.
  await page.keyboard.press("Meta+j");
  await expect(strip).toBeHidden();
  await page.getByTestId("app-nav-rail-item-agents").click();
  await expect(page.getByTestId("agents-page")).toBeVisible();
  await atWork.click();
  await expect(page).toHaveURL(/\/library\//);
  await expect(strip).toBeVisible();
  await expect(strip).toBeInViewport({ ratio: 1 });

  await desk.tell({ kind: "left", conversation, app: REMINDERS.id });
  await expect(atWork).toHaveCount(0);
});

test("a question pressed in the control on the screen brings its conversation, and one of a terminal leads to Work", async ({ page }) => {
  const atlas = await openFolder(page);
  const desk = await installDesk(page);
  await openChat(page);
  await request(page, "우유를 장보기 목록에 넣어 줘");
  await desk.tell({ kind: "asks", ask: asks() });
  const question = chatOf(page).getByTestId("mac-hand-ask");
  await expect(question).toBeVisible();
  await page.keyboard.press("Meta+j");
  await expect(question).toBeHidden();
  await page.getByTestId("app-nav-rail-item-agents").click();
  await expect(page.getByTestId("agents-page")).toBeVisible();
  for (const _press of [1, 2]) {
    await atlas.pressOutside(page, `hand-talk:${conversation}`);
    await expect(question).toBeVisible();
    await expect(page).toHaveURL(/\/library\//);
  }
  await atlas.pressOutside(page, "hand-talk:of-a-terminal");
  await expect(page).toHaveURL(/\/work-status\//);
});

test("the app at work opens the app's own talk beside the page it is pressed on", async ({ page }) => {
  await openFolder(page);
  const desk = await installDesk(page);
  await openApps(page);
  await page.getByTestId("moru").first().click();
  await expect(chatOf(page)).toHaveAttribute("data-talk-status", "ready");
  await request(page, "우유를 장보기 목록에 넣어 줘");
  await desk.tell({ kind: "works", atWork: works() });
  await page.keyboard.press("Meta+j");
  await expect(page.getByTestId("mac-hand-strip")).toBeHidden();
  await page.getByTestId("mac-hand-at-work").click();
  await expect(page.getByTestId("mac-hand-strip")).toBeVisible();
  await expect(page).toHaveURL(/\/atlas-hand\//);
});

test("a record stands under its own turn when a second turn follows", async ({ page }) => {
  const harness = await openFolder(page);
  const desk = await installDesk(page);
  await openChat(page);
  await request(page, "우유를 장보기 목록에 넣어 줘");
  await harness.tool(page, { toolCallId: "hand-1", title: "mcp__atlas-hand__press", kind: "other", status: "completed", rawInput: {}, returned: "pressed\natlas-record: 7f" });
  await desk.tell({ kind: "recorded", record: records("7f") });
  await harness.answer(page, "넣었어요.");
  await expect(chatOf(page)).toHaveAttribute("data-talk-status", "ready");
  const line = page.getByTestId("mac-hand-record");
  await expect(line).toContainText("‘장보기’에 ‘우유’가 보여요");
  await expect(line.getByTestId("mac-hand-steps").getByRole("listitem")).not.toHaveCount(0);

  await request(page, "고마워");
  await harness.answer(page, "천만에요.");
  await expect(chatOf(page)).toHaveAttribute("data-talk-status", "ready");
  await expect(line).toHaveCount(1);
  const said = await page.getByTestId("talk-transcript").innerText();
  const places = ["넣었어요.", "‘우유’가 보여요", "고마워", "천만에요."].map((words) => said.indexOf(words));
  expect(places).not.toContain(-1);
  expect(places).toEqual(places.toSorted((one, other) => one - other));
});

test("without the switch there is no tile, no note and no question", async ({ page }) => {
  await openFolder(page);
  await installDesk(page, { isOffered: false, asks: [asks()], atWork: [works()], picks: [picked(NOTES)] });
  await openChat(page);
  await request(page, "안녕");
  await expect(page.locator("[data-testid^='mac-hand']")).toHaveCount(0);
  await expect(chatOf(page)).not.toContainText("30일");
  await page.goto("/ko/atlas-hand/?guides=off&e2e=1");
  await expect(page.getByTestId("agents-page")).toBeVisible();
  await expect(page.getByTestId("app-nav-rail-item-agents")).toBeVisible();
  await expect(page.getByTestId("app-nav-rail-item-atlasHand")).toHaveCount(0);
});

test("G then S opens Atlas Hand from another screen, and Back returns there", async ({ page }) => {
  await openFolder(page);
  await installDesk(page);
  await openFolderFromFirstRun(page, "ko");
  await page.goto("/ko/agents/?guides=off&e2e=1");
  await expect(page.getByTestId("app-nav-rail-item-atlasHand")).toBeVisible();
  await page.keyboard.press("g");
  await page.keyboard.press("s");
  await expect(page.getByTestId("mac-hand-board")).toBeVisible();
  await page.goBack();
  await expect(page.getByTestId("agents-page")).toBeVisible();
});

for (const textSize of ["default", "larger"]) {
  test(`the fullest rail shows every label whole at the smallest window with ${textSize} text`, async ({ page }) => {
    await page.setViewportSize({ width: 1040, height: 720 });
    await page.addInitScript((size) => localStorage.setItem("atlas.appearance.text-size", size), textSize);
    await openToday(page, FIXTURE_OVERVIEW);
    const goes = page.getByTestId("app-nav-rail-item-atlasHand");
    await expect(goes).toHaveCount(0);
    await fakeOperations(page, { hand_is_offered: () => true });
    await page.goto("/ko/today/?guides=off");
    await expect(goes).toBeVisible();
    const rail = goes.locator("xpath=ancestor::nav");
    await expect.poll(() => rail.evaluate((nav) => nav.scrollHeight - nav.clientHeight)).toBeLessThanOrEqual(0);
    expect(await goes.locator("span").last().evaluate((label) => Math.round(label.getBoundingClientRect().height / parseFloat(getComputedStyle(label).lineHeight))), "its name stays on one line").toBe(1);
  });
}
