// The Git picture's repository: the example store after a few more commits, with one piece of work
// not committed yet, and a version number that belongs to another commit.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { FAKE_STORE_ROOT, shownRepository, VAULT_PATH } from "./capture-context.mjs";
import { makeStoreRepository, STORE_FIRST_COMMIT_AT } from "./store-repository.mjs";

/** The day the capture browser's clock is held at. */
export const GIT_STORE_DAY = "2026-12-14";
/** What the picture leaves out of the commit. */
export const GIT_STORE_LEFT_OUT = "package.json";

const WORDS = {
  en: {
    first: "Describe what the store does",
    commits: ["Keep the cart when the tab closes", "Test that a cart keeps its items", "Say how to run the tests"],
    fee: ["Applying the free-shipping threshold and the surcharge for remote areas.", "Applying the free-shipping threshold, and the surcharge for remote areas even when shipping is free."],
    subject: "Add the remote-area surcharge",
  },
  ko: {
    first: "가게가 하는 일 적기",
    commits: ["탭을 닫아도 장바구니 남기기", "장바구니에 담은 상품이 남는지 테스트하기", "테스트 실행 방법 적기"],
    fee: ["무료 배송 기준과 먼 지역의 추가 요금을 적용하는 일.", "무료 배송 기준을 적용하고, 먼 지역은 무료 배송이어도 추가 요금을 받는 일."],
    subject: "먼 지역에 추가 요금 받기",
  },
};

const CART_KEPT = `  lines(): OrderLine[] {
    return [...this.#lines.values()];
  }

  /** What the browser keeps, so a closed tab loses nothing. */
  save(storage: Storage): void {
    storage.setItem("cart", JSON.stringify(this.lines()));
  }
}
`;

const CART_TEST = `import assert from "node:assert/strict";
import { test } from "node:test";
import { Cart } from "../src/order/cart";

test("a cart keeps each item once", () => {
  const cart = new Cart();
  cart.put({ id: "shirt", price: 12_000, cancelled: false });
  cart.put({ id: "shirt", price: 12_000, cancelled: false });
  assert.equal(cart.lines().length, 1);
});
`;

const FEE_TEST = `import assert from "node:assert/strict";
import { test } from "node:test";
import { shippingFee } from "../src/fulfillment/shipping-fee";

test("a remote area pays the surcharge even when shipping is free", () => {
  assert.equal(shippingFee(60_000), 0);
  assert.equal(shippingFee(60_000, true), 2_500);
});
`;

export function makeGitStore(locale) {
  const words = WORDS[locale];
  const store = makeStoreRepository(locale);
  const write = (file, text) => {
    mkdirSync(path.dirname(path.join(store.dir, file)), { recursive: true });
    writeFileSync(path.join(store.dir, file), text);
  };
  /** Replaces `from`, which must stand in the file, so a changed sample fails here. */
  const edit = (file, from, to) => {
    const text = readFileSync(path.join(store.dir, file), "utf8");
    if (!text.includes(from)) throw new Error(`git store: ${file} no longer holds ${JSON.stringify(from)}`);
    write(file, text.replace(from, to));
  };
  const git = (args, at) =>
    execFileSync("git", ["-C", store.dir, "-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false", "-c", "user.name=Online Store", "-c", "user.email=store@example.com", ...args], {
      encoding: "utf8",
      env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", ...(at ? { GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at } : {}) },
    });
  const commit = (subject, at) => {
    git(["add", "--", "."]);
    git(["commit", "--quiet", "-m", subject], at);
  };

  // The Overview shows no commit subject of the first commit, so the store has it in English alone.
  git(["commit", "--amend", "--quiet", "-m", words.first], STORE_FIRST_COMMIT_AT);
  store.commitPartialRefund();
  const cart = readFileSync(path.join(store.dir, "src/order/cart.ts"), "utf8");
  write("src/order/cart.ts", `${cart.slice(0, cart.indexOf("  lines(): OrderLine[]"))}${CART_KEPT}`);
  commit(words.commits[0], "2026-12-11T14:20:00Z");
  write("tests/cart.test.ts", CART_TEST);
  commit(words.commits[1], "2026-12-12T10:45:00Z");
  // The last commit is the one that was not sent.
  git(["update-ref", "refs/remotes/origin/main", "HEAD"]);
  write("README.md", `${readFileSync(path.join(store.dir, "README.md"), "utf8").trimEnd()}\n\nRun the tests with \`npm test\`.\n`);
  commit(words.commits[2], "2026-12-13T16:05:00Z");

  edit(`${VAULT_PATH}/capabilities/shipping-fee.md`, ...words.fee);
  const fee = "src/fulfillment/shipping-fee.ts";
  edit(fee, "const FEE: Money = 3_000;\n", "const FEE: Money = 3_000;\nconst REMOTE_AREA: Money = 2_500;\n");
  edit(fee, "shippingFee(subtotal: Money): Money", "shippingFee(subtotal: Money, remote = false): Money");
  edit(fee, "  return subtotal >= FREE_FROM ? 0 : FEE;\n", "  const fee = subtotal >= FREE_FROM ? 0 : FEE;\n  return remote ? fee + REMOTE_AREA : fee;\n");
  write("tests/shipping-fee.test.ts", FEE_TEST);
  edit(GIT_STORE_LEFT_OUT, '"version": "1.7.0"', '"version": "1.8.0"');
  return {
    repository: { ...shownRepository(store.dir, FAKE_STORE_ROOT), showsChanges: true, fetchedAt: Date.parse(`${GIT_STORE_DAY}T08:48:00Z`) },
    subject: words.subject,
    remove: store.remove,
  };
}
