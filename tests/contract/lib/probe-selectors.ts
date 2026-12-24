import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Every source the WebView probes live in, concatenated: `webview_verify/mod.rs` (the
 * `format!`-templated scripts) and each `webview_verify/*.js` file; callers' floors catch an empty read.
 */
export function readProbeSources(cwd: string): string {
  const rust = readFileSync(join(cwd, "src-tauri", "src", "webview_verify", "mod.rs"), "utf8");
  const verifyDir = join(cwd, "src-tauri", "src", "webview_verify");
  const scripts = readdirSync(verifyDir)
    .filter((name) => name.endsWith(".js"))
    .sort()
    .map((name) => readFileSync(join(verifyDir, name), "utf8"));
  return [rust, ...scripts].join("\n");
}
