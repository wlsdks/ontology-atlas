import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { readGlobalCss } from "../../../scripts/lib/design/global-css.mjs";
import { blankComments } from "../../../scripts/quality/source-language/inventory.mjs";

/**
 * Blocks a design token nothing reads: `undeclared-token-ref` is the other direction. A reader is a
 * `var()` in a stylesheet, the token's name in `src` code outside a test, a Tailwind utility, or a
 * name the code composes from a prefix and a quoted key. A comment or a test reads nothing.
 */

const ROOT = process.cwd();

const NEXT_GIT_PAGE = "the Git page of the next slice reads it";

/** Declared for a reader this scan cannot see. One that gains a reader or goes must leave the list. */
const READ_ELSEWHERE: Record<string, string> = {
  "--default-transition-duration": "Tailwind's `transition-*` utilities read it",
  "--default-transition-timing-function": "Tailwind's `transition-*` utilities read it",
  "--y": "sonner's own variable, overridden for reduced motion",
  "--overlay-spring-damping": "motion-token-mirror compares the overlay spring in TypeScript with it",
  "--library-spine-collapse-height": "library-spine.spec.ts reads the width its container query repeats",
  // Temporary: these rows leave as the Git page starts to read each token.
  "--git-col-date": NEXT_GIT_PAGE,
  "--git-col-commit": NEXT_GIT_PAGE,
  "--git-col-gap": NEXT_GIT_PAGE,
  "--git-col-words": NEXT_GIT_PAGE,
  "--git-strip-h": NEXT_GIT_PAGE,
  "--git-strip-baseline-y": NEXT_GIT_PAGE,
  "--git-strip-day-y": NEXT_GIT_PAGE,
  "--git-strip-month-y": NEXT_GIT_PAGE,
  "--git-strip-start": NEXT_GIT_PAGE,
  "--git-strip-end": NEXT_GIT_PAGE,
  "--git-strip-fade": NEXT_GIT_PAGE,
  "--git-strip-bar-w": NEXT_GIT_PAGE,
  "--git-strip-bar-max-h": NEXT_GIT_PAGE,
  "--git-strip-bar-min-h": NEXT_GIT_PAGE,
  "--git-strip-merge-w": NEXT_GIT_PAGE,
  "--git-strip-merge-h": NEXT_GIT_PAGE,
  "--git-strip-step": NEXT_GIT_PAGE,
  "--git-strip-step-min": NEXT_GIT_PAGE,
  "--git-strip-doc-step": NEXT_GIT_PAGE,
  "--git-strip-doc-step-min": NEXT_GIT_PAGE,
  "--git-strip-day-gap": NEXT_GIT_PAGE,
  "--git-strip-day-label-gap": NEXT_GIT_PAGE,
  "--git-strip-view-h": NEXT_GIT_PAGE,
  "--git-strip-view-bleed": NEXT_GIT_PAGE,
  "--git-strip-scale-line": NEXT_GIT_PAGE,
  "--git-strip-search-w": NEXT_GIT_PAGE,
  "--opacity-stepped-back": NEXT_GIT_PAGE,
  "--opacity-stale": NEXT_GIT_PAGE,
};

/** Tailwind's utility stems per theme namespace; a token of one is read by `<stem>-<rest>`. */
const UTILITY_STEMS: Record<string, readonly string[]> = {
  color: ["bg", "text", "border", "ring", "fill", "stroke", "outline", "divide", "from", "via", "to", "accent", "caret", "decoration", "placeholder"],
  text: ["text"],
  leading: ["leading"],
  tracking: ["tracking"],
  font: ["font"],
  radius: ["rounded"],
  shadow: ["shadow"],
  ease: ["ease"],
  animate: ["animate"],
};

function filesUnder(dir: string, wanted: RegExp): string[] {
  return readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((file) => wanted.test(file) && !/\.test\.tsx?$/.test(file))
    .map((file) => path.join(dir, file));
}

const withoutCssComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, " "));
const DECLARED = /(?<![\w-])(--[a-z0-9-]+)\s*:/g;
const names = (text: string, pattern: RegExp) => Array.from(text.matchAll(pattern), (match) => match[1]!);

/** The tokens of `css` no reader reaches. O(text + tokens). */
function unreadTokens(css: string, modules: string, code: string): string[] {
  const read = new Set([
    ...names(`${css}\n${modules}`, /(?:var|theme|--value|--alpha)\(\s*(--[a-z0-9-]+)/g),
    // Setting a property, by call or as a style key, is no read of it.
    ...names(code.replace(/setProperty\(\s*['"`]--[a-z0-9-]+|(?<=[{,]\s*)['"]--[a-z0-9-]+['"]\s*:/g, ""), /(--[a-z0-9-]*[a-z0-9])/g),
  ]);
  const words = new Set(`${code}\n${names(css, /@apply([^;]+)/g).join(" ")}`.match(/[a-z][a-z0-9]*(?:-[a-z0-9]+)*/g));
  const quoted = new Set(names(code, /['"`]([\w-]+)(?=['"`]|\$\{)/g));
  const prefixes = [...new Set(names(code, /(--[a-z0-9-]+-)\$\{/g))];
  const composed = (token: string) => prefixes.some((prefix) => {
    if (!token.startsWith(prefix)) return false;
    const tail = token.slice(prefix.length);
    const camel = tail.replace(/-([a-z0-9])/g, (_, letter: string) => letter.toUpperCase());
    return /^\d+$/.test(tail) || quoted.has(tail) || quoted.has(camel) || quoted.has(tail.replace(/\d+$/, ""));
  });
  const utility = (token: string) => {
    const [, namespace, rest] = /^--([a-z]+)-(.+)$/.exec(token) ?? [];
    return (UTILITY_STEMS[namespace ?? ""] ?? []).some((stem) => words.has(`${stem}-${rest}`));
  };
  const reached = (token: string) => read.has(token) || composed(token) || utility(token);
  return [...new Set(names(css, DECLARED))].filter((token) => !reached(token.replace(/--line-height$/, "")) && !reached(token));
}

/** Tokens a block declares twice: the first value never applies. */
function declaredTwice(css: string): string[] {
  const blocks: Set<string>[] = [new Set()];
  const twice: string[] = [];
  for (const [text, token] of css.matchAll(/[{}]|(?<![\w-])(--[a-z0-9-]+)\s*:/g)) {
    if (text === "{") blocks.push(new Set());
    else if (text === "}") blocks.pop();
    else if (blocks.at(-1)!.has(token!)) twice.push(token!);
    else blocks.at(-1)!.add(token!);
  }
  return twice;
}

describe("a design token nothing reads", () => {
  const css = withoutCssComments(readGlobalCss());
  const modules = filesUnder(path.join(ROOT, "src"), /\.css$/).map((file) => withoutCssComments(readFileSync(file, "utf8"))).join("\n");
  const code = filesUnder(path.join(ROOT, "src"), /\.tsx?$/).map((file) => {
    const text = readFileSync(file, "utf8");
    return text.includes("--") ? (blankComments(file, text) as string) : text;
  }).join("\n");

  it("every token in app/styles has a reader", () => {
    expect(names(css, DECLARED).length, "the scan read no tokens").toBeGreaterThan(800);
    expect(unreadTokens(css, modules, code).sort()).toEqual(Object.keys(READ_ELSEWHERE).sort());
  });

  it("no block declares a token twice", () => {
    expect(declaredTwice(css)).toEqual([]);
  });

  it("probe — a token with only a comment, a test or a setter is caught; each kind of reader passes", () => {
    const declare = (...tokens: string[]) => `:root { ${tokens.map((token) => `${token}: 1;`).join(" ")} }`;
    const unread = (token: string, source: string, module = "") => unreadTokens(declare(token), module, blankComments("probe.ts", source) as string);
    expect(unread("--ghost", "// var(--ghost) was read here\nel.style.setProperty('--ghost', '1');")).toEqual(["--ghost"]);
    expect(unread("--color-ghost", "const cls = 'bg-ghostly';")).toEqual(["--color-ghost"]);
    expect(unread("--map-graph-gone-px", "get(`--map-graph-${key}`); const keys = ['keptPx'];")).toEqual(["--map-graph-gone-px"]);
    expect(unread("--real", "const cls = 'h-[var(--real)]';")).toEqual([]);
    expect(unread("--real", "", ".a { width: var(--real); }")).toEqual([]);
    expect(unread("--color-real", "const cls = 'hover:bg-real/40';")).toEqual([]);
    expect(unread("--text-real--line-height", "const cls = 'text-real';")).toEqual([]);
    expect(unread("--map-graph-kept-px", "get(`--map-graph-${key}`); const keys = ['keptPx'];")).toEqual([]);
    expect(unread("--pool-flat-2", "get(`--pool-${name}`); [1, 2].map((i) => ink(`flat-${i}`));")).toEqual([]);
    expect(declaredTwice(":root { --a: 1; --a: 2; } .b { --a: 3; }")).toEqual(["--a"]);
  });
});
