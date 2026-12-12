import fs from "node:fs";

const KIB_PER_MIB = 1024;
const IMAGE_HEADROOM_RATIO = 1.25;
const IMAGE_HEADROOM_FLOOR_MIB = 64;

/**
 * The size handed to `hdiutil create -size` for a staged folder of `stagedKiB` kibibytes.
 * hdiutil's own estimate for `-srcfolder` can come out smaller than the bundle and fail the copy
 * with "No space left on device"; the compressed image stores the spare room as almost nothing.
 */
export function dmgImageSizeMiB(stagedKiB) {
  if (!Number.isFinite(stagedKiB) || stagedKiB <= 0) {
    throw new Error(`staged folder size must be a positive number of KiB, got ${stagedKiB}`);
  }
  return Math.ceil((stagedKiB / KIB_PER_MIB) * IMAGE_HEADROOM_RATIO) + IMAGE_HEADROOM_FLOOR_MIB;
}

/** Reads the kibibyte total from `du -sk <path>` output. */
export function parseDuKiB(output) {
  const total = Number.parseInt(output.trim().split(/\s+/)[0] ?? "", 10);
  return Number.isInteger(total) ? total : null;
}

export function parseHdiutilMountDir(output) {
  const mountLine = output.split("\n").find((line) => line.includes("/Volumes/"));
  if (!mountLine) return null;

  return mountLine.slice(mountLine.indexOf("/Volumes/")).trim() || null;
}

/** The whole disk (`/dev/diskN`) `hdiutil attach` reports first; detaching it detaches its volumes. */
export function parseHdiutilDevice(output) {
  for (const line of output.split("\n")) {
    const match = /^(\/dev\/disk\d+)\b/.exec(line.trim());
    if (match) return match[1];
  }
  return null;
}

export function verifyApplicationsSymlink(linkPath, fsLike = fs) {
  if (!fsLike.lstatSync(linkPath).isSymbolicLink()) {
    throw new Error("mounted DMG is missing Applications symlink");
  }

  const target = fsLike.readlinkSync(linkPath);
  if (target !== "/Applications") {
    throw new Error(
      `mounted DMG Applications symlink points to ${target}, expected /Applications`,
    );
  }
}

/*
 * The install window Finder shows when the DMG opens. Every number is in points with the origin at
 * the top-left of the window's content; `src-tauri/dmg/background.svg` is drawn on the same grid, so
 * a change here moves its plates and arrow too. Finder centres each icon on its `Iloc` point.
 */
export const DMG_WINDOW = Object.freeze({
  left: 200,
  top: 120,
  width: 660,
  height: 420,
  iconSize: 128,
  textSize: 13,
});
export const DMG_APP_ICON_CENTER = Object.freeze({ x: 180, y: 190 });
export const DMG_APPLICATIONS_ICON_CENTER = Object.freeze({ x: 480, y: 190 });

/** A leading dot keeps Finder from showing the folder and the store; the verifier requires both. */
export const DMG_BACKGROUND_FOLDER = ".background";
export const DMG_BACKGROUND_FILE = "background.tiff";
export const DMG_LAYOUT_STORE = ".DS_Store";
export const DMG_APPLICATIONS_LINK = "Applications";

/** The background renders, joined into one TIFF so Finder picks the 2x picture on a Retina screen. */
export const DMG_BACKGROUND_RENDERS = Object.freeze([
  Object.freeze({ scale: 1, fileName: "background.png" }),
  Object.freeze({ scale: 2, fileName: "background@2x.png" }),
]);

/** The keys Finder reads as reals; JSON cannot say `13.0`, so the writer converts them. */
const ICON_VIEW_REALS = Object.freeze([
  "gridOffsetX",
  "gridOffsetY",
  "gridSpacing",
  "textSize",
  "iconSize",
  "scrollPositionX",
  "scrollPositionY",
]);

/**
 * The settings `write-dmg-ds-store.py` receives: where the store and the background live on the
 * mounted volume, and each `.DS_Store` record as `{ name, code, type, value }`. `icvp` gets the
 * background's alias from the writer, because an alias names the file on the mounted volume.
 */
export function dmgFinderLayout({ appBundleName, mountDir }) {
  if (typeof appBundleName !== "string" || !appBundleName.endsWith(".app")) {
    throw new Error(`the app bundle name must end in .app, got ${appBundleName}`);
  }
  if (typeof mountDir !== "string" || mountDir.length === 0) {
    throw new Error("the mounted volume's path is required");
  }
  const { left, top, width, height, iconSize, textSize } = DMG_WINDOW;
  return {
    storePath: `${mountDir}/${DMG_LAYOUT_STORE}`,
    backgroundPath: `${mountDir}/${DMG_BACKGROUND_FOLDER}/${DMG_BACKGROUND_FILE}`,
    records: [
      {
        name: ".",
        code: "bwsp",
        type: "plist",
        value: {
          WindowBounds: `{{${left}, ${top}}, {${width}, ${height}}}`,
          ShowToolbar: false,
          ShowStatusBar: false,
          ShowPathbar: false,
          ShowSidebar: false,
          ShowTabView: false,
          ContainerShowSidebar: false,
          PreviewPaneVisibility: false,
          SidebarWidth: 180,
        },
        reals: [],
      },
      {
        name: ".",
        code: "icvp",
        type: "plist",
        value: {
          viewOptionsVersion: 1,
          backgroundType: 2,
          arrangeBy: "none",
          gridOffsetX: 0,
          gridOffsetY: 0,
          gridSpacing: 100,
          iconSize,
          textSize,
          labelOnBottom: true,
          showIconPreview: false,
          showItemInfo: false,
          scrollPositionX: 0,
          scrollPositionY: 0,
        },
        reals: [...ICON_VIEW_REALS],
      },
      { name: ".", code: "icvl", type: "type", value: "icnv" },
      { name: ".", code: "vSrn", type: "long", value: 1 },
      { name: appBundleName, code: "Iloc", type: "point", value: [DMG_APP_ICON_CENTER.x, DMG_APP_ICON_CENTER.y] },
      {
        name: DMG_APPLICATIONS_LINK,
        code: "Iloc",
        type: "point",
        value: [DMG_APPLICATIONS_ICON_CENTER.x, DMG_APPLICATIONS_ICON_CENTER.y],
      },
    ],
  };
}

/** The `X.Y` of `python3 --version` output, or null; the store writer needs 3.11 or later. */
export function parsePythonVersion(output) {
  const match = /Python (\d+)\.(\d+)/.exec(output ?? "");
  return match ? { major: Number(match[1]), minor: Number(match[2]) } : null;
}

export function pythonCanWriteLayout(version) {
  return version !== null && (version.major > 3 || (version.major === 3 && version.minor >= 11));
}

/**
 * Names to try for the layout writer's Python, in order. A Mac's own python3 is 3.9, and version
 * managers (mise, uv, Homebrew) put a newer one beside it under a versioned name, so the bare name
 * alone refuses a machine that already has a fit interpreter.
 */
export const LAYOUT_PYTHON_NAMES = ["python3", "python3.15", "python3.14", "python3.13", "python3.12", "python3.11"];

/**
 * The first candidate whose probe output reports Python 3.11 or later, with every candidate tried
 * before it. `probe(candidate)` returns the candidate's `--version`-style output, or null when it
 * does not run.
 */
export function chooseLayoutPython(candidates, probe) {
  const tried = [];
  for (const candidate of candidates) {
    const output = probe(candidate);
    const version = parsePythonVersion(output);
    if (pythonCanWriteLayout(version)) return { python: candidate, version, output, tried };
    tried.push(`${candidate} (${version ? `${version.major}.${version.minor}` : "not found"})`);
  }
  return { python: null, version: null, output: "", tried };
}

/**
 * The top level of the mounted image holds the app, the Applications link and hidden layout files
 * only: anything else visible would sit in the install window beside them.
 */
export function verifyDmgVolumeEntries(entries, appBundleName) {
  const visible = entries.filter((entry) => !entry.startsWith(".")).sort();
  const expected = [appBundleName, DMG_APPLICATIONS_LINK].sort();
  if (visible.length !== expected.length || visible.some((entry, index) => entry !== expected[index])) {
    throw new Error(`mounted DMG shows ${JSON.stringify(visible)}, expected ${JSON.stringify(expected)}`);
  }
  for (const hidden of [DMG_LAYOUT_STORE, DMG_BACKGROUND_FOLDER]) {
    if (!entries.includes(hidden)) {
      throw new Error(`mounted DMG is missing ${hidden}, so Finder opens it as a plain window`);
    }
  }
}

function recordKey(name, code) {
  const utf16 = Buffer.alloc(name.length * 2);
  for (let index = 0; index < name.length; index += 1) {
    utf16.writeUInt16BE(name.charCodeAt(index), index * 2);
  }
  const length = Buffer.alloc(4);
  length.writeUInt32BE(name.length);
  return Buffer.concat([length, utf16, Buffer.from(code, "latin1")]);
}

/**
 * Checks the bytes of the image's `.DS_Store` without a parser: the buddy-allocator magic, and a
 * record key (name length, UTF-16BE name, four-letter code) for each record the window needs. The
 * background's alias sits inside the `icvp` property list under `backgroundImageAlias`.
 */
export function verifyDmgLayoutStore(bytes, appBundleName) {
  const magic = Buffer.from([0, 0, 0, 1, 0x42, 0x75, 0x64, 0x31]);
  if (bytes.length < magic.length || !bytes.subarray(0, magic.length).equals(magic)) {
    throw new Error("mounted DMG .DS_Store is not a Finder store");
  }
  const required = [
    [".", "bwsp"],
    [".", "icvp"],
    [appBundleName, "Iloc"],
    [DMG_APPLICATIONS_LINK, "Iloc"],
  ];
  const missing = required.filter(([name, code]) => !bytes.includes(recordKey(name, code)));
  if (missing.length > 0) {
    throw new Error(
      `mounted DMG .DS_Store lacks ${missing.map(([name, code]) => `${code} for ${name}`).join(", ")}`,
    );
  }
  if (!bytes.includes(Buffer.from("backgroundImageAlias", "latin1"))) {
    throw new Error("mounted DMG .DS_Store names no background picture");
  }
}
