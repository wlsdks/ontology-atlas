import assert from "node:assert/strict";
import { generateKeyPairSync, verify } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { apiToken, main } from "./make-hand-profile.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const ATLAS = "dev.jinan.ontology-atlas";
const TEAM = "TEAM123456";
const NOW = new Date("2026-12-27T00:00:00Z");
const LATER = "2031-12-27T00:00:00Z";
const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const PEM = privateKey.export({ type: "pkcs8", format: "pem" });
const ENV = {
  APPLE_API_KEY_P8_BASE64: Buffer.from(PEM).toString("base64"),
  APPLE_API_KEY_ID: "KEYID12345",
  APPLE_API_ISSUER_ID: "11111111-2222-3333-4444-555555555555",
};

const appId = (identifier, id) => ({ type: "bundleIds", id, attributes: { identifier, platform: "MAC_OS" } });
const certificate = (id, { serial = `0${id}AB`, until = LATER, type = "DEVELOPER_ID_APPLICATION" } = {}) => ({
  type: "certificates",
  id,
  attributes: { certificateType: type, serialNumber: serial, expirationDate: until },
});
const content = (group) =>
  Buffer.from(`0\x82<?xml version="1.0"?><plist version="1.0"><dict>
  <key>Entitlements</key><dict><key>com.apple.application-identifier</key><string>${TEAM}.${ATLAS}</string>
  <key>com.apple.developer.team-identifier</key><string>${TEAM}</string>
  <key>keychain-access-groups</key><array><string>${group}</string></array></dict>
  <key>ExpirationDate</key><date>${LATER}</date><key>Platform</key><array><string>OSX</string></array>
  <key>ProvisionsAllDevices</key><true/><key>TeamIdentifier</key><array><string>${TEAM}</string></array>
  </dict></plist>\x00`).toString("base64");
const profile = (id, { app = "a1", certificateId = "1", state = "ACTIVE", type = "MAC_APP_DIRECT", until = LATER, group = `${TEAM}.*` } = {}) => ({
  type: "profiles",
  id,
  attributes: { name: `profile ${id}`, profileType: type, profileState: state, expirationDate: until, profileContent: content(group) },
  relationships: { bundleId: { data: { type: "bundleIds", id: app } }, certificates: { data: [{ type: "certificates", id: certificateId }] } },
});

/** Runs the script against an Apple that holds `held`, with no network. */
async function run(t, held, { argv = [], refuses = null, env = ENV, pages = {} } = {}) {
  const folder = mkdtempSync(path.join(os.tmpdir(), "atlas-hand-profile-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const out = path.join(folder, "profile");
  const asked = [];
  const said = [];
  const fetch = async (address, { method, headers, body, redirect }) => {
    const url = new URL(address);
    const kind = url.pathname.split("/").at(-1);
    assert.equal(redirect, "error");
    const token = headers.authorization.slice("Bearer ".length);
    const sent = body ? JSON.parse(body).data : null;
    asked.push({ origin: url.origin, method, kind, token, sent });
    const answer = (status, told) => ({ ok: status < 400, status, json: async () => told });
    if (refuses?.(method, kind)) {
      return answer(403, { errors: [{ status: "403", code: "FORBIDDEN_ERROR", title: "Not allowed", detail: `The key ${ENV.APPLE_API_KEY_ID}\n::error::with ${token} may not` }] });
    }
    if (method === "GET") return answer(200, { data: held[kind] ?? [], links: pages[kind] ? { next: pages[kind] } : {} });
    return answer(201, { data: kind === "bundleIds" ? appId(sent.attributes.identifier, "new") : profile("new", { app: sent.relationships.bundleId.data.id }) });
  };
  const code = await main({ argv: [`--out=${out}`, ...argv], env, fetch, now: NOW, write: (text) => said.push(text), root: ROOT });
  const text = said.join("\n");
  const secrets = [PEM, PEM.split("\n")[1], ...Object.values(ENV), ...asked.map(({ token }) => token)];
  for (const secret of secrets) assert.ok(!text.includes(secret), "the output holds a secret");
  assert.doesNotMatch(text, /authorization|Bearer/i);
  assert.ok(asked.every(({ origin, method }) => origin === "https://api.appstoreconnect.apple.com" && ["GET", "POST"].includes(method)));
  return { code, text, made: asked.filter(({ method }) => method === "POST"), asked, bytes: existsSync(out) ? readFileSync(out) : null };
}

const whole = () => ({ bundleIds: [appId(ATLAS, "a1")], certificates: [certificate("1")], profiles: [profile("p1")] });

test("the token is signed for Apple's API and lives five minutes", () => {
  const [head, claims, signature] = apiToken({ key: PEM, keyId: "K", issuerId: "I", now: NOW }).split(".");
  const read = (part) => JSON.parse(Buffer.from(part, "base64url"));
  assert.deepEqual(read(head), { alg: "ES256", kid: "K", typ: "JWT" });
  const { iss, iat, exp, aud } = read(claims);
  assert.deepEqual([iss, exp - iat, aud], ["I", 300, "appstoreconnect-v1"]);
  assert.ok(verify("sha256", Buffer.from(`${head}.${claims}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url")));
});

test("a profile that is there is taken and nothing is made", async (t) => {
  const { code, text, made, bytes } = await run(t, whole());
  assert.equal(code, 0, text);
  assert.deepEqual(made, []);
  assert.equal(bytes.toString("base64"), whole().profiles[0].attributes.profileContent);
});

test("a missing App ID is made, one that only begins alike is not taken for it", async (t) => {
  for (const bundleIds of [[], [appId(`${ATLAS}.hand`, "h"), appId(`${ATLAS}-old`, "o")]]) {
    const { code, text, made } = await run(t, { ...whole(), bundleIds, profiles: [] });
    assert.equal(code, 0, text);
    assert.deepEqual(made.map(({ kind }) => kind), ["bundleIds", "profiles"]);
    assert.deepEqual(made[0].sent.attributes, { identifier: ATLAS, name: "Ontology Atlas", platform: "MAC_OS" });
    assert.equal(made[1].sent.relationships.bundleId.data.id, "new");
    assert.deepEqual(made[1].sent.attributes, { name: "Atlas Hand", profileType: "MAC_APP_DIRECT" });
  }
});

test("without a valid certificate the run stops before it makes anything", async (t) => {
  const others = [certificate("2", { type: "DEVELOPMENT" }), certificate("3", { until: "2026-12-26T00:00:00Z" })];
  for (const certificates of [[], others]) {
    const { code, text, made, bytes } = await run(t, { certificates });
    assert.equal(code, 1);
    assert.match(text, /no valid Developer ID Application certificate/);
    assert.deepEqual([made, bytes], [[], null]);
  }
});

test("of two certificates the person names one by its serial number", async (t) => {
  const held = { ...whole(), certificates: [certificate("1"), certificate("2", { type: "DEVELOPER_ID_APPLICATION_G2" })], profiles: [] };
  const stopped = await run(t, held);
  assert.equal(stopped.code, 1);
  assert.match(stopped.text, /there are 2 valid[\s\S]*01AB, until 2031[\s\S]*02AB, until 2031/);
  assert.deepEqual(stopped.made, []);
  const named = await run(t, held, { argv: ["--serial=1ab"] });
  assert.equal(named.code, 0, named.text);
  assert.deepEqual(named.made[0].sent.relationships.certificates.data, [{ type: "certificates", id: "1" }]);
  for (const [serial, says] of [["99", /no valid .* has the serial number/], ["$(x)", /takes the serial number/]]) {
    const refused = await run(t, held, { argv: [`--serial=${serial}`] });
    assert.equal(refused.code, 1);
    assert.match(refused.text, says);
  }
});

test("a profile of another app, certificate, kind or state is left as it is and one is made", async (t) => {
  for (const other of [{ app: "a2" }, { certificateId: "9" }, { type: "MAC_APP_STORE" }, { state: "INVALID" }, { until: "2026-12-01T00:00:00Z" }]) {
    const { code, text, made } = await run(t, { ...whole(), profiles: [profile("p1", other)] });
    assert.equal(code, 0, text);
    assert.deepEqual(made.map(({ kind }) => kind), ["profiles"], JSON.stringify(other));
  }
});

test("a profile that does not allow the group is not written", async (t) => {
  const { code, text, bytes } = await run(t, { ...whole(), profiles: [profile("p1", { group: "OTHER12345.*" })] });
  assert.equal(code, 1);
  assert.match(text, /does not fit what the hand needs/);
  assert.equal(bytes, null);
});

test("a refusal is told in Apple's words, on lines of its own and with no secret", async (t) => {
  for (const kind of ["bundleIds", "certificates", "profiles"]) {
    const { code, text } = await run(t, whole(), { refuses: (_, asked) => asked === kind });
    assert.equal(code, 1);
    assert.match(text, /with 403\n {2}403 FORBIDDEN_ERROR: Not allowed The key \[hidden\] ::error::with \[hidden\] may not\n {2}The role/);
    assert.doesNotMatch(text, /^::/m);
  }
});

test("the token follows no page to another host, and a bad key stops before a request", async (t) => {
  const led = await run(t, whole(), { pages: { bundleIds: "https://example.com/v1/bundleIds?cursor=2" } });
  assert.equal(led.code, 1);
  assert.match(led.text, /another host/);
  assert.equal(led.asked.length, 1);
  const bad = await run(t, whole(), { env: { ...ENV, APPLE_API_KEY_P8_BASE64: "%%%" } });
  assert.deepEqual([bad.code, bad.asked.length], [1, 0]);
});
