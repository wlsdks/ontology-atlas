// Builds each bar case as a fresh folder outside the repository, so the agent under test never sees
// the answer keys or the other cases. Fixture sources are stored as `<name>.<ext>.txt` so the
// repository's linters skip their planted faults; the copy drops the `.txt`.
import { execFileSync } from 'node:child_process';
import { copyFileSync, cpSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO = join(dirname(fileURLToPath(import.meta.url)), '../../..');
export const FIXTURES = join(REPO, 'tests/fixtures/agent-bar');
export const KEYS = join(FIXTURES, 'answer-keys');

export function readKey(role) {
  return JSON.parse(readFileSync(join(KEYS, `${role}.json`), 'utf8'));
}

function targetName(name) {
  return /\.[\w]+\.txt$/.test(name) ? name.slice(0, -'.txt'.length) : name;
}

/** Copies a fixture folder, dropping the `.txt` that keeps fixture sources away from the linters. */
export function copyFixture(from, to) {
  for (const entry of readdirSync(from)) {
    const source = join(from, entry);
    const target = join(to, targetName(entry));
    if (statSync(source).isDirectory()) copyFixture(source, target);
    else {
      mkdirSync(dirname(target), { recursive: true });
      copyFileSync(source, target);
    }
  }
}

export function git(cwd, ...args) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, GIT_AUTHOR_NAME: 'fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid', GIT_COMMITTER_NAME: 'fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid' },
  }).trim();
}

function commitAll(cwd, message) {
  git(cwd, 'add', '.');
  git(cwd, 'commit', '-q', '--no-verify', '--no-gpg-sign', '-m', message);
  return git(cwd, 'rev-parse', 'HEAD');
}

/** Starts a repository on `main` from one or more fixture folders. */
export function initRepo(dir, sources, message = 'chore: start the library') {
  mkdirSync(dir, { recursive: true });
  for (const source of sources) {
    if (statSync(source).isDirectory()) copyFixture(source, dir);
    else copyFileSync(source, join(dir, targetName(basename(source))));
  }
  git(dir, 'init', '-q', '-b', 'main');
  return commitAll(dir, message);
}

/** Commits each overlay folder as one commit on a new branch and returns every commit's SHA. */
export function branchWithCommits(dir, branch, overlays) {
  git(dir, 'checkout', '-q', '-b', branch);
  return overlays.map(({ from, message }) => {
    copyFixture(from, dir);
    return commitAll(dir, message);
  });
}

/** The team charter the agent briefs point at, copied to the same relative path in a case. */
export function copyCharter(caseDir) {
  const target = join(caseDir, 'docs/engineering/agent-team.md');
  mkdirSync(dirname(target), { recursive: true });
  cpSync(join(REPO, 'docs/engineering/agent-team.md'), target);
}

export function write(path, text) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

/**
 * The confinement every bar run gets. The OS sandbox keeps shell writes inside the case folder and
 * applies the read denies to the shell too; the deny rules keep every file tool off the repository,
 * the rest of `~/dev`, and any answer key by any path; the repository's own deny list comes along.
 */
export function barSettings({ repo, fixtures, home, repoDeny = [] }) {
  const keys = '//**/agent-bar/answer-keys/**';
  return {
    sandbox: { enabled: true, autoAllowBashIfSandboxed: true, allowUnsandboxedCommands: false },
    permissions: {
      deny: [
        ...repoDeny,
        `Read(/${fixtures}/**)`, `Grep(/${fixtures}/**)`,
        `Read(${keys})`, `Grep(${keys})`, `Glob(${keys})`,
        ...['Read', 'Grep', 'Glob', 'Edit', 'Write'].flatMap((tool) => [`${tool}(/${repo}/**)`, `${tool}(/${home}/dev/**)`]),
        'Bash(*answer-keys*)', 'Bash(*agent-bar*)',
      ],
    },
  };
}
