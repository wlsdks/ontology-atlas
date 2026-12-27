import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { appSigningCommands } from "./app-signing.mjs";
import {
  HAND_MARK,
  embeddedProfile,
  entitlementsFor,
  handSigning,
  hasHand,
  profileProblems,
  readPlist,
  readProfile,
  signedAppProblems,
  signedProblems,
} from "./hand-signing.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const read = (file) => readFileSync(path.join(ROOT, file), "utf8");
const TEMPLATE = read("src-tauri/atlas-with-hand.entitlements");
const ATLAS = "dev.jinan.ontology-atlas";
const TEAM = "TEAM123456";
const NOW = new Date("2026-12-27T00:00:00Z");
const SIGNER = Buffer.from("a certificate").toString("base64");

/** The text of a profile between bytes that are none, as its signature leaves it. No real profile is read. */
function profileBytes({ team = TEAM, appId = `${team}.${ATLAS}`, groups = `${team}.*`, expires = "2044-12-27T00:00:00Z", everyMac = true, platform = "OSX" } = {}) {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>AppIDName</key><string>Atlas &amp; hand</string>
  <key>DeveloperCertificates</key><array><data>
    ${SIGNER.slice(0, 6)}
    ${SIGNER.slice(6)}
  </data></array>
  <key>Entitlements</key><dict>
    <key>com.apple.application-identifier</key><string>${appId}</string>
    <key>com.apple.developer.team-identifier</key><string>${team}</string>
    <key>keychain-access-groups</key><array><string>${groups}</string></array>
  </dict>
  <key>ExpirationDate</key><date>${expires}</date>
  <key>Platform</key><array><string>${platform}</string></array>
  <key>ProvisionsAllDevices</key><${everyMac}/>
  <key>TeamIdentifier</key><array><string>${team}</string></array>
  <key>Version</key><integer>1</integer>
</dict></plist>`;
  return Buffer.concat([Buffer.from([0x30, 0x82, 0xff, 0x00]), Buffer.from(xml), Buffer.from([0xa0, 0x82, 0xfe])]);
}
const profile = (changes) => readProfile(profileBytes(changes));
const entitlements = () => readPlist(entitlementsFor(TEMPLATE, profile(), ATLAS));
const signed = (changes = {}) => ({
  isInApp: true,
  identifier: ATLAS,
  app: { identifier: ATLAS, team: TEAM, entitlements: entitlements(), certificate: SIGNER },
  inner: [{ name: "Atlas Hand.app", entitlements: {} }, { name: "ontology-atlas-mcp", entitlements: {} }],
  profile: profile(),
  now: NOW,
  ...changes,
});

test("a release built with the hand is not signed without the profile", () => {
  const release = { isInApp: true, isAdhoc: false, isTrial: false };
  assert.match(handSigning({ ...release, env: {} }).problem, /ATLAS_HAND_PROFILE/);
  assert.match(handSigning({ ...release, env: { ATLAS_MAC_HAND: "1" } }).problem, /out of reach/);
  assert.deepEqual(handSigning({ ...release, env: { ATLAS_HAND_PROFILE: "/p" } }), { profilePath: "/p" });
  // A workflow makes no trial, whatever it calls its signature.
  assert.match(handSigning({ ...release, isAdhoc: true, isTrial: true, env: { GITHUB_ACTIONS: "true" } }).problem, /out of reach/);
});

test("a trial on this Mac keeps its plain signature, and an ad hoc one takes no profile", () => {
  const trial = { isInApp: true, isTrial: true };
  assert.deepEqual(handSigning({ ...trial, isAdhoc: false, env: {} }), {});
  assert.deepEqual(handSigning({ ...trial, isAdhoc: true, env: {} }), {});
  assert.deepEqual(handSigning({ ...trial, isAdhoc: false, env: { ATLAS_HAND_PROFILE: "/p" } }), { profilePath: "/p" });
  assert.match(handSigning({ ...trial, isAdhoc: true, env: { ATLAS_HAND_PROFILE: "/p" } }).problem, /does not start/);
});

test("an app without the hand is signed as before, a profile at hand or not", () => {
  for (const env of [{}, { ATLAS_HAND_PROFILE: "/p" }, { GITHUB_ACTIONS: "true", ATLAS_HAND_PROFILE: "/p" }]) {
    assert.deepEqual(handSigning({ isInApp: false, isAdhoc: false, isTrial: false, env }), {});
  }
  assert.match(handSigning({ isInApp: false, isAdhoc: false, isTrial: false, env: { ATLAS_MAC_HAND: "1" } }).problem, /without the hand/);
  assert.deepEqual(appSigningCommands("/A.app", "Developer ID", { timestamp: true, entitlements: null }), [
    ["--force", "--options", "runtime", "--timestamp", "--sign", "Developer ID", "/A.app/Contents/Helpers/Atlas Hand.app"],
    ["--force", "--options", "runtime", "--timestamp", "--sign", "Developer ID", "/A.app/Contents/MacOS/ontology-atlas-mcp"],
    ["--force", "--options", "runtime", "--timestamp", "--sign", "Developer ID", "/A.app"],
  ]);
});

test("the entitlements go to the app alone", () => {
  const commands = appSigningCommands("/A.app", "Developer ID", { timestamp: true, entitlements: "/e" });
  assert.deepEqual(commands.map((command) => command.includes("--entitlements")), [false, false, true]);
  assert.deepEqual(commands.at(-1).slice(-3), ["--entitlements", "/e", "/A.app"]);
  assert.deepEqual(entitlements(), {
    "com.apple.application-identifier": `${TEAM}.${ATLAS}`,
    "com.apple.developer.team-identifier": TEAM,
    "keychain-access-groups": [`${TEAM}.${ATLAS}.hand-choices`],
  });
});

test("the signing, the app and the program in Rust name the same mark, group and variable", () => {
  assert.ok(read("src-tauri/crates/mac-hand/src/desk.rs").includes(`"${HAND_MARK}"`));
  assert.ok(read("src-tauri/crates/machine-calls/src/signed_by.rs").includes('OF_THE_CHOICES: &str = ".hand-choices"'));
  assert.ok(read("scripts/desktop/sign-macos-app.mjs").includes("ATLAS_HAND_PROFILE"));
  assert.ok(read(".github/workflows/release-macos.yml").includes("ATLAS_HAND_PROFILE=$RUNNER_TEMP/"));
});

test("a profile that fits has no problem, and each that does not is named", () => {
  assert.deepEqual(profileProblems(profile(), ATLAS, NOW), []);
  assert.deepEqual(profileProblems(profile({ groups: `${TEAM}.${ATLAS}.hand-choices` }), ATLAS, NOW), []);
  for (const [changes, says] of [
    [{ appId: `${TEAM}.dev.jinan.other` }, /is for TEAM123456\.dev\.jinan\.other/],
    [{ appId: `${TEAM}.*` }, /is for TEAM123456\.\*/],
    [{ groups: "ANOTHER123.*" }, /does not allow the keychain group/],
    [{ groups: `${TEAM}.${ATLAS}` }, /does not allow the keychain group/],
    [{ expires: "2026-12-26T23:59:59Z" }, /expired on 2026-12-26/],
    [{ expires: "someday" }, /does not say when it expires/],
    [{ everyMac: false }, /not of the type Developer ID/],
    [{ platform: "iOS" }, /not for macOS/],
    [{ team: "short" }, /names no team/],
  ]) {
    assert.match(profileProblems(profile(changes), ATLAS, NOW).join("\n"), says, JSON.stringify(changes));
  }
  for (const bytes of ["", "no list", "<?xml version='1.0'?><plist><dict><key>A</key></dict></plist>"]) assert.throws(() => readProfile(Buffer.from(bytes)));
});

test("the entitlement, the profile, the team and the name of a signed app have to fit each other", () => {
  assert.deepEqual(signedProblems(signed()), []);
  const app = signed().app;
  const inner = signed().inner;
  for (const [changes, says] of [
    [{ profile: null }, /holds no provisioning profile/],
    [{ app: { ...app, entitlements: {} } }, /keychain-access-groups is undefined/],
    [{ app: { ...app, entitlements: { ...app.entitlements, "keychain-access-groups": [`${TEAM}.other`] } } }, /keychain-access-groups/],
    [{ app: { ...app, team: "ANOTHER123" } }, /signed by the team ANOTHER123/],
    [{ app: { ...app, identifier: "dev.jinan.other" } }, /signed as dev\.jinan\.other/],
    [{ app: { ...app, certificate: "b3RoZXI=" } }, /certificate that signed/],
    [{ app: { ...app, certificate: null } }, /certificate that signed/],
    [{ profile: profile({ expires: "2020-01-01T00:00:00Z" }) }, /expired/],
    [{ inner: [{ ...inner[0], entitlements: app.entitlements }, inner[1]] }, /Atlas Hand\.app has the entitlement/],
    [{ isInApp: false }, /built without/],
  ]) {
    assert.match(signedProblems(signed(changes)).join("\n"), says);
  }
  assert.deepEqual(signedProblems(signed({ isInApp: false, app: { ...app, entitlements: {} }, profile: null })), []);
});

test("a garbled profile in the secret stops no release by itself", (t) => {
  const step = read(".github/workflows/release-macos.yml").split("- name: Place the provisioning profile of the hand\n")[1].split("\n\n")[0];
  const script = step.split("run: |\n")[1].replace(/^ {10}/gm, "");
  const folder = mkdtempSync(path.join(os.tmpdir(), "atlas-hand-secret-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const env = { ...process.env, RUNNER_TEMP: folder, GITHUB_ENV: path.join(folder, "env"), APPLE_HAND_PROFILE_BASE64: "%%% no base64 %%%" };
  const done = spawnSync("bash", ["-eo", "pipefail", "-c", script], { env, encoding: "utf8" });
  assert.equal(done.status, 0, done.stderr);
  const named = /^ATLAS_HAND_PROFILE=(.+)$/m.exec(readFileSync(env.GITHUB_ENV, "utf8"))[1];
  assert.deepEqual(handSigning({ isInApp: false, isAdhoc: false, isTrial: false, env: { ATLAS_HAND_PROFILE: named } }), {});
  assert.throws(() => readProfile(readFileSync(named)), /holds no property list/);
});

test("an app is read as codesign tells it, with nothing signed", (t) => {
  const appPath = path.join(mkdtempSync(path.join(os.tmpdir(), "atlas-hand-signing-")), "A.app");
  t.after(() => rmSync(path.dirname(appPath), { recursive: true, force: true }));
  mkdirSync(path.join(appPath, "Contents/MacOS"), { recursive: true });
  const program = path.join(appPath, "Contents/MacOS/ontology-atlas");
  writeFileSync(program, `\0${HAND_MARK}\0`);
  writeFileSync(path.join(appPath, "Contents/MacOS/ontology-atlas-mcp"), "");
  writeFileSync(embeddedProfile(appPath), profileBytes());
  assert.ok(hasHand(program));
  const asked = [];
  const run = (command, args) => {
    asked.push([command, ...args]);
    const at = args.at(-1);
    const prefix = args.find((one) => one.startsWith("--extract-certificates="))?.split("=")[1];
    if (prefix) writeFileSync(`${prefix}0`, "a certificate");
    const isApp = at === appPath;
    const xml = isApp ? entitlementsFor(TEMPLATE, profile(), ATLAS) : "";
    return { status: 0, stdout: args.includes("--xml") ? xml : "", stderr: `Executable=${at}\nIdentifier=${isApp ? ATLAS : "x"}\nTeamIdentifier=${TEAM}\n` };
  };
  const facts = { appPath, program, identifier: ATLAS, now: NOW, run };
  assert.deepEqual(signedAppProblems(facts), []);
  assert.ok(asked.length > 0 && asked.every(([command, first, ...rest]) => command === "codesign" && first === "-d" && !rest.includes("--sign")));
  rmSync(embeddedProfile(appPath));
  assert.match(signedAppProblems(facts).join("\n"), /holds no provisioning profile/);
  writeFileSync(program, "an app without it");
  assert.match(signedAppProblems(facts).join("\n"), /built without it/);
  assert.ok(!existsSync(embeddedProfile(appPath)));
});
