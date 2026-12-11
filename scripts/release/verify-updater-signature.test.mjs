import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import test from "node:test";

import { updaterSignatureProblem } from "./verify-updater-signature.mjs";

const base64Text = (lines) => Buffer.from(`${lines.join("\n")}\n`).toString("base64");

function minisignKey(keyId) {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const raw = Buffer.from(publicKey.export({ format: "jwk" }).x, "base64url");
  const box = Buffer.concat([Buffer.from("Ed", "latin1"), keyId, raw]);
  return { privateKey, keyId, publicKeyText: base64Text([`untrusted comment: minisign public key: ${keyId.toString("hex")}`, box.toString("base64")]) };
}

function signatureText({ privateKey, keyId }, fileBytes, trustedComment = "timestamp:1\tfile:package") {
  const signature = sign(null, createHash("blake2b512").update(fileBytes).digest(), privateKey);
  const globalSignature = sign(null, Buffer.concat([signature, Buffer.from(trustedComment)]), privateKey);
  return base64Text([
    "untrusted comment: signature from tauri secret key",
    Buffer.concat([Buffer.from("ED", "latin1"), keyId, signature]).toString("base64"),
    `trusted comment: ${trustedComment}`,
    globalSignature.toString("base64"),
  ]);
}

const appKey = minisignKey(Buffer.from("0123456789abcdef", "hex"));
const fileBytes = Buffer.from("a Linux package");

test("a package signed with the app's updater key passes", () => {
  assert.equal(updaterSignatureProblem({ publicKeyText: appKey.publicKeyText, signatureText: signatureText(appKey, fileBytes), fileBytes }), null);
});

test("a package signed with another secret key is refused", () => {
  const otherKey = minisignKey(Buffer.from("fedcba9876543210", "hex"));
  assert.match(
    updaterSignatureProblem({ publicKeyText: appKey.publicKeyText, signatureText: signatureText(otherKey, fileBytes), fileBytes }),
    /another key/,
  );
  const sameIdOtherKey = { ...minisignKey(appKey.keyId), keyId: appKey.keyId };
  assert.match(
    updaterSignatureProblem({ publicKeyText: appKey.publicKeyText, signatureText: signatureText(sameIdOtherKey, fileBytes), fileBytes }),
    /does not match the file/,
  );
});

test("changed bytes or a changed trusted comment are refused", () => {
  const signed = signatureText(appKey, fileBytes);
  assert.match(
    updaterSignatureProblem({ publicKeyText: appKey.publicKeyText, signatureText: signed, fileBytes: Buffer.from("another package") }),
    /does not match the file/,
  );
  const lines = Buffer.from(signed, "base64").toString("utf8").split("\n");
  lines[2] = "trusted comment: timestamp:2\tfile:package";
  assert.match(
    updaterSignatureProblem({ publicKeyText: appKey.publicKeyText, signatureText: Buffer.from(lines.join("\n")).toString("base64"), fileBytes }),
    /trusted comment/,
  );
});
