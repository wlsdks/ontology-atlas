#!/usr/bin/env node
/**
 * Fetches the provisioning profile an app with the hand is signed with from App Store Connect, and makes it
 * where there is none: a Developer ID profile for Atlas's App ID and the one Developer ID certificate.
 *
 *   node scripts/desktop-release/make-hand-profile.mjs --out=<file> [--serial=<certificate's serial number>]
 *
 * It can only read and add: no request of it changes or takes away anything, and it makes no certificate.
 * It runs with Node.js alone, beside the key: APPLE_API_KEY_P8_BASE64, APPLE_API_KEY_ID, APPLE_API_ISSUER_ID.
 */
import { createHash, createPrivateKey, sign } from "node:crypto";
import { appendFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { decodeNotaryApiKeySecret } from "../lib/desktop-release/notary-credentials.mjs";
import { profileProblems, readProfile } from "../lib/macos-artifact/hand-signing.mjs";
import { readMacosReleaseNames } from "../lib/macos-release-names.mjs";

const API = "https://api.appstoreconnect.apple.com";
const PROFILE_NAME = "Atlas Hand";
const PROFILE_TYPE = "MAC_APP_DIRECT";
const DEVELOPER_ID = new Set(["DEVELOPER_ID_APPLICATION", "DEVELOPER_ID_APPLICATION_G2"]);
const TOKEN_LIVES_SECONDS = 300;
const ANSWERS_WITHIN_MS = 30_000;

const base64url = (value) => Buffer.from(value).toString("base64url");

/** The token of one run. `ieee-p1363` is the plain pair of numbers a JSON Web Token takes. */
export function apiToken({ key, keyId, issuerId, now }) {
  const issued = Math.floor(now.getTime() / 1000);
  const head = base64url(JSON.stringify({ alg: "ES256", kid: keyId, typ: "JWT" }));
  const claims = base64url(JSON.stringify({ iss: issuerId, iat: issued, exp: issued + TOKEN_LIVES_SECONDS, aud: "appstoreconnect-v1" }));
  const signed = `${head}.${claims}`;
  return `${signed}.${sign("sha256", Buffer.from(signed), { key: createPrivateKey(key), dsaEncoding: "ieee-p1363" }).toString("base64url")}`;
}

/** One line without control characters, so that nothing Apple answers can speak to the runner. */
const oneLine = (value) => String(value ?? "").replace(/[\p{Cc}\u2028\u2029]+/gu, " ").trim();

function refusal(what, status, body) {
  const errors = Array.isArray(body?.errors) ? body.errors : [];
  const told = errors.map((error) => `  ${oneLine(error.status ?? status)} ${oneLine(error.code)}: ${oneLine(error.title)} ${oneLine(error.detail)}`);
  const role = status === 403 ? ["  The role of the App Store Connect key may not allow this."] : [];
  const name = status === 409 ? [`  Where a profile named "${PROFILE_NAME}" is there and no longer valid, a person has to delete it on Apple's site.`] : [];
  return new Error([`Apple refused to ${what} with ${status}`, ...told, ...role, ...name].join("\n"));
}

function client({ token, fetch }) {
  async function ask(what, address, body) {
    const url = new URL(address, API);
    // The next page is named by the answer, and the token goes to Apple's API alone.
    if (url.origin !== API) throw new Error(`Apple's answer names another host for the next page: ${oneLine(url.host)}`);
    let answer;
    try {
      answer = await fetch(url.href, {
        method: body ? "POST" : "GET",
        headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
        redirect: "error",
        signal: AbortSignal.timeout(ANSWERS_WITHIN_MS),
      });
    } catch (error) {
      throw new Error(`Apple's API did not answer when asked to ${what}: ${oneLine(error?.cause?.code ?? error?.name)}`);
    }
    const told = await answer.json().catch(() => null);
    if (!answer.ok) throw refusal(what, answer.status, told);
    if (!told?.data) throw new Error(`Apple's answer to "${what}" holds no data`);
    return told;
  }
  return {
    async all(what, address) {
      const found = [];
      for (let next = address; next; ) {
        const page = await ask(what, next);
        found.push(...page.data);
        next = page.links?.next;
      }
      return found;
    },
    add: async (what, address, data) => (await ask(what, address, { data })).data,
  };
}

const plainSerial = (serial) => String(serial ?? "").trim().toUpperCase().replace(/^0+/, "");
const isValid = (one, now) => new Date(one.attributes.expirationDate) > now;

function certificateOf(certificates, serial, now) {
  const valid = certificates.filter((one) => DEVELOPER_ID.has(one.attributes.certificateType) && isValid(one, now));
  const listed = valid.map((one) => `  ${oneLine(one.attributes.serialNumber)}, until ${oneLine(one.attributes.expirationDate)}`).join("\n");
  if (valid.length === 0) throw new Error("there is no valid Developer ID Application certificate; a person makes one, this run never does");
  const named = serial ? valid.filter((one) => plainSerial(one.attributes.serialNumber) === plainSerial(serial)) : valid;
  if (named.length === 1) return named[0];
  throw new Error(
    serial
      ? `no valid Developer ID Application certificate has the serial number that was named; there are:\n${listed}`
      : `there are ${valid.length} valid Developer ID Application certificates; start again and name the serial number of the one that signs releases:\n${listed}`,
  );
}

const isFor = (profile, appId, certificate) =>
  profile.relationships?.bundleId?.data?.id === appId.id &&
  (profile.relationships?.certificates?.data ?? []).some((one) => one.id === certificate.id);

/** The bytes of the profile. Throws with words that hold no secret. */
async function handProfile({ identifier, serial, token, fetch, now, say }) {
  const api = client({ token, fetch });
  const named = await api.all("look for the App ID", `/v1/bundleIds?filter[identifier]=${encodeURIComponent(identifier)}&limit=200`);
  // The filter also answers identifiers that only begin with this one.
  let appId = named.find((one) => one.attributes.identifier === identifier);
  // Looked for before anything is made, so a run that stops here has added nothing.
  const certificate = certificateOf(await api.all("list the certificates", "/v1/certificates?limit=200"), serial, now);
  say(`certificate ${oneLine(certificate.attributes.serialNumber)}, until ${oneLine(certificate.attributes.expirationDate)}`);
  if (appId) say(`App ID ${identifier} is there`);
  else {
    appId = await api.add("make the App ID", "/v1/bundleIds", { type: "bundleIds", attributes: { identifier, name: "Ontology Atlas", platform: "MAC_OS" } });
    say(`App ID ${identifier} is made`);
  }
  const profiles = await api.all("list the profiles", `/v1/profiles?filter[profileType]=${PROFILE_TYPE}&include=bundleId,certificates&limit[certificates]=50&limit=200`);
  const fitting = profiles.filter(
    (one) => one.attributes.profileType === PROFILE_TYPE && one.attributes.profileState === "ACTIVE" && isValid(one, now) && isFor(one, appId, certificate),
  );
  let [profile] = fitting.sort((a, b) => new Date(b.attributes.expirationDate) - new Date(a.attributes.expirationDate));
  const isMade = !profile;
  profile ??= await api.add("make the profile", "/v1/profiles", {
    type: "profiles",
    attributes: { name: PROFILE_NAME, profileType: PROFILE_TYPE },
    relationships: {
      bundleId: { data: { type: "bundleIds", id: appId.id } },
      certificates: { data: [{ type: "certificates", id: certificate.id }] },
    },
  });
  say(`profile "${oneLine(profile.attributes.name)}" ${isMade ? "is made" : "is there"}, until ${oneLine(profile.attributes.expirationDate)}`);

  const bytes = Buffer.from(profile.attributes.profileContent ?? "", "base64");
  const read = readProfile(bytes);
  const problems = profileProblems(read, identifier, now);
  if (problems.length > 0) throw new Error(`the profile does not fit what the hand needs:\n  ${problems.map(oneLine).join("\n  ")}`);
  return bytes;
}

/** Runs it with what `env` holds; whatever is said goes through `write`, with every secret taken out. */
export async function main({ argv, env, fetch, root, now = new Date(), write = console.log }) {
  const secrets = [env.APPLE_API_KEY_P8_BASE64, env.APPLE_API_KEY_ID, env.APPLE_API_ISSUER_ID];
  const say = (text) => write(`[hand-profile] ${secrets.filter(Boolean).reduce((said, secret) => said.replaceAll(secret, "[hidden]"), text)}`);
  try {
    const option = (name) => argv.find((one) => one.startsWith(`--${name}=`))?.slice(name.length + 3);
    const out = option("out");
    const serial = option("serial");
    if (!out) throw new Error("name the file with --out=");
    if (serial && !/^[0-9A-Fa-f]+$/.test(serial)) throw new Error("--serial takes the serial number of a certificate, in digits and A to F");
    const [keyId, issuerId] = [env.APPLE_API_KEY_ID, env.APPLE_API_ISSUER_ID].map((one) => (one ?? "").trim());
    if (!keyId || !issuerId) throw new Error("APPLE_API_KEY_ID and APPLE_API_ISSUER_ID have to be set");
    const key = decodeNotaryApiKeySecret(env.APPLE_API_KEY_P8_BASE64);
    const token = apiToken({ key, keyId, issuerId, now });
    secrets.push(token, keyId, issuerId);
    const bytes = await handProfile({ identifier: readMacosReleaseNames(root).bundleIdentifier, serial, token, fetch, now, say });
    writeFileSync(out, bytes);
    const digest = createHash("sha256").update(bytes).digest("hex");
    if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `sha256=${digest}\n`);
    say(`it fits, and is written; SHA-256 ${digest}`);
    return 0;
  } catch (error) {
    say(error instanceof Error ? error.message : "it failed");
    return 1;
  }
}

if (import.meta.main) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
  process.exitCode = await main({ argv: process.argv.slice(2), env: process.env, fetch: globalThis.fetch, root });
}
