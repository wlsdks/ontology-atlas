#!/usr/bin/env node
/**
 * Copies the three Linux packages Tauri wrote into one upload folder under their public names.
 * Tauri names each file after the product name, which carries a space GitHub turns into a dot;
 * the public names keep each format's own convention with the `ontology-atlas` slug, as the DMG
 * and the Windows installer do. A release carries all three formats or none, so a missing or
 * doubled package fails here, before any job tests or signs it.
 *
 *   node scripts/release/stage-linux-release-assets.mjs --bundle-dir=src-tauri/target/release/bundle --out=linux-upload --version=1.2.3
 */
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const PRODUCT_NAME = "Ontology Atlas";
const SLUG = "ontology-atlas";

/** Each format: Tauri's folder, the name Tauri writes, and the public name for the same version and architecture. */
const LINUX_FORMATS = [
  {
    format: "deb",
    folder: "deb",
    tauriName: /^Ontology Atlas_(?<version>[^_]+)_(?<arch>[^_.]+)\.deb$/,
    publicName: ({ version, arch }) => `${SLUG}_${version}_${arch}.deb`,
  },
  {
    format: "rpm",
    folder: "rpm",
    tauriName: /^Ontology Atlas-(?<version>[^-]+)-(?<release>\d+)\.(?<arch>[^.]+)\.rpm$/,
    publicName: ({ version, release, arch }) => `${SLUG}-${version}-${release}.${arch}.rpm`,
  },
  {
    format: "AppImage",
    folder: "appimage",
    tauriName: /^Ontology Atlas_(?<version>[^_]+)_(?<arch>[^_.]+)\.AppImage$/,
    publicName: ({ version, arch }) => `${SLUG}_${version}_${arch}.AppImage`,
  },
];

export function stageLinuxReleaseAssets({ bundleDir, outDir, version }) {
  if (!version) throw new Error("--version is required");
  fs.mkdirSync(outDir, { recursive: true });
  const files = [];
  for (const { format, folder, tauriName, publicName } of LINUX_FORMATS) {
    const dir = path.join(bundleDir, folder);
    const found = fs.existsSync(dir)
      ? fs.readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isFile() && tauriName.test(entry.name))
      : [];
    if (found.length !== 1) {
      throw new Error(`expected exactly one ${format} named like "${PRODUCT_NAME}…" in ${dir}, found ${found.length}`);
    }
    const parts = tauriName.exec(found[0].name).groups;
    if (parts.version !== version) {
      throw new Error(`${found[0].name} carries version ${parts.version}, not the release's ${version}`);
    }
    const name = publicName(parts);
    fs.copyFileSync(path.join(dir, found[0].name), path.join(outDir, name));
    fs.chmodSync(path.join(outDir, name), format === "AppImage" ? 0o755 : 0o644);
    files.push(name);
  }
  return { files };
}

function flagValue(argv, name) {
  return argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(`--${name}=`.length).trim();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const argv = process.argv.slice(2);
  try {
    const { files } = stageLinuxReleaseAssets({
      bundleDir: flagValue(argv, "bundle-dir") ?? "src-tauri/target/release/bundle",
      outDir: flagValue(argv, "out") ?? "linux-upload",
      version: flagValue(argv, "version"),
    });
    for (const file of files) console.log(`[stage-linux] ${file}`);
  } catch (error) {
    console.error(`[stage-linux] ${error.message}`);
    process.exitCode = 1;
  }
}
