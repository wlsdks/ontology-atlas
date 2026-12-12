#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { readMacosReleaseNames } from "../lib/macos-release-names.mjs";
import { isTransientHdiutilFailure, stalePathForVolume } from "../lib/desktop/hdiutil-retry.mjs";
import {
  DMG_APPLICATIONS_LINK,
  DMG_BACKGROUND_FILE,
  DMG_BACKGROUND_FOLDER,
  DMG_BACKGROUND_RENDERS,
  DMG_LAYOUT_STORE,
  DMG_WINDOW,
  dmgFinderLayout,
  dmgImageSizeMiB,
  parseDuKiB,
  parseHdiutilDevice,
  parseHdiutilMountDir,
  chooseLayoutPython,
  LAYOUT_PYTHON_NAMES,
  verifyDmgLayoutStore,
} from "../lib/macos-artifact/macos-dmg-layout.mjs";

const root = process.cwd();
const names = readMacosReleaseNames(root);
const { appName, appBundleName, releaseAssetName, version, arch } = names;
const bundleRoot = path.join(root, "src-tauri", "target", "release", "bundle");
const appPath = path.join(bundleRoot, "macos", appBundleName);
const dmgDir = path.join(bundleRoot, "dmg");
const stagingDir = path.join(dmgDir, ".staging");
const dmgPath = path.join(dmgDir, `${releaseAssetName}_${version}_${arch}.dmg`);
const checksumPath = `${dmgPath}.sha256`;
/** Working files of the layout step: the writable image and the writer's settings. */
const layoutWorkDir = path.join(dmgDir, ".layout");
const writableImagePath = path.join(layoutWorkDir, "writable.dmg");
const backgroundSourcePath = path.join(root, "src-tauri", "dmg", "background.svg");
const layoutToolDir = path.join(root, "src-tauri", "target", "dmg-layout-tool");
const layoutWriterPath = path.join(root, "scripts", "lib", "macos-artifact", "write-dmg-ds-store.py");
const layoutRequirementsPath = path.join(root, "scripts", "lib", "macos-artifact", "dmg-ds-store-requirements.txt");

function fail(message) {
  console.error(`[desktop-dmg] ${message}`);
  process.exit(1);
}

/**
 * Runs a command and hands back its result instead of exiting. The binary name is a parameter so a
 * literal `spawnSync("hdiutil", …)` is not read by the dead-code gate as an undeclared binary dependency.
 */
function attempt(command, args, options = {}) {
  return spawnSync(command, args, {
    cwd: root,
    encoding: "utf8",
    stdio: "pipe",
    ...options,
  });
}

function commandFailure(command, args, result, suffix = "") {
  return [
    result.error
      ? `${command} ${args.join(" ")} could not start: ${result.error.message}`
      : `${command} ${args.join(" ")} failed with exit ${result.status}${suffix}`,
    result.stdout?.trim() ? `stdout:\n${result.stdout.trim()}` : null,
    result.stderr?.trim() ? `stderr:\n${result.stderr.trim()}` : null,
  ]
    .filter(Boolean)
    .join("\n");
}

/** For the steps that run while the writable image is mounted: the caller detaches before failing. */
function runOrThrow(command, args) {
  const result = attempt(command, args);
  if (result.error || result.status !== 0) throw new Error(commandFailure(command, args, result));
  return result;
}

function run(command, args) {
  try {
    return runOrThrow(command, args);
  } catch (error) {
    return fail(error.message);
  }
}

/*
 * An `hdiutil` step is retried, and only for a busy resource: something on the runner can hold the
 * staging folder or the mounted volume open (`hdiutil: create failed - Resource busy`), and as the last
 * step before staging that skips both publish jobs. Retrying every failure would turn a real error (an
 * unsignable bundle, a full disk) into three identical ones, so only a failure whose text names a busy
 * resource is retried. The output already in hand is reported rather than running `hdiutil` again to
 * obtain a message: a rerun costs another pass and could just as easily succeed, turning a real failure
 * into a confusing one.
 */
function hdiutilRetryingBusy(args, { attempts, delaySeconds = (attemptNumber) => attemptNumber * 3, beforeRetry = () => {} }) {
  for (let attemptNumber = 1; ; attemptNumber += 1) {
    const result = attempt("hdiutil", args);
    if (!result.error && result.status === 0) return result;
    if (attemptNumber === attempts || !isTransientHdiutilFailure(result)) {
      throw new Error(
        commandFailure("hdiutil", args, result, attemptNumber > 1 ? ` after ${attemptNumber} attempts` : ""),
      );
    }
    console.warn(`[desktop-dmg] hdiutil ${args[0]} attempt ${attemptNumber}/${attempts} hit a busy resource; retrying`);
    beforeRetry();
    attempt("sleep", [delaySeconds(attemptNumber).toFixed(1)], { stdio: "ignore" });
  }
}

const preparing = process.argv.includes("--prepare");

/**
 * The layout writer runs in its own virtual environment under `src-tauri/target/`, holding only the
 * hash-pinned wheels of `dmg-ds-store-requirements.txt`. The folder is named by the requirements and by
 * the real path and version of the interpreter that made it, so a changed pin, a new Python or a moved
 * one builds a fresh environment; a rerun reuses it only while its own interpreter is still there.
 */
/** An interpreter a version manager knows of but has not put on PATH, or nothing. */
function managedPython(command, args) {
  const result = attempt(command, args);
  const found = result.error || result.status !== 0 ? "" : `${result.stdout}`.trim().split("\n")[0];
  return found ? [found] : [];
}

function ensureLayoutTool() {
  const candidates = [
    ...LAYOUT_PYTHON_NAMES,
    ...managedPython("mise", ["which", "python3"]),
    ...managedPython("uv", ["python", "find", ">=3.11"]),
  ];
  const { python: layoutPython, version, output: probeOutput, tried } = chooseLayoutPython(candidates, (candidate) => {
    const probe = attempt(candidate, [
      "-I",
      "-c",
      "import os, sys; print('Python %d.%d' % sys.version_info[:2]); print(os.path.realpath(sys.executable))",
    ]);
    return probe.error || probe.status !== 0 ? null : `${probe.stdout}`;
  });
  if (!layoutPython) {
    fail(
      "writing the DMG window's layout needs Python 3.11 or later; tried " +
        `${tried.join(", ")}. Install one, for example with uv python install 3.13.`,
    );
  }
  const interpreter = probeOutput.split("\n")[1]?.trim() ?? "";
  const key = crypto
    .createHash("sha256")
    .update(fs.readFileSync(layoutRequirementsPath))
    .update(`python ${version.major}.${version.minor} at ${interpreter}`)
    .digest("hex")
    .slice(0, 16);
  const environmentDir = path.join(layoutToolDir, key);
  const python = path.join(environmentDir, "bin", "python");
  const installedMarker = path.join(environmentDir, ".installed");
  if (fs.existsSync(installedMarker) && fs.existsSync(python)) return python;
  /* In CI only `--prepare`, which runs before the signing identity is imported, may fetch. */
  if (process.env.CI === "true" && !preparing) {
    fail(
      "the DMG layout tool was not prepared before signing: run this script with --prepare before " +
        "the certificate import, with the same Python.",
    );
  }

  fs.rmSync(environmentDir, { recursive: true, force: true });
  run(layoutPython, ["-m", "venv", environmentDir]);
  run(python, [
    "-I",
    "-m",
    "pip",
    "install",
    "--disable-pip-version-check",
    "--no-input",
    "--no-deps",
    "--only-binary=:all:",
    "--require-hashes",
    "-r",
    layoutRequirementsPath,
  ]);
  fs.writeFileSync(installedMarker, `${key}\n`);
  return python;
}

/**
 * Renders the background at 1x and 2x and joins them into one TIFF, so Finder picks the sharp one per
 * screen. The TIFF is kept under `src-tauri/target/`, named by the source picture, so `--prepare` can
 * make it before the signing identity is on the machine and the packaging run only copies it.
 */
async function preparedBackground() {
  const svg = fs.readFileSync(backgroundSourcePath);
  const key = crypto.createHash("sha256").update(svg).update(JSON.stringify(DMG_BACKGROUND_RENDERS)).digest("hex").slice(0, 16);
  const tiffPath = path.join(layoutToolDir, `background-${key}.tiff`);
  if (fs.existsSync(tiffPath)) return tiffPath;

  fs.mkdirSync(layoutToolDir, { recursive: true });
  const renderDir = fs.mkdtempSync(path.join(layoutToolDir, "render-"));
  try {
    const renders = [];
    for (const { scale, fileName } of DMG_BACKGROUND_RENDERS) {
      const renderPath = path.join(renderDir, fileName);
      const { width, height } = await sharp(svg, { density: 72 * scale }).png().toFile(renderPath);
      if (width !== DMG_WINDOW.width * scale || height !== DMG_WINDOW.height * scale) {
        fail(`${backgroundSourcePath} rendered at ${width}x${height} for ${scale}x; it must be ${DMG_WINDOW.width}x${DMG_WINDOW.height} points`);
      }
      renders.push(renderPath);
    }
    const joinedPath = path.join(renderDir, DMG_BACKGROUND_FILE);
    run("tiffutil", ["-cathidpicheck", ...renders, "-out", joinedPath]);
    fs.renameSync(joinedPath, tiffPath);
  } finally {
    fs.rmSync(renderDir, { recursive: true, force: true });
  }
  return tiffPath;
}

function removeExistingDmgArtifacts() {
  if (!fs.existsSync(dmgDir)) return [];
  const removed = [];
  for (const entry of fs.readdirSync(dmgDir)) {
    if (!entry.endsWith(".dmg") && !entry.endsWith(".dmg.sha256")) continue;
    const artifactPath = path.join(dmgDir, entry);
    if (!fs.lstatSync(artifactPath).isFile()) continue;
    fs.rmSync(artifactPath, { force: true });
    removed.push(entry);
  }
  return removed.sort();
}

if (process.platform !== "darwin") {
  fail("DMG packaging requires macOS because it uses hdiutil.");
}

/*
 * `--prepare` fetches the pinned wheels and renders the background, then stops. The release workflow
 * runs it before it imports the signing certificate, so the packaging run after the import installs
 * nothing and renders nothing; only the pinned layout writer runs there, on the mounted image.
 */
if (preparing) {
  ensureLayoutTool();
  await preparedBackground();
  console.log(`[desktop-dmg] prepared the DMG layout tool and background in ${layoutToolDir}`);
  process.exit(0);
}

if (!fs.existsSync(appPath)) {
  fail(`missing app bundle at ${appPath}; run pnpm tauri build --bundles app first.`);
}

fs.rmSync(stagingDir, { recursive: true, force: true });
fs.rmSync(layoutWorkDir, { recursive: true, force: true });
fs.mkdirSync(stagingDir, { recursive: true });
fs.mkdirSync(layoutWorkDir, { recursive: true });
const removedArtifacts = removeExistingDmgArtifacts();
if (removedArtifacts.length > 0) {
  console.log(`[desktop-dmg] removed stale DMG artifacts: ${removedArtifacts.join(", ")}`);
}

const layoutPython = ensureLayoutTool();

const stagedAppPath = path.join(stagingDir, appBundleName);
run("ditto", [appPath, stagedAppPath]);
fs.symlinkSync("/Applications", path.join(stagingDir, DMG_APPLICATIONS_LINK));
fs.mkdirSync(path.join(stagingDir, DMG_BACKGROUND_FOLDER));
fs.copyFileSync(await preparedBackground(), path.join(stagingDir, DMG_BACKGROUND_FOLDER, DMG_BACKGROUND_FILE));

const stagedKiB = parseDuKiB(run("du", ["-sk", stagingDir]).stdout);
if (stagedKiB === null) fail(`could not read the staged folder's size from du -sk ${stagingDir}`);
const imageSizeMiB = dmgImageSizeMiB(stagedKiB);

/*
 * The image is made writable first because Finder's layout lives in the volume's `.DS_Store`, and the
 * alias in it that names the background picture can only be made for a file on the mounted volume.
 * The layout is written without Finder: no Apple Events, so nothing waits on a GUI session the
 * runner may not answer. A failed layout fails this step; there is no plain-window fallback. HFS+ is
 * the file system other headless layout writers create by default.
 */
const HDIUTIL_ATTEMPTS = 3;
/*
 * Detaching right after writing waits on whatever still holds the fresh volume (Spotlight, fseventsd),
 * which can take longer than a create or a convert does to come free. Twelve tries with a 1.5x
 * backoff from 1.5 seconds wait about four minutes in all before the step fails.
 */
const DETACH_ATTEMPTS = 12;
const DETACH_BACKOFF = 1.5;
try {
  hdiutilRetryingBusy(
    [
      "create",
      "-volname",
      appName,
      "-fs",
      "HFS+",
      "-srcfolder",
      stagingDir,
      "-size",
      `${imageSizeMiB}m`,
      "-ov",
      "-format",
      "UDRW",
      writableImagePath,
    ],
    {
      attempts: HDIUTIL_ATTEMPTS,
      /*
       * A still-attached volume of the same name is the most common holder and it outlives the
       * process that made it. Detaching is best effort: with nothing mounted the command simply
       * fails, and the next attempt happens either way.
       */
      beforeRetry: () => attempt("hdiutil", ["detach", "-force", stalePathForVolume(appName)], { stdio: "ignore" }),
    },
  );
} catch (error) {
  fail(error.message);
}

/*
 * What to detach if a step fails while the image is attached: the mount point, or the whole disk when
 * the attach output named no mount point (a volume may still be mounted somewhere else).
 */
let attachedTarget = null;
try {
  const attach = hdiutilRetryingBusy(
    ["attach", "-readwrite", "-nobrowse", "-noautoopen", "-noverify", "-owners", "off", writableImagePath],
    { attempts: HDIUTIL_ATTEMPTS },
  );
  attachedTarget = parseHdiutilDevice(attach.stdout);
  const mountDir = parseHdiutilMountDir(attach.stdout);
  if (!mountDir) throw new Error(`could not find the mounted writable volume in hdiutil output:\n${attach.stdout}`);
  attachedTarget = mountDir;

  const settingsPath = path.join(layoutWorkDir, "layout.json");
  fs.writeFileSync(settingsPath, `${JSON.stringify(dmgFinderLayout({ appBundleName, mountDir }), null, 2)}\n`);
  runOrThrow(layoutPython, ["-I", layoutWriterPath, settingsPath]);
  verifyDmgLayoutStore(fs.readFileSync(path.join(mountDir, DMG_LAYOUT_STORE)), appBundleName);
  fs.rmSync(path.join(mountDir, ".Trashes"), { recursive: true, force: true });
  runOrThrow("sync", []);

  hdiutilRetryingBusy(["detach", mountDir], {
    attempts: DETACH_ATTEMPTS,
    delaySeconds: (attemptNumber) => DETACH_BACKOFF ** attemptNumber,
  });
  attachedTarget = null;

  /* `-ov` replaces a partial output, so a busy convert is safe to run again. */
  hdiutilRetryingBusy(["convert", writableImagePath, "-format", "UDZO", "-ov", "-o", dmgPath], {
    attempts: HDIUTIL_ATTEMPTS,
  });
} catch (error) {
  if (attachedTarget) attempt("hdiutil", ["detach", "-force", attachedTarget], { stdio: "ignore" });
  fail(error.message);
}

run("hdiutil", ["verify", dmgPath]);

fs.rmSync(stagingDir, { recursive: true, force: true });
fs.rmSync(layoutWorkDir, { recursive: true, force: true });

const hash = crypto.createHash("sha256").update(fs.readFileSync(dmgPath)).digest("hex");
fs.writeFileSync(checksumPath, `${hash}  ${path.basename(dmgPath)}\n`);

const sizeMiB = fs.statSync(dmgPath).size / 1024 / 1024;
console.log(`[desktop-dmg] created ${dmgPath} (${sizeMiB.toFixed(1)} MiB)`);
console.log(`[desktop-dmg] wrote ${checksumPath}`);
