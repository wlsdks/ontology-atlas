import { globSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, relative } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";

import {
  artifactNameForArch,
  stageReleaseAssets,
} from "../../../scripts/download/stage-macos-release-assets.mjs";
import { stageWindowsReleaseAssets } from "../../../scripts/download/stage-windows-release-assets.mjs";
import { stageLinuxReleaseAssets } from "../../../scripts/release/stage-linux-release-assets.mjs";
import {
  buildManifest,
  findUpdaterArtifacts,
  resolveArchDir,
} from "../../../scripts/desktop-release/build-updater-manifest.mjs";

/**
 * Locks the **path contract** for release assets.
 *
 * This defect lived somewhere only CI could reproduce — it took three tags to find.
 * Both build jobs passed signing, notarisation, and Gatekeeper verification, and
 * staging then stopped with "architectures with no updater artifact: aarch64, x64",
 * because the producing side and the consuming side did not know each other's path
 * rules.
 *
 * So this test **reproduces the real layout**: it runs the actual staging script to
 * produce the artifacts, recreates the folder structure `download-artifact` builds,
 * and applies **the glob strings read from the workflow** on top of it. Copying the
 * globs here would let the copy drift — reproducing passing tests and failing
 * releases.
 */

const WORKFLOW_PATH = ".github/workflows/release-macos.yml";
const workflow = readFileSync(WORKFLOW_PATH, "utf-8");

const buildJob = section(workflow, "  sign-macos:", "  stage-macos:");
const stageJob = section(workflow, "  stage-macos:", "  attest-release:");
const attestJob = section(workflow, "  attest-release:", "  publish-macos:");
const publishJob = section(workflow, "  publish-macos:", null);

function section(source: string, from: string, to: string | null): string {
  const start = source.indexOf(from);
  const end = to ? source.indexOf(to) : source.length;
  return source.slice(start, end === -1 ? source.length : end);
}

/** Slices one step out by name, up to the next `- name:`. */
function step(job: string, name: string): string {
  const lines = job.split("\n");
  const start = lines.findIndex((line) => line.trim() === `- name: ${name}`);
  expect(start, `step ${name} was not found`).toBeGreaterThan(-1);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^\s*- name:/.test(line));
  return [lines[start], ...(end === -1 ? rest : rest.slice(0, end))].join("\n");
}

/** The value of a `key: value` or `key: |` block as a list. Comment lines are not values. */
function yamlValues(block: string, key: string): string[] {
  const lines = block.split("\n");
  const index = lines.findIndex((line) => new RegExp(`^\\s*${key}:`).test(line));
  if (index === -1) return [];
  const inline = lines[index].slice(lines[index].indexOf(":") + 1).trim();
  if (inline && inline !== "|") return [inline];

  const indent = lines[index].search(/\S/);
  const values: string[] = [];
  for (const line of lines.slice(index + 1)) {
    if (!line.trim()) continue;
    if (line.search(/\S/) <= indent) break;
    if (line.trim().startsWith("#")) continue;
    values.push(line.trim());
  }
  return values;
}

/** Exactly the names Tauri emits — spaces and missing architecture included. */
function fakeBundle(root: string, version: string, arch: string): string {
  const bundleDir = join(root, arch, "bundle");
  mkdirSync(join(bundleDir, "dmg"), { recursive: true });
  mkdirSync(join(bundleDir, "macos", "Ontology Atlas.app"), { recursive: true });
  const dmg = `ontology-atlas_${version}_${arch}.dmg`;
  writeFileSync(join(bundleDir, "dmg", dmg), `dmg-${arch}`);
  writeFileSync(join(bundleDir, "dmg", `${dmg}.sha256`), `${"a".repeat(64)}  ${dmg}\n`);
  writeFileSync(join(bundleDir, "macos", "Ontology Atlas.app.tar.gz"), `archive-${arch}`);
  writeFileSync(join(bundleDir, "macos", "Ontology Atlas.app.tar.gz.sig"), `sig-${arch}\n`);
  // Cargo writes the packed dSYM one level above `bundle/`, beside the binary; the stager
  // derives that folder from the bundle path, so the replay must lay it out the same way.
  mkdirSync(join(root, arch, "ontology-atlas.dSYM", "Contents", "Resources", "DWARF"), {
    recursive: true,
  });
  writeFileSync(
    join(root, arch, "ontology-atlas.dSYM", "Contents", "Resources", "DWARF", "ontology-atlas"),
    `dwarf-${arch}`,
  );
  return bundleDir;
}

const VERSION = "1.3.0";
// The bundle is named from the server's own version, which is not the app's tag.
const MCP_VERSION = (
  JSON.parse(readFileSync("mcp/package.json", "utf8")) as { version: string }
).version;
const TAG = `v${VERSION}`;
const REPO = "wlsdks/ontology-atlas";
const scratch = mkdtempSync(join(tmpdir(), "oa-release-paths-"));

/**
 * Replays staging with the configured download path and single-artifact behavior.
 */
function replayDownloadRoot(arches: string[]): { root: string; staged: Map<string, string[]> } {
  const home = mkdtempSync(join(scratch, "run-"));
  const root = join(home, "release-assets");
  mkdirSync(root, { recursive: true });
  const staged = new Map<string, string[]>();
  for (const arch of arches) {
    const bundleDir = fakeBundle(home, VERSION, arch);
    const download = step(stageJob, "Download macOS artifacts");
    const named = yamlValues(download, "name")[0];
    const path = yamlValues(download, "path")[0];
    const merged = yamlValues(download, "merge-multiple")[0] === "true";
    const directory = !named && arches.length > 1 && !merged ? artifactNameForArch(arch) : "";
    const outDir = join(home, path, directory);
    const result = stageReleaseAssets({ bundleDir, outDir, expectArch: arch });
    staged.set(arch, result.files.map((file) => relative(home, join(outDir, file)).split("\\").join("/")));
  }
  return { root, staged };
}

afterAll(() => {
  rmSync(scratch, { recursive: true, force: true });
});

describe("release asset path contract", () => {
  it("there is one upload path, since with several we cannot decide the root", () => {
    // Given several paths, `upload-artifact` takes the least common ancestor as the
    // root: here that is `bundle/`, which adds a `dmg/` and
    // `macos/` level, and the downloading side had no way to know that depth.
    const upload = step(buildJob, "Upload workflow artifact");
    expect(yamlValues(upload, "path")).toEqual(["release-upload"]);
    expect(yamlValues(upload, "name")).toEqual(["ontology-atlas-macos-aarch64"]);
    expect(buildJob).toContain("node scripts/download/stage-macos-release-assets.mjs");
  });

  it("the artifact folder name carries the arch", () => {
    // On download, the folder is the only thing naming the architecture.
    const uploadName = yamlValues(step(buildJob, "Upload workflow artifact"), "name")[0];
    expect(uploadName.replace("${{ matrix.arch }}", "aarch64")).toBe(artifactNameForArch("aarch64"));
  });

  it("the manifest builder finds the Apple Silicon archive in the real layout", () => {
    const { root } = replayDownloadRoot(["aarch64"]);
    const found = findUpdaterArtifacts(resolveArchDir(root, "aarch64"));
    expect(found).not.toBeNull();
    expect(readFileSync(found!.signaturePath, "utf8").trim()).toBe("sig-aarch64");
  });

  it("a release without the Apple Silicon archive is refused", () => {
    // Shipping without it leaves every installed app permanently without updates —
    // and with no error.
    const { root } = replayDownloadRoot([]);
    expect(resolveArchDir(root, "aarch64")).toBeNull();

    const exit = vi.spyOn(process, "exit").mockImplementation(((code?: number) => {
      throw new Error(`exit ${code}`);
    }) as never);
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(() =>
        buildManifest({
          version: VERSION,
          notes: "",
          pubDate: "2026-07-27T00:00:00Z",
          repo: REPO,
          tag: TAG,
          platforms: {},
        }),
      ).toThrow(/exit 1/);
      expect(error.mock.calls.join(" ")).toMatch(/aarch64/);
    } finally {
      exit.mockRestore();
      error.mockRestore();
    }
  });

  it("the release upload glob matches every asset of the real layout", () => {
    // The globs are read from the workflow. A copy here would drift.
    const globs = yamlValues(step(stageJob, "Upload draft GitHub Release assets"), "files");
    expect(globs.length).toBeGreaterThan(0);

    const { root, staged } = replayDownloadRoot(["aarch64"]);
    const cwd = join(root, "..");
    writeFileSync(join(root, "latest.json"), "{}\n");

    const windowsBundle = join(cwd, "windows-bundle");
    mkdirSync(join(windowsBundle, "nsis"), { recursive: true });
    writeFileSync(
      join(windowsBundle, "nsis", "Ontology Atlas_1.0.0_x64-setup.exe"),
      "windows",
    );
    const windows = stageWindowsReleaseAssets({
      bundleDir: windowsBundle,
      outDir: join(root, "windows"),
      version: VERSION,
    });

    // The MCP ecosystem bundle is staged by the workflow's own build step, in its
    // own folder: the updater manifest builder splits architectures by folder, so
    // this one must not look like an arch.
    const mcpDir = join(root, "mcp");
    mkdirSync(mcpDir, { recursive: true });
    const bundleName = `ontology-atlas-mcp-${MCP_VERSION}.mcpb`;
    writeFileSync(join(mcpDir, bundleName), "mcpb");
    writeFileSync(join(mcpDir, `${bundleName}.sha256`), `${"b".repeat(64)}  ${bundleName}\n`);

    // Linux: the real staging script over the names Tauri writes, then the checksum and updater
    // signature `sign-linux` writes beside each package, in the folder staging downloads them to.
    const linuxBundle = join(cwd, "linux-bundle");
    for (const [folder, name] of [
      ["deb", `Ontology Atlas_${VERSION}_amd64.deb`],
      ["rpm", `Ontology Atlas-${VERSION}-1.x86_64.rpm`],
      ["appimage", `Ontology Atlas_${VERSION}_amd64.AppImage`],
    ]) {
      mkdirSync(join(linuxBundle, folder), { recursive: true });
      writeFileSync(join(linuxBundle, folder, name), folder);
    }
    const linuxPath = yamlValues(step(stageJob, "Download the Linux packages"), "path")[0];
    const linux = stageLinuxReleaseAssets({ bundleDir: linuxBundle, outDir: join(cwd, linuxPath), version: VERSION });
    expect(linux.files).toHaveLength(3);
    for (const file of linux.files) {
      writeFileSync(join(cwd, linuxPath, `${file}.sha256`), `${"c".repeat(64)}  ${file}\n`);
      writeFileSync(join(cwd, linuxPath, `${file}.sig`), "signature\n");
    }

    const expected = new Set<string>(["release-assets/latest.json"]);
    for (const files of staged.values()) {
      for (const file of files) expected.add(file);
    }
    for (const file of windows.files) expected.add(`release-assets/windows/${file}`);
    // Each Linux package ships with its checksum and its updater signature.
    for (const file of linux.files) {
      for (const suffix of ["", ".sha256", ".sig"]) expected.add(`${linuxPath}/${file}${suffix}`);
    }
    expected.add(`release-assets/mcp/${bundleName}`);
    expected.add(`release-assets/mcp/${bundleName}.sha256`);

    // Preserve repeated matches: concurrent uploads of the same checksum can
    // delete or update one another's asset and fail draft creation with a 404.
    const matched: string[] = [];
    for (const glob of globs) {
      const hits = globSync(glob, { cwd }).map((hit) => hit.split("\\").join("/"));
      // A glob that matches nothing is a misunderstanding, not a contract.
      expect(hits, `${glob} matched no asset`).not.toHaveLength(0);
      matched.push(...hits);
    }

    expect(matched.sort(), "Every release asset must be uploaded exactly once").toEqual(
      [...expected].sort(),
    );

    // Provenance covers every file a person runs or a host installs: all assets but checksums,
    // the updater signature, debug symbols and the updater manifest. A new installer kind joins
    // `expected` above, so leaving it out of the attestation hand-off fails here.
    const subjects = yamlValues(step(stageJob, "Hand the installers and bundle to provenance attestation"), "path");
    for (const glob of subjects) expect(globs, `${glob} is attested but never uploaded`).toContain(glob);
    const attested = subjects.flatMap((glob) => globSync(glob, { cwd }).map((hit) => hit.split("\\").join("/")));
    const runnable = [...expected].filter(
      (file) => !/(\.sha256|\.sig|\.dSYM\.zip)$/.test(file) && !file.endsWith("/latest.json"),
    );
    expect(attested.sort(), "Every installer and bundle must be attested exactly once").toEqual(runnable.sort());

    // `attest-release` downloads that hand-off, rooted where upload-artifact put it (the paths'
    // common folder, `release-assets`), and attests what its own globs match there.
    const subjectsHome = mkdtempSync(join(scratch, "subjects-"));
    const subjectsRoot = yamlValues(step(attestJob, "Download the staged installers and bundle"), "path")[0];
    for (const file of attested) {
      const target = join(subjectsHome, subjectsRoot, relative("release-assets", file));
      mkdirSync(join(target, ".."), { recursive: true });
      writeFileSync(target, file);
    }
    const subjectPaths = yamlValues(step(attestJob, "Attest build provenance"), "subject-path");
    const signed = subjectPaths.flatMap((glob) => globSync(glob, { cwd: subjectsHome }).map((hit) => hit.split("\\").join("/")));
    expect(
      signed.map((hit) => join("release-assets", relative(subjectsRoot, hit)).split("\\").join("/")).sort(),
      "attest-release must attest every handed-off file exactly once",
    ).toEqual(runnable.sort());
  });

  it("the sole macOS artifact downloads into its explicit architecture folder", () => {
    const download = step(stageJob, "Download macOS artifacts");
    const artifact = artifactNameForArch("aarch64");
    expect(yamlValues(download, "name")).toEqual([artifact]);
    expect(yamlValues(download, "merge-multiple")).toEqual(["false"]);
    expect(yamlValues(download, "path")).toEqual([`release-assets/${artifact}`]);
  });

  it("the summary glob of the publish job also fits its own layout", () => {
    // This job downloads flat with `merge-multiple: true` — the eight assets only avoid
    // collisions after staging puts the version and architecture in the names.
    expect(yamlValues(step(publishJob, "Download macOS artifacts"), "merge-multiple")).toEqual([
      "true",
    ]);
    const summaryGlob = publishJob.match(/for dmg in (\S+); do/)?.[1];
    expect(summaryGlob).toBeTruthy();

    const { root, staged } = replayDownloadRoot(["aarch64"]);
    const merged = mkdtempSync(join(scratch, "merged-"));
    const flat = join(merged, "release-assets");
    mkdirSync(flat, { recursive: true });
    const names = new Set<string>();
    for (const files of staged.values()) {
      for (const file of files) {
        const name = basename(file);
        expect(names.has(name)).toBe(false);
        names.add(name);
        writeFileSync(join(flat, name), readFileSync(join(root, "..", file)));
      }
    }
    expect(globSync(summaryGlob!, { cwd: merged })).toHaveLength(1);
  });

  it("the URL in latest.json equals the name of the asset actually uploaded", () => {
    // The updater downloads from this URL. When it is wrong the 404 is shown as "no
    // update" and the user never finds out.
    const { root, staged } = replayDownloadRoot(["aarch64"]);
    const found = findUpdaterArtifacts(resolveArchDir(root, "aarch64"))!;
    const platforms = {
      aarch64: {
        archiveName: found.archiveName,
        signature: readFileSync(found.signaturePath, "utf8").trim(),
      },
    };
    const manifest = buildManifest({
      version: VERSION,
      notes: "",
      pubDate: "2026-07-27T00:00:00Z",
      repo: REPO,
      tag: TAG,
      platforms,
    });

    const uploaded = new Set([...staged.values()].flat().map((file) => basename(file)));
    const urls = (Object.values(manifest.platforms) as { url: string }[]).map(
      (platform) => platform.url,
    );
    expect(urls).toHaveLength(1);
    for (const url of urls) {
      const name = decodeURIComponent(url.split("/").pop() ?? "");
      expect(uploaded.has(name)).toBe(true);
      // GitHub replaces spaces in asset names with dots. A remaining space makes the URL
      // written here diverge from the real asset.
      expect(name).not.toMatch(/\s/);
      expect(url).toBe(encodeURI(url));
      expect(url.startsWith(`https://github.com/${REPO}/releases/download/${TAG}/`)).toBe(true);
    }
  });
});
