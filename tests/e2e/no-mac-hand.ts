import type { Page } from "@playwright/test";

import type { HandStateSnapshot } from "../../src/features/mac-hand/contract";
import { fakeOperations } from "./fake-operations";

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
export const answerWithoutMacHand = (page: Page) =>
  fakeOperations(page, { hand_is_offered: () => false, hand_state: { open: (_, tell) => tell.snapshot(NO_HAND) } });
