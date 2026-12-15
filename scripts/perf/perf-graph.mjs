#!/usr/bin/env node
// Graph scale audit for compile_ontology + query_ontology hot paths.
//
// Each figure is one `tools/call` to the server over stdio, as an agent sees it: the request
// written to the answer line read, on a server that has already loaded the generated vault. The
// process start is not counted. Every run opens a fresh server.
//
// Usage:
//   node scripts/perf/perf-graph.mjs
//   node scripts/perf/perf-graph.mjs --n=5000
//   node scripts/perf/perf-graph.mjs --sizes=1000,5000
//   node scripts/perf/perf-graph.mjs --check --runs=5
//   node scripts/perf/perf-graph.mjs --json

import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { buildMarkdown } from "../../src/shared/lib/vault-document/frontmatter-codec.mjs";
import { openTimedToolSession } from "./lib/timed-tool-session.mjs";

const SERVER_ENTRY = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "mcp", "src", "index.js");

const args = process.argv.slice(2).filter((arg) => arg !== "--");
const json = args.includes("--json");
const check = args.includes("--check");
const sizeArg = args.find((arg) => arg.startsWith("--n="));
const sizesArg = args.find((arg) => arg.startsWith("--sizes="));
const runsArg = args.find((arg) => arg.startsWith("--runs="));
const maxCompileArg = args.find((arg) => arg.startsWith("--max-compile-ms="));
const maxQueryArg = args.find((arg) => arg.startsWith("--max-query-ms="));
const sizes = parseSizes({ sizeArg, sizesArg, check });
const runs = runsArg ? Number(runsArg.slice(7)) : check ? 3 : 1;
const budgets = {
  compileMs: maxCompileArg ? Number(maxCompileArg.slice(17)) : 750,
  queryMs: maxQueryArg ? Number(maxQueryArg.slice(15)) : 750,
};

if (!Number.isFinite(budgets.compileMs) || budgets.compileMs <= 0) {
  console.error("[perf-graph] --max-compile-ms must be a positive number");
  process.exit(2);
}
if (!Number.isFinite(budgets.queryMs) || budgets.queryMs <= 0) {
  console.error("[perf-graph] --max-query-ms must be a positive number");
  process.exit(2);
}
if (!Number.isInteger(runs) || runs < 1 || runs > 20) {
  console.error("[perf-graph] --runs must be an integer between 1 and 20");
  process.exit(2);
}

function parseSizes({ sizeArg, sizesArg, check }) {
  if (sizeArg && sizesArg) {
    console.error("[perf-graph] use either --n or --sizes, not both");
    process.exit(2);
  }
  if (sizeArg) {
    return [parseSize(sizeArg.slice(4), "--n")];
  }
  if (sizesArg) {
    const rawSizes = sizesArg.slice(8).split(",");
    const parsed = rawSizes.map((value) => parseSize(value, "--sizes"));
    return [...new Set(parsed)].sort((a, b) => a - b);
  }
  return check ? [1000] : [100, 500, 1000, 2000];
}

function parseSize(value, flag) {
  const trimmed = value.trim();
  const size = Number(trimmed);
  if (!Number.isInteger(size) || size < 20) {
    console.error(`[perf-graph] ${flag} values must be integers >= 20`);
    process.exit(2);
  }
  return size;
}

/*
 * The compiler requires an immutable `uid` per node; the bench mints uids the way a real vault
 * does (`randomUUID`), or it dies at the compile step before measuring query performance.
 */
function doc(slug, frontmatter) {
  return { slug, frontmatter: { uid: randomUUID(), slug, ...frontmatter } };
}

function writeVault(docs) {
  const root = mkdtempSync(join(tmpdir(), "perf-graph-"));
  for (const { slug, frontmatter } of docs) {
    const target = join(root, `${slug}.md`);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, buildMarkdown({ frontmatter }), "utf8");
  }
  return root;
}

function generateDocs(n) {
  const docs = [
    doc("project/perf-workbench", {
      kind: "project",
      title: "Perf Workbench",
      domains: Array.from({ length: 6 }, (_, index) => `domains/domain-${index}`),
    }),
  ];
  const domains = 6;
  const capabilityCount = Math.max(1, Math.floor((n - 1) * 0.72));
  const elementCount = Math.max(1, n - 1 - domains - capabilityCount);

  for (let index = 0; index < domains; index += 1) {
    const caps = [];
    for (let cap = index; cap < capabilityCount; cap += domains) {
      caps.push(`capabilities/cap-${cap}`);
    }
    docs.push(
      doc(`domains/domain-${index}`, {
        kind: "domain",
        title: `Domain ${index}`,
        capabilities: caps,
      }),
    );
  }

  for (let index = 0; index < capabilityCount; index += 1) {
    const domain = `domains/domain-${index % domains}`;
    const elements = [`elements/element-${index % elementCount}`];
    const frontmatter = {
      kind: "capability",
      title: `Capability ${index}`,
      domain,
      elements,
    };
    if (index > 0) frontmatter.depends_on = [`capabilities/cap-${index - 1}`];
    if (index > domains) frontmatter.relates = [`capabilities/cap-${index - domains}`];
    docs.push(doc(`capabilities/cap-${index}`, frontmatter));
  }

  for (let index = 0; index < elementCount; index += 1) {
    docs.push(
      doc(`elements/element-${index}`, {
        kind: "element",
        title: `Element ${index}`,
        domain: `domains/domain-${index % domains}`,
      }),
    );
  }

  return docs.slice(0, n);
}

async function measureCall(session, label, name, args) {
  const { ms, value } = await session.call(name, args);
  return { label, ms, value };
}

function round(ms) {
  return Number(ms.toFixed(2));
}

async function runScaleOnce(vaultRoot) {
  const session = await openTimedToolSession({ command: process.execPath, args: [SERVER_ENTRY], vaultRoot });
  try {
    return await measureWith(session);
  } finally {
    session.close();
  }
}

async function measureWith(session) {
  await session.call("list_concepts", { limit: 1 });
  const compileFull = await measureCall(session, "compile_full", "compile_ontology", { full: true });
  const compileIndexes = await measureCall(session, "compile_indexes", "compile_ontology", { includeIndexes: true });
  const compileSummary = await measureCall(session, "compile_summary", "compile_ontology", { summary: true });
  const artifact = {
    nodeCount: compileSummary.value.nodeCount,
    edgeCount: compileSummary.value.edgeCount,
    resolvedEdgeCount: compileSummary.value.resolvedEdgeCount,
    graphHash: compileSummary.value.graphHash,
  };
  const center = "capabilities/cap-10";
  const peer = "capabilities/cap-20";
  const project = "project/perf-workbench";
  const graphDbPackQueries = [
    {
      operation: "query_plan",
      targetOperation: "match_nodes",
      kind: "capability",
      sort: "degree",
      limit: 10,
    },
    {
      operation: "match_nodes",
      kind: "capability",
      sort: "degree",
      limit: 10,
    },
    {
      operation: "explain_relation",
      from: center,
      to: peer,
      direction: "undirected",
      maxHops: 5,
      types: ["depends_on", "relates"],
      limit: 10,
    },
  ];

  const queryInputs = [
    { label: "agent_brief", query: { operation: "agent_brief" } },
    { label: "workspace_brief", query: { operation: "workspace_brief" } },
    { label: "health", query: { operation: "health" } },
    {
      label: "query_plan_blast_radius",
      query: { operation: "query_plan", targetOperation: "blast_radius", slug: center, depth: 2 },
    },
    {
      label: "query_plan_match_nodes",
      query: {
        operation: "query_plan",
        targetOperation: "match_nodes",
        kind: "capability",
        sort: "degree",
        limit: 10,
      },
    },
    { label: "node_profile", query: { operation: "node_profile", slug: center, depth: 2, limit: 12 } },
    { label: "path", query: { operation: "path", from: center, to: project, maxHops: 5 } },
    {
      label: "pattern_walk",
      query: {
        operation: "pattern_walk",
        slug: project,
        pattern: ["domains", "capabilities"],
        direction: "outgoing",
        limit: 20,
      },
    },
    { label: "schema", query: { operation: "schema", limit: 20 } },
    {
      label: "relation_check",
      query: { operation: "relation_check", from: center, to: project, type: "depends_on" },
    },
    { label: "blast_radius", query: { operation: "blast_radius", slug: center, depth: 2 } },
    {
      label: "match_nodes",
      query: { operation: "match_nodes", kind: "capability", sort: "degree", limit: 10 },
    },
    {
      label: "graph_db_pack",
      query: null,
    },
    { label: "project_map", query: { operation: "project_map", project, itemLimit: 20 } },
  ];
  const queryResults = [];
  for (const { label, query } of queryInputs) {
    if (query) {
      queryResults.push(await measureCall(session, label, "query_ontology", query));
      continue;
    }
    const start = performance.now();
    const values = [];
    for (const packQuery of graphDbPackQueries) values.push((await session.call("query_ontology", packQuery)).value);
    queryResults.push({ label, ms: performance.now() - start, value: values });
  }

  return {
    graph: {
      nodes: artifact.nodeCount,
      edges: artifact.edgeCount,
      resolvedEdges: artifact.resolvedEdgeCount,
      graphHash: artifact.graphHash,
    },
    compile: {
      fullMs: round(compileFull.ms),
      indexesMs: round(compileIndexes.ms),
      summaryMs: round(compileSummary.ms),
    },
    queries: Object.fromEntries(queryResults.map((row) => [row.label, round(row.ms)])),
    queryDiagnostics: {
      query_plan_match_nodes: queryPlanDiagnostics(
        queryResults.find((row) => row.label === "query_plan_match_nodes")?.value,
      ),
      graph_db_pack: graphDbPackDiagnostics(
        queryResults.find((row) => row.label === "graph_db_pack")?.value,
      ),
    },
  };
}

function queryPlanDiagnostics(value) {
  return {
    targetOperation: value?.targetOperation ?? null,
    strategy: value?.estimate?.strategy ?? null,
    costClass: value?.estimate?.costClass ?? null,
    shouldRun: value?.execution?.shouldRun ?? null,
    nextStep: value?.execution?.nextStep ?? null,
    suggestedOperation: value?.execution?.suggestedQuery?.operation ?? null,
    saferOperation: value?.execution?.saferQuery?.operation ?? null,
    totalMatches: value?.estimate?.totalMatches ?? null,
  };
}

function graphDbPackDiagnostics(value) {
  const rows = Array.isArray(value) ? value : [];
  return {
    calls: rows.length,
    operations: rows.map((row) => row?.operation ?? null),
    totalMatches: rows
      .filter((row) => Number.isInteger(row?.totalMatches))
      .map((row) => row.totalMatches),
    explainRelationHasShortestPath: Boolean(
      rows.find((row) => row?.operation === "explain_relation")?.shortestPath,
    ),
  };
}

function summarize(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  const medianIndex = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 0 ? (sorted[medianIndex - 1] + sorted[medianIndex]) / 2 : sorted[medianIndex];
  return {
    min: round(sorted[0]),
    median: round(median),
    max: round(sorted[sorted.length - 1]),
  };
}

function aggregateMetric(rows, section, metric) {
  return summarize(rows.map((row) => row[section][metric]));
}

async function runScale(n) {
  const vaultRoot = writeVault(generateDocs(n));
  const rows = [];
  try {
    for (let run = 0; run < runs; run += 1) rows.push(await runScaleOnce(vaultRoot));
  } finally {
    rmSync(vaultRoot, { recursive: true, force: true });
  }
  const first = rows[0];
  const compileStats = Object.fromEntries(
    Object.keys(first.compile).map((metric) => [metric, aggregateMetric(rows, "compile", metric)]),
  );
  const queryStats = Object.fromEntries(
    Object.keys(first.queries).map((metric) => [metric, aggregateMetric(rows, "queries", metric)]),
  );

  return {
    n,
    runs,
    graph: first.graph,
    compile: Object.fromEntries(Object.entries(compileStats).map(([metric, stats]) => [metric, stats.median])),
    queries: Object.fromEntries(Object.entries(queryStats).map(([metric, stats]) => [metric, stats.median])),
    queryDiagnostics: first.queryDiagnostics,
    stats: {
      compile: compileStats,
      queries: queryStats,
    },
  };
}

const results = [];
for (const n of sizes) results.push(await runScale(n));
const failures = check ? collectBudgetFailures(results, budgets) : [];

if (json) {
  console.log(JSON.stringify({ check, budgets, failures, results }, null, 2));
} else {
  console.log("[perf-graph] compile_ontology + query_ontology scale audit over stdio");
  console.log(`[perf-graph] runs per size: ${runs} (reported values are medians)`);
  if (check) {
    console.log(
      `[perf-graph] budgets: compile <= ${budgets.compileMs}ms, each query <= ${budgets.queryMs}ms`,
    );
  }
  console.log("   N   edges  compile  indexes  summary  agent  workspace  health  plan nodeplan  profile   path pattern schema  relchk  blast matchnodes graphpack  project_map");
  for (const result of results) {
    const row = [
      String(result.n).padStart(4),
      String(result.graph.edges).padStart(7),
      result.compile.fullMs.toFixed(2).padStart(8),
      result.compile.indexesMs.toFixed(2).padStart(8),
      result.compile.summaryMs.toFixed(2).padStart(8),
      result.queries.agent_brief.toFixed(2).padStart(6),
      result.queries.workspace_brief.toFixed(2).padStart(9),
      result.queries.health.toFixed(2).padStart(7),
      result.queries.query_plan_blast_radius.toFixed(2).padStart(6),
      result.queries.query_plan_match_nodes.toFixed(2).padStart(8),
      result.queries.node_profile.toFixed(2).padStart(8),
      result.queries.path.toFixed(2).padStart(6),
      result.queries.pattern_walk.toFixed(2).padStart(7),
      result.queries.schema.toFixed(2).padStart(6),
      result.queries.relation_check.toFixed(2).padStart(7),
      result.queries.blast_radius.toFixed(2).padStart(7),
      result.queries.match_nodes.toFixed(2).padStart(10),
      result.queries.graph_db_pack.toFixed(2).padStart(9),
      result.queries.project_map.toFixed(2).padStart(11),
    ];
    console.log(row.join(" "));
    const matchNodesPlan = result.queryDiagnostics.query_plan_match_nodes;
    console.log(
      `[perf-graph] ${result.n} nodes query_plan(match_nodes): ${matchNodesPlan.strategy}/${matchNodesPlan.costClass}, totalMatches: ${matchNodesPlan.totalMatches}, nextStep: ${matchNodesPlan.nextStep}, shouldRun: ${matchNodesPlan.shouldRun}`,
    );
    const graphDbPack = result.queryDiagnostics.graph_db_pack;
    console.log(
      `[perf-graph] ${result.n} nodes graph_db_pack: ${graphDbPack.calls} calls, operations: ${graphDbPack.operations.join(" -> ")}, explain shortestPath: ${graphDbPack.explainRelationHasShortestPath}`,
    );
  }
}

if (failures.length > 0) {
  for (const failure of failures) {
    console.error(
      `[perf-graph] ${failure.n} nodes ${failure.metric} ${failure.ms}ms exceeded ${failure.budgetMs}ms`,
    );
  }
  process.exit(1);
}
if (check && !json) {
  console.log("[perf-graph] OK: graph compile/query hot paths are within budget");
}

function collectBudgetFailures(rows, limits) {
  const failures = [];
  for (const row of rows) {
    for (const [metric, ms] of Object.entries(row.compile)) {
      if (ms > limits.compileMs) {
        failures.push({ n: row.n, metric: `compile.${metric}`, ms, budgetMs: limits.compileMs });
      }
    }
    for (const [metric, ms] of Object.entries(row.queries)) {
      if (ms > limits.queryMs) {
        failures.push({ n: row.n, metric: `queries.${metric}`, ms, budgetMs: limits.queryMs });
      }
    }
  }
  return failures;
}
