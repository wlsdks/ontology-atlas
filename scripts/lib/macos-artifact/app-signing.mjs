import path from "node:path";

import { handInside } from "../../packaging/build-atlas-hand.mjs";
import { MCP_BINARY_NAME } from "../packaging/mcp-binary.mjs";

/**
 * The `codesign` arguments for the app, in the order they run: a signature covers the programs inside
 * it as they are, so the inner ones come first. `--deep` would sign the helper again with what the app
 * gets and is never used to sign.
 *
 * Every program gets the hardened runtime, a local build's too: without it another program can put a
 * library of its own into Atlas or its helper and use macOS's permission to press other apps.
 *
 * `entitlements` is the file an app with the hand is signed with (`hand-signing.mjs`). It goes to the app
 * alone: the helper and the MCP program do not start with it, having no profile, and need nothing it opens.
 */
export function appSigningCommands(appPath, identity, { timestamp, entitlements = null }) {
  const options = ["--force", "--options", "runtime", ...(timestamp ? ["--timestamp"] : []), "--sign", identity];
  const programs = [handInside(appPath), path.join(appPath, "Contents", "MacOS", MCP_BINARY_NAME), appPath];
  const own = (program) => (entitlements && program === appPath ? ["--entitlements", entitlements] : []);
  return programs.map((program) => [...options, ...own(program), program]);
}
