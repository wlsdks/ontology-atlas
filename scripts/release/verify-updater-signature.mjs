#!/usr/bin/env node
/**
 * Checks Tauri updater signatures with the public key the app ships, so a release signed with the
 * wrong secret fails before it is published instead of every installed app refusing the update.
 *
 * A Tauri `.sig` file and the `plugins.updater.pubkey` value are base64 of minisign text. The
 * signature covers the file's BLAKE2b-512 digest ("ED", minisign's prehashed mode) or the file
 * itself ("Ed"), and the global signature covers that signature plus the trusted comment.
 *
 * Usage: node scripts/release/verify-updater-signature.mjs --config=src-tauri/tauri.conf.json <file>...
 * Each `<file>` is checked against `<file>.sig`.
 */
import { createHash, createPublicKey, verify } from "node:crypto";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const minisignLines = (base64Text, what) => {
  const lines = Buffer.from(base64Text.trim(), "base64").toString("utf8").split("\n").map((line) => line.trim());
  if (!lines[0]?.startsWith("untrusted comment:")) throw new Error(`${what} is not base64 minisign text`);
  return lines;
};

function readPublicKey(base64Text) {
  const raw = Buffer.from(minisignLines(base64Text, "the public key")[1] ?? "", "base64");
  if (raw.length !== 42 || raw.subarray(0, 2).toString("latin1") !== "Ed") throw new Error("the public key is not a minisign Ed25519 key");
  const key = createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: raw.subarray(10).toString("base64url") }, format: "jwk" });
  return { keyId: raw.subarray(2, 10), key };
}

/** Why `signatureText` (a `.sig` file's content) does not sign `fileBytes` under `publicKeyText`, or null. */
export function updaterSignatureProblem({ publicKeyText, signatureText, fileBytes }) {
  const publicKey = readPublicKey(publicKeyText);
  const lines = minisignLines(signatureText, "the signature");
  const signatureBox = Buffer.from(lines[1] ?? "", "base64");
  const trustedComment = lines[2]?.startsWith("trusted comment: ") ? lines[2].slice("trusted comment: ".length) : null;
  const globalSignature = Buffer.from(lines[3] ?? "", "base64");
  if (signatureBox.length !== 74 || trustedComment === null || globalSignature.length !== 64) return "the signature is not minisign text";
  const algorithm = signatureBox.subarray(0, 2).toString("latin1");
  if (algorithm !== "ED" && algorithm !== "Ed") return `the signature algorithm ${JSON.stringify(algorithm)} is not Ed25519`;
  if (!signatureBox.subarray(2, 10).equals(publicKey.keyId)) return "the signature was made with another key than the app's";
  const signature = signatureBox.subarray(10);
  const signed = algorithm === "ED" ? createHash("blake2b512").update(fileBytes).digest() : fileBytes;
  if (!verify(null, signed, publicKey.key, signature)) return "the signature does not match the file";
  if (!verify(null, Buffer.concat([signature, Buffer.from(trustedComment, "utf8")]), publicKey.key, globalSignature)) {
    return "the trusted comment's signature does not match";
  }
  return null;
}

function main(argv) {
  const config = argv.find((arg) => arg.startsWith("--config="))?.slice("--config=".length);
  const files = argv.filter((arg) => !arg.startsWith("--"));
  if (!config || files.length === 0) throw new Error("usage: verify-updater-signature.mjs --config=<tauri.conf.json> <file>...");
  const publicKeyText = JSON.parse(readFileSync(config, "utf8")).plugins?.updater?.pubkey;
  if (typeof publicKeyText !== "string") throw new Error(`${config} has no plugins.updater.pubkey`);
  let failed = false;
  for (const file of files) {
    const problem = updaterSignatureProblem({ publicKeyText, signatureText: readFileSync(`${file}.sig`, "utf8"), fileBytes: readFileSync(file) });
    if (problem) {
      failed = true;
      console.error(`[verify-signature] ${file}: ${problem}`);
    } else {
      console.log(`[verify-signature] ${file}: signed by the app's updater key`);
    }
  }
  return failed ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(`[verify-signature] ${error.message}`);
    process.exitCode = 1;
  }
}
