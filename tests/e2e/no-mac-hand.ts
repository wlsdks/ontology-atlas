import type { Page } from "@playwright/test";

import type { HandStateSnapshot } from "../../src/features/mac-hand/contract";

/** What an Atlas without Atlas Hand says, as a release is. */
const NO_HAND: HandStateSnapshot = {
  isOffered: false,
  switch: { isOn: false, isKept: null, stopped: null },
  control: { isShown: false, hasKeys: false },
  isListAddedTo: false,
  trouble: null,
  permission: "unknown",
  everyApp: { isAllowed: false, isKept: null },
  picks: [],
  asks: [],
  atWork: [],
  records: [],
};

/** Every screen of the app asks for the hand, so each stand-in for the app answers it; `fakeStream` over it gives a page one. */
export async function answerWithoutMacHand(page: Page) {
  await page.addInitScript((snapshot) => {
    type Asked = { ask?: string; frames?: { onmessage: (frame: unknown) => void } };
    type Invoke = (command: string, input?: Asked, options?: unknown) => Promise<unknown>;
    const internals = (window as unknown as { __TAURI_INTERNALS__?: { invoke: Invoke } }).__TAURI_INTERNALS__;
    if (!internals) return;
    const below = internals.invoke.bind(internals);
    internals.invoke = async (command, asked, options) => {
      if (command !== "hand_state") return below(command, asked, options);
      if (asked?.ask === "open") asked.frames?.onmessage({ kind: "snapshot", at: 1, body: snapshot });
      return asked?.ask === "acknowledge" ? true : null;
    };
  }, NO_HAND);
}
