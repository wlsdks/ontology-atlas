import assert from "node:assert/strict";
import { test } from "node:test";

import { notaryCommands } from "./notary-commands.mjs";

const authentication = { args: ["--key", "k.p8"] };

test("a DMG is sent and stapled as it is", () => {
  assert.deepEqual(notaryCommands({ target: "a.dmg", archive: "a.zip", authentication }), [
    ["xcrun", ["notarytool", "submit", "a.dmg", "--wait", "--key", "k.p8"]],
    ["xcrun", ["stapler", "staple", "a.dmg"]],
    ["xcrun", ["stapler", "validate", "a.dmg"]],
  ]);
});

test("an app is sent as a zip and the ticket goes to the app", () => {
  assert.deepEqual(notaryCommands({ target: "Some Atlas.app", archive: "a.zip", authentication }), [
    ["ditto", ["-c", "-k", "--keepParent", "Some Atlas.app", "a.zip"]],
    ["xcrun", ["notarytool", "submit", "a.zip", "--wait", "--key", "k.p8"]],
    ["xcrun", ["stapler", "staple", "Some Atlas.app"]],
    ["xcrun", ["stapler", "validate", "Some Atlas.app"]],
  ]);
});
