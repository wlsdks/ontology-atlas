import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Every source the WebView probes live in, concatenated: `app_shell/webview_verify.rs` (the
 * `format!`-templated scripts) and each `webview_verify/*.js` file; callers' floors catch an empty read.
 */
export function readProbeSources(cwd: string): string {
  const rust = readFileSync(join(cwd, "src-tauri", "src", "app_shell", "webview_verify.rs"), "utf8");
  const verifyDir = join(cwd, "src-tauri", "src", "app_shell", "webview_verify");
  const scripts = readdirSync(verifyDir)
    .filter((name) => name.endsWith(".js"))
    .sort()
    .map((name) => readFileSync(join(verifyDir, name), "utf8"));
  return [rust, ...scripts].join("\n");
}

/** Every testid the probes look for: in a `[data-testid="foo"]` query, or given to their `find("foo")` and `all("foo")`. */
export function collectProbeSelectors(source: string): string[] {
  const queried = source.matchAll(/\[data-testid=["']([^"']+)["']\]/g);
  const called = source.matchAll(/\b(?:find|all)\("([\w-]+)"/g);
  // `'[data-testid="' + testId + '"]'` inside those helpers is a query without a name of its own.
  return [...new Set([...queried, ...called].map((match) => match[1]).filter((id) => /^[\w-]+$/.test(id)))].sort();
}

/**
 * Testids the app puts together, each with the text that does it. Named one by one, because a pattern
 * such as `app-settings-${id}` would also excuse a control that is gone.
 */
const COMPOSED: Readonly<Record<string, string>> = {
  "agents-tab-models": "`agents-tab-${key}`",
  "ai-change-local-custom": "`ai-change-local-${runner.id}`",
  "ai-local-model-listbox": "`${dataTestid}-listbox`",
  "ai-register-local-custom": "`ai-register-local-${runner.id}`",
  "app-settings-nav-about": "`app-settings-nav-${item}`",
};

/**
 * The given testids that nothing in `src/` or `app/` defines. A name counts only as a whole quoted
 * value: inside a longer one it would keep a dead selector alive. Tests and the docs vault's `data/`
 * are left out, because both still name controls that are gone.
 */
export function findDeadSelectors(selectors: readonly string[], cwd: string): string[] {
  const source = readSourceText(cwd);
  const defined = (id: string) => [`"${id}"`, `'${id}'`, `\`${id}\``].some((value) => source.includes(value));
  return selectors.filter((id) => !(id in COMPOSED ? source.includes(COMPOSED[id]) : defined(id)));
}

const SOURCE_ROOTS = ["src", "app"] as const;
const SOURCE_EXTENSIONS = [".ts", ".tsx"] as const;
const SKIP_DIRS = new Set(["node_modules", ".next", "out", "data"]);

/** Concatenates every `.ts`/`.tsx` under `src/` and `app/` into one string (paid once per test). */
function readSourceText(cwd: string): string {
  const chunks: string[] = [];
  for (const root of SOURCE_ROOTS) {
    walk(join(cwd, root), chunks);
  }
  return chunks.join("\n");
}

function walk(dir: string, out: string[]): void {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return; // A missing root is skipped quietly (e.g. a package with no app/).
  }
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      walk(join(dir, entry.name), out);
      continue;
    }
    if (!SOURCE_EXTENSIONS.some((ext) => entry.name.endsWith(ext)) || entry.name.includes(".test.")) continue;
    out.push(readFileSync(join(dir, entry.name), "utf8"));
  }
}
