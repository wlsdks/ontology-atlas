import { describe, expect, it } from "vitest";

import { heldChatDelivery, isHeldChatRequestForOpenFolder } from "./held-chat-request";

describe("a held chat request and the folder open on the map", () => {
  it("waits while the map still shows the folder open before the new one", () => {
    expect(isHeldChatRequestForOpenFolder("/work/app/atlas", "/work/older-notes")).toBe(false);
    expect(isHeldChatRequestForOpenFolder("/work/app/atlas", null)).toBe(false);
  });

  it("goes once the folder it names is the one open, a trailing separator aside", () => {
    expect(isHeldChatRequestForOpenFolder("/work/app/atlas", "/work/app/atlas/")).toBe(true);
    expect(isHeldChatRequestForOpenFolder("C:\\work\\app\\atlas", "C:\\work\\app\\atlas")).toBe(true);
  });

  it("goes to whichever folder is open when the request names none", () => {
    expect(isHeldChatRequestForOpenFolder(null, "/work/older-notes")).toBe(true);
  });
});

describe("where a held request's words go", () => {
  it("puts a draft in the input box and never makes it the opening turn", () => {
    expect(heldChatDelivery("Restore the hook script.", "draft")).toEqual({ kind: "composer-draft", text: "Restore the hook script." });
  });

  it("still opens with a send request as the first turn", () => {
    expect(heldChatDelivery("Build a first map of /repo.", "send")).toEqual({ kind: "opening-turn", text: "Build a first map of /repo." });
  });

  it("opens an empty conversation when there are no words", () => {
    expect(heldChatDelivery(null, "draft")).toBeNull();
  });
});
