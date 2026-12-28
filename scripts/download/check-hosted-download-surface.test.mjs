import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { evaluateHostedSurface } from "./check-hosted-download-surface.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const hostedUpdaterManifest = JSON.stringify({
  version: "1.3.0",
  platforms: {
    "darwin-aarch64": {
      signature: "signed",
      url: "https://github.com/wlsdks/ontology-atlas/releases/download/v1.3.0/ontology-atlas_1.3.0_aarch64.app.tar.gz",
    },
  },
});

const SITE = "https://ontologyatlas.com";
function clusterAlternates(page) {
  return [
    ["en", `${SITE}/en/${page}/`],
    ["ko", `${SITE}/ko/${page}/`],
    ["x-default", `${SITE}/en/${page}/`],
  ];
}
function sitemapEntry(page) {
  return `<url><loc>${SITE}/en/${page}/</loc>${clusterAlternates(page)
    .map(([lang, href]) => `<xhtml:link rel="alternate" hreflang="${lang}" href="${href}" />`)
    .join("")}</url>`;
}
const siteSitemap = `<urlset>${sitemapEntry("overview")}${sitemapEntry("download")}</urlset>`;
function clusterHead(page, canonical = `${SITE}/en/${page}/`) {
  return `<!doctype html><head><link rel="canonical" href="${canonical}"/>${clusterAlternates(page)
    .map(([lang, href]) => `<link rel="alternate" hrefLang="${lang}" href="${href}"/>`)
    .join("")}</head><main>Ontology Atlas</main>`;
}
const defaultRoutes = {
  "/update/latest.json": { body: hostedUpdaterManifest, contentType: "application/json" },
  "/sitemap.xml": { body: siteSitemap, contentType: "application/xml" },
  "/en/": { body: clusterHead("overview") },
  "/en/overview/": { body: clusterHead("overview") },
  "/en/download/": { body: clusterHead("download") },
};

function startServer(routes) {
  const server = http.createServer((request, response) => {
    const url = request.url ?? "";
    const route = url in routes ? routes[url] : (defaultRoutes[url] ?? null);
    if (!route) {
      response.writeHead(404, { "content-type": "text/html" });
      response.end("not found");
      return;
    }
    response.writeHead(route.status ?? 200, { "content-type": route.contentType ?? "text/html" });
    response.end(route.body);
  });

  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      resolve({
        baseUrl: `http://127.0.0.1:${address.port}`,
        close: () => new Promise((done) => server.close(done)),
      });
    });
  });
}

// The root route hydrates client-side, so the static HTML this checker reads
// carries the product identity and little else. Asserting in-app CTAs here is
// what silently reddened every Pages deploy.
const alignedLanding = `<!doctype html>
<title>Ontology Atlas</title>
<main>
  <p>Ontology Atlas</p>
</main>`;

// The checker reads expected copy from `messages/ko/download.json`; a fixture that hand-copies the
// same strings reintroduces drift, so build the fixture from the same catalog.
const koDownloadCopy = JSON.parse(
  readFileSync(path.join(REPO_ROOT, "messages", "ko", "download.json"), "utf8"),
);

const alignedOverview = `<!doctype html>
<main>
  <p>${koDownloadCopy.hero.lead}</p>
${["samePart", "quiet", "teach", "closing"].map((part) => `  <h2>${koDownloadCopy[part].title}</h2>`).join("\n")}
  <a href="https://github.com/wlsdks/ontology-atlas">${koDownloadCopy.githubCta}</a>
  <p>${koDownloadCopy.trustLine}</p>
  <h2>${koDownloadCopy.leaves.title}</h2>
  <table><tr><th>${koDownloadCopy.leaves.rows.map.what}</th><td>${koDownloadCopy.leaves.rows.map.where}</td></tr><tr><td>${koDownloadCopy.leaves.rows.agent.where}</td></tr></table>
</main>`;

const alignedFiles = `<!doctype html>
<main>
  <h1>${koDownloadCopy.openings.map.title}</h1>
  <p><a href="https://github.com/wlsdks/ontology-atlas/releases/tag/v1.3.0">v1.3.0</a></p>
  <p>${koDownloadCopy.files.lead}</p>
</main>`;

const alignedKoRoutes = {
  "/ko/": { body: alignedLanding },
  "/ko/overview/": { body: alignedOverview },
  "/ko/download/": { body: alignedFiles },
};

/** Serves the aligned Korean pages with `routes` laid over them; an `undefined` route answers 404. */
async function evaluateWith(routes = {}, options = {}) {
  const server = await startServer({ ...alignedKoRoutes, ...routes });
  try {
    return { baseUrl: server.baseUrl, result: await evaluateHostedSurface({ baseUrl: server.baseUrl, timeoutMs: 5000, ...options }) };
  } finally {
    await server.close();
  }
}

test("hosted download surface check passes for the overview and files pages", async () => {
  const { baseUrl, result } = await evaluateWith();
  assert.equal(result.rootUrl, `${baseUrl}/ko/`);
  assert.equal(result.overviewUrl, `${baseUrl}/ko/overview/`);
  assert.equal(result.downloadUrl, `${baseUrl}/ko/download/`);
  assert.equal(result.updaterUrl, `${baseUrl}/update/latest.json`);
});

test("hosted download surface check accepts the published release branch", async () => {
  await evaluateWith({
    "/ko/overview/": {
      body: alignedOverview.replace(
        `<a href="https://github.com/wlsdks/ontology-atlas">${koDownloadCopy.githubCta}</a>`,
        `<a href="https://github.com/wlsdks/ontology-atlas/releases/download/v1/ontology-atlas_1_aarch64.dmg">${koDownloadCopy.primaryCtaPublished}</a>`,
      ),
    },
  });
});

test("hosted download surface check rejects a root page that lost the product identity", async () => {
  await assert.rejects(
    evaluateWith({ "/ko/": { body: alignedLanding.replace(/Ontology Atlas/g, "") } }),
    /Ontology Atlas/,
  );
});

test("hosted download surface check rejects a missing download route", async () => {
  await assert.rejects(evaluateWith({ "/ko/download/": undefined }), /\/ko\/download\/ returned HTTP 404/);
});

test("hosted download surface check rejects a missing overview route", async () => {
  await assert.rejects(evaluateWith({ "/ko/overview/": undefined }), /\/ko\/overview\/ returned HTTP 404/);
});

test("hosted download surface check rejects a missing updater manifest", async () => {
  await assert.rejects(
    evaluateWith({ "/update/latest.json": { status: 404, body: "not found" } }),
    /\/update\/latest\.json returned HTTP 404/,
  );
});

test("hosted download surface check rejects a files page without the GitHub Releases link", async () => {
  await assert.rejects(
    evaluateWith({
      "/ko/download/": {
        body: alignedFiles.replace(
          "https://github.com/wlsdks/ontology-atlas/releases/tag/v1.3.0",
          "https://github.com/wlsdks/ontology-atlas",
        ),
      },
    }),
    /\/ko\/download\/ is missing expected text: https:\/\/github\.com\/wlsdks\/ontology-atlas\/releases/,
  );
});

test("hosted download surface check rejects a files page without the files headline", async () => {
  await assert.rejects(
    evaluateWith({
      "/ko/download/": { body: alignedFiles.replace(`<h1>${koDownloadCopy.openings.map.title}</h1>`, "<h1></h1>") },
    }),
    /\/ko\/download\/ is missing expected text/,
  );
});

// The overview must offer something to decide in any release state: a file if downloadable,
// otherwise the source. A page with neither sends the visitor away empty-handed.
test("hosted download surface check rejects an overview page with no release-state CTA", async () => {
  await assert.rejects(
    evaluateWith({
      "/ko/overview/": {
        // Delete the copy read from the messages: deleting a literal removes nothing once the copy changes.
        body: alignedOverview.replace(`<a href="https://github.com/wlsdks/ontology-atlas">${koDownloadCopy.githubCta}</a>`, '<a href="https://github.com/wlsdks/ontology-atlas"></a>'),
      },
    }),
    /\/ko\/overview\/ is missing every release-state CTA text/,
  );
});

/**
 * Checks that the detector does not disarm itself: a renamed-away message key becomes `undefined`,
 * which `String.includes` coerces to `"undefined"` and the template renders, so needle and
 * haystack match. If this passes without rejecting, the detector is disarmed.
 */
test("hosted download surface check rejects a renamed-away copy key instead of silently passing", async () => {
  const overview = { "/ko/overview/": { body: alignedOverview.replace(`<p>${koDownloadCopy.trustLine}</p>`, "<p>undefined</p>") } };
  await assert.rejects(
    evaluateWith(overview, { koDownloadCopy: { ...koDownloadCopy, trustLine: undefined } }),
    /\/ko\/overview\/ check is misconfigured: 1 expected string/,
  );
  await assert.rejects(
    evaluateWith({}, { koDownloadCopy: { ...koDownloadCopy, githubCta: undefined } }),
    /\/ko\/overview\/ check is misconfigured: a release-state CTA/,
  );
});

test("hosted download surface check rejects unstable latest-release URLs", async () => {
  await assert.rejects(
    evaluateWith({
      "/ko/overview/": {
        body: alignedOverview.replace(
          'href="https://github.com/wlsdks/ontology-atlas"',
          'href="https://github.com/wlsdks/ontology-atlas/releases/latest"',
        ),
      },
    }),
    /hosted pages still contains stale hosted-workbench text: https:\/\/github\.com\/wlsdks\/ontology-atlas\/releases\/latest/,
  );
});

test("hosted download surface CLI prints the deploy recovery path for live 404s", async () => {
  const server = await startServer({ ...alignedKoRoutes, "/ko/download/": undefined });
  try {
    const { spawn } = await import("node:child_process");
    const result = await new Promise((resolve) => {
      const child = spawn(process.execPath, [
        "scripts/download/check-hosted-download-surface.mjs",
        `--base-url=${server.baseUrl}`,
        "--timeout-ms=5000",
      ], {
        cwd: process.cwd(),
        encoding: "utf8",
      });
      let stdout = "";
      let stderr = "";
      child.stdout.setEncoding("utf8");
      child.stderr.setEncoding("utf8");
      child.stdout.on("data", (chunk) => {
        stdout += chunk;
      });
      child.stderr.on("data", (chunk) => {
        stderr += chunk;
      });
      child.on("close", (status) => {
        resolve({ status, stdout, stderr });
      });
    });

    assert.equal(result.status, 1);
    assert.match(result.stderr, /\/ko\/download\/ returned HTTP 404/);
    assert.match(result.stderr, /deploy-pages\.yml is merged into the default branch/);
    assert.match(result.stderr, /gh workflow run deploy-pages\.yml --repo wlsdks\/ontology-atlas/);
    assert.match(result.stderr, /pnpm desktop:verify-hosted/);
  } finally {
    await server.close();
  }
});

test("hosted download surface check rejects an /en/ that canonicalizes to /en/download/", async () => {
  await assert.rejects(
    evaluateWith({ "/en/": { body: clusterHead("overview", `${SITE}/en/download/`) } }),
    /\/en\/: canonical https:\/\/ontologyatlas\.com\/en\/download\/ is not https:\/\/ontologyatlas\.com\/en\/overview\//,
  );
});

test("hosted download surface check rejects an /en/download/ that canonicalizes elsewhere", async () => {
  await assert.rejects(
    evaluateWith({ "/en/download/": { body: clusterHead("download", `${SITE}/en/overview/`) } }),
    /\/en\/download\/: canonical https:\/\/ontologyatlas\.com\/en\/overview\/ is not https:\/\/ontologyatlas\.com\/en\/download\//,
  );
});

test("hosted download surface check rejects a sitemap without the overview home", async () => {
  await assert.rejects(
    evaluateWith({
      "/sitemap.xml": { body: `<urlset>${sitemapEntry("download")}</urlset>`, contentType: "application/xml" },
    }),
    /\/sitemap\.xml does not list \/en\/overview\//,
  );
});

test("the hosted feed may name its release commit in the version, and nothing else", async () => {
  const feed = (version) =>
    JSON.stringify({ ...JSON.parse(hostedUpdaterManifest), version });
  for (const [version, passes] of [["1.3.0+0123456789ab", true], ["1.3.0+build.7", false], ["1.3.0-beta.1", false]]) {
    const server = await startServer({
      ...alignedKoRoutes,
      "/update/latest.json": { body: feed(version), contentType: "application/json" },
    });
    try {
      const run = evaluateHostedSurface({ baseUrl: server.baseUrl, timeoutMs: 5000 });
      if (passes) await run;
      else await assert.rejects(run, /neither X\.Y\.Z nor X\.Y\.Z\+<12 lowercase hex>/, version);
    } finally {
      await server.close();
    }
  }
});

test("hosted download surface check accepts a release whose page and feed carry the three Linux files", async () => {
  const download = (name) => `https://github.com/wlsdks/ontology-atlas/releases/download/v1.3.0/${name}`;
  const linuxFiles = {
    "linux-x86_64-deb": "ontology-atlas_1.3.0_amd64.deb",
    "linux-x86_64-rpm": "ontology-atlas-1.3.0-1.x86_64.rpm",
    "linux-x86_64-appimage": "ontology-atlas_1.3.0_amd64.AppImage",
  };
  const feed = JSON.parse(hostedUpdaterManifest);
  for (const [platform, name] of Object.entries(linuxFiles)) {
    feed.platforms[platform] = { signature: "signed", url: download(name) };
  }
  const links = Object.values(linuxFiles)
    .map((name) => `<a href="${download(name)}">${name}</a> <code>sha256sum ~/Downloads/${name}</code>`)
    .join("\n");

  const { result } = await evaluateWith({
    "/ko/download/": { body: alignedFiles.replace("</main>", `${links}\n</main>`) },
    "/update/latest.json": { body: JSON.stringify(feed), contentType: "application/json" },
  });
  assert.match(result.downloadUrl, /\/ko\/download\/$/);
});
