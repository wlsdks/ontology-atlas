import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import crypto from "node:crypto";
import http from "node:http";
import test from "node:test";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const dmgNames = ["ontology-atlas_0.1.0_aarch64.dmg"];
const dmgBody = (dmgName) => Buffer.from(`fake dmg bytes for ${dmgName}`);
const dmgHash = (dmgName) => crypto.createHash("sha256").update(dmgBody(dmgName)).digest("hex");
const validChecksum = (dmgName) => `${dmgHash(dmgName)}  ${dmgName}\n`;
const windowsName = "ontology-atlas_0.1.0_windows_x64-setup.exe";
const windowsBody = (name = windowsName) => Buffer.from(`fake Windows installer bytes for ${name}`);

function defaultWindowsAssets(tagName = "v0.1.0") {
  const name = `ontology-atlas_${tagName.replace(/^v/, "")}_windows_x64-setup.exe`;
  const body = windowsBody(name);
  const digest = crypto.createHash("sha256").update(body).digest("hex");
  return [
    { name, body },
    { name: `${name}.sha256`, body: `${digest}  ${name}\n` },
  ];
}

function releaseExtraAssets(extraAssets = [], includeWindows = true, tagName = "v0.1.0") {
  const assetsByName = new Map(
    (includeWindows ? defaultWindowsAssets(tagName) : []).map((asset) => [asset.name, asset]),
  );
  for (const asset of extraAssets) assetsByName.set(asset.name, asset);
  return Array.from(assetsByName.values());
}

async function withServer(handler, run) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await run(baseUrl);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

function releasePayload(
  baseUrl,
  checksumTextFor = validChecksum,
  names = dmgNames,
  tagName = "v0.1.0",
  extraAssets = [],
  includeWindows = true,
) {
  return [
    {
      tag_name: tagName,
      draft: false,
      prerelease: false,
      assets: releaseExtraAssets(extraAssets, includeWindows, tagName).map((asset) => ({
        name: asset.name,
        browser_download_url: `${baseUrl}/download/${asset.name}`,
        url: `${baseUrl}/asset-api/${asset.name}`,
      })).concat(names.flatMap((dmgName) => [
        {
          name: dmgName,
          browser_download_url: `${baseUrl}/download/${dmgName}`,
          url: `${baseUrl}/asset-api/${dmgName}`,
        },
        {
          name: `${dmgName}.sha256`,
          browser_download_url: `${baseUrl}/download/${dmgName}.sha256`,
          url: `${baseUrl}/asset-api/${dmgName}.sha256`,
          checksumText: checksumTextFor(dmgName),
        },
      ])),
    },
  ];
}

function makeHandler({
  checksumTextFor = validChecksum,
  names = dmgNames,
  tagName = "v0.1.0",
  dmgContentType = "application/x-apple-diskimage",
  dmgContentLength = "123",
  requireAuth = false,
  extraAssets = [],
  includeWindows = true,
} = {}) {
  return (request, response) => {
    if (request.url === "/repos/wlsdks/ontology-atlas/releases?per_page=20") {
      if (requireAuth && request.headers.authorization !== "Bearer test-token") {
        response.writeHead(403, { "Content-Type": "application/json" });
        response.end(JSON.stringify({ message: "API rate limit exceeded" }));
        return;
      }
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify(releasePayload(`http://${request.headers.host}`, checksumTextFor, names, tagName, extraAssets, includeWindows)));
      return;
    }
    if (request.url === `/repos/wlsdks/ontology-atlas/releases/tags/${tagName}`) {
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify(releasePayload(`http://${request.headers.host}`, checksumTextFor, names, tagName, extraAssets, includeWindows)[0]));
      return;
    }
    const extra = releaseExtraAssets(extraAssets, includeWindows, tagName).find(
      (asset) => request.url === `/download/${asset.name}` || request.url === `/asset-api/${asset.name}`,
    );
    if (extra) {
      response.writeHead(200, { "Content-Type": "application/octet-stream" });
      response.end(extra.body ?? "");
      return;
    }
    const dmgName = names.find((name) => request.url === `/download/${name}`);
    if (dmgName && request.method === "HEAD") {
      response.writeHead(200, {
        "Content-Type": dmgContentType,
        "Content-Length": dmgContentLength,
      });
      response.end();
      return;
    }
    if (dmgName && request.method === "GET") {
      const body = dmgBody(dmgName);
      response.writeHead(200, {
        "Content-Type": dmgContentType,
        "Content-Length": String(body.length),
      });
      response.end(body);
      return;
    }
    const apiDmgName = names.find((name) => request.url === `/asset-api/${name}`);
    if (apiDmgName && request.method === "GET") {
      if (request.headers.accept !== "application/octet-stream") {
        response.writeHead(406);
        response.end("not acceptable");
        return;
      }
      const body = dmgBody(apiDmgName);
      response.writeHead(200, {
        "Content-Type": "application/octet-stream",
        "Content-Length": String(body.length),
      });
      response.end(body);
      return;
    }
    const checksumName = names.find((name) => request.url === `/download/${name}.sha256`);
    if (checksumName && request.method === "HEAD") {
      const checksumText = checksumTextFor(checksumName);
      response.writeHead(200, {
        "Content-Type": "text/plain",
        "Content-Length": String(Buffer.byteLength(checksumText)),
      });
      response.end();
      return;
    }
    if (checksumName && request.method === "GET") {
      response.writeHead(200, { "Content-Type": "text/plain" });
      response.end(checksumTextFor(checksumName));
      return;
    }
    const apiChecksumName = names.find((name) => request.url === `/asset-api/${name}.sha256`);
    if (apiChecksumName && request.method === "GET") {
      if (request.headers.accept !== "application/octet-stream") {
        response.writeHead(406);
        response.end("not acceptable");
        return;
      }
      response.writeHead(200, { "Content-Type": "application/octet-stream" });
      response.end(checksumTextFor(apiChecksumName));
      return;
    }
    response.writeHead(404);
    response.end("not found");
  };
}

async function runVerifier(baseUrl, env = {}) {
  return execFileAsync(process.execPath, ["scripts/download/check-macos-download-release.mjs"], {
    cwd: process.cwd(),
    encoding: "utf8",
    env: {
      ...process.env,
      OATLAS_GITHUB_API_BASE: baseUrl,
      ...env,
    },
  });
}

async function runVerifierWithArgs(baseUrl, args, env = {}) {
  return execFileAsync(process.execPath, ["scripts/download/check-macos-download-release.mjs", ...args], {
    cwd: process.cwd(),
    encoding: "utf8",
    env: {
      ...process.env,
      OATLAS_GITHUB_API_BASE: baseUrl,
      ...env,
    },
  });
}

test("download release verifier checks reachable DMG and checksum contents", async () => {
  await withServer(makeHandler(), async (baseUrl) => {
    const { stdout } = await runVerifier(baseUrl);

    assert.match(stdout, /exposes reachable public macOS download assets/);
    assert.match(stdout, new RegExp(`/download/${dmgNames[0]}`));
    assert.match(stdout, new RegExp(`/download/${windowsName}`));
  });
});

test("download release verifier accepts pnpm forwarded argument separator", async () => {
  await withServer(makeHandler(), async (baseUrl) => {
    const { stdout } = await runVerifierWithArgs(baseUrl, ["--", "--tag=v0.1.0"]);

    assert.match(stdout, /exposes reachable public macOS download assets/);
  });
});

test("download release verifier help describes the Apple Silicon contract", async () => {
  const { stdout } = await execFileAsync(
    process.execPath,
    ["scripts/download/check-macos-download-release.mjs", "--help"],
    {
      cwd: process.cwd(),
      encoding: "utf8",
    },
  );

  assert.match(stdout, /Apple Silicon/);
  assert.match(stdout, /aarch64/);
  assert.doesNotMatch(stdout, /Intel/);
  assert.match(stdout, /exactly one per architecture/);
  assert.match(stdout, /one Windows x64 setup executable/);
  assert.match(stdout, /matching \.sha256 checksums/);
});

test("download release verifier rejects checksum assets without the DMG line", async () => {
  await withServer(makeHandler({ checksumTextFor: () => `${"b".repeat(64)}  other.dmg\n` }), async (baseUrl) => {
    await assert.rejects(
      runVerifier(baseUrl),
      (error) => {
        assert.match(error.stderr, /does not contain a SHA-256 line/);
        return true;
      },
    );
  });
});

test("download release verifier rejects DMGs whose bytes do not match the checksum", async () => {
  await withServer(makeHandler({ checksumTextFor: (dmgName) => `${"b".repeat(64)}  ${dmgName}\n` }), async (baseUrl) => {
    await assert.rejects(
      runVerifier(baseUrl),
      (error) => {
        assert.match(error.stderr, /does not match checksum/);
        return true;
      },
    );
  });
});

test("download release verifier rejects Windows installers whose bytes do not match the checksum", async () => {
  await withServer(
    makeHandler({
      extraAssets: [{ name: windowsName, body: Buffer.from("tampered Windows installer") }],
    }),
    async (baseUrl) => {
      await assert.rejects(
        runVerifier(baseUrl),
        (error) => {
          assert.match(error.stderr, /windows_x64-setup\.exe SHA-256 .* does not match checksum/);
          return true;
        },
      );
    },
  );
});

test("download release verifier requires exactly one Windows installer", async () => {
  await withServer(makeHandler({ includeWindows: false }), async (baseUrl) => {
    await assert.rejects(
      runVerifier(baseUrl),
      (error) => {
        assert.match(error.stderr, /exactly one ontology-atlas_<version>_windows_x64-setup\.exe/);
        assert.match(error.stderr, /found 0/);
        return true;
      },
    );
  });
});

test("download release verifier requires the Windows checksum sibling", async () => {
  await withServer(
    makeHandler({
      includeWindows: false,
      extraAssets: [{ name: windowsName, body: windowsBody() }],
    }),
    async (baseUrl) => {
      await assert.rejects(
        runVerifier(baseUrl),
        (error) => {
          assert.match(error.stderr, /is missing .*windows_x64-setup\.exe\.sha256/);
          return true;
        },
      );
    },
  );
});

test("download release verifier requires the Apple Silicon DMG", async () => {
  await withServer(makeHandler({ names: ["ontology-atlas_0.1.0_x64.dmg"] }), async (baseUrl) => {
    await assert.rejects(
      runVerifier(baseUrl),
      (error) => {
        assert.match(error.stderr, /missing macOS DMG assets for: aarch64/);
        return true;
      },
    );
  });
});

test("download release verifier tolerates the x64 DMG of a release up to v1.5.0", async () => {
  await withServer(
    makeHandler({
      tagName: "v1.5.0",
      names: ["ontology-atlas_1.5.0_aarch64.dmg", "ontology-atlas_1.5.0_x64.dmg"],
    }),
    async (baseUrl) => {
      const { stdout } = await runVerifier(baseUrl);
      assert.match(stdout, /ontology-atlas_1\.5\.0_x64\.dmg/);
    },
  );
});

test("download release verifier refuses an x64 DMG after v1.5.0", async () => {
  await withServer(
    makeHandler({
      tagName: "v1.6.0",
      names: ["ontology-atlas_1.6.0_aarch64.dmg", "ontology-atlas_1.6.0_x64.dmg"],
    }),
    async (baseUrl) => {
      await assert.rejects(runVerifier(baseUrl), (error) =>
        /v1\.6\.0 carries an Intel \(x64\) DMG, but v1\.5\.0 was the last Intel build/.test(error.stderr),
      );
    },
  );
});

test("download release verifier no longer requires an Intel DMG", async () => {
  await withServer(makeHandler({ names: [dmgNames[0]] }), async (baseUrl) => {
    const { stdout } = await runVerifier(baseUrl);
    assert.match(stdout, /ontology-atlas_0\.1\.0_aarch64\.dmg/);
  });
});

test("download release verifier rejects duplicate architecture DMG assets", async () => {
  await withServer(
    makeHandler({
      names: [
        "ontology-atlas_0.1.0_aarch64.dmg",
        "ontology-atlas_0.1.0-a_aarch64.dmg",
      ],
    }),
    async (baseUrl) => {
      await assert.rejects(
        runVerifier(baseUrl),
        (error) => {
          assert.match(error.stderr, /duplicate macOS DMG assets/);
          assert.match(error.stderr, /aarch64=/);
          assert.match(error.stderr, /Keep exactly one DMG per architecture/);
          return true;
        },
      );
    },
  );
});

test("download release verifier rejects DMG versions that do not match the release tag", async () => {
  await withServer(makeHandler({ tagName: "v0.2.0" }), async (baseUrl) => {
    await assert.rejects(
      runVerifier(baseUrl),
      (error) => {
        assert.match(error.stderr, /do not match the tag version 0\.2\.0/);
        assert.match(error.stderr, /aarch64=0\.1\.0/);
        return true;
      },
    );
  });
});

test("download release verifier rejects unsupported ontology-atlas DMG asset names", async () => {
  await withServer(
    makeHandler({
      names: [...dmgNames, "ontology-atlas_0.1.0_arm64.dmg"],
    }),
    async (baseUrl) => {
      await assert.rejects(
        runVerifier(baseUrl),
        (error) => {
          assert.match(error.stderr, /unsupported macOS DMG asset names/);
          assert.match(error.stderr, /ontology-atlas_0\.1\.0_arm64\.dmg/);
          assert.match(error.stderr, /aarch64\|x64/);
          return true;
        },
      );
    },
  );
});

test("download release verifier rejects universal DMGs so the release lane stays explicit", async () => {
  await withServer(
    makeHandler({
      names: ["ontology-atlas_0.1.0_universal.dmg"],
    }),
    async (baseUrl) => {
      await assert.rejects(
        runVerifier(baseUrl),
        (error) => {
          assert.match(error.stderr, /unsupported macOS DMG asset names/);
          assert.match(error.stderr, /ontology-atlas_0\.1\.0_universal\.dmg/);
          assert.match(error.stderr, /aarch64\|x64/);
          return true;
        },
      );
    },
  );
});

test("download release verifier rejects Ontology Atlas branded DMG asset names", async () => {
  await withServer(
    makeHandler({
      names: [...dmgNames, "Ontology Atlas_0.1.0_aarch64.dmg"],
    }),
    async (baseUrl) => {
      await assert.rejects(
        runVerifier(baseUrl),
        (error) => {
          assert.match(error.stderr, /unsupported macOS DMG asset names/);
          assert.match(error.stderr, /Ontology Atlas_0\.1\.0_aarch64\.dmg/);
          assert.match(error.stderr, /ontology-atlas_<version>_<aarch64\|x64>\.dmg/);
          return true;
        },
      );
    },
  );
});

test("download release verifier requires a v-prefixed release tag", async () => {
  await withServer(makeHandler({ tagName: "0.1.0" }), async (baseUrl) => {
    await assert.rejects(
      runVerifier(baseUrl),
      (error) => {
        assert.match(error.stderr, /must use a v-prefixed tag/);
        return true;
      },
    );
  });
});

test("download release verifier explains missing requested release tags", async () => {
  await withServer(makeHandler(), async (baseUrl) => {
    await assert.rejects(
      runVerifierWithArgs(baseUrl, ["--", "--tag=v9.9.9"]),
      (error) => {
        assert.match(error.stderr, /release tag v9\.9\.9 was not found/);
        assert.match(error.stderr, /release-macos\.yml/);
        assert.doesNotMatch(error.stderr, /GET .* failed with 404/);
        return true;
      },
    );
  });
});

test("download release verifier rejects non-DMG asset responses", async () => {
  await withServer(makeHandler({ dmgContentType: "text/html" }), async (baseUrl) => {
    await assert.rejects(
      runVerifier(baseUrl),
      (error) => {
        assert.match(error.stderr, /DMG asset URL returned unexpected content-type/);
        return true;
      },
    );
  });
});

test("download release verifier rejects empty DMG asset responses", async () => {
  await withServer(makeHandler({ dmgContentLength: "0" }), async (baseUrl) => {
    await assert.rejects(
      runVerifier(baseUrl),
      (error) => {
        assert.match(error.stderr, /DMG asset URL returned an empty file/);
        return true;
      },
    );
  });
});

test("download release verifier accepts GH_TOKEN for authenticated GitHub API requests", async () => {
  await withServer(makeHandler({ requireAuth: true }), async (baseUrl) => {
    const { stdout } = await runVerifier(baseUrl, {
      GITHUB_TOKEN: "",
      GH_TOKEN: "test-token",
    });

    assert.match(stdout, /exposes reachable public macOS download assets/);
  });
});

test("download release verifier strips authorization on cross-origin asset redirects", async () => {
  const storageAuthorization = [];
  await withServer((request, response) => {
    storageAuthorization.push(request.headers.authorization);
    makeHandler()(request, response);
  }, async (storageBaseUrl) => {
    await withServer((request, response) => {
      if (
        request.url === "/repos/wlsdks/ontology-atlas/releases?per_page=20" ||
        request.url === "/repos/wlsdks/ontology-atlas/releases/tags/v0.1.0"
      ) {
        const payload = releasePayload(`http://${request.headers.host}`);
        payload[0].draft = true;
        response.writeHead(200, { "Content-Type": "application/json" });
        response.end(JSON.stringify(request.url.includes("/tags/") ? payload[0] : payload));
        return;
      }
      if (request.url?.startsWith("/asset-api/")) {
        response.writeHead(302, {
          Location: `${storageBaseUrl}${request.url.replace("/asset-api/", "/download/")}`,
        });
        response.end();
        return;
      }
      response.writeHead(404);
      response.end("not found");
    }, async (apiBaseUrl) => {
      const { stdout } = await runVerifierWithArgs(
        apiBaseUrl,
        ["--allow-draft", "--tag=v0.1.0"],
        { GITHUB_TOKEN: "test-token", GH_TOKEN: "" },
      );
      assert.match(stdout, /exposes reachable draft macOS download assets/);
    });
  });

  assert.ok(storageAuthorization.length > 0, "redirect target was never requested");
  assert.deepEqual(storageAuthorization, storageAuthorization.map(() => undefined));
});

test("download release verifier can validate draft assets before publishing", async () => {
  await withServer(makeHandler(), async (baseUrl) => {
    const payload = releasePayload(baseUrl);
    payload[0].draft = true;
    await withServer((request, response) => {
      if (request.url === "/repos/wlsdks/ontology-atlas/releases?per_page=20") {
        response.writeHead(200, { "Content-Type": "application/json" });
        response.end(JSON.stringify(payload));
        return;
      }
      makeHandler()(request, response);
    }, async (draftBaseUrl) => {
      const { stdout } = await execFileAsync(
        process.execPath,
        ["scripts/download/check-macos-download-release.mjs", "--allow-draft"],
        {
          cwd: process.cwd(),
          encoding: "utf8",
          env: {
            ...process.env,
            OATLAS_GITHUB_API_BASE: draftBaseUrl,
            GITHUB_TOKEN: "test-token",
          },
        },
      );

      assert.match(stdout, /exposes reachable draft macOS download assets/);
    });
  });
});

test("download release verifier finds a tagged draft on a later bounded release page", async () => {
  await withServer(makeHandler(), async (baseUrl) => {
    const payload = releasePayload(baseUrl);
    payload[0].draft = true;
    await withServer((request, response) => {
      if (request.url === "/repos/wlsdks/ontology-atlas/releases/tags/v0.1.0") {
        response.writeHead(404, { "Content-Type": "application/json" });
        response.end(JSON.stringify({ message: "Not Found" }));
        return;
      }
      if (request.url === "/repos/wlsdks/ontology-atlas/releases?per_page=20&page=1") {
        response.writeHead(200, { "Content-Type": "application/json" });
        response.end(JSON.stringify(Array.from({ length: 20 }, (_, index) => ({
          ...payload[0], tag_name: `v0.0.${index}`, body: "x".repeat(20_000),
        }))));
        return;
      }
      if (request.url === "/repos/wlsdks/ontology-atlas/releases?per_page=20&page=2") {
        response.writeHead(200, { "Content-Type": "application/json" });
        response.end(JSON.stringify(payload));
        return;
      }
      makeHandler()(request, response);
    }, async (draftBaseUrl) => {
      const { stdout } = await execFileAsync(
        process.execPath,
        ["scripts/download/check-macos-download-release.mjs", "--tag=v0.1.0", "--allow-draft"],
        {
          cwd: process.cwd(),
          encoding: "utf8",
          env: {
            ...process.env,
            OATLAS_GITHUB_API_BASE: draftBaseUrl,
            GITHUB_TOKEN: "test-token",
          },
        },
      );

      assert.match(stdout, /exposes reachable draft macOS download assets/);
    });
  });
});

test("tagged draft lookup stops after 100 releases when the tag is absent", async () => {
  const pages = [];
  await withServer((request, response) => {
    const url = new URL(request.url, "http://localhost");
    response.setHeader("Content-Type", "application/json");
    if (url.pathname.endsWith("/releases") && url.searchParams.get("per_page") === "20") {
      pages.push(Number(url.searchParams.get("page")));
      response.end(JSON.stringify(Array.from({ length: 20 }, () => ({ tag_name: "v0.0.1", draft: true }))));
      return;
    }
    response.writeHead(404);
    response.end(JSON.stringify({ message: "Not Found" }));
  }, async (baseUrl) => {
    await assert.rejects(runVerifierWithArgs(baseUrl, ["--tag=v0.1.0", "--allow-draft"]));
  });
  assert.deepEqual(pages, [1, 2, 3, 4, 5]);
});

test("download release verifier reports rate limits without a stack trace", async () => {
  await withServer(makeHandler({ requireAuth: true }), async (baseUrl) => {
    await assert.rejects(
      runVerifier(baseUrl, {
        GITHUB_TOKEN: "",
        GH_TOKEN: "",
      }),
      (error) => {
        assert.match(error.stderr, /Set GITHUB_TOKEN or GH_TOKEN/);
        assert.doesNotMatch(error.stderr, /at IncomingMessage/);
        return true;
      },
    );
  });
});

test("download release verifier refuses a release GitHub marks as a pre-release, even when named by tag", async () => {
  await withServer(makeHandler(), async (baseUrl) => {
    const payload = releasePayload(baseUrl);
    payload[0].draft = true;
    payload[0].prerelease = true;
    await withServer((request, response) => {
      if (request.url === "/repos/wlsdks/ontology-atlas/releases/tags/v0.1.0") {
        response.writeHead(404, { "Content-Type": "application/json" });
        response.end(JSON.stringify({ message: "Not Found" }));
        return;
      }
      if (request.url === "/repos/wlsdks/ontology-atlas/releases?per_page=20&page=1") {
        response.writeHead(200, { "Content-Type": "application/json" });
        response.end(JSON.stringify(payload));
        return;
      }
      makeHandler()(request, response);
    }, async (draftBaseUrl) => {
      await assert.rejects(
        execFileAsync(
          process.execPath,
          ["scripts/download/check-macos-download-release.mjs", "--tag=v0.1.0", "--allow-draft"],
          {
            cwd: process.cwd(),
            encoding: "utf8",
            env: {
              ...process.env,
              OATLAS_GITHUB_API_BASE: draftBaseUrl,
              GITHUB_TOKEN: "test-token",
            },
          },
        ),
        (error) => {
          assert.match(error.stderr, /marked as a pre-release on GitHub/);
          return true;
        },
      );
    });
  });
});

test("download release verifier skips a newer pre-release when it picks the current release", async () => {
  await withServer(makeHandler(), async (baseUrl) => {
    const stable = releasePayload(baseUrl)[0];
    const newer = { ...stable, tag_name: "v0.2.0", prerelease: true, assets: [] };
    await withServer((request, response) => {
      if (request.url === "/repos/wlsdks/ontology-atlas/releases?per_page=20") {
        response.writeHead(200, { "Content-Type": "application/json" });
        response.end(JSON.stringify([newer, stable]));
        return;
      }
      makeHandler()(request, response);
    }, async (listBaseUrl) => {
      const { stdout } = await runVerifier(listBaseUrl);

      assert.match(stdout, /wlsdks\/ontology-atlas v0\.1\.0 exposes reachable public/);
    });
  });
});

test("download release verifier has no flag that accepts a pre-release", async () => {
  await withServer(makeHandler(), async (baseUrl) => {
    await assert.rejects(runVerifierWithArgs(baseUrl, ["--allow-prerelease"]), (error) => {
      assert.match(error.stderr, /unknown argument: --allow-prerelease/);
      return true;
    });
  });
});

/**
 * `latest.json` is a file the DMG check never opened. The app finds updates
 * through it alone, and when it is wrong the app shows "you are up to date" instead
 * of an error — the user never finds out. `--require-updater` actually opens that
 * path at release time.
 */
const archiveNames = {
  "darwin-aarch64": "ontology-atlas_0.1.0_aarch64.app.tar.gz",
};

function updaterAssets(names = Object.values(archiveNames)) {
  return names.flatMap((name) => [
    { name, body: "archive" },
    { name: `${name}.sig`, body: "signature" },
  ]);
}

function updaterManifest(platforms) {
  return {
    version: "0.1.0",
    notes: "",
    pub_date: "2026-07-27T00:00:00Z",
    platforms:
      platforms ??
      Object.fromEntries(
        Object.entries(archiveNames).map(([platform, name]) => [
          platform,
          {
            signature: `sig-${platform}`,
            url: `https://github.com/wlsdks/ontology-atlas/releases/download/v0.1.0/${name}`,
          },
        ]),
      ),
  };
}

function withUpdater({ manifest = updaterManifest(), archives = updaterAssets() } = {}) {
  return makeHandler({
    extraAssets: [
      ...archives,
      { name: "latest.json", body: JSON.stringify(manifest) },
    ],
  });
}

test("updater gate accepts a manifest whose URLs exist in the release", async () => {
  await withServer(withUpdater(), async (baseUrl) => {
    const { stdout } = await runVerifierWithArgs(baseUrl, ["--tag=v0.1.0", "--require-updater"]);
    assert.match(stdout, /Updater: latest\.json/);
    assert.match(stdout, /ontology-atlas_0\.1\.0_aarch64\.app\.tar\.gz/);
  });
});

test("updater gate refuses a release with no latest.json", async () => {
  await withServer(makeHandler(), async (baseUrl) => {
    await assert.rejects(
      runVerifierWithArgs(baseUrl, ["--tag=v0.1.0", "--require-updater"]),
      (error) => /has no latest\.json asset/.test(error.stderr),
    );
  });
});

test("updater gate refuses a URL that no asset answers", async () => {
  // GitHub replaces spaces in asset names with dots. A manifest that writes the
  // spaced name 404s, and the app reports that as "no update".
  const manifest = updaterManifest({
    "darwin-aarch64": {
      signature: "sig",
      url: "https://github.com/wlsdks/ontology-atlas/releases/download/v0.1.0/Ontology%20Atlas.app.tar.gz",
    },
  });
  await withServer(withUpdater({ manifest }), async (baseUrl) => {
    await assert.rejects(
      runVerifierWithArgs(baseUrl, ["--tag=v0.1.0", "--require-updater"]),
      (error) => /is not pinned to v0\.1\.0 as/.test(error.stderr),
    );
  });
});

test("updater gate refuses a platform key beyond the required ones", async () => {
  const shared = archiveNames["darwin-aarch64"];
  const manifest = updaterManifest({
    "darwin-aarch64": {
      signature: "sig",
      url: `https://github.com/wlsdks/ontology-atlas/releases/download/v0.1.0/${shared}`,
    },
    "darwin-x86_64": {
      signature: "sig",
      url: `https://github.com/wlsdks/ontology-atlas/releases/download/v0.1.0/${shared}`,
    },
  });
  await withServer(withUpdater({ manifest }), async (baseUrl) => {
    await assert.rejects(
      runVerifierWithArgs(baseUrl, ["--tag=v0.1.0", "--require-updater"]),
      (error) => /platforms must be exactly darwin-aarch64; found darwin-aarch64, darwin-x86_64/.test(error.stderr),
    );
  });
});

test("updater gate refuses the right path on a foreign host", async () => {
  const manifest = updaterManifest({
    "darwin-aarch64": {
      signature: "sig",
      url: `https://github.example/wlsdks/ontology-atlas/releases/download/v0.1.0/${archiveNames["darwin-aarch64"]}`,
    },
  });
  await withServer(withUpdater({ manifest }), async (baseUrl) => {
    await assert.rejects(
      runVerifierWithArgs(baseUrl, ["--tag=v0.1.0", "--require-updater"]),
      (error) => /is not pinned to v0\.1\.0 as https:\/\/github\.com\//.test(error.stderr),
    );
  });
});

test("updater gate refuses an archive whose .sig never uploaded", async () => {
  const archives = updaterAssets().filter((asset) => !asset.name.endsWith(".sig"));
  await withServer(withUpdater({ archives }), async (baseUrl) => {
    await assert.rejects(
      runVerifierWithArgs(baseUrl, ["--tag=v0.1.0", "--require-updater"]),
      (error) => /refuses unsigned update packages/.test(error.stderr),
    );
  });
});

test("updater gate refuses a URL pinned to another tag", async () => {
  const manifest = updaterManifest({
    "darwin-aarch64": {
      signature: "sig",
      url: `https://github.com/wlsdks/ontology-atlas/releases/latest/download/${archiveNames["darwin-aarch64"]}`,
    },
  });
  await withServer(withUpdater({ manifest }), async (baseUrl) => {
    await assert.rejects(
      runVerifierWithArgs(baseUrl, ["--tag=v0.1.0", "--require-updater"]),
      (error) => /is not pinned to v0\.1\.0/.test(error.stderr),
    );
  });
});

const RELEASE_COMMIT = "0123456789abcdef0123456789abcdef01234567";

test("updater gate with --commit accepts the version that names the release commit", async () => {
  const manifest = { ...updaterManifest(), version: "0.1.0+0123456789ab" };
  await withServer(withUpdater({ manifest }), async (baseUrl) => {
    const { stdout } = await runVerifierWithArgs(baseUrl, ["--tag=v0.1.0", "--require-updater", `--commit=${RELEASE_COMMIT}`]);
    assert.match(stdout, /Updater: latest\.json/);
  });
});

test("updater gate with --commit refuses a version without the commit or with another one", async () => {
  for (const version of ["0.1.0", "0.1.0+fedcba987654"]) {
    const manifest = { ...updaterManifest(), version };
    await withServer(withUpdater({ manifest }), async (baseUrl) => {
      await assert.rejects(
        runVerifierWithArgs(baseUrl, ["--tag=v0.1.0", "--require-updater", `--commit=${RELEASE_COMMIT}`]),
        (error) => /not 0\.1\.0\+0123456789ab: without the release commit/.test(error.stderr),
        version,
      );
    });
  }
});

test("updater gate refuses a manifest whose version is not the release's", async () => {
  for (const version of ["0.1.1+0123456789ab", "0.1.0-beta.1", "0.1.0+build.7", undefined]) {
    const manifest = { ...updaterManifest(), version };
    await withServer(withUpdater({ manifest }), async (baseUrl) => {
      await assert.rejects(
        runVerifierWithArgs(baseUrl, ["--tag=v0.1.0", "--require-updater"]),
        (error) => /latest\.json (says version|updater version)/.test(error.stderr),
        String(version),
      );
    });
  }
});

test("--commit needs --require-updater and a full commit", async () => {
  await withServer(withUpdater(), async (baseUrl) => {
    await assert.rejects(runVerifierWithArgs(baseUrl, ["--tag=v0.1.0", `--commit=${RELEASE_COMMIT}`]), (error) => /needs --require-updater/.test(error.stderr));
    await assert.rejects(runVerifierWithArgs(baseUrl, ["--tag=v0.1.0", "--require-updater", "--commit=0123456789ab"]), (error) => /full lowercase 40-hex/.test(error.stderr));
  });
});

test("the DMG-only path still passes without the updater flag", async () => {
  // Existing callers (gateway verification and so on) do not require the manifest.
  await withServer(makeHandler(), async (baseUrl) => {
    const { stdout } = await runVerifierWithArgs(baseUrl, ["--tag=v0.1.0"]);
    assert.doesNotMatch(stdout, /Updater:/);
  });
});

/**
 * Once a release carries the Linux packages, it carries all three with checksums and signatures,
 * and its feed names each installer under its own key. A release without them, as every release
 * before Linux, keeps the macOS-only feed.
 */
const linuxNames = {
  "linux-x86_64-appimage": "ontology-atlas_0.1.0_amd64.AppImage",
  "linux-x86_64-deb": "ontology-atlas_0.1.0_amd64.deb",
  "linux-x86_64-rpm": "ontology-atlas-0.1.0-1.x86_64.rpm",
};

function linuxAssets(names = Object.values(linuxNames), { signed = true } = {}) {
  return names.flatMap((name) => {
    const body = `package bytes of ${name}`;
    const digest = crypto.createHash("sha256").update(body).digest("hex");
    return [
      { name, body },
      { name: `${name}.sha256`, body: `${digest}  ${name}\n` },
      ...(signed ? [{ name: `${name}.sig`, body: "signature" }] : []),
    ];
  });
}

function fourKeyManifest() {
  const manifest = updaterManifest();
  for (const [platform, name] of Object.entries(linuxNames)) {
    manifest.platforms[platform] = {
      signature: `sig-${platform}`,
      url: `https://github.com/wlsdks/ontology-atlas/releases/download/v0.1.0/${name}`,
    };
  }
  return manifest;
}

function withLinux({ manifest = fourKeyManifest(), linux = linuxAssets() } = {}) {
  return makeHandler({
    extraAssets: [...updaterAssets(), ...linux, { name: "latest.json", body: JSON.stringify(manifest) }],
  });
}

test("a release with the Linux packages passes with the four installer keys", async () => {
  await withServer(withLinux(), async (baseUrl) => {
    const { stdout } = await runVerifierWithArgs(baseUrl, ["--tag=v0.1.0", "--require-updater"]);
    assert.match(stdout, /and Linux packages/);
    for (const name of Object.values(linuxNames)) assert.match(stdout, new RegExp(name.replaceAll(".", "\\.")));
  });
});

test("a release with the Linux packages refuses a feed that misses an installer or adds a bare key", async () => {
  const missing = fourKeyManifest();
  delete missing.platforms["linux-x86_64-rpm"];
  const bare = fourKeyManifest();
  bare.platforms["linux-x86_64"] = bare.platforms["linux-x86_64-appimage"];
  for (const manifest of [missing, bare, updaterManifest()]) {
    await withServer(withLinux({ manifest }), async (baseUrl) => {
      await assert.rejects(
        runVerifierWithArgs(baseUrl, ["--tag=v0.1.0", "--require-updater"]),
        (error) => /platforms must be exactly darwin-aarch64, linux-x86_64-appimage, linux-x86_64-deb, linux-x86_64-rpm/.test(error.stderr),
      );
    });
  }
});

test("a release without Linux packages refuses Linux keys in its feed", async () => {
  await withServer(withUpdater({ manifest: fourKeyManifest() }), async (baseUrl) => {
    await assert.rejects(
      runVerifierWithArgs(baseUrl, ["--tag=v0.1.0", "--require-updater"]),
      (error) => /platforms must be exactly darwin-aarch64; found darwin-aarch64, linux-x86_64-appimage/.test(error.stderr),
    );
  });
});

test("a release with part of the Linux set, or a package without its signature, is refused", async () => {
  const partial = linuxAssets(Object.values(linuxNames).slice(0, 2));
  await withServer(withLinux({ linux: partial }), async (baseUrl) => {
    await assert.rejects(
      runVerifierWithArgs(baseUrl, ["--tag=v0.1.0"]),
      (error) => /must carry exactly the three Linux packages/.test(error.stderr),
    );
  });
  await withServer(withLinux({ linux: linuxAssets(undefined, { signed: false }) }), async (baseUrl) => {
    await assert.rejects(
      runVerifierWithArgs(baseUrl, ["--tag=v0.1.0"]),
      (error) => /missing ontology-atlas_0\.1\.0_amd64\.AppImage\.sig/.test(error.stderr),
    );
  });
});

test("a Linux package whose bytes do not match its checksum is refused", async () => {
  const linux = linuxAssets().map((asset) =>
    asset.name === linuxNames["linux-x86_64-deb"] ? { ...asset, body: "replaced bytes" } : asset,
  );
  await withServer(withLinux({ linux }), async (baseUrl) => {
    await assert.rejects(
      runVerifierWithArgs(baseUrl, ["--tag=v0.1.0"]),
      (error) => /ontology-atlas_0\.1\.0_amd64\.deb SHA-256 [0-9a-f]{64} does not match/.test(error.stderr),
    );
  });
});

/**
 * A beta release is a GitHub pre-release whose assets carry the plain version and no `latest.json`.
 * `--beta` is the one way to accept it, and it refuses the two states that would let an installed
 * app or `/download` reach it.
 */
const betaTag = "v0.1.0-beta.1";

function betaHandler({ prerelease = true, extraAssets = [] } = {}) {
  const options = {
    tagName: betaTag,
    includeWindows: false,
    extraAssets: [...defaultWindowsAssets("v0.1.0"), ...extraAssets],
  };
  const inner = makeHandler(options);
  return (request, response) => {
    if (request.url === `/repos/wlsdks/ontology-atlas/releases/tags/${betaTag}`) {
      const [release] = releasePayload(
        `http://${request.headers.host}`,
        validChecksum,
        dmgNames,
        betaTag,
        options.extraAssets,
        false,
      );
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ ...release, prerelease }));
      return;
    }
    inner(request, response);
  };
}

test("beta gate accepts a pre-release whose assets carry the plain version and no manifest", async () => {
  await withServer(betaHandler(), async (baseUrl) => {
    const { stdout } = await runVerifierWithArgs(baseUrl, [`--tag=${betaTag}`, "--beta"]);
    assert.match(stdout, /v0\.1\.0-beta\.1 exposes reachable public beta macOS download assets/);
    assert.match(stdout, /Beta: GitHub pre-release with no latest\.json/);
  });
});

test("beta gate refuses a beta release that carries latest.json", async () => {
  const manifest = { name: "latest.json", body: JSON.stringify(updaterManifest()) };
  await withServer(betaHandler({ extraAssets: [manifest] }), async (baseUrl) => {
    await assert.rejects(runVerifierWithArgs(baseUrl, [`--tag=${betaTag}`, "--beta"]), (error) => {
      assert.match(error.stderr, /carries latest\.json\. A beta release never carries the updater manifest/);
      return true;
    });
  });
});

test("beta gate refuses a beta release that is not marked as a pre-release", async () => {
  await withServer(betaHandler({ prerelease: false }), async (baseUrl) => {
    await assert.rejects(runVerifierWithArgs(baseUrl, [`--tag=${betaTag}`, "--beta"]), (error) => {
      assert.match(error.stderr, /is not marked as a pre-release on GitHub\. A beta release must be one/);
      return true;
    });
  });
});

test("beta gate cannot be asked for an updater manifest or a stable tag", async () => {
  await withServer(betaHandler(), async (baseUrl) => {
    await assert.rejects(
      runVerifierWithArgs(baseUrl, [`--tag=${betaTag}`, "--beta", "--require-updater"]),
      (error) => /--beta and --require-updater ask for opposite things/.test(error.stderr),
    );
    await assert.rejects(
      runVerifierWithArgs(baseUrl, ["--tag=v0.1.0", "--beta"]),
      (error) => /--beta needs --tag=vX\.Y\.Z-beta\.N, got v0\.1\.0/.test(error.stderr),
    );
  });
});

test("the stable path refuses a beta tag even when its pre-release flag was cleared", async () => {
  await withServer(betaHandler({ prerelease: false }), async (baseUrl) => {
    await assert.rejects(runVerifierWithArgs(baseUrl, [`--tag=${betaTag}`]), (error) => {
      assert.match(error.stderr, /is a beta release; verify it with --beta/);
      return true;
    });
  });
});
