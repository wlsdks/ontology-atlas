import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  admissionCheckCommands,
  currentHeadSha,
  REHEARSAL_SKIPS,
  REHEARSAL_SUBSTITUTES,
  ephemeralUpdaterKey,
  localCommandFor,
  parseAdmitReleaseSteps,
  parseRehearsedSteps,
  PROBE_TIMEOUT_MS,
  probeTool,
} from "../../../scripts/desktop-release/release-rehearsal.mjs";
import { readReleaseWorkflows } from "../../../scripts/lib/release-workflows.mjs";
import { RELEASE_ARTIFACT_STEPS } from "../../../scripts/desktop-release/build-macos-release-artifact.mjs";

/**
 * These steps are wired nowhere outside the two release workflows, so they first run only
 * after a tag exists, and a developer's machine passes them because it already has
 * everything the runner lacks.
 *
 * This file locks dependency reproducibility, the updater archive's signing state, and whether
 * the rehearsal covers the workflow without gaps.
 */

const root = process.cwd();
const workflow = readReleaseWorkflows(root);
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
  scripts: Record<string, string>;
};

it("builds Apple Silicon releases on the supported macOS 15 runner", () => {
  const macosJob = workflow.split('  build-macos:')[1]?.split('\n  build-windows:')[0] ?? '';
  expect(macosJob).toContain('runs-on: ${{ matrix.runner }}');
  const runners = [...macosJob.matchAll(/^\s+runner: (\S+)$/gm)].map(match => match[1]);
  expect(runners).toEqual(['macos-15']);
});

describe("the checker tests that run on Linux lose no case", () => {
  /**
   * `test:desktop:check` runs on Linux in Checks, where a test that needs a macOS tool skips itself
   * and reports green. Every such file therefore also runs in the macOS job of the
   * Rust checks a release needs, and not in the build, which empties the tests before it starts.
   */
  const rustChecks = readFileSync(join(root, ".github/workflows/windows-beta-check.yml"), "utf8");
  const job = (name: string) => rustChecks.split(`\n  ${name}:\n`)[1]?.split(/\n {2}[a-z][a-z-]*:\n/)[0] ?? "";

  it("runs on macOS every checker test file that reads the platform or skips a case", () => {
    const files = pkg.scripts["test:desktop:check"]
      .split(" ")
      .filter((arg) => arg.endsWith(".test.mjs"))
      .flatMap((arg) => {
        if (!arg.includes("*")) return [arg];
        const dir = arg.slice(0, arg.lastIndexOf("/"));
        const pattern = new RegExp(`^${arg.slice(dir.length + 1).replaceAll(".", "\\.").replace("*", ".*")}$`);
        return readdirSync(join(root, dir)).filter((name) => pattern.test(name)).map((name) => `${dir}/${name}`);
      });
    expect(files.length, "no checker test file was read").toBeGreaterThan(30);

    const platformBound = files.filter((file) => /process\.platform|os\.platform|(?<![-\w])skip(?![-\w])|\.skip\(|skipIf\(|\.todo\(/.test(readFileSync(join(root, file), "utf8")));
    expect(platformBound.length, "no platform-bound checker test found; this case would idle").toBeGreaterThan(0);
    for (const file of platformBound) {
      expect(job("check-rust-macos"), `${file} reads the platform or skips a case and no macOS job runs it`).toContain(file);
    }
  });
});

describe("the updater archive must contain the signed app", () => {
  /**
   * `tauri build` emits `.app.tar.gz` with the unsigned app and signing happens afterwards, so only
   * updater users meet "is damaged". The one correct slot is immediately after app signing and
   * before DMG packaging.
   */
  const pipelines = [
    [
      "desktop:release-artifact",
      RELEASE_ARTIFACT_STEPS.map((step) => [step.command, ...step.args].join(" ")),
      "pnpm desktop:sign",
    ],
    [
      "desktop:release-artifact:unsigned",
      pkg.scripts["desktop:release-artifact:unsigned"].split(" && "),
      "pnpm desktop:sign:adhoc",
    ],
  ] as const;

  for (const [scriptName, commands, signStep] of pipelines) {
    it(`${scriptName} rebuilds the archive after app signing and before DMG packaging`, () => {
      const signAt = commands.findIndex((command) => command === signStep);
      const repackAt = commands.findIndex((command) => command === "pnpm desktop:repack-updater");
      const dmgAt = commands.findIndex((command) => command.endsWith("scripts/desktop/package-macos-dmg.mjs"));

      expect(repackAt, `${scriptName} has no desktop:repack-updater`).toBeGreaterThan(-1);
      expect(
        repackAt,
        "repacking before signing packs the unsigned app as it is, which fixes nothing and just gives a green",
      ).toBeGreaterThan(signAt);
      expect(
        repackAt,
        "after DMG packaging, the DMG and the archive hold different apps",
      ).toBeLessThan(dmgAt);
    });
  }

  it("the credentialed release command runs only one secret-isolating orchestrator", () => {
    expect(pkg.scripts["desktop:release-artifact"]).toBe(
      "node scripts/desktop-release/build-macos-release-artifact.mjs",
    );
  });
});

describe("the rehearsal covers every release job", () => {
  const admissionSteps = parseAdmitReleaseSteps(workflow);
  const steps = parseRehearsedSteps(workflow);

  it("actually reads the tag verification and source admission steps of the admit-release job", () => {
    expect(admissionSteps.map((step) => step.name)).toContain("Verify requested release version");
    expect(admissionSteps.map((step) => step.name)).toContain("Admit the tag's commit on main's history");
  });

  it("given an existing tag, builds the admission command with the current HEAD standing for main's head", () => {
    const sha = currentHeadSha(root);
    expect(sha).toMatch(/^[0-9a-f]{40}$/i);
    expect(admissionCheckCommands("v1.2.3", sha)).toEqual([
      {
        name: "Admit the tag's commit on main's history",
        argv: [
          "pnpm",
          "desktop:release-source",
          "--",
          "--mode=admit",
          "--tag=v1.2.3",
          `--main-sha=${sha}`,
        ],
      },
      {
        name: "Verify requested release version",
        argv: ["pnpm", "desktop:release-tag", "--", "--tag=v1.2.3", "--ref=v1.2.3"],
      },
    ]);
  });

  /**
   * The list as the script prints it, `cargo` and `rustc` answered by stand-ins: on a computer without
   * the pinned toolchain the rustup shim would download the whole of it, 20 s of a CI run, to print a version
   * no case here reads. `probeTool`'s own cases judge a tool's answer.
   */
  const rehearse = (...args: string[]) => {
    const tools = mkdtempSync(join(tmpdir(), "oa-rehearsal-tools-"));
    try {
      for (const tool of ["cargo", "rustc"]) writeFileSync(join(tools, tool), `#!/bin/sh\necho "${tool} stand-in"\n`, { mode: 0o755 });
      const run = spawnSync(process.execPath, ["scripts/desktop-release/release-rehearsal.mjs", "--list", ...args], {
        cwd: root,
        encoding: "utf8",
        env: { ...process.env, PATH: `${tools}${delimiter}${process.env.PATH}` },
      });
      expect(run.stdout, "the shims were asked instead of the stand-ins").toContain("cargo stand-in");
      return run;
    } finally {
      rmSync(tools, { recursive: true, force: true });
    }
  };

  it("listing without a tag explicitly says SKIP rather than pretending admission was verified", () => {
    const rehearsal = rehearse();

    expect(rehearsal.status, rehearsal.stderr).toBe(0);
    expect(rehearsal.stdout).toContain("SKIP [admit-release] Verify requested release version");
    expect(rehearsal.stdout).toContain("SKIP [admit-release] Admit the tag's commit on main's history");
    expect(rehearsal.stdout).toContain("ADMISSION SKIP");
  });

  it("the tag list shows the two admission checks of the workflow side by side with the current HEAD SHA", () => {
    const sha = currentHeadSha(root);
    const rehearsal = rehearse("--tag=v1.2.3");

    expect(rehearsal.status, rehearsal.stderr).toBe(0);
    expect(rehearsal.stdout).toContain(
      "RUN [admit-release] Verify requested release version — pnpm desktop:release-tag -- --tag=v1.2.3 --ref=v1.2.3",
    );
    expect(rehearsal.stdout).toContain(
      `RUN [admit-release] Admit the tag's commit on main's history — pnpm desktop:release-source -- --mode=admit --tag=v1.2.3 --main-sha=${sha}`,
    );
  });

  it("actually reads the steps of the build and signing jobs", () => {
    // If the parser silently returns 0 steps, the rehearsal does nothing and goes green.
    expect(steps.length).toBeGreaterThan(10);
    expect(new Set(steps.map((step) => step.job))).toEqual(new Set(["build-macos", "sign-macos"]));
    expect(steps.map((step) => step.name)).toContain("Build release app bundle");
    expect(steps.map((step) => step.name)).toContain("Stage release assets");
  });

  /**
   * This is the file's central contract. When a new step enters the workflow, the
   * rehearsal must **run it, offer a substitute, or record why it cannot run**.
   * Without one of the three, that step becomes another "square first stepped on by
   * tagging" and we start a fifth round trip.
   */
  it("every step is classified as run, replaced or explicitly skipped", () => {
    const skips = REHEARSAL_SKIPS as Record<string, string | undefined>;
    const substitutes = REHEARSAL_SUBSTITUTES as Record<string, unknown>;
    const unclassified = [...admissionSteps, ...steps].filter((step: { name: string; uses: string | null }) => {
      if (step.uses) return false; // GitHub Action — runner-only
      if (skips[step.name] || substitutes[step.name]) return false;
      return localCommandFor(step) === null;
    });

    expect(
      unclassified.map((step) => step.name),
      "The rehearsal does not say how it handles this step: give the reason in REHEARSAL_SKIPS " +
        "or put what runs instead in REHEARSAL_SUBSTITUTES",
    ).toEqual([]);
  });

  it("a skip reason is not empty", () => {
    for (const [name, reason] of Object.entries(REHEARSAL_SKIPS)) {
      expect(reason.length, `the skip reason of ${name} is empty`).toBeGreaterThan(20);
    }
  });

  it("creates the throwaway updater private key outside the repository and deletes it right after reading", () => {
    const sandbox = mkdtempSync(join(tmpdir(), "ontology-atlas-rehearsal-key-"));
    const repoRoot = join(sandbox, "repo");
    const tempRoot = join(sandbox, "system-temp");
    mkdirSync(repoRoot);
    mkdirSync(tempRoot);

    try {
      const env = ephemeralUpdaterKey(repoRoot, {
        existingKey: "",
        tempRoot,
        generate(keyPath: string) {
          expect(keyPath.startsWith(`${tempRoot}/`)).toBe(true);
          writeFileSync(keyPath, "throwaway-private-key", { mode: 0o600 });
          return { status: 0 };
        },
      });

      expect(env).toEqual({
        TAURI_SIGNING_PRIVATE_KEY: "throwaway-private-key",
        TAURI_SIGNING_PRIVATE_KEY_PASSWORD: "",
      });
      expect(readdirSync(tempRoot)).toEqual([]);
      expect(existsSync(join(repoRoot, ".tmp", "rehearsal-updater.key"))).toBe(false);
    } finally {
      rmSync(sandbox, { recursive: true, force: true });
    }
  });

  it("leaves no temporary directory behind even when the throwaway updater key generation fails", () => {
    const sandbox = mkdtempSync(join(tmpdir(), "ontology-atlas-rehearsal-key-fail-"));
    const tempRoot = join(sandbox, "system-temp");
    mkdirSync(tempRoot);

    try {
      expect(
        ephemeralUpdaterKey(sandbox, {
          existingKey: "",
          tempRoot,
          generate: () => ({ status: 1 }),
        }),
      ).toBeNull();
      expect(readdirSync(tempRoot)).toEqual([]);
    } finally {
      rmSync(sandbox, { recursive: true, force: true });
    }
  });
});

describe("the download smoke wording comes from the live catalog", () => {
  /**
   * A smoke contract demanding a hard-coded sentence goes stale when the screen changes, and a
   * unit test that only checks the constant equals its own literal stays green: the defect would
   * surface only in the release build (the second step of `desktop:release-artifact`).
   */
  it("the smoke contract holds no sentence of the catalog", () => {
    const smoke = readFileSync(join(root, "scripts/desktop/desktop-smoke.mjs"), "utf8");
    const literals = [...smoke.matchAll(/"([^"\n]*)"|'([^'\n]*)'|`([^`]*)`/g)].map((m) => m[1] ?? m[2] ?? m[3] ?? "");
    const sentences = (value: unknown): string[] =>
      typeof value === "string" ? [value] : value && typeof value === "object" ? Object.values(value).flatMap(sentences) : [];
    const locales = readdirSync(join(root, "messages")).filter((name) => name.endsWith(".json"));
    // A single word may stand in a script for its own reasons.
    const shown = locales.flatMap((name) => sentences(JSON.parse(readFileSync(join(root, "messages", name), "utf8")))).filter((text) => text.length >= 8 && text.includes(" "));
    expect(shown.length, "the catalog was read empty").toBeGreaterThan(1_000);
    expect(shown.filter((text) => literals.some((literal) => literal.includes(text)))).toEqual([]);
  });
});

/**
 * A tool check says one of three things: `ok`, missing, or could not check. Folding unknown into
 * missing sends someone to install a tool that is fine, and without a timeout the test ties to
 * machine speed.
 */
describe("tool check of the release rehearsal", () => {
  it("a tool that answers gives its version back as it is", () => {
    const result = probeTool("x", ["--version"], {
      spawn: () => ({ status: 0, stdout: "1.2.3\n다음 줄" }),
    });
    expect(result).toEqual({ state: "ok", version: "1.2.3" });
  });

  it("a missing executable is `missing`", () => {
    const result = probeTool("x", ["--version"], {
      spawn: () => ({ status: null, error: { code: "ENOENT" } }),
    });
    expect(result.state).toBe("missing");
  });

  it("hitting the limit is `unknown`, and it does not claim the tool is absent", () => {
    // Node kills a timed-out child with a signal. Folding that into "missing" is the
    // "pretending to know what you do not" that this repository forbids across all
    // loading and progress surfaces.
    expect(probeTool("x", [], { spawn: () => ({ status: null, signal: "SIGTERM" }) }).state).toBe(
      "unknown",
    );
    expect(
      probeTool("x", [], { spawn: () => ({ status: null, error: { code: "ETIMEDOUT" } }) }).state,
    ).toBe("unknown");
  });

  it("really passes the limit along, since without it the script could wait forever", () => {
    let seen: Record<string, unknown> | undefined;
    probeTool("x", [], {
      timeout: 1234,
      spawn: (_tool: string, _args: string[], options: Record<string, unknown>) => {
        seen = options;
        return { status: 0, stdout: "" };
      },
    });
    expect(seen?.timeout).toBe(1234);
  });

  it("the default limit is finite and not 0, otherwise a limit is no limit", () => {
    expect(PROBE_TIMEOUT_MS).toBeGreaterThan(0);
    expect(Number.isFinite(PROBE_TIMEOUT_MS)).toBe(true);
  });
});
