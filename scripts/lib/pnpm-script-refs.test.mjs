import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  assertPnpmScriptsExist,
  missingPnpmScripts,
  pnpmScriptRefsFromText,
  pnpmScriptsFromText,
} from "./pnpm-script-refs.mjs";

describe("pnpm script reference helpers", () => {
  it("extracts unique pnpm script references in first-seen order", () => {
    assert.deepEqual(
      pnpmScriptsFromText("pnpm dogfood:help\npnpm test:dogfood:args\npnpm dogfood:help"),
      ["dogfood:help", "test:dogfood:args"],
    );
  });

  it("ignores pnpm builtin commands that are not package scripts", () => {
    assert.deepEqual(
      pnpmScriptsFromText("pnpm install\npnpm exec tsc --noEmit\npnpm patch react\npnpm dev\npnpm setup"),
      ["dev"],
    );
  });

  it("ignores prose and wildcard examples that are not concrete script refs", () => {
    assert.deepEqual(
      pnpmScriptsFromText("shared pnpm separator; pnpm forwards args\npnpm integration:* --\n`pnpm ...`"),
      [],
    );
  });

  it("extracts inline-code and environment-prefixed command examples", () => {
    assert.deepEqual(
      pnpmScriptsFromText("Use `pnpm dogfood:status`.\nOATLAS_DOGFOOD_TIMEOUT_MS=12000 pnpm dogfood:walk"),
      ["dogfood:status", "dogfood:walk"],
    );
  });

  it("extracts chained package-script commands and shell-prompt examples", () => {
    assert.deepEqual(
      pnpmScriptsFromText("node scripts/check.mjs && pnpm test:vault\n$ pnpm test:mcp:docs"),
      ["test:vault", "test:mcp:docs"],
    );
  });

  it("extracts script references after pnpm options", () => {
    assert.deepEqual(
      pnpmScriptsFromText("pnpm --silent dogfood:status\npnpm --filter ./mcp test:mcp:package"),
      ["dogfood:status", "test:mcp:package"],
    );
    assert.deepEqual(
      pnpmScriptRefsFromText("pnpm --silent dogfood:status\npnpm --filter ./mcp verify -- --help"),
      [
        { script: "dogfood:status", filter: null },
        { script: "verify", filter: "./mcp" },
      ],
    );
  });

  it("extracts package script references from pnpm directory options", () => {
    assert.deepEqual(
      pnpmScriptRefsFromText("pnpm -C mcp verify -- --help\npnpm --dir=cli test\npnpm --dir ./mcp run test:all"),
      [
        { script: "verify", filter: "./mcp" },
        { script: "test", filter: "./cli" },
        { script: "test:all", filter: "./mcp" },
      ],
    );
    assert.deepEqual(
      missingPnpmScripts("pnpm -C mcp verify -- --help\npnpm --dir cli missing", {}, {
        filteredScripts: {
          "./mcp": { verify: "node scripts/verify.mjs" },
          "./cli": { test: "node --test src/lib/*.test.mjs" },
        },
      }),
      ["./cli:missing"],
    );
  });

  it("extracts pnpm run script references", () => {
    assert.deepEqual(
      pnpmScriptsFromText("pnpm run dogfood:status\npnpm --silent run --if-present test:mcp:docs\npnpm run"),
      ["dogfood:status", "test:mcp:docs"],
    );
  });

  it("extracts parenthesized and quoted script references", () => {
    assert.deepEqual(
      pnpmScriptsFromText("(pnpm test:mcp:docs)\npnpm \"dogfood:status\"\npnpm run 'test:mcp:verify'"),
      ["test:mcp:docs", "dogfood:status", "test:mcp:verify"],
    );
  });

  it("reports missing package scripts", () => {
    const scripts = { "dogfood:help": "node scripts/dogfood/dogfood-mcp-walk.mjs --help" };

    assert.deepEqual(missingPnpmScripts("pnpm dogfood:help\npnpm dogfood:missing", scripts), [
      "dogfood:missing",
    ]);
    assert.deepEqual(
      missingPnpmScripts("pnpm --filter ./mcp verify -- --help", scripts, {
        filteredScripts: { "./mcp": { verify: "node scripts/verify.mjs" } },
      }),
      [],
    );
    assert.deepEqual(missingPnpmScripts("pnpm --filter ./mcp verify -- --help", scripts), [
      "./mcp:verify",
    ]);
    assert.deepEqual(missingPnpmScripts("pnpm missing-simple", scripts), ["missing-simple"]);
    assert.throws(
      () => assertPnpmScriptsExist("pnpm dogfood:missing", scripts),
      /Missing package\.json scripts: dogfood:missing/,
    );
  });
});
