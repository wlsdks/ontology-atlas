#!/usr/bin/env node
// Dogfood walk: asks this checkout's MCP server what an agent asks after registering it, on the
// repository's own ontology vault. Never writes; the destructive tools are previews only. The walk
// lives in scripts/lib/dogfood-walk/.

import { runDogfoodWalk } from "../lib/dogfood-walk/run-dogfood-walk.mjs";

if (import.meta.main) {
  process.exitCode = await runDogfoodWalk().catch((error) => {
    console.error("dogfood walk failed:", error);
    return 1;
  });
}
