import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

import { readVaultFiles, routeLocale } from "./look/open-vault.mjs";
import { runSteps } from "./look/steps.mjs";
import { parseLookArgs, resolveVaultSource, shotName } from "./ui-look.mjs";

const SCRATCH = mkdtempSync(path.join(tmpdir(), "ui-look-test-"));
after(() => rmSync(SCRATCH, { recursive: true, force: true }));
const scratchDir = () => mkdtempSync(path.join(SCRATCH, "case-"));

test("parseLookArgs defaults to the fixture vault at one 1440 width", () => {
  const options = parseLookArgs(["--", "--route=/ko/topology/"]);
  assert.deepEqual(options, { routes: ["/ko/topology/"], vault: "fixture", widths: [1440], height: 900, steps: [], audit: false });
});

test("parseLookArgs repeats routes and reads every flag", () => {
  const options = parseLookArgs([
    "--route=/ko/topology/",
    "--route=/ko/docs/",
    "--vault=sample",
    "--widths=768,1920",
    "--height=1200",
    "--url=http://127.0.0.1:4555/",
    "--out=shots",
    "--audit",
  ]);
  assert.deepEqual(options, {
    routes: ["/ko/topology/", "/ko/docs/"],
    vault: "sample",
    widths: [768, 1920],
    height: 1200,
    url: "http://127.0.0.1:4555",
    out: "shots",
    steps: [],
    audit: true,
  });
});

test("parseLookArgs rejects a missing route, an unknown flag and a non-positive width", () => {
  assert.throws(() => parseLookArgs(["--vault=fixture"]), /usage/);
  assert.throws(() => parseLookArgs(["--route=/ko/", "--json"]), /unknown argument: --json/);
  assert.throws(() => parseLookArgs(["--route=/ko/", "--widths=0"]), /--widths/);
  assert.throws(() => parseLookArgs(["--route=/ko/", "--widths="]), /--widths/);
});

test("parseLookArgs keeps the steps in the order given, text and selectors whole", () => {
  const { steps } = parseLookArgs(["--route=/ko/", "--do=press:Meta+k", "--do=type:주문: a=b", "--do=click:[data-testid=row]:nth-child(2)"]);
  assert.deepEqual(steps, [
    { action: "press", value: "Meta+k" },
    { action: "type", value: "주문: a=b" },
    { action: "click", value: "[data-testid=row]:nth-child(2)" },
  ]);
  for (const step of ["hover:a", "press:", "press", ""]) {
    assert.throws(() => parseLookArgs(["--route=/ko/", `--do=${step}`]), /--do takes press:<key>, type:<text> or click:<selector>/);
  }
});

test("runSteps runs each step in turn and names the one that failed", async () => {
  const done = [];
  const page = {
    keyboard: { press: async (key) => void done.push(`press ${key}`), type: async (text) => void done.push(`type ${text}`) },
    locator: (selector) => ({
      click: async () => {
        if (selector === "#gone") throw new Error("no such element");
        done.push(`click ${selector}`);
      },
    }),
  };
  await runSteps(page, [{ action: "click", value: "#open" }, { action: "type", value: "order" }, { action: "press", value: "ArrowDown" }]);
  assert.deepEqual(done, ["click #open", "type order", "press ArrowDown"]);
  await assert.rejects(runSteps(page, [{ action: "click", value: "#gone" }]), /--do=click:#gone failed: no such element/);
});

test("resolveVaultSource maps fixture, sample and a directory relative to the caller", () => {
  assert.deepEqual(resolveVaultSource("fixture"), { kind: "fixture" });
  const sample = resolveVaultSource("sample");
  assert.equal(sample.kind, "dir");
  assert.ok(Object.keys(readVaultFiles(sample.dir)).length > 0, "the sample vault seeds at least one file");
  const parent = scratchDir();
  mkdirSync(path.join(parent, "vault"));
  assert.deepEqual(resolveVaultSource("vault", { cwd: parent }), { kind: "dir", dir: path.join(parent, "vault") });
});

test("resolveVaultSource refuses synthetic vaults and paths that are not directories", () => {
  assert.throws(() => resolveVaultSource("synthetic:500"), /not yet supported/);
  const parent = scratchDir();
  writeFileSync(path.join(parent, "note.md"), "# note\n");
  assert.throws(() => resolveVaultSource("note.md", { cwd: parent }), /not a directory/);
  assert.throws(() => resolveVaultSource("missing", { cwd: parent }), /not a directory/);
});

test("readVaultFiles keys Markdown by vault path and skips dot entries and other files", () => {
  const directory = scratchDir();
  mkdirSync(path.join(directory, "capabilities"));
  mkdirSync(path.join(directory, ".git"));
  writeFileSync(path.join(directory, "project.md"), "a");
  writeFileSync(path.join(directory, "capabilities/pay.md"), "b");
  writeFileSync(path.join(directory, ".git/HEAD.md"), "c");
  writeFileSync(path.join(directory, ".hidden.md"), "d");
  writeFileSync(path.join(directory, "image.png"), "e");
  assert.deepEqual(readVaultFiles(directory), { "project.md": "a", "capabilities/pay.md": "b" });
});

test("routeLocale takes a known locale prefix and falls back to en", () => {
  assert.equal(routeLocale("/ko/topology/"), "ko");
  assert.equal(routeLocale("/this-route-does-not-exist/"), "en");
});

test("shotName matches one file per route and width", () => {
  assert.equal(shotName("/ko/topology/", 1440), "ko_topology@1440.png");
  assert.equal(shotName("/", 600), "root@600.png");
});
