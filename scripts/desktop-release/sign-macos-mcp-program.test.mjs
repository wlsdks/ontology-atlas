import assert from "node:assert/strict";
import test from "node:test";

import { developerIdIdentity, signingCommands } from "./sign-macos-mcp-program.mjs";

const ONE = '  1) ABC123 "Developer ID Application: Example (TEAM123456)"\n     1 valid identities found\n';

test("the program is signed with hardened runtime and a timestamp, checked, then notarized", () => {
  const commands = signingCommands("p", "Developer ID Application: Example", "p.zip", { args: ["--key", "k"] });
  assert.deepEqual(commands.map(([command, args]) => [command, args[0]]), [
    ["codesign", "--force"],
    ["codesign", "--verify"],
    ["ditto", "-c"],
    ["xcrun", "notarytool"],
  ]);
  assert.ok(commands[0][1].includes("runtime") && commands[0][1].includes("--timestamp"));
  assert.deepEqual(commands[3][1].slice(-3), ["--wait", "--key", "k"]);
});

test("the identity is the single Developer ID in the keychain unless one is named", () => {
  assert.equal(developerIdIdentity(ONE), "Developer ID Application: Example (TEAM123456)");
  assert.equal(developerIdIdentity(ONE, "named"), "named");
  assert.throws(() => developerIdIdentity(""), /no Developer ID/);
  assert.throws(() => developerIdIdentity(`${ONE}${ONE}`), /2 Developer ID identities/);
});
