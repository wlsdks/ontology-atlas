import { test } from "node:test";
import assert from "node:assert/strict";

import { changesServedContract } from "./contract-change.mjs";

const registry = (fields) => JSON.stringify({ serverName: "ontology-atlas-mcp", serverVersion: "2.8.0", readTools: ["connection_info"], ...fields }, null, 2);

test("a release moving the server version alone changes no contract", () => {
  assert.equal(changesServedContract(registry({}), registry({ serverVersion: "2.8.1" }), "surface/registry.json"), false);
});

test("a tool added, removed or renamed beside the version still changes the contract", () => {
  const after = registry({ serverVersion: "2.8.1", readTools: ["connection_info", "list_concepts"] });
  assert.equal(changesServedContract(registry({}), after, "surface/registry.json"), true);
  assert.equal(changesServedContract(registry({}), registry({ serverName: "renamed" }), "surface/registry.json"), true);
});

test("an edit to a text surface or a file that no longer parses counts as a contract change", () => {
  assert.equal(changesServedContract("Read the census first.", "Read the census last.", "surface/instructions.txt"), true);
  assert.equal(changesServedContract(registry({}), "{ not json", "surface/registry.json"), true);
});
