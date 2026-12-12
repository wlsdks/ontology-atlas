import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  DMG_APP_ICON_CENTER,
  DMG_APPLICATIONS_ICON_CENTER,
  DMG_WINDOW,
  dmgFinderLayout,
  dmgImageSizeMiB,
  parseDuKiB,
  parseHdiutilDevice,
  parseHdiutilMountDir,
  chooseLayoutPython,
  parsePythonVersion,
  pythonCanWriteLayout,
  verifyApplicationsSymlink,
  verifyDmgLayoutStore,
  verifyDmgVolumeEntries,
} from "./macos-dmg-layout.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(here, "..", "..", "..");
const APP = "Ontology Atlas.app";

const tempDirs = [];

function makeTempDir() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "ontology-atlas-dmg-layout-"));
  tempDirs.push(tempDir);
  return tempDir;
}

afterEach(() => {
  for (const tempDir of tempDirs.splice(0)) {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

describe("parseHdiutilMountDir", () => {
  it("extracts the mounted volume path from hdiutil attach output", () => {
    const output = [
      "/dev/disk4           Apple_partition_scheme",
      "/dev/disk4s1         Apple_partition_map",
      "/dev/disk4s2         Apple_HFS                       /Volumes/Ontology Atlas",
      "",
    ].join("\n");

    assert.equal(parseHdiutilMountDir(output), "/Volumes/Ontology Atlas");
  });

  it("preserves spaces inside the volume name and trims trailing whitespace", () => {
    const output = "/dev/disk5s1\tApple_HFS\t/Volumes/Ontology Atlas 0.1.0   \n";

    assert.equal(parseHdiutilMountDir(output), "/Volumes/Ontology Atlas 0.1.0");
  });

  it("returns null when hdiutil does not report a mounted volume", () => {
    assert.equal(parseHdiutilMountDir("/dev/disk4 Apple_partition_scheme\n"), null);
  });
});

describe("parseHdiutilDevice", () => {
  it("names the whole disk, not a partition, so a detach takes every volume on it", () => {
    const output = [
      "/dev/disk4          \tGUID_partition_scheme          \t",
      "/dev/disk4s1        \tApple_HFS                      \t/Volumes/Ontology Atlas",
      "",
    ].join("\n");
    assert.equal(parseHdiutilDevice(output), "/dev/disk4");
  });

  it("still names the disk when no line carries a mount point", () => {
    assert.equal(parseHdiutilDevice("/dev/disk7\tGUID_partition_scheme\n/dev/disk7s1\tApple_HFS\n"), "/dev/disk7");
    assert.equal(parseHdiutilDevice("hdiutil: attach failed\n"), null);
  });
});

describe("verifyApplicationsSymlink", () => {
  it("accepts an Applications symlink that points to /Applications", () => {
    const tempDir = makeTempDir();
    const linkPath = path.join(tempDir, "Applications");
    fs.symlinkSync("/Applications", linkPath);

    assert.doesNotThrow(() => verifyApplicationsSymlink(linkPath));
  });

  it("rejects an Applications directory", () => {
    const tempDir = makeTempDir();
    const linkPath = path.join(tempDir, "Applications");
    fs.mkdirSync(linkPath);

    assert.throws(
      () => verifyApplicationsSymlink(linkPath),
      /mounted DMG is missing Applications symlink/,
    );
  });

  it("rejects a symlink to the wrong target", () => {
    const tempDir = makeTempDir();
    const linkPath = path.join(tempDir, "Applications");
    fs.symlinkSync("/tmp", linkPath);

    assert.throws(
      () => verifyApplicationsSymlink(linkPath),
      /points to \/tmp, expected \/Applications/,
    );
  });
});

describe("dmgImageSizeMiB", () => {
  it("is always larger than the staged folder, small or large", () => {
    for (const stagedMiB of [1, 64, 300, 2048]) {
      assert.ok(dmgImageSizeMiB(stagedMiB * 1024) >= stagedMiB + 64, `${stagedMiB} MiB staged`);
    }
  });

  it("grows with the staged folder so a larger bundle keeps proportional room", () => {
    assert.ok(dmgImageSizeMiB(2048 * 1024) - 2048 > dmgImageSizeMiB(300 * 1024) - 300);
  });

  it("refuses a size that is not a positive number", () => {
    for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      assert.throws(() => dmgImageSizeMiB(bad));
    }
  });
});

describe("parseDuKiB", () => {
  it("reads the total from du -sk output with a path that contains spaces", () => {
    assert.equal(parseDuKiB("307712\t/tmp/bundle/dmg/.staging dir\n"), 307712);
  });

  it("returns null when du printed no number", () => {
    assert.equal(parseDuKiB("du: /missing: No such file or directory\n"), null);
  });
});

describe("dmgFinderLayout", () => {
  const layout = dmgFinderLayout({ appBundleName: APP, mountDir: "/Volumes/Ontology Atlas" });
  const record = (name, code) => layout.records.find((entry) => entry.name === name && entry.code === code);

  it("asks for a fixed window with no toolbar, path bar, status bar or sidebar", () => {
    const { value } = record(".", "bwsp");
    assert.equal(value.WindowBounds, "{{200, 120}, {660, 420}}");
    for (const key of ["ShowToolbar", "ShowPathbar", "ShowStatusBar", "ShowSidebar", "ShowTabView", "ContainerShowSidebar"]) {
      assert.equal(value[key], false, key);
    }
  });

  it("opens in icon view with large icons over a picture background", () => {
    const icvp = record(".", "icvp");
    assert.equal(icvp.value.iconSize, 128);
    assert.equal(icvp.value.backgroundType, 2, "2 is a picture; the writer adds its alias");
    assert.equal(icvp.value.arrangeBy, "none", "any arrangement would move the icons off the picture");
    for (const key of icvp.reals) assert.equal(typeof icvp.value[key], "number", key);
    assert.deepEqual(record(".", "icvl"), { name: ".", code: "icvl", type: "type", value: "icnv" });
  });

  it("puts the app on the left and the Applications link on the right, level", () => {
    const app = record(APP, "Iloc").value;
    const applications = record("Applications", "Iloc").value;
    assert.deepEqual(app, [DMG_APP_ICON_CENTER.x, DMG_APP_ICON_CENTER.y]);
    assert.ok(app[0] < applications[0]);
    assert.equal(app[1], applications[1]);
  });

  it("keeps both icons and their labels clear of the edges and of a title bar Finder may count inside", () => {
    const half = DMG_WINDOW.iconSize / 2;
    const labelRoom = 40;
    const titleBar = 28;
    for (const { x, y } of [DMG_APP_ICON_CENTER, DMG_APPLICATIONS_ICON_CENTER]) {
      assert.ok(x - half > 0 && x + half < DMG_WINDOW.width, `x ${x}`);
      assert.ok(y - half > 0 && y + half + labelRoom < DMG_WINDOW.height - titleBar, `y ${y}`);
    }
  });

  it("places the store and the background inside the mounted volume, hidden", () => {
    assert.equal(layout.storePath, "/Volumes/Ontology Atlas/.DS_Store");
    assert.equal(layout.backgroundPath, "/Volumes/Ontology Atlas/.background/background.tiff");
  });

  it("refuses a name that is not an app bundle and a missing mount", () => {
    assert.throws(() => dmgFinderLayout({ appBundleName: "Ontology Atlas", mountDir: "/Volumes/x" }), /\.app/);
    assert.throws(() => dmgFinderLayout({ appBundleName: APP, mountDir: "" }), /mounted volume/);
  });
});

describe("the background picture's source", () => {
  const svgPath = path.join(repoRoot, "src-tauri", "dmg", "background.svg");
  const svg = fs.readFileSync(svgPath, "utf8");

  it("is drawn on the window's grid, with a plate centred under each icon", () => {
    assert.match(svg, new RegExp(`<svg[^>]* width="${DMG_WINDOW.width}" height="${DMG_WINDOW.height}"`));
    const plateCentres = [...svg.matchAll(/<rect x="([\d.]+)" y="[\d.]+" width="([\d.]+)"/g)].map(
      (match) => Number(match[1]) + Number(match[2]) / 2,
    );
    assert.deepEqual(plateCentres, [DMG_APP_ICON_CENTER.x, DMG_APPLICATIONS_ICON_CENTER.x]);
  });

  it("needs no font and no other file to render, and stays small", () => {
    assert.doesNotMatch(svg, /<text\b|<image\b|href=/);
    assert.ok(fs.statSync(svgPath).size < 50 * 1024);
  });
});

describe("the layout writer's packages", () => {
  it("pins every package by exact version and wheel hash", () => {
    const requirements = fs
      .readFileSync(path.join(here, "dmg-ds-store-requirements.txt"), "utf8")
      .split("\n")
      .filter((line) => line.trim() && !line.startsWith("#"));
    assert.deepEqual(
      requirements.map((line) => line.split("==")[0]),
      ["ds-store", "mac-alias"],
    );
    for (const line of requirements) {
      assert.match(line, /^[a-z-]+==\d+\.\d+\.\d+ --hash=sha256:[a-f0-9]{64}$/);
    }
  });
});

describe("parsePythonVersion", () => {
  it("reads the version python3 --version prints and accepts 3.11 or later", () => {
    assert.deepEqual(parsePythonVersion("Python 3.13.1\n"), { major: 3, minor: 13 });
    assert.equal(pythonCanWriteLayout(parsePythonVersion("Python 3.11.0")), true);
    assert.equal(pythonCanWriteLayout(parsePythonVersion("Python 3.9.6")), false);
    assert.equal(pythonCanWriteLayout(parsePythonVersion("zsh: command not found: python3")), false);
  });
});

describe("chooseLayoutPython", () => {
  const outputs = { python3: "Python 3.9.6", "python3.15": "Python 3.15.3\n/opt/mise/python3.15" };
  const probe = (candidate) => outputs[candidate] ?? null;

  it("passes over an old python3 to a versioned name that is 3.11 or later", () => {
    const chosen = chooseLayoutPython(["python3", "python3.14", "python3.15"], probe);
    assert.equal(chosen.python, "python3.15");
    assert.deepEqual(chosen.version, { major: 3, minor: 15 });
    assert.deepEqual(chosen.tried, ["python3 (3.9)", "python3.14 (not found)"]);
  });

  it("keeps python3 when it is already fit", () => {
    assert.equal(chooseLayoutPython(["python3"], () => "Python 3.12.1").python, "python3");
  });

  it("names every candidate it tried when none is fit", () => {
    const chosen = chooseLayoutPython(["python3", "python3.14"], probe);
    assert.equal(chosen.python, null);
    assert.deepEqual(chosen.tried, ["python3 (3.9)", "python3.14 (not found)"]);
  });
});

describe("verifyDmgVolumeEntries", () => {
  const hidden = [".DS_Store", ".background", ".fseventsd"];

  it("accepts the app, the link and hidden layout files", () => {
    assert.doesNotThrow(() => verifyDmgVolumeEntries([APP, "Applications", ...hidden], APP));
  });

  it("refuses anything else Finder would show in the window", () => {
    assert.throws(() => verifyDmgVolumeEntries([APP, "Applications", "README.txt", ...hidden], APP), /README\.txt/);
  });

  it("refuses an image without its store or background, which opens as a plain window", () => {
    assert.throws(() => verifyDmgVolumeEntries([APP, "Applications", ".background"], APP), /\.DS_Store/);
    assert.throws(() => verifyDmgVolumeEntries([APP, "Applications", ".DS_Store"], APP), /\.background/);
  });
});

/** The parts of a Finder store this verifier reads: the header magic and each record's key. */
function storeBytes(keys, { magic = [0, 0, 0, 1, 0x42, 0x75, 0x64, 0x31], alias = true } = {}) {
  const parts = [Buffer.from(magic), Buffer.alloc(24)];
  for (const [name, code] of keys) {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(name.length);
    parts.push(length, Buffer.from(name, "utf16le").swap16(), Buffer.from(`${code}blob`, "latin1"));
  }
  if (alias) parts.push(Buffer.from("backgroundImageAlias", "latin1"));
  return Buffer.concat(parts);
}

describe("verifyDmgLayoutStore", () => {
  const complete = [
    [".", "bwsp"],
    [".", "icvp"],
    [APP, "Iloc"],
    ["Applications", "Iloc"],
  ];

  it("accepts a store with the window, view and both icon positions", () => {
    assert.doesNotThrow(() => verifyDmgLayoutStore(storeBytes(complete), APP));
  });

  it("names each record the store lacks", () => {
    assert.throws(
      () => verifyDmgLayoutStore(storeBytes(complete.slice(0, 3)), APP),
      /Iloc for Applications/,
    );
  });

  it("refuses a file that is not a Finder store, or one with no background", () => {
    assert.throws(() => verifyDmgLayoutStore(storeBytes(complete, { magic: [0, 0, 0, 0] }), APP), /not a Finder store/);
    assert.throws(() => verifyDmgLayoutStore(storeBytes(complete, { alias: false }), APP), /no background/);
  });
});
