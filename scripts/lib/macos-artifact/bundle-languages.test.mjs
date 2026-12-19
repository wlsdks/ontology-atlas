import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { APP_LANGUAGES, bundleLanguageFailure } from "./bundle-languages.mjs";

/** An app folder holding only the `Info.plist` given. */
function withBundle(plist, check) {
  const folder = mkdtempSync(join(tmpdir(), "atlas-bundle-languages-"));
  try {
    const app = join(folder, "Probe.app");
    mkdirSync(join(app, "Contents"), { recursive: true });
    writeFileSync(join(app, "Contents", "Info.plist"), plist);
    check(app);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

const plistOf = (entries) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>${entries}</dict></plist>
`;

test("accepts a bundle that declares every language of the app", () => {
  withBundle(readFileSync("src-tauri/Info.plist", "utf8"), (app) => {
    assert.equal(bundleLanguageFailure(app), null);
  });
});

test("refuses a bundle that declares no language, the state macOS reads as English only", () => {
  withBundle(plistOf("<key>CFBundleIdentifier</key><string>dev.jinan.probe</string>"), (app) => {
    assert.match(bundleLanguageFailure(app), /declares the languages \[\]/);
  });
});

test("refuses a bundle that misses one language or declares one the app does not have", () => {
  const declaring = (languages) =>
    plistOf(`<key>CFBundleLocalizations</key><array>${languages.map((language) => `<string>${language}</string>`).join("")}</array>`);
  withBundle(declaring(APP_LANGUAGES.slice(1)), (app) => assert.notEqual(bundleLanguageFailure(app), null));
  withBundle(declaring([...APP_LANGUAGES, "fr"]), (app) => assert.notEqual(bundleLanguageFailure(app), null));
});
