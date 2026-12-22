import { globSync, readdirSync, readFileSync } from "node:fs";
import { join, matchesGlob } from "node:path";

import { describe, expect, it } from "vitest";

import { repositoryFiles } from "../../helpers/repository-files";
/**
 * The contract that **conditional rules actually load**.
 *
 * Background: all 8 of `.claude/rules/*.md` were resident every turn, costing 73KB.
 * Moving five to conditional loading via the `paths:` frontmatter documented by
 * Claude Code brought the resident share to 13.6KB — the rules were not deleted,
 * they **load only when needed**.
 *
 * That method brings its own silent failure: **a glob matching no file means the
 * rule never loads.** The file is still there, the YAML is valid, no error is
 * raised — the rule simply ceases to exist. On the first attempt `i18n/**` matched 0
 * files (the real location is `src/i18n`); `src/**` happened to cover it so no
 * symptom appeared, and without that cover the whole architecture rule would have
 * silently dropped out.
 *
 * So what is measured is not "is the YAML valid" but **"does this glob match
 * something in this repository today"**. A refactor that moves a directory breaks
 * here first.
 *
 * ⚠️ Resident rules (those without `paths:`) are out of scope — with no condition
 * they cannot fall silent. Which rules stay resident is a design decision, and
 * `ALWAYS_LOADED` below states it.
 */

const HARNESS_RUNBOOK = "docs/engineering/agent-instructions.md";

const RULES_DIR = join(process.cwd(), ".claude/rules");

/**
 * Rules that must load every turn, unconditionally.
 *
 * The test is **"is it needed before any file is read"**. A conditional rule loads
 * when Claude *reads* a matching file, so a decision that must be made before
 * opening a file arrives too late if it is conditional.
 *
 * - `forbidden.md` — the forbidden list. Deciding whether to run `npm publish`
 *   happens without reading any file.
 * - `git.md` — commit and branch discipline. Independent of what was read.
 * - `local-first.md` — design decisions such as whether to introduce a backend. The
 *   conclusion must exist before any code is opened.
 */
const ALWAYS_LOADED = ["forbidden.md", "git.md", "local-first.md"];

type Rule = { file: string; paths: string[] | null };

function readRules(): Rule[] {
  return readdirSync(RULES_DIR)
    .filter((f) => f.endsWith(".md"))
    .sort()
    .map((file) => {
      const text = readFileSync(join(RULES_DIR, file), "utf8");
      const match = /^---\n([\s\S]*?)\n---\n/.exec(text);
      if (match === null) return { file, paths: null };
      const body = match[1];
      const paths = body
        .split("\n")
        .filter((line) => /^\s*- /.test(line))
        .map((line) => line.trim().slice(2).replace(/^["']|["']$/g, ""));
      return { file, paths };
    });
}

describe("`.claude/rules` path scoping contract", () => {
  const rules = readRules();

  it("the rule files really exist — an empty directory does not pass", () => {
    expect(rules.length).toBeGreaterThanOrEqual(8);
  });

  it("the three set as resident have no `paths:`", () => {
    for (const name of ALWAYS_LOADED) {
      const rule = rules.find((r) => r.file === name);
      expect(rule, `${name} is missing`).toBeDefined();
      expect(rule?.paths, `${name} must be loaded unconditionally`).toBeNull();
    }
  });

  it("all the rest are conditional — the resident list grows only explicitly", () => {
    // Promoting a new rule to resident requires adding it to ALWAYS_LOADED above with
    // its reason. Otherwise the road back to 73KB is free.
    const unconditional = rules.filter((r) => r.paths === null).map((r) => r.file);
    expect(unconditional.sort()).toEqual([...ALWAYS_LOADED].sort());
  });

  it("a rule that opens frontmatter has a non-empty `paths` list", () => {
    for (const rule of rules) {
      if (rule.paths === null) continue;
      expect(rule.paths.length, `the paths of ${rule.file} are empty`).toBeGreaterThan(0);
    }
  });

  it("**every glob matches something today** — one with zero matches is a silently vanished rule", () => {
    const files = repositoryFiles();
    // A pattern may name a folder itself.
    const paths = [...new Set(files.flatMap((file) => file.split("/").map((_, i, parts) => parts.slice(0, i + 1).join("/"))))];
    const dead = rules.flatMap((rule) =>
      (rule.paths ?? []).filter((pattern) => {
        // Matching costs far more than comparing the part before the first wildcard.
        const written = pattern.split(/[*?{[]/, 1)[0]!;
        return !paths.some((path) => path.startsWith(written) && matchesGlob(path, pattern));
      }).map((pattern) => `${rule.file}: ${pattern}`),
    );
    expect(dead, `globs that match no file — this rule is not loaded:\n${dead.join("\n")}`).toEqual(
      [],
    );
  });

  /**
   * A rule about what the app may read or run has to be in view when that code changes. Its scope is
   * narrower than all of `src-tauri/`, so every Rust path its text names must fall inside it.
   */
  it("loads a surface rule for every Rust path the rule names", () => {
    const files = repositoryFiles([], { tracked: true }).filter((file) => file.startsWith("src-tauri/"));
    let named = 0;
    const uncovered = rules
      .filter((rule) => rule.file.startsWith("surface"))
      .flatMap((rule) => {
        const text = readFileSync(join(RULES_DIR, rule.file), "utf8").replace(/^---\n[\s\S]*?\n---\n/, "");
        const cited = [...new Set([...text.matchAll(/`(src-tauri\/[\w./-]+)`/g)].map((match) => match[1]!))];
        named += cited.length;
        return cited
          .filter((path) => {
            const under = files.filter((file) => file === path || file.startsWith(path.replace(/\/?$/, "/")));
            return under.some((file) => !rule.paths?.some((glob) => matchesGlob(file, glob)));
          })
          .map((path) => `${rule.file}: ${path}`);
      });
    expect(named, "no Rust path found in the surface rules — this sweep would pass vacuously").toBeGreaterThan(10);
    expect(uncovered, `these files change without the rule about them:\n${uncovered.join("\n")}`).toEqual([]);
  });

  /** A section can govern a crate without naming it, so the crates that reach other files are derived. */
  it("loads the surface rules for every crate that runs Git or reads source", () => {
    const files = repositoryFiles([], { tracked: true });
    const reaches = /^(?:hardened-git|source-reads|source-scan)(?:\s*=|\.)/m;
    const crates = files
      .filter((file) => /^src-tauri\/crates\/[^/]+\/Cargo\.toml$/.test(file))
      .filter((file) => reaches.test(readFileSync(join(process.cwd(), file), "utf8")))
      .map((file) => file.replace(/Cargo\.toml$/, "src/"));
    expect(crates.length, "no crate depends on the Git or source readers — this sweep would pass vacuously").toBeGreaterThan(4);
    const uncovered = ["surfaces.md", "surface-exceptions.md"].flatMap((name) => {
      const globs = rules.find((rule) => rule.file === name)?.paths ?? [];
      return crates
        .filter((crate) => files.some((file) => file.startsWith(crate) && !globs.some((glob) => matchesGlob(file, glob))))
        .map((crate) => `${name}: ${crate}`);
    });
    expect(uncovered, `these crates change without the rule about them:\n${uncovered.join("\n")}`).toEqual([]);
  });

  /**
   * The harness runbook tells the reader which rules load every turn and which wait for a
   * matching path. That sentence is how someone decides where a new rule goes;
   * it goes stale the moment a rule is added or a frontmatter block opens.
   *
   * Both sides are computed rather than written down. `documentation.md` allows
   * a prose gate only when it derives its expectation from code; a hand-written
   * list here would be the pinned sentence that rule forbids.
   */
  it("describes its own loading conditions correctly in the harness runbook", () => {
    const agents = readFileSync(join(process.cwd(), HARNESS_RUNBOOK), "utf8");
    const start = agents.indexOf("## Loading and hooks");
    expect(start, `${HARNESS_RUNBOOK} has no loading section`).toBeGreaterThan(-1);
    const section = agents.slice(start);
    const end = section.indexOf("\n## ", 1);
    const sentence = end === -1 ? section : section.slice(0, end);

    const named = new Set([...sentence.matchAll(/`([a-z-]+)`/g)].map((m) => m[1]));
    const resident = rules.filter((r) => r.paths === null).map((r) => r.file.replace(/\.md$/, ""));
    const conditional = rules.filter((r) => r.paths !== null).map((r) => r.file.replace(/\.md$/, ""));

    for (const name of [...resident, ...conditional]) {
      expect(
        named.has(name),
        `the runbook's loading section never names \`${name}\`, so a reader cannot tell when it loads`,
      ).toBe(true);
    }
  });

  /**
   * Claude Code reads `AGENTS.md` only when no `CLAUDE.md` (beside it or in `.claude/`)
   * or `CLAUDE.local.md` sits in the working directory or above it. A committed one,
   * even an empty one, silently replaces every rule `AGENTS.md` alone states. Only files Git
   * would commit count: a gitignored personal `CLAUDE.local.md` is its owner's choice.
   */
  it("keeps AGENTS.md the only root instruction file Claude reads", () => {
    const candidates = ["CLAUDE.md", ".claude/CLAUDE.md", "CLAUDE.local.md"];
    const shadows = repositoryFiles(candidates);
    expect(
      shadows,
      `these files make Claude Code skip AGENTS.md:\n${shadows.join("\n")}\n`
        + "Move what they say into AGENTS.md and delete them.",
    ).toEqual([]);
  });

  /**
   * `AGENTS.md` lists which addresses are live and which only redirect. A redirect page is identifiable
   * by importing a view from `@/views/*-redirect` and rendering nothing else, so the set is derived.
   */
  /**
   * The harness runbook inventories hooks and says which are mirrored into `.codex/hooks/`. Only one-sided hooks
   * are required by name; the mirrored ones are covered by `pnpm test:claude:hooks`, and a size cap
   * cannot catch a claim rotting without changing size.
   */
  it("names every hook that exists on one side only", () => {
    const shellScripts = (dir: string): string[] =>
      readdirSync(join(process.cwd(), dir)).filter((name) => name.endsWith(".sh")).sort();
    const claude = shellScripts(".claude/hooks");
    const codex = shellScripts(".codex/hooks");
    expect(claude.length + codex.length, "no hooks found — this sweep would pass vacuously")
      .toBeGreaterThan(4);

    const asymmetric = [
      ...claude.filter((name) => !codex.includes(name)),
      ...codex.filter((name) => !claude.includes(name)),
    ].sort();
    const runbook = readFileSync(join(process.cwd(), HARNESS_RUNBOOK), "utf8");
    const unnamed = asymmetric.filter((name) => !runbook.includes(name));
    expect(
      unnamed,
      `these hooks run for one tool and not the other, and the harness runbook never says so:\n`
        + `${unnamed.join("\n")}\n`
        + "An asymmetry nobody wrote down reads as an oversight the next time someone "
        + "tries to restore parity.",
    ).toEqual([]);
  });

  it("names every legacy redirect route in AGENTS.md", () => {
    const routesDir = join(process.cwd(), "src/app/routes/$locale/_app");
    const modules = globSync("**/*.tsx", { cwd: routesDir });
    expect(modules.length, "no route modules found — this sweep would pass vacuously").toBeGreaterThan(5);

    const redirects = modules
      .filter((module) => readFileSync(join(routesDir, module), "utf8").includes("redirectRetiredAddress("))
      .map((module) => `/${module.replace(/\.tsx$/, "").replace(/(^|\/)index$/, "")}`)
      .sort();
    expect(redirects.length, "no route module calls redirectRetiredAddress").toBeGreaterThan(0);

    const agents = readFileSync(join(process.cwd(), "AGENTS.md"), "utf8");
    const unnamed = redirects.filter((route) => !agents.includes(`\`${route}\``));
    expect(
      unnamed,
      `these routes only redirect, and AGENTS.md never says so:\n${unnamed.join("\n")}\n`
        + "An agent that cannot tell a redirect from a live surface cannot route a user to either.",
    ).toEqual([]);
  });

  it("leaves no rule unmentioned by the file every agent reads", () => {
    const agents = readFileSync(join(process.cwd(), "AGENTS.md"), "utf8");
    const unmentioned = rules
      .map((r) => r.file)
      .filter((file) => !agents.includes(file.replace(/\.md$/, "")));
    expect(
      unmentioned,
      `these rules exist but nothing an agent reads points at them:\n${unmentioned.join("\n")}`,
    ).toEqual([]);
  });

  function authoredBytes(file: string): number {
    return Buffer.byteLength(readFileSync(join(process.cwd(), file), "utf8"), "utf8");
  }

  /** What every turn loads before the task is read: `AGENTS.md` and every rule without `paths:`. */
  const alwaysLoaded = () => [
    "AGENTS.md",
    ...rules.filter((rule) => rule.paths === null).map((rule) => join(".claude/rules", rule.file)),
  ];

  it("keeps the always-loaded set at or under 20,000 bytes", () => {
    const files = alwaysLoaded();
    const total = files.reduce((sum, file) => sum + authoredBytes(file), 0);
    const detail = files.map((file) => `  ${authoredBytes(file)} ${file}`).join("\n");

    expect(
      total,
      `the always-loaded set is ${total} bytes:\n${detail}\n`
        + "Every turn pays this before the task is read. Move detail to a path-loaded "
        + "rule or a skill.",
    ).toBeLessThanOrEqual(20_000);
  });
});
