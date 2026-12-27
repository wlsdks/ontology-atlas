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
 */
export function appSigningCommands(appPath, identity, { timestamp }) {
  const options = ["--force", "--options", "runtime", ...(timestamp ? ["--timestamp"] : []), "--sign", identity];
  const programs = [handInside(appPath), path.join(appPath, "Contents", "MacOS", MCP_BINARY_NAME), appPath];
  return programs.map((program) => [...options, program]);
}
