/**
 * What an app with the hand is signed with beyond the rest: the entitlement for the group of the data
 * protection keychain its choices are kept in, and the provisioning profile that allows it. An app without
 * the hand gets neither, since macOS starts no app that names such an entitlement without a profile for it.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { handInside } from "../../packaging/build-atlas-hand.mjs";
import { MCP_BINARY_NAME } from "../packaging/mcp-binary.mjs";

/** The words `src-tauri/crates/mac-hand/src/desk.rs` leaves in a program that was built with the hand. */
export const HAND_MARK = "atlas-mac-hand: the hand is in this build";
/** The path of the profile; the variable never says whether the hand is in the app. */
export const PROFILE_VARIABLE = "ATLAS_HAND_PROFILE";

const APP_ID = "com.apple.application-identifier";
const TEAM_ID = "com.apple.developer.team-identifier";
const GROUPS = "keychain-access-groups";
/** `machine_calls::signed_by` looks for the group under the same ending. */
const groupOf = (team, identifier) => `${team}.${identifier}.hand-choices`;

export const embeddedProfile = (appPath) => path.join(appPath, "Contents", "embedded.provisionprofile");

export const hasHand = (program) => readFileSync(program).includes(HAND_MARK);

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const plain = (text) => text.replace(/&(amp|lt|gt|quot|apos);/g, (_, name) => ENTITIES[name]);

/** The value of an XML property list, with `<data>` left as its base64 text. Throws on anything else. */
export function readPlist(xml) {
  const body = xml.replace(/<!--[\s\S]*?-->/g, "");
  const tokens = body.matchAll(/<(\/?)(plist|dict|array|key|string|data|date|integer|real|true|false)\b[^>]*?(\/?)>([^<]*)/g);
  const all = [...tokens].map(([, closes, tag, isEmpty, text]) => ({ closes: Boolean(closes), tag, isEmpty: Boolean(isEmpty), text }));
  let at = 0;
  const next = () => {
    const token = all[at++];
    if (!token) throw new Error("the property list ends too early");
    return token;
  };
  const ends = (tag) => {
    const token = next();
    if (!token.closes || token.tag !== tag) throw new Error(`the property list has <${token.tag}> where </${tag}> belongs`);
  };
  const isEnd = (tag) => all[at]?.closes && all[at].tag === tag;
  const value = () => {
    const { closes, tag, isEmpty, text } = next();
    if (closes) throw new Error(`the property list has </${tag}> where a value belongs`);
    if (tag === "true" || tag === "false") {
      if (!isEmpty) ends(tag);
      return tag === "true";
    }
    if (tag === "dict") {
      const entries = [];
      while (!isEmpty && !isEnd("dict")) {
        const key = next();
        if (key.closes || key.tag !== "key") throw new Error("the property list has a value without a name");
        ends("key");
        entries.push([plain(key.text), value()]);
      }
      if (!isEmpty) ends("dict");
      return Object.fromEntries(entries);
    }
    if (tag === "array") {
      const items = [];
      while (!isEmpty && !isEnd("array")) items.push(value());
      if (!isEmpty) ends("array");
      return items;
    }
    if (!isEmpty) ends(tag);
    if (tag === "integer" || tag === "real") return Number(text);
    if (tag === "date") return new Date(text);
    return tag === "data" ? text.replace(/\s+/g, "") : plain(text);
  };
  const { closes, tag } = next();
  if (closes || tag !== "plist") throw new Error("this is no property list");
  const read = value();
  ends("plist");
  return read;
}

/** The property list inside a profile. Whether Apple signed it is macOS's own check as the app starts. */
export function readProfile(bytes) {
  const text = Buffer.from(bytes).toString("utf8");
  const [from, to] = [text.indexOf("<?xml"), text.indexOf("</plist>")];
  if (from < 0 || to < from) throw new Error("the provisioning profile holds no property list");
  return readPlist(text.slice(from, to + "</plist>".length));
}

/** The team a profile is for; the app's name is behind it in the profile's own application identifier. */
const teamOf = (profile) => [profile.TeamIdentifier].flat()[0] ?? "";

const allows = (granted, group) =>
  [granted ?? []].flat().some((one) => one === group || (one.endsWith("*") && group.startsWith(one.slice(0, -1))));

/** Why `profile` does not let an app named `identifier` start on every Mac with the group, or none. */
export function profileProblems(profile, identifier, now = new Date()) {
  const team = teamOf(profile);
  const granted = profile.Entitlements ?? {};
  const problems = [];
  if (!/^[A-Z0-9]{10}$/.test(team)) problems.push("the profile names no team");
  if (granted[APP_ID] !== `${team}.${identifier}`) problems.push(`the profile is for ${granted[APP_ID]}, not for ${team}.${identifier}`);
  if (granted[TEAM_ID] !== team) problems.push(`the profile grants the team ${granted[TEAM_ID]}, not ${team}`);
  if (!allows(granted[GROUPS], groupOf(team, identifier))) problems.push(`the profile does not allow the keychain group ${groupOf(team, identifier)}`);
  if (![profile.Platform].flat().includes("OSX")) problems.push("the profile is not for macOS");
  if (profile.ProvisionsAllDevices !== true) problems.push("the profile is not of the type Developer ID, so the app starts on chosen Macs only");
  const expires = profile.ExpirationDate;
  if (!(expires instanceof Date) || Number.isNaN(expires.getTime())) problems.push("the profile does not say when it expires");
  else if (expires <= now) problems.push(`the profile expired on ${expires.toISOString()}`);
  return problems;
}

/**
 * How an app is signed: `{ profilePath }` with the entitlement, `{}` as before, or `{ problem }`.
 * `isTrial` is a signature for this Mac alone, which may have the hand without the entitlement and then
 * keeps the choices in the login keychain. What is released never may.
 */
export function handSigning({ isInApp, env, isAdhoc, isTrial }) {
  const profilePath = env[PROFILE_VARIABLE];
  if (!isInApp) {
    return env.ATLAS_MAC_HAND === "1"
      ? { problem: "ATLAS_MAC_HAND is set, but the app was built without the hand; build it again" }
      : {};
  }
  if (profilePath && isAdhoc) return { problem: `an app signed ad hoc does not start with the profile ${PROFILE_VARIABLE} names; sign with a certificate of its team` };
  if (profilePath) return { profilePath };
  if (isTrial && !env.GITHUB_ACTIONS) return {};
  return {
    problem:
      `the app was built with the hand, and what is released with it has to keep the person's choices out of reach of other programs; ` +
      `name the provisioning profile in ${PROFILE_VARIABLE}, or build without ATLAS_MAC_HAND`,
  };
}

/** The entitlements of the app, from `src-tauri/atlas-with-hand.entitlements`. */
export const entitlementsFor = (template, profile, identifier) =>
  template.replaceAll("$(TEAM)", teamOf(profile)).replaceAll("$(IDENTIFIER)", identifier);

/**
 * Why a signed app is not what may be released, or none. `app` and each of `inner` are what `codesign` says
 * of the app and of the programs in it; `profile` is what lies in the app, or null.
 */
export function signedProblems({ isInApp, identifier, app, inner, profile, now }) {
  const problems = [];
  for (const { name, entitlements } of inner) {
    if (GROUPS in entitlements || APP_ID in entitlements) problems.push(`${name} has the entitlement that is the app's alone`);
  }
  if (!isInApp) {
    if (GROUPS in app.entitlements || APP_ID in app.entitlements) problems.push("the app has the entitlement of the hand, and was built without it");
    if (profile) problems.push("the app holds a provisioning profile, and was built without the hand");
    return problems;
  }
  if (!profile) return [...problems, "the app was built with the hand and holds no provisioning profile"];
  problems.push(...profileProblems(profile, identifier, now));
  const team = teamOf(profile);
  if (app.identifier !== identifier) problems.push(`the app is signed as ${app.identifier}, not as ${identifier}`);
  if (app.team !== team) problems.push(`the app is signed by the team ${app.team}, and the profile is of ${team}`);
  const wanted = { [APP_ID]: `${team}.${identifier}`, [TEAM_ID]: team, [GROUPS]: [groupOf(team, identifier)] };
  for (const [name, value] of Object.entries(wanted)) {
    if (JSON.stringify(app.entitlements[name]) !== JSON.stringify(value)) problems.push(`the app's ${name} is ${JSON.stringify(app.entitlements[name])}, not ${JSON.stringify(value)}`);
  }
  if (!app.certificate || ![profile.DeveloperCertificates ?? []].flat().includes(app.certificate)) {
    problems.push("the certificate that signed the app is not in the profile");
  }
  return problems;
}

/** What `codesign` says of one signed program. It reads and signs nothing. */
export function readSigned(program, run = spawnSync) {
  const says = (...args) => {
    const done = run("codesign", [...args, program], { encoding: "utf8" });
    if (done.status !== 0) throw new Error(`codesign does not read ${program}: ${done.stderr?.trim()}`);
    return done;
  };
  const xml = says("-d", "--entitlements", "-", "--xml").stdout;
  const { stderr } = says("-d", "--verbose=2");
  const told = (key) => new RegExp(`^${key}=(.*)$`, "m").exec(stderr)?.[1];
  return { entitlements: xml.includes("<plist") ? readPlist(xml.slice(xml.indexOf("<?xml"))) : {}, identifier: told("Identifier"), team: told("TeamIdentifier") };
}

function signerOf(appPath, run) {
  const folder = mkdtempSync(path.join(os.tmpdir(), "atlas-signer-"));
  try {
    const prefix = path.join(folder, "certificate");
    run("codesign", ["-d", `--extract-certificates=${prefix}`, appPath], { encoding: "utf8" });
    const first = `${prefix}0`;
    return existsSync(first) ? readFileSync(first).toString("base64") : null;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/** The same for the app at `appPath`, whose own program is `program`. */
export function signedAppProblems({ appPath, program, identifier, now = new Date(), run = spawnSync }) {
  const isInApp = hasHand(program);
  const held = embeddedProfile(appPath);
  const inner = [handInside(appPath), path.join(appPath, "Contents", "MacOS", MCP_BINARY_NAME)];
  return signedProblems({
    isInApp,
    identifier,
    app: { ...readSigned(appPath, run), certificate: isInApp ? signerOf(appPath, run) : null },
    inner: inner.filter((one) => existsSync(one)).map((one) => ({ name: path.basename(one), ...readSigned(one, run) })),
    profile: existsSync(held) ? readProfile(readFileSync(held)) : null,
    now,
  });
}
