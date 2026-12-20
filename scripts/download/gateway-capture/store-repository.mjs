// The Overview's example: a small online store in a temporary folder, with real Git commits. The
// first commit holds the code and its documents, the second refunds part of an order and changes
// code only, so the app marks the concepts whose code file that commit changed. The documents are
// twelve concepts of `samples/storefront`, cut to the concepts kept here.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { REPO, VAULT_PATH } from "./capture-context.mjs";
import { STORE_CODE_FIRST, STORE_CODE_PARTIAL_REFUND } from "./store-code.mjs";

/** Every concept the store keeps: four domains, and each capability with its code file. */
export const STORE_CONCEPTS = {
  "domains/order": null,
  "domains/payment": null,
  "domains/marketing": null,
  "domains/fulfillment": null,
  "capabilities/cart": "src/order/cart.ts",
  "capabilities/order-lookup": "src/order/order-lookup.ts",
  "capabilities/order-partial-cancel": "src/order/partial-cancel.ts",
  "capabilities/refund": "src/payment/refund.ts",
  "capabilities/coupon-issue": "src/marketing/coupon-issue.ts",
  "capabilities/coupon-redeem": "src/marketing/coupon-redeem.ts",
  "capabilities/shipping-fee": "src/fulfillment/shipping-fee.ts",
  "capabilities/shipment-tracking": "src/fulfillment/shipment-tracking.ts",
};

/** The second code file of three capabilities, which their documents name in `elements:`. */
export const STORE_SECOND_FILES = {
  "capabilities/refund": "src/payment/refund-record.ts",
  "capabilities/order-partial-cancel": "src/order/order-lines.ts",
  "capabilities/coupon-redeem": "src/marketing/coupon-wallet.ts",
};

/** The three concepts the second commit must leave marked, in the order the Overview names them. */
export const STORE_MARKED = ["capabilities/refund", "capabilities/order-partial-cancel", "capabilities/coupon-redeem"];
export const STORE_COMMIT_FILES = Object.keys(STORE_CODE_PARTIAL_REFUND);

/** Fixed commit times, so a run is the same on any day; the capture browser's clock is pinned after them. */
export const STORE_FIRST_COMMIT_AT = "2026-12-01T09:00:00Z";
export const STORE_SECOND_COMMIT_AT = "2026-12-10T09:00:00Z";
export const STORE_DAY = "2026-12-11";

const FIRST_SUBJECT = "Describe what the store does";
/** What this module adds to the sample in each language: the second commit's subject and why each relation holds. */
const WORDS = {
  en: {
    commit: "Refund part of an order",
    notes: {
      "capabilities/order-partial-cancel": {
        "capabilities/refund": "`refundPayment` in src/payment/refund.ts sends back the price of a cancelled item.",
      },
      "capabilities/coupon-redeem": {
        "capabilities/coupon-issue": "Only a coupon that src/marketing/coupon-issue.ts put in the wallet can be used.",
      },
      "capabilities/shipping-fee": {
        "capabilities/coupon-issue": "Both ask whether an order reaches an amount.",
      },
    },
  },
  ko: JSON.parse(readFileSync(new URL("./store-ko.json", import.meta.url), "utf8")),
};

const RELATION_KEYS = ["capabilities", "elements", "dependencies", "relates"];
/**
 * A review signs a document's words, and a reason names a relation the cut may drop: these documents
 * are cut, so the sample's reviews and reasons are not theirs; the store writes its own reasons.
 */
const DROPPED_KEYS = ["review_state", "reviewed_by", "reviewed_at", "reviewed_digest", "relation_notes"];

/** The sample's document as a reader of `locale` gets it: its own-language file where there is one. */
function sampleDocument(slug, locale) {
  const own = path.join(REPO, `samples/storefront.${locale}`, `${slug}.md`);
  return readFileSync(existsSync(own) ? own : path.join(REPO, "samples/storefront", `${slug}.md`), "utf8");
}

/** `text` without its references to concepts outside `STORE_CONCEPTS`, with its code files as `path:` and `elements:`, and the reason of each relation in `notes`. */
function storeDocument(slug, text, notes = {}) {
  const kept = (target) => Object.hasOwn(STORE_CONCEPTS, target);
  const [, head, body] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text);
  const lines = head.split("\n").flatMap((line) => {
    const key = line.slice(0, line.indexOf(":"));
    if (DROPPED_KEYS.includes(key)) return [];
    if (!RELATION_KEYS.includes(key)) return [line];
    const targets = line.slice(line.indexOf("[") + 1, line.lastIndexOf("]")).split(",").map((target) => target.trim());
    const left = targets.filter(kept);
    return left.length ? [`${key}: [${left.join(", ")}]`] : [];
  });
  const code = STORE_CONCEPTS[slug];
  if (code) lines.push(`path: ${code}`);
  const second = STORE_SECOND_FILES[slug];
  if (second) lines.push(`elements: [${second}]`);
  const reasons = Object.entries(notes[slug] ?? {}).map(([target, why]) => `${target}: ${JSON.stringify(why)}`);
  if (reasons.length) lines.push(`relation_notes: { ${reasons.join(", ")} }`);
  const linked = body.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (link, target, label) => (kept(target) ? link : label ?? target));
  return `---\n${lines.join("\n")}\n---\n${linked.trimEnd()}\n`;
}

/** The store's documents in `locale`, vault-relative path to text. */
function storeDocuments(locale) {
  return new Map(Object.keys(STORE_CONCEPTS).map((slug) => [`${slug}.md`, storeDocument(slug, sampleDocument(slug, locale), WORDS[locale].notes)]));
}

/** `git diff --numstat` of one commit, added plus removed, by path. */
export function commitLines(dir, revision = "HEAD") {
  const raw = execFileSync("git", ["-C", dir, "show", "--numstat", "--format=", "--no-renames", revision], { encoding: "utf8" });
  return new Map(
    raw.split("\n").filter(Boolean).map((line) => {
      const [added, removed, file] = line.split("\t");
      return [file, Number(added) + Number(removed)];
    }),
  );
}

/**
 * Makes the store in a new temporary folder at its first commit. `commitPartialRefund` makes the
 * second; `remove` deletes the folder. The author, the clock and every byte are fixed, so the same
 * sources give the same commit hashes.
 */
export function makeStoreRepository(locale) {
  const dir = mkdtempSync(path.join(tmpdir(), "atlas-store-"));
  const write = (files) => {
    for (const [file, text] of files) {
      mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      writeFileSync(path.join(dir, file), text);
    }
  };
  const git = (args, at) =>
    execFileSync("git", ["-C", dir, "-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false", "-c", "core.autocrlf=false", ...args], {
      encoding: "utf8",
      env: {
        ...process.env,
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_AUTHOR_NAME: "Online Store",
        GIT_AUTHOR_EMAIL: "store@example.com",
        GIT_AUTHOR_DATE: at,
        GIT_COMMITTER_NAME: "Online Store",
        GIT_COMMITTER_EMAIL: "store@example.com",
        GIT_COMMITTER_DATE: at,
      },
    });
  const commit = (subject, at) => {
    git(["add", "--", "."], at);
    git(["commit", "--quiet", "-m", subject], at);
  };
  git(["init", "--quiet", "--initial-branch=main"], STORE_FIRST_COMMIT_AT);
  write(Object.entries(STORE_CODE_FIRST));
  write([...storeDocuments(locale)].map(([file, text]) => [`${VAULT_PATH}/${file}`, text]));
  commit(FIRST_SUBJECT, STORE_FIRST_COMMIT_AT);
  return {
    dir,
    subject: WORDS[locale].commit,
    commitPartialRefund() {
      write(Object.entries(STORE_CODE_PARTIAL_REFUND));
      commit(WORDS[locale].commit, STORE_SECOND_COMMIT_AT);
    },
    remove: () => rmSync(dir, { recursive: true, force: true }),
  };
}
