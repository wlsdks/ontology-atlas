#!/usr/bin/env node
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { evaluateLocaleCluster, parseHead, parseSitemap } from "../web/check-seo-surface.mjs";
import { splitUpdaterManifestVersion } from "../lib/release-tag.mjs";
import { validateHostedUpdaterManifest } from "./stage-hosted-updater-manifest.mjs";

// The expected copy is read from the shipped message catalog, not duplicated: a hand-copied string
// list drifts and reddens the gate while the site is fine.
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const readCopy = (page) => JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "messages", "ko", `${page}.json`), "utf8"));
const shippedDownloadCopy = readCopy("download");
const shippedOverviewCopy = readCopy("overview");
const CHAPTERS = ["tasks", "waiting", "report", "overlap", "merge", "accounts"];

const DEFAULT_BASE_URL = "https://ontologyatlas.com";
const DEFAULT_TIMEOUT_MS = 15000;

function printHelp() {
  console.log(`Usage: pnpm desktop:verify-hosted [--base-url=${DEFAULT_BASE_URL}] [--timeout-ms=${DEFAULT_TIMEOUT_MS}]

Verifies the deployed website's Overview and Download tabs and the updater feed:
- /ko/ exists as HTML and carries the product identity
- /ko/overview/ carries every section's headline, the line that says its screens hold an
  example, and the way to every file
- /ko/download/ is the files page: its headline, its lead and the stable GitHub
  Releases link
- /en/ and /en/overview/ canonicalize to /en/overview/, and /en/download/ to
  itself, each with the hreflang set the live /sitemap.xml declares for it
- no checked page links to releases/latest
- /update/latest.json is a valid stable updater feed

Expected copy is read from messages/ko/overview.json and download.json. Only server-rendered text
can be asserted: anything that hydrates client-side is not in the static HTML.

This command checks deployed HTML only. It does not deploy or publish anything.
`);
}

function parseArgs(argv) {
  const options = {
    baseUrl: DEFAULT_BASE_URL,
    timeoutMs: DEFAULT_TIMEOUT_MS,
  };

  for (const arg of argv) {
    if (arg === "--") continue;
    if (arg === "--help" || arg === "-h") {
      printHelp();
      process.exit(0);
    }
    if (arg.startsWith("--base-url=")) {
      options.baseUrl = arg.slice("--base-url=".length).replace(/\/+$/, "");
      continue;
    }
    if (arg.startsWith("--timeout-ms=")) {
      const value = Number(arg.slice("--timeout-ms=".length));
      if (!Number.isFinite(value) || value <= 0) {
        fail(`--timeout-ms must be a positive number, got ${arg}`);
      }
      options.timeoutMs = value;
      continue;
    }
    fail(`unknown argument: ${arg}`);
  }

  try {
    const url = new URL(options.baseUrl);
    if (!["http:", "https:"].includes(url.protocol)) {
      fail("--base-url must use http or https.");
    }
  } catch {
    fail(`--base-url must be a valid URL, got ${options.baseUrl || "(empty)"}.`);
  }

  return options;
}

function fail(message) {
  console.error(`[hosted-download-surface] ${message}`);
  process.exit(1);
}

function deploymentNextAction(error) {
  const message = error instanceof Error ? error.message : String(error);
  if (!/\/ko\/(?:download\/|overview\/)? returned HTTP 404/.test(message)) {
    return null;
  }
  return [
    "next: ensure .github/workflows/deploy-pages.yml is merged into the default branch,",
    "then run: gh workflow run deploy-pages.yml --repo wlsdks/ontology-atlas",
    "after the workflow completes, rerun: pnpm desktop:verify-hosted",
  ].join(" ");
}

function requestText(url, { timeoutMs, redirects = 3 } = {}) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const client = parsed.protocol === "https:" ? https : http;
    const request = client.get(
      parsed,
      {
        headers: {
          "User-Agent": "ontology-atlas-hosted-download-surface",
          Accept: "text/html,application/xhtml+xml",
        },
      },
      (response) => {
        const status = response.statusCode ?? 0;
        const location = response.headers.location;
        if ([301, 302, 303, 307, 308].includes(status) && location && redirects > 0) {
          response.resume();
          resolve(requestText(new URL(location, parsed).toString(), { timeoutMs, redirects: redirects - 1 }));
          return;
        }

        let body = "";
        response.setEncoding("utf8");
        response.on("data", (chunk) => {
          body += chunk;
        });
        response.on("end", () => {
          resolve({
            url,
            status,
            contentType: String(response.headers["content-type"] ?? ""),
            body,
          });
        });
      },
    );

    request.setTimeout(timeoutMs, () => {
      request.destroy(new Error(`request timed out after ${timeoutMs}ms: ${url}`));
    });
    request.on("error", reject);
  });
}

function renderedText(html) {
  return html
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, " ")
    .replace(/<\/?span\b[^>]*>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

function assertOkPage(page, path) {
  if (page.status < 200 || page.status >= 300) {
    throw new Error(`${path} returned HTTP ${page.status}`);
  }
  if (page.contentType && !/text\/html|application\/xhtml\+xml/i.test(page.contentType)) {
    throw new Error(`${path} returned unexpected content-type ${page.contentType}`);
  }
}

function assertOkJson(page, path) {
  if (page.status < 200 || page.status >= 300) {
    throw new Error(`${path} returned HTTP ${page.status}`);
  }
  let value;
  try {
    value = JSON.parse(page.body);
  } catch (error) {
    throw new Error(`${path} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  let version = "";
  try {
    version = splitUpdaterManifestVersion(value?.version).version;
  } catch (error) {
    throw new Error(`${path} ${error instanceof Error ? error.message : String(error)}`);
  }
  validateHostedUpdaterManifest(value, `v${version}`);
  return value;
}

/**
 * A missing message key must fail loudly: `String.prototype.includes(undefined)` coerces to the
 * literal `"undefined"`, which the page template renders in the same slot, so needle and haystack
 * match and the guard passes.
 */
function assertIncludes(text, label, needles) {
  const unusable = needles.filter((needle) => typeof needle !== "string" || needle.length === 0);
  if (unusable.length > 0) {
    throw new Error(
      `${label} check is misconfigured: ${unusable.length} expected string(s) resolved to nothing ` +
        `(a renamed or deleted message key). Point the check at the current keys.`,
    );
  }
  // The rendered text has one space where a message breaks its line.
  const missing = needles.filter((needle) => !text.includes(needle.replace(/\s+/g, " ")));
  if (missing.length > 0) {
    throw new Error(`${label} is missing expected text: ${missing.join(", ")}`);
  }
}

function assertIncludesOneOf(text, label, needles) {
  const unusable = needles.filter((needle) => typeof needle !== "string" || needle.length === 0);
  if (unusable.length > 0) {
    throw new Error(`${label} check is misconfigured: a release-state message is missing.`);
  }
  if (!needles.some((needle) => text.includes(needle))) {
    throw new Error(`${label} offers no file and does not lead to the earlier ones.`);
  }
}

function assertExcludes(text, label, needles) {
  const present = needles.filter((needle) => text.includes(needle));
  if (present.length > 0) {
    throw new Error(`${label} still contains stale hosted-workbench text: ${present.join(", ")}`);
  }
}

function sitemapEntryFor(entries, urlPath) {
  const entry = entries.find((candidate) => new URL(candidate.loc).pathname === urlPath);
  if (!entry) throw new Error(`/sitemap.xml does not list ${urlPath}`);
  return entry;
}

export async function evaluateHostedSurface({ baseUrl, timeoutMs = DEFAULT_TIMEOUT_MS, koDownloadCopy = shippedDownloadCopy, koOverviewCopy = shippedOverviewCopy }) {
  const rootPath = "/ko/";
  const overviewPath = "/ko/overview/";
  const downloadPath = "/ko/download/";
  const updaterPath = "/update/latest.json";
  const enRootPath = "/en/";
  const enOverviewPath = "/en/overview/";
  const enDownloadPath = "/en/download/";
  const sitemapPath = "/sitemap.xml";
  const fetchPath = (urlPath) => requestText(`${baseUrl}${urlPath}`, { timeoutMs });
  const [root, overview, download, updater, enRoot, enOverview, enDownload, sitemap] = await Promise.all(
    [rootPath, overviewPath, downloadPath, updaterPath, enRootPath, enOverviewPath, enDownloadPath, sitemapPath].map(
      fetchPath,
    ),
  );

  assertOkPage(root, rootPath);
  assertOkPage(download, downloadPath);
  assertOkPage(overview, overviewPath);
  assertOkJson(updater, updaterPath);
  assertOkPage(enRoot, enRootPath);
  assertOkPage(enOverview, enOverviewPath);
  assertOkPage(enDownload, enDownloadPath);
  if (sitemap.status < 200 || sitemap.status >= 300) {
    throw new Error(`${sitemapPath} returned HTTP ${sitemap.status}`);
  }

  // The language root is not in the sitemap: its canonical is the Overview tab, the home cluster.
  const sitemapEntries = parseSitemap(sitemap.body);
  const homeEntry = sitemapEntryFor(sitemapEntries, enOverviewPath);
  const downloadEntry = sitemapEntryFor(sitemapEntries, enDownloadPath);
  const clusterProblems = [
    ...evaluateLocaleCluster({ label: enOverviewPath, head: parseHead(enOverview.body), entry: homeEntry }),
    ...evaluateLocaleCluster({ label: enRootPath, head: parseHead(enRoot.body), entry: homeEntry }),
    ...evaluateLocaleCluster({ label: enDownloadPath, head: parseHead(enDownload.body), entry: downloadEntry }),
  ];
  if (clusterProblems.length > 0) throw new Error(clusterProblems.join("; "));

  const rootText = renderedText(root.body);
  const overviewText = renderedText(overview.body);
  const downloadText = renderedText(download.body);
  const releasesUrl = "https://github.com/wlsdks/ontology-atlas/releases";

  // The root route hydrates the map client-side, so its INDEX panel CTAs never appear in the static
  // HTML; the static export guarantees only that `/` exists, is HTML, and carries the product identity.
  assertIncludes(rootText, rootPath, ["Ontology Atlas"]);

  assertIncludes(overviewText, overviewPath, [
    // One headline a section, so a section dropping out of a deployment is caught. Needles must
    // survive `renderedText()`, which collapses whitespace runs to one space.
    koOverviewCopy.story?.moments?.start?.head2,
    ...CHAPTERS.map((chapter) => koOverviewCopy.chapters?.[chapter]?.head2),
    koOverviewCopy.rest?.title,
    koOverviewCopy.end?.title,
    // The honesty fact: real screens, example content, and no agent at work on the page.
    koOverviewCopy.story?.note,
  ]);
  assertIncludes(overview.body, overviewPath, [`href="${downloadPath}`]);
  // The HTML holds the Mac's button, or, where a release has no files, the way to the earlier ones.
  assertIncludesOneOf(overviewText, overviewPath, [
    koOverviewCopy.end?.get,
    koDownloadCopy.files?.otherFiles,
  ]);

  // The headline and the lead render in both release states, so an empty files page fails.
  assertIncludes(downloadText, downloadPath, [koDownloadCopy.openings?.map?.title, koDownloadCopy.files?.lead]);
  assertIncludes(download.body, downloadPath, [releasesUrl]);
  assertExcludes(
    [root, overview, download, enRoot, enOverview, enDownload].map((page) => page.body).join("\n"),
    "hosted pages",
    ["https://github.com/wlsdks/ontology-atlas/releases/latest"],
  );

  return {
    rootUrl: root.url,
    overviewUrl: overview.url,
    downloadUrl: download.url,
    updaterUrl: updater.url,
  };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  try {
    const report = await evaluateHostedSurface(options);
    console.log(`[hosted-download-surface] ${options.baseUrl} matches the overview and download contract`);
    console.log(`root: ${report.rootUrl}`);
    console.log(`overview: ${report.overviewUrl}`);
    console.log(`download: ${report.downloadUrl}`);
    console.log(`updater: ${report.updaterUrl}`);
  } catch (error) {
    const next = deploymentNextAction(error);
    fail(next ? `${error.message}\n${next}` : error.message);
  }
}

if (import.meta.main) {
  main();
}
