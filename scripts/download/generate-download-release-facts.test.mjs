import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const SCRIPT = path.resolve('scripts/download/generate-download-release-facts.mjs');
const WINDOWS_NAME = 'ontology-atlas_1.2.3_windows_x64-setup.exe';
const DMG_NAME = 'ontology-atlas_1.2.3_aarch64.dmg';
/** The three Linux files under their public names, each with its id, size and the hash its `.sha256` holds. */
const LINUX_FILES = [
  { id: 3, format: 'deb', name: 'ontology-atlas_1.2.3_amd64.deb', size: 30, hash: 'c'.repeat(64) },
  { id: 4, format: 'rpm', name: 'ontology-atlas-1.2.3-1.x86_64.rpm', size: 40, hash: 'd'.repeat(64) },
  { id: 5, format: 'appimage', name: 'ontology-atlas_1.2.3_amd64.AppImage', size: 50, hash: 'e'.repeat(64) },
];

function fakeReleaseRoot(
  windowsChecksumFilename,
  {
    dmgName = DMG_NAME,
    dmgDownloadUrl = 'https://example.invalid/dmg',
    releaseUrl = 'https://example.invalid/release',
    prerelease = false,
    releaseList = [{ tag_name: 'v1.2.3', draft: false, prerelease: false }],
    // GitHub's answer to a build-record lookup per digest: 'recorded', 'none' (its 404) or 'error'.
    buildRecords = {},
    // Linux files the release carries, each with the `.sha256` and GitHub digest beside it.
    linuxFiles = [],
  } = {},
) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-release-facts-'));
  const bin = path.join(root, 'bin');
  fs.mkdirSync(bin, { recursive: true });
  fs.mkdirSync(path.join(root, 'src/views/download/model'), { recursive: true });
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ version: '1.2.3' }));

  const release = {
    draft: false,
    prerelease,
    published_at: '2026-08-17T00:00:00Z',
    html_url: releaseUrl,
    assets: [
      { id: 1, name: dmgName, size: 10, browser_download_url: dmgDownloadUrl },
      { id: 101, name: `${dmgName}.sha256`, size: 100, browser_download_url: 'https://example.invalid/dmg.sha256' },
      { id: 2, name: WINDOWS_NAME, size: 20, browser_download_url: 'https://example.invalid/exe' },
      { id: 102, name: `${WINDOWS_NAME}.sha256`, size: 100, browser_download_url: 'https://example.invalid/exe.sha256' },
      ...linuxFiles.flatMap((file) => [
        {
          id: file.id,
          name: file.name,
          size: file.size,
          ...(file.withoutDigest ? {} : { digest: `sha256:${file.digest ?? file.hash}` }),
          browser_download_url: `https://example.invalid/${file.name}`,
        },
        ...(file.withoutChecksum
          ? []
          : [{ id: file.id + 100, name: `${file.name}.sha256`, size: 100, browser_download_url: `https://example.invalid/${file.name}.sha256` }]),
        { id: file.id + 200, name: `${file.name}.sig`, size: 400, browser_download_url: `https://example.invalid/${file.name}.sig` },
      ]),
    ],
  };
  const checksumBodies = Object.fromEntries(
    linuxFiles.map((file) => [file.id + 100, `${file.hash}  ${file.checksumName ?? file.name}\n`]),
  );
  const fakeGh = `#!/usr/bin/env node
const request = process.argv.slice(2).join(' ');
const checksumBodies = ${JSON.stringify(checksumBodies)};
const assetId = request.match(/\\/assets\\/(\\d+)\\b/)?.[1];
if (request.includes('/releases?per_page=')) {
  // The release list, newest first, from which --check picks the newest stable release.
  process.stdout.write(${JSON.stringify(JSON.stringify(releaseList))});
} else if (request.includes('/releases/tags/')) {
  process.stdout.write(${JSON.stringify(JSON.stringify(release))});
} else if (request.includes('/attestations/sha256:')) {
  const answer = ${JSON.stringify(JSON.stringify(buildRecords))};
  const state = JSON.parse(answer)[request.match(/sha256:([0-9a-f]+)/)[1]] ?? 'none';
  if (state === 'recorded') process.stdout.write('1\\n');
  else {
    process.stderr.write(state === 'none' ? 'gh: Not Found (HTTP 404)' : 'gh: Bad Gateway (HTTP 502)');
    process.exit(1);
  }
} else if (request.includes('/assets/101')) {
  process.stdout.write(${'`'}${'a'.repeat(64)}  ${dmgName}\\n${'`'});
} else if (request.includes('/assets/102')) {
  process.stdout.write(${'`'}${'b'.repeat(64)}  ${windowsChecksumFilename}\\n${'`'});
} else if (assetId && Object.hasOwn(checksumBodies, assetId)) {
  process.stdout.write(checksumBodies[assetId]);
} else {
  process.stderr.write('unexpected fake gh request: ' + request);
  process.exit(2);
}
`;
  const ghPath = path.join(bin, 'gh');
  fs.writeFileSync(ghPath, fakeGh, { mode: 0o755 });
  return { root, bin };
}

function runGenerator(root, bin, args = ['--tag=v1.2.3']) {
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: root,
    env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH ?? ''}` },
    encoding: 'utf8',
  });
}

const GENERATED = 'src/views/download/model/macos-release.generated.ts';
const PLATFORMS = 'src/shared/config/site/release-platforms.generated.ts';

/** The generated `LINUX_RELEASE` block, from its declaration to the end of the module. */
function linuxReleaseOf(generated) {
  const start = generated.indexOf('export const LINUX_RELEASE');
  assert.notEqual(start, -1, 'the module declares no LINUX_RELEASE');
  return generated.slice(start);
}

test('rejects a Windows checksum that names a different installer', () => {
  const { root, bin } = fakeReleaseRoot('unrelated.exe');
  try {
    const result = runGenerator(root, bin);

    assert.notEqual(result.status, 0, 'generator accepted a checksum for unrelated.exe');
    assert.match(result.stderr, /checksum file names unrelated\.exe/);
    assert.match(result.stderr, new RegExp(`expected ${WINDOWS_NAME.replaceAll('.', '\\.')}`));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('accepts matching checksum filenames and writes the published facts', () => {
  const { root, bin } = fakeReleaseRoot(WINDOWS_NAME);
  try {
    const result = runGenerator(root, bin);
    assert.equal(result.status, 0, result.stderr);

    const generated = fs.readFileSync(
      path.join(root, 'src/views/download/model/macos-release.generated.ts'),
      'utf8',
    );
    assert.match(generated, new RegExp(WINDOWS_NAME.replaceAll('.', '\\.')));
    assert.ok(generated.includes(`sha256: ${JSON.stringify('b'.repeat(64))}`));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('writes the build record of every file from GitHub, true when recorded and false on its 404', () => {
  const { root, bin } = fakeReleaseRoot(WINDOWS_NAME, { buildRecords: { ['a'.repeat(64)]: 'recorded' } });
  try {
    const result = runGenerator(root, bin);
    assert.equal(result.status, 0, result.stderr);
    const generated = fs.readFileSync(path.join(root, GENERATED), 'utf8');
    assert.match(generated, /downloadUrl: "https:\/\/example\.invalid\/dmg",\n\s+attested: true,/);
    assert.match(generated, /downloadUrl: "https:\/\/example\.invalid\/exe",\n\s+attested: false,/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('writes no build record when the lookup fails, and a check refuses to compare without one', () => {
  const { root, bin } = fakeReleaseRoot(WINDOWS_NAME, { buildRecords: { ['a'.repeat(64)]: 'error' } });
  try {
    const result = runGenerator(root, bin);
    assert.equal(result.status, 0, result.stderr);
    const generated = fs.readFileSync(path.join(root, GENERATED), 'utf8');
    assert.match(generated, /downloadUrl: "https:\/\/example\.invalid\/dmg",\n\s+},/);
    assert.match(result.stderr, /build record for ontology-atlas_1\.2\.3_aarch64\.dmg unreadable/);

    const checked = runGenerator(root, bin, ['--check']);
    assert.equal(checked.status, 1);
    assert.match(checked.stderr, /could not read GitHub's build record for ontology-atlas_1\.2\.3_aarch64\.dmg/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('rejects a macOS asset name whose version field contains executable source', () => {
  const maliciousName = "ontology-atlas_1.2.3'; throw new Error('PWN'); //_aarch64.dmg";
  const { root, bin } = fakeReleaseRoot(WINDOWS_NAME, { dmgName: maliciousName });
  try {
    const result = runGenerator(root, bin);

    assert.notEqual(result.status, 0, 'generator accepted an executable asset-name payload');
    assert.match(result.stderr, /mismatched macOS asset version/);
    assert.equal(
      fs.existsSync(path.join(root, 'src/views/download/model/macos-release.generated.ts')),
      false,
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('serializes release URLs as inert TypeScript string literals', () => {
  const hostileUrl = "https://example.invalid/'; throw new Error('PWN'); //";
  const { root, bin } = fakeReleaseRoot(WINDOWS_NAME, {
    dmgDownloadUrl: hostileUrl,
    releaseUrl: hostileUrl,
  });
  try {
    const result = runGenerator(root, bin);
    assert.equal(result.status, 0, result.stderr);

    const generated = fs.readFileSync(
      path.join(root, 'src/views/download/model/macos-release.generated.ts'),
      'utf8',
    );
    assert.ok(generated.includes(`downloadUrl: ${JSON.stringify(hostileUrl)}`));
    assert.ok(generated.includes(`releaseUrl: ${JSON.stringify(hostileUrl)}`));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

/*
 * ⚠️ `--check` is the half that noticed nothing for two releases.
 *
 * The write half works and always did; what failed was the handoff after it, because the release
 * token cannot push to protected main and nobody compared the committed file with the release it
 * claims to describe. These two cases pin both directions of that comparison, so the gate cannot
 * quietly become a no-op — the failure mode it exists to prevent.
 */
test('--check passes when the committed facts match the newest published release', () => {
  const { root, bin } = fakeReleaseRoot(WINDOWS_NAME);
  try {
    assert.equal(runGenerator(root, bin).status, 0, 'could not write the facts to compare against');

    // No --tag: the check has to find the newest published release by itself.
    const result = runGenerator(root, bin, ['--check']);

    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /release-platforms\.generated\.ts match the published v1\.2\.3/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('--check fails, names both tags, and writes nothing when the committed facts are stale', () => {
  const { root, bin } = fakeReleaseRoot(WINDOWS_NAME);
  try {
    assert.equal(runGenerator(root, bin).status, 0, 'could not write the facts to compare against');
    const generatedPath = path.join(root, GENERATED);
    const current = fs.readFileSync(generatedPath, 'utf8');
    const stale = current.replace(/tag: "v1\.2\.3"/g, 'tag: "v1.2.2"');
    assert.notEqual(stale, current, 'the fixture no longer contains a tag to age');
    fs.writeFileSync(generatedPath, stale);

    const result = runGenerator(root, bin, ['--check']);

    assert.notEqual(result.status, 0, 'the check accepted facts for a release nobody published');
    assert.match(result.stderr, /stale: src\/views\/download\/model\/macos-release\.generated\.ts\n/);
    assert.match(result.stderr, /committed: v1\.2\.2/);
    assert.match(result.stderr, /published: v1\.2\.3/);
    assert.match(result.stderr, /pnpm download:release-facts -- --tag=v1\.2\.3/);
    assert.equal(fs.readFileSync(generatedPath, 'utf8'), stale, '--check wrote to the file');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('refuses a beta tag before reading any release, and writes nothing', () => {
  const { root, bin } = fakeReleaseRoot(WINDOWS_NAME);
  try {
    for (const args of [['--tag=v1.2.3-beta.1'], ['--tag=v1.2.3-beta.1', '--unpublished'], ['--tag=v1.2.3-beta.1', '--check']]) {
      const result = runGenerator(root, bin, args);
      assert.equal(result.status, 1, `${args.join(' ')} exited ${result.status}`);
      assert.match(result.stderr, /v1\.2\.3-beta\.1 is a beta release/);
      assert.doesNotMatch(result.stderr, /unexpected fake gh request/);
    }
    assert.equal(fs.existsSync(path.join(root, GENERATED)), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('refuses a plain tag GitHub marks as a pre-release, and has no flag that accepts one', () => {
  const { root, bin } = fakeReleaseRoot(WINDOWS_NAME, { prerelease: true });
  try {
    const refused = runGenerator(root, bin);
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /is a GitHub pre-release/);

    const flagged = runGenerator(root, bin, ['--tag=v1.2.3', '--allow-prerelease']);
    assert.equal(flagged.status, 1);
    assert.match(flagged.stderr, /unknown argument: --allow-prerelease/);
    assert.equal(fs.existsSync(path.join(root, GENERATED)), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('--check compares with the newest stable release and ignores a newer beta', () => {
  for (const newer of [
    { tag_name: 'v1.3.0-beta.1', draft: false, prerelease: true },
    { tag_name: 'v1.3.0-beta.2', draft: false, prerelease: false },
    { tag_name: 'v1.3.0', draft: false, prerelease: true },
    { tag_name: 'v1.3.0', draft: true, prerelease: false },
  ]) {
    const { root, bin } = fakeReleaseRoot(WINDOWS_NAME, {
      releaseList: [newer, { tag_name: 'v1.2.3', draft: false, prerelease: false }],
    });
    try {
      assert.equal(runGenerator(root, bin).status, 0, 'could not write the facts to compare against');
      const result = runGenerator(root, bin, ['--check']);
      assert.equal(result.status, 0, `${JSON.stringify(newer)}: ${result.stderr}`);
      assert.match(result.stdout, /release-platforms\.generated\.ts match the published v1\.2\.3/);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  }
});

test('writes the three Linux files with their size, published hash and build record, and says Linux shipped', () => {
  const { root, bin } = fakeReleaseRoot(WINDOWS_NAME, {
    linuxFiles: LINUX_FILES,
    buildRecords: { ['c'.repeat(64)]: 'recorded', ['e'.repeat(64)]: 'error' },
  });
  try {
    const result = runGenerator(root, bin);
    assert.equal(result.status, 0, result.stderr);

    const linux = linuxReleaseOf(fs.readFileSync(path.join(root, GENERATED), 'utf8'));
    assert.match(linux, /published: true,/);
    const formats = [...linux.matchAll(/format: "(\w+)"/g)].map((match) => match[1]);
    assert.deepEqual(formats, ['deb', 'rpm', 'appimage']);
    for (const file of LINUX_FILES) {
      assert.ok(linux.includes(`fileName: ${JSON.stringify(file.name)}`), `${file.name} is missing`);
      assert.ok(linux.includes(`sizeBytes: ${file.size},\n      sha256: ${JSON.stringify(file.hash)},`), `${file.name} lost its size or hash`);
    }
    assert.match(linux, /amd64\.deb",\n\s+attested: true,/);
    assert.match(linux, /x86_64\.rpm",\n\s+attested: false,/);
    assert.match(linux, /amd64\.AppImage",\n\s+},/);
    assert.match(fs.readFileSync(path.join(root, PLATFORMS), 'utf8'), /export const LINUX_SHIPPED: boolean = true;/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('a release with no Linux files writes an unpublished Linux release and says Linux did not ship', () => {
  const { root, bin } = fakeReleaseRoot(WINDOWS_NAME);
  try {
    const result = runGenerator(root, bin);
    assert.equal(result.status, 0, result.stderr);

    const linux = linuxReleaseOf(fs.readFileSync(path.join(root, GENERATED), 'utf8'));
    assert.match(linux, /published: false,/);
    assert.match(linux, /assets: \[\],/);
    assert.match(fs.readFileSync(path.join(root, PLATFORMS), 'utf8'), /export const LINUX_SHIPPED: boolean = false;/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('refuses a release that carries one or two of the three Linux files, and writes nothing', () => {
  for (const linuxFiles of [[LINUX_FILES[0]], [LINUX_FILES[1]], [LINUX_FILES[0], LINUX_FILES[2]], [LINUX_FILES[1], LINUX_FILES[2]]]) {
    const { root, bin } = fakeReleaseRoot(WINDOWS_NAME, { linuxFiles });
    try {
      const result = runGenerator(root, bin);
      const carried = linuxFiles.map((file) => file.name).join(', ');
      assert.equal(result.status, 1, `accepted a partial Linux set: ${carried}`);
      assert.match(result.stderr, new RegExp(`carries ${linuxFiles.length} of the 3 Linux files`));
      assert.equal(fs.existsSync(path.join(root, GENERATED)), false, `wrote facts for ${carried}`);
      assert.equal(fs.existsSync(path.join(root, PLATFORMS)), false, `wrote the platforms flag for ${carried}`);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  }
});

test('refuses a Linux file whose published hash differs from the digest GitHub holds for it', () => {
  const tampered = LINUX_FILES.map((file) => (file.format === 'rpm' ? { ...file, digest: 'f'.repeat(64) } : file));
  const { root, bin } = fakeReleaseRoot(WINDOWS_NAME, { linuxFiles: tampered });
  try {
    const result = runGenerator(root, bin);
    assert.equal(result.status, 1, 'accepted a .sha256 that does not describe the uploaded file');
    assert.match(result.stderr, /ontology-atlas-1\.2\.3-1\.x86_64\.rpm\.sha256 says d{64}, but GitHub's digest/);
    assert.equal(fs.existsSync(path.join(root, GENERATED)), false);
    assert.equal(fs.existsSync(path.join(root, PLATFORMS)), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('refuses a Linux file GitHub holds no digest for, and writes nothing', () => {
  const undigested = LINUX_FILES.map((file) => (file.format === 'appimage' ? { ...file, withoutDigest: true } : file));
  const { root, bin } = fakeReleaseRoot(WINDOWS_NAME, { linuxFiles: undigested });
  try {
    const result = runGenerator(root, bin);
    assert.equal(result.status, 1, 'accepted a Linux file whose .sha256 nothing can check');
    assert.match(result.stderr, /GitHub holds no sha256 digest for ontology-atlas_1\.2\.3_amd64\.AppImage/);
    assert.equal(fs.existsSync(path.join(root, GENERATED)), false);
    assert.equal(fs.existsSync(path.join(root, PLATFORMS)), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('refuses a Linux checksum file that names a different package', () => {
  const misnamed = LINUX_FILES.map((file) => (file.format === 'deb' ? { ...file, checksumName: 'other.deb' } : file));
  const { root, bin } = fakeReleaseRoot(WINDOWS_NAME, { linuxFiles: misnamed });
  try {
    const result = runGenerator(root, bin);
    assert.equal(result.status, 1, 'accepted a checksum for other.deb');
    assert.match(result.stderr, /checksum file names other\.deb/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('refuses a Linux file from another version and one without its .sha256 beside it', () => {
  const cases = [
    {
      linuxFiles: LINUX_FILES.map((file) =>
        file.format === 'appimage' ? { ...file, name: 'ontology-atlas_1.2.2_amd64.AppImage' } : file,
      ),
      message: /mismatched Linux asset version: ontology-atlas_1\.2\.2_amd64\.AppImage/,
    },
    {
      linuxFiles: LINUX_FILES.map((file) => (file.format === 'deb' ? { ...file, withoutChecksum: true } : file)),
      message: /has ontology-atlas_1\.2\.3_amd64\.deb but no ontology-atlas_1\.2\.3_amd64\.deb\.sha256 beside it/,
    },
  ];
  for (const { linuxFiles, message } of cases) {
    const { root, bin } = fakeReleaseRoot(WINDOWS_NAME, { linuxFiles });
    try {
      const result = runGenerator(root, bin);
      assert.equal(result.status, 1, result.stdout);
      assert.match(result.stderr, message);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  }
});

test('--check compares the Linux-shipped flag too and fails when only it is stale', () => {
  const { root, bin } = fakeReleaseRoot(WINDOWS_NAME, { linuxFiles: LINUX_FILES });
  try {
    assert.equal(runGenerator(root, bin).status, 0, 'could not write the facts to compare against');
    const matched = runGenerator(root, bin, ['--check']);
    assert.equal(matched.status, 0, matched.stderr);
    assert.match(matched.stdout, /3 Linux asset\(s\)/);

    const platformsPath = path.join(root, PLATFORMS);
    fs.writeFileSync(platformsPath, fs.readFileSync(platformsPath, 'utf8').replace('= true;', '= false;'));
    const result = runGenerator(root, bin, ['--check']);
    assert.equal(result.status, 1, 'the check accepted a flag that says Linux did not ship');
    assert.match(result.stderr, /stale: src\/shared\/config\/site\/release-platforms\.generated\.ts\n/);
    assert.doesNotMatch(result.stderr, /stale: src\/views\/download\/model\/macos-release\.generated\.ts/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
