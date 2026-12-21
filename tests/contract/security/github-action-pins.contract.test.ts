import { readdirSync, readFileSync } from "node:fs";
import { extname, join, relative } from "node:path";

import { describe, expect, it } from "vitest";

import { SITE_DATA_CARGO_BUILD } from "../../../scripts/packaging/build-site-data.mjs";

const ROOT = join(import.meta.dirname, "..", "..", "..");
const ACTION_ROOTS = [".github/workflows", ".github/actions"];

function yamlFiles(directory: string): string[] {
  return readdirSync(join(ROOT, directory), { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return yamlFiles(path);
    return [".yml", ".yaml"].includes(extname(entry.name)) ? [path] : [];
  });
}

function actionReferences() {
  return ACTION_ROOTS.flatMap(yamlFiles).flatMap((path) => {
    const source = readFileSync(join(ROOT, path), "utf8");
    return [...source.matchAll(/^\s*(?:-\s+)?uses:\s*([^\s#]+)(?:\s+#.*)?$/gm)].map((match) => ({
      path: relative(ROOT, join(ROOT, path)),
      reference: match[1],
    }));
  });
}

describe("GitHub Actions supply chain pinning", () => {
  it("pins every external Action of workflows and local composite actions to a full commit SHA", () => {
    const references = actionReferences();
    expect(references.length, "if the scan target is empty this gate guards nothing").toBeGreaterThan(10);
    expect(
      references.some(
        ({ path, reference }) =>
          path === ".github/workflows/deploy-pages.yml" &&
          reference.startsWith("actions/upload-pages-artifact@"),
      ),
      "missing a `- uses:` list-style line drops the whole Pages deploy Action out of the scan",
    ).toBe(true);
    expect(
      references.some(
        ({ path, reference }) =>
          path === ".github/actions/setup-playwright/action.yml" &&
          reference.startsWith("actions/cache@"),
      ),
      "reading workflows only misses the supply chain inputs inside shared composite Actions",
    ).toBe(true);

    const mutable = references.filter(({ reference }) => {
      if (reference.startsWith("./")) return false;
      if (reference.startsWith("docker://")) return !/@sha256:[a-f0-9]{64}$/.test(reference);
      return !/^[^\s/@]+\/[^\s@]+@[a-f0-9]{40}$/.test(reference);
    });

    expect(
      mutable,
      "the same tag or branch name can point at different code; use a full commit SHA and leave a human-readable version in the adjacent comment",
    ).toEqual([]);
  });

  it("installs toolchains by exact release, never by a moving channel", () => {
    const files = ACTION_ROOTS.flatMap(yamlFiles).map((path) => ({ path, source: readFileSync(join(ROOT, path), "utf8") }));
    const floating = files.flatMap(({ path, source }) =>
      [...source.matchAll(/^\s+((?:[a-z]+-)*version|toolchain):\s*["']?(latest|canary|nightly)["']?\s*$/gm)].map(
        (match) => `${path}: ${match[1]}: ${match[2]}`,
      ),
    );
    const latestDownloads = files.filter(({ source }) => /\/releases\/latest\//.test(source)).map(({ path }) => path);
    expect([...floating, ...latestDownloads], "a moving channel ships whatever was newest that day").toEqual([]);

    // The server is a Rust program: no workflow installs Bun.
    const bunSteps = files.filter(({ source }) => source.includes("oven-sh/setup-bun@")).map(({ path }) => path);
    expect(bunSteps, "a workflow installs Bun for a server that no longer needs it").toEqual([]);
  });

  it("builds what ships from the committed Cargo.lock, never a fresh resolve", () => {
    // Cargo has no setting that makes `--locked` the default, so each build names it. Tauri passes
    // what follows `--` to Cargo and adds no `--locked` of its own. This reads `package.json`, the
    // workflows and the MCP and site-data build scripts only: a build added in another script, or
    // through `cargo install`, `cargo rustc` or `cross`, is not seen. The perf and benchmark
    // scripts are not read; they build unlocked on purpose and ship nothing.
    const unlocked = (command: string) =>
      command
        .split(/\n|&&|;/)
        .map((part) => part.trim())
        .filter((part) => !part.startsWith("#") && /\b(?:tauri|cargo) build\b/.test(part))
        .filter((part) => !(part.includes("tauri build") ? /\s--\s(?:\S+\s)*--locked\b/ : /\s--locked\b/).test(part));
    expect(unlocked("pnpm mcp:build-binary && pnpm tauri build --bundles nsis")).toHaveLength(1);
    expect(unlocked("pnpm tauri build --locked --bundles app")).toHaveLength(1);
    expect(unlocked("cargo build --release -p mcp-server")).toHaveLength(1);
    expect(unlocked("pnpm tauri build --bundles app --config '{}' -- --locked")).toEqual([]);
    expect(unlocked("cargo build --release --locked -p mcp-server")).toEqual([]);

    const scripts: Record<string, string> = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).scripts;
    const sources = [
      ...Object.entries(scripts).map(([name, command]) => ({ path: `package.json ${name}`, source: command })),
      ...ACTION_ROOTS.flatMap(yamlFiles).map((path) => ({ path, source: readFileSync(join(ROOT, path), "utf8") })),
    ];
    const builds = sources.flatMap(({ path, source }) =>
      source.split("\n").filter((line) => /\b(?:tauri|cargo) build\b/.test(line)).map(() => path),
    );
    expect(builds.length, "if no build is found this gate guards nothing").toBeGreaterThan(4);
    const found = sources.flatMap(({ path, source }) => unlocked(source).map((part) => `${path}: ${part}`));
    expect(found, "a build without `--locked` may take crate versions nobody reviewed").toEqual([]);

    // The MCP program's script builds as it loads, so its argument list is read as text.
    const mcpScript = "scripts/packaging/build-mcp-binary.mjs";
    const mcpArgs = readFileSync(join(ROOT, mcpScript), "utf8").match(/const cargoArgs = \[[\s\S]*?\];/)?.[0] ?? "";
    expect(mcpArgs, `${mcpScript} lost its cargo argument list`).toContain("'build'");
    expect(mcpArgs.includes("'--locked'") ? [] : [mcpScript], "a build without `--locked` may take crate versions nobody reviewed").toEqual([]);
    const siteScript = "scripts/packaging/build-site-data.mjs";
    expect(SITE_DATA_CARGO_BUILD.includes("--locked") ? [] : [siteScript], "a build without `--locked` may take crate versions nobody reviewed").toEqual([]);
  });

  it("verifies the registry publisher's bytes before it receives the OIDC assertion", () => {
    const publish = readFileSync(join(ROOT, ".github/workflows/publish-mcp-registry.yml"), "utf8");
    expect(publish).toMatch(/MCP_PUBLISHER_VERSION: v\d+\.\d+\.\d+\n/);
    expect(publish).toMatch(/MCP_PUBLISHER_SHA256: [a-f0-9]{64}\n/);
    const install = publish.indexOf("sha256sum --check --strict");
    expect(install, "mcp-publisher runs without its SHA-256 being checked").toBeGreaterThan(0);
    expect(install).toBeLessThan(publish.indexOf("tar xzf mcp-publisher.tar.gz"));
    expect(install).toBeLessThan(publish.indexOf("./mcp-publisher login"));
  });
});
