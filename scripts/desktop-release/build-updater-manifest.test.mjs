import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  PLATFORM_BY_ARCH,
  resolveArchDir,
  TAURI_CONFIG_PATH,
  buildManifest,
  findUpdaterArtifacts,
  readMinimumSystemVersion,
} from "./build-updater-manifest.mjs";

test("platform keys are Tauri's Rust target names, not our arch labels", () => {
  // A typo fails silently — the app just says "no update".
  assert.deepEqual(PLATFORM_BY_ARCH, {
    aarch64: "darwin-aarch64",
  });
});

test("download URLs pin the tag, never `latest`", () => {
  const manifest = buildManifest({
    version: "1.0.1",
    pubDate: "2026-07-27T00:00:00Z",
    repo: "wlsdks/ontology-atlas",
    tag: "v1.0.1",
    platforms: {
      aarch64: { archiveName: "a.app.tar.gz", signature: "sig-a" },
    },
  });

  // With `latest`, the file this manifest points at changes the moment the next
  // release ships and signature verification fails.
  for (const platform of Object.values(manifest.platforms)) {
    assert.match(platform.url, /\/releases\/download\/v1\.0\.1\//);
    assert.doesNotMatch(platform.url, /releases\/latest/);
  }
  assert.equal(manifest.version, "1.0.1");
  assert.equal(manifest.platforms["darwin-aarch64"].signature, "sig-a");
  assert.deepEqual(Object.keys(manifest.platforms), ["darwin-aarch64"]);
});

test("a missing architecture is refused rather than shipped half-complete", () => {
  // A manifest without the Apple Silicon entry means no installed app ever receives an update.
  const originalExit = process.exit;
  const originalError = console.error;
  let exitCode = null;
  let message = "";
  process.exit = (code) => {
    exitCode = code;
    throw new Error("exit");
  };
  console.error = (text) => {
    message += text;
  };
  try {
    assert.throws(() =>
      buildManifest({
        version: "1.0.1",
        pubDate: "2026-07-27T00:00:00Z",
        repo: "wlsdks/ontology-atlas",
        tag: "v1.0.1",
        platforms: {},
      }),
    );
  } finally {
    process.exit = originalExit;
    console.error = originalError;
  }
  assert.equal(exitCode, 1);
  assert.match(message, /aarch64/);
});

test("an archive without its .sig is refused — that build had no signing key", () => {
  const directory = mkdtempSync(join(tmpdir(), "oa-updater-"));
  const archDir = join(directory, "aarch64");
  mkdirSync(archDir, { recursive: true });
  writeFileSync(join(archDir, "Ontology Atlas.app.tar.gz"), "archive");

  const originalExit = process.exit;
  const originalError = console.error;
  let message = "";
  process.exit = () => {
    throw new Error("exit");
  };
  console.error = (text) => {
    message += text;
  };
  try {
    assert.throws(() => findUpdaterArtifacts(archDir));
  } finally {
    process.exit = originalExit;
    console.error = originalError;
    rmSync(directory, { recursive: true, force: true });
  }
  // Shipping without a signature makes the app silently see "no update", so it stops here.
  assert.match(message, /sig/);
});

test("finds the archive and signature pair", () => {
  const directory = mkdtempSync(join(tmpdir(), "oa-updater-ok-"));
  const archDir = join(directory, "aarch64");
  mkdirSync(archDir, { recursive: true });
  writeFileSync(join(archDir, "App.app.tar.gz"), "archive");
  writeFileSync(join(archDir, "App.app.tar.gz.sig"), "signature-line\n");
  try {
    const found = findUpdaterArtifacts(archDir);
    assert.equal(found.archiveName, "App.app.tar.gz");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

/**
 * CI names the arch folder after the artifact and may nest the archive below it, so
 * the fixture places files where the release job really puts them.
 */
test("resolves the arch folder CI actually produces, not the bare arch name", () => {
  const root = mkdtempSync(join(tmpdir(), "oa-archdir-"));
  try {
    mkdirSync(join(root, "ontology-atlas-macos-aarch64"), { recursive: true });
    mkdirSync(join(root, "ontology-atlas-macos-x64"), { recursive: true });

    assert.equal(resolveArchDir(root, "aarch64"), join(root, "ontology-atlas-macos-aarch64"));
    assert.equal(resolveArchDir(root, "x64"), join(root, "ontology-atlas-macos-x64"));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("reaches the archive even when it sits a folder deeper than expected", () => {
  // Exactly the layout where the lowest common ancestor resolved to `bundle/`. Uploads
  // are flattened beforehand now, but if the finder depends on depth it stops the same
  // way again.
  const root = mkdtempSync(join(tmpdir(), "oa-archdir-deep-"));
  try {
    const macosDir = join(root, "ontology-atlas-macos-aarch64", "macos");
    mkdirSync(macosDir, { recursive: true });
    mkdirSync(join(root, "ontology-atlas-macos-aarch64", "dmg"), { recursive: true });
    writeFileSync(join(macosDir, "Ontology Atlas.app.tar.gz"), "archive");
    writeFileSync(join(macosDir, "Ontology Atlas.app.tar.gz.sig"), "signature-line\n");

    const found = findUpdaterArtifacts(resolveArchDir(root, "aarch64"));
    assert.equal(found.archiveName, "Ontology Atlas.app.tar.gz");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("two archives under one arch folder are refused, not guessed", () => {
  // Choosing wrong ships users an app for a different architecture — a silent failure.
  const root = mkdtempSync(join(tmpdir(), "oa-archdir-dup-"));
  const archDir = join(root, "ontology-atlas-macos-x64");
  mkdirSync(join(archDir, "macos"), { recursive: true });
  writeFileSync(join(archDir, "one.app.tar.gz"), "archive");
  writeFileSync(join(archDir, "one.app.tar.gz.sig"), "sig\n");
  writeFileSync(join(archDir, "macos", "two.app.tar.gz"), "archive");
  writeFileSync(join(archDir, "macos", "two.app.tar.gz.sig"), "sig\n");

  const originalExit = process.exit;
  const originalError = console.error;
  let message = "";
  process.exit = () => {
    throw new Error("exit");
  };
  console.error = (text) => {
    message += text;
  };
  try {
    assert.throws(() => findUpdaterArtifacts(archDir));
  } finally {
    process.exit = originalExit;
    console.error = originalError;
    rmSync(root, { recursive: true, force: true });
  }
  assert.match(message, /2 \.app\.tar\.gz files/);
});

test("still resolves a bare arch folder", () => {
  const root = mkdtempSync(join(tmpdir(), "oa-archdir-bare-"));
  try {
    mkdirSync(join(root, "aarch64"), { recursive: true });
    assert.equal(resolveArchDir(root, "aarch64"), join(root, "aarch64"));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("x64 does not match the aarch64 folder", () => {
  // A naive `endsWith` lets a "…-x64" check match "…-aarch64". Choosing wrong ships
  // users an app for a different architecture — a silent failure.
  const root = mkdtempSync(join(tmpdir(), "oa-archdir-x-"));
  try {
    mkdirSync(join(root, "ontology-atlas-macos-aarch64"), { recursive: true });
    assert.equal(resolveArchDir(root, "x64"), null);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("returns null when the root does not exist", () => {
  assert.equal(resolveArchDir("/definitely/not/here", "aarch64"), null);
});


test("resolves a sole macOS artifact flattened by the downloader", () => {
  const root = mkdtempSync(join(tmpdir(), "oa-archdir-flat-"));
  try {
    const archive = "ontology-atlas_1.6.0_aarch64.app.tar.gz";
    writeFileSync(join(root, archive), "archive");
    writeFileSync(join(root, `${archive}.sig`), "signature-line\n");
    mkdirSync(join(root, "windows"));
    writeFileSync(join(root, "windows", "setup.exe"), "installer");
    assert.equal(resolveArchDir(root, "aarch64"), root);
    assert.equal(findUpdaterArtifacts(resolveArchDir(root, "aarch64")).archiveName, archive);
    assert.equal(resolveArchDir(root, "x64"), null);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("does not infer a flattened archive's architecture from the requested target", () => {
  const root = mkdtempSync(join(tmpdir(), "oa-archdir-flat-wrong-"));
  try {
    writeFileSync(join(root, "ontology-atlas_1.6.0_x64.app.tar.gz"), "archive");
    assert.equal(resolveArchDir(root, "aarch64"), null);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the stable cut writes the release commit into the manifest version, and refuses without it", () => {
  const root = mkdtempSync(join(tmpdir(), "updater-manifest-cli-"));
  try {
    const dir = join(root, "aarch64");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "ontology-atlas_1.0.1_aarch64.app.tar.gz"), "archive");
    writeFileSync(join(dir, "ontology-atlas_1.0.1_aarch64.app.tar.gz.sig"), "signature\n");
    const out = join(root, "latest.json");
    const script = fileURLToPath(new URL("./build-updater-manifest.mjs", import.meta.url));
    const run = (...args) =>
      spawnSync(process.execPath, [script, `--dir=${root}`, `--out=${out}`, "--repo=wlsdks/ontology-atlas", ...args], { encoding: "utf8" });

    const written = run("--tag=v1.0.1", "--commit=0123456789abcdef0123456789abcdef01234567");
    assert.equal(written.status, 0, written.stderr);
    const manifest = JSON.parse(readFileSync(out, "utf8"));
    assert.equal(manifest.version, "1.0.1+0123456789ab");
    // An older Mac skips a build it could not open only if the feed names the bundle's own floor.
    const configured = JSON.parse(readFileSync(TAURI_CONFIG_PATH, "utf8")).bundle.macOS.minimumSystemVersion;
    assert.equal(manifest.platforms["darwin-aarch64"].minimum_system_version, configured);

    rmSync(out);
    for (const args of [["--tag=v1.0.1"], ["--tag=v1.0.1", "--commit=0123456789ab"], ["--tag=v1.0.1-beta.1", "--commit=0123456789abcdef0123456789abcdef01234567"]]) {
      const refused = run(...args);
      assert.equal(refused.status, 1, args.join(" "));
      assert.throws(() => readFileSync(out), /ENOENT/, args.join(" "));
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a config without a readable macOS floor is refused rather than shipped as no floor", () => {
  const root = mkdtempSync(join(tmpdir(), "updater-manifest-floor-"));
  const originalExit = process.exit;
  const originalError = console.error;
  let message = "";
  process.exit = () => {
    throw new Error("exit");
  };
  console.error = (text) => {
    message += text;
  };
  try {
    const config = join(root, "tauri.conf.json");
    writeFileSync(config, JSON.stringify({ bundle: { macOS: { minimumSystemVersion: "13.5" } } }));
    assert.equal(readMinimumSystemVersion(config), "13.5");
    for (const macOS of [{}, { minimumSystemVersion: "latest" }, { minimumSystemVersion: 14 }]) {
      writeFileSync(config, JSON.stringify({ bundle: { macOS } }));
      assert.throws(() => readMinimumSystemVersion(config), JSON.stringify(macOS));
    }
  } finally {
    process.exit = originalExit;
    console.error = originalError;
    rmSync(root, { recursive: true, force: true });
  }
  assert.match(message, /minimumSystemVersion/);
});

const LINUX_FILES = {
  "linux-x86_64-appimage": "ontology-atlas_1.0.1_amd64.AppImage",
  "linux-x86_64-deb": "ontology-atlas_1.0.1_amd64.deb",
  "linux-x86_64-rpm": "ontology-atlas-1.0.1-1.x86_64.rpm",
};

/** The stage job's layout: the macOS archive in its arch folder, the signed Linux packages in `linux/`. */
function releaseFolder(linuxFiles = Object.values(LINUX_FILES), { signed = true } = {}) {
  const root = mkdtempSync(join(tmpdir(), "updater-manifest-linux-"));
  const mac = join(root, "aarch64");
  mkdirSync(mac, { recursive: true });
  writeFileSync(join(mac, "ontology-atlas_1.0.1_aarch64.app.tar.gz"), "archive");
  writeFileSync(join(mac, "ontology-atlas_1.0.1_aarch64.app.tar.gz.sig"), "mac signature\n");
  const linux = join(root, "linux");
  mkdirSync(linux, { recursive: true });
  for (const name of linuxFiles) {
    writeFileSync(join(linux, name), `bytes of ${name}`);
    writeFileSync(join(linux, `${name}.sha256`), `checksum of ${name}`);
    if (signed) writeFileSync(join(linux, `${name}.sig`), `signature of ${name}\n`);
  }
  return root;
}

function runCli(root) {
  const out = join(root, "latest.json");
  const script = fileURLToPath(new URL("./build-updater-manifest.mjs", import.meta.url));
  const result = spawnSync(
    process.execPath,
    [script, `--dir=${root}`, `--out=${out}`, "--repo=wlsdks/ontology-atlas", "--tag=v1.0.1", "--commit=0123456789abcdef0123456789abcdef01234567"],
    { encoding: "utf8" },
  );
  return { result, manifest: () => JSON.parse(readFileSync(out, "utf8")) };
}

test("a release with the Linux packages feeds each installer under its own key, signed by sign-linux", () => {
  const root = releaseFolder();
  try {
    const { result, manifest } = runCli(root);
    assert.equal(result.status, 0, result.stderr);
    const { platforms } = manifest();
    assert.deepEqual(Object.keys(platforms).sort(), ["darwin-aarch64", ...Object.keys(LINUX_FILES)].sort());
    assert.equal(platforms["linux-x86_64"], undefined, "a bare key would hand one format's bytes to another");
    for (const [platform, name] of Object.entries(LINUX_FILES)) {
      assert.deepEqual(platforms[platform], {
        signature: `signature of ${name}`,
        url: `https://github.com/wlsdks/ontology-atlas/releases/download/v1.0.1/${name}`,
      });
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a release without Linux packages keeps the macOS-only feed", () => {
  const root = releaseFolder([]);
  try {
    const { result, manifest } = runCli(root);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(Object.keys(manifest().platforms), ["darwin-aarch64"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a missing, unsigned or misnamed Linux package is refused", () => {
  const cases = [
    ["two of three formats", releaseFolder(Object.values(LINUX_FILES).slice(1)), /linux-x86_64-appimage/],
    ["no signatures", releaseFolder(undefined, { signed: false }), /no ontology-atlas.*\.sig/],
    ["another version", releaseFolder([LINUX_FILES["linux-x86_64-appimage"], LINUX_FILES["linux-x86_64-deb"], "ontology-atlas-1.0.0-1.x86_64.rpm"]), /not ontology-atlas-1\.0\.1-1\.x86_64\.rpm/],
    ["an unknown package", releaseFolder([...Object.values(LINUX_FILES), "ontology-atlas_1.0.1_arm64.deb"]), /no updater key names: ontology-atlas_1\.0\.1_arm64\.deb/],
  ];
  for (const [label, root, reason] of cases) {
    try {
      const { result } = runCli(root);
      assert.equal(result.status, 1, label);
      assert.match(result.stderr, reason, label);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }
});
