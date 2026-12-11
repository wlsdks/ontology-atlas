import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { stageLinuxReleaseAssets } from "./stage-linux-release-assets.mjs";

function bundleWith(files) {
  const bundleDir = mkdtempSync(join(tmpdir(), "stage-linux-"));
  for (const [folder, name] of files) {
    mkdirSync(join(bundleDir, folder), { recursive: true });
    writeFileSync(join(bundleDir, folder, name), "package");
  }
  return bundleDir;
}

const ONE_OF_EACH = [
  ["deb", "Ontology Atlas_2.10.14_amd64.deb"],
  ["rpm", "Ontology Atlas-2.10.14-1.x86_64.rpm"],
  ["appimage", "Ontology Atlas_2.10.14_amd64.AppImage"],
];

test("two packages of one format are refused rather than one picked", () => {
  const bundleDir = bundleWith([...ONE_OF_EACH, ["deb", "Ontology Atlas_2.10.13_amd64.deb"]]);
  assert.throws(() => stageLinuxReleaseAssets({ bundleDir, outDir: join(bundleDir, "out"), version: "2.10.14" }), /exactly one deb.*found 2/);
});

test("a package built for another version than the release is refused", () => {
  const bundleDir = bundleWith(ONE_OF_EACH);
  assert.throws(() => stageLinuxReleaseAssets({ bundleDir, outDir: join(bundleDir, "out"), version: "2.10.15" }), /carries version 2\.10\.14, not the release's 2\.10\.15/);
});
