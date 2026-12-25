import assert from 'node:assert/strict';
import { access, cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { after, before, describe, it } from 'node:test';

import { checkCommitMessage, formatRejection } from '../../.githooks/commit-msg-language.mjs';
import { runWithInput, spawnWithInput } from '../lib/spawn-with-input.mjs';

/** Hook processes running at once: a hook is a chain of short programs, and a table of spellings is long. */
const AT_ONCE = 4;

/** Runs a hook file as its host does, one JSON payload on its input. */
const runHook = (hook, payload, { env = {} } = {}) =>
  runWithInput('bash', [hook], { input: typeof payload === 'string' ? payload : JSON.stringify(payload), env: { ...process.env, ...env } });

/** `check` over every item, `AT_ONCE` at a time; the first failure is thrown. */
async function eachOf(items, check) {
  assert.ok(items.length > 0, 'nothing to check');
  const waiting = [...items];
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    while (waiting.length) await check(waiting.shift());
  }));
}

const shellCall = (command) => (typeof command === 'string' ? { tool_name: 'Bash', tool_input: { command } } : command);

/** The reason a guard gives for refusing a call, or null when it lets the call run. Only the guard runs, never the command. */
async function refusalOf(hook, command, options) {
  const result = await runHook(hook, shellCall(command), options);
  assert.equal(result.status, 0, `${hook}: ${result.stderr}`);
  if (result.stdout === '') return null;
  const { permissionDecision, permissionDecisionReason } = JSON.parse(result.stdout).hookSpecificOutput;
  assert.equal(permissionDecision, 'deny');
  return permissionDecisionReason;
}
const refusesEach = (hook, commands, reason) => eachOf(commands, async (command) =>
  assert.match((await refusalOf(hook, command)) ?? 'ran', reason, `${hook}: ${JSON.stringify(command)}`));
const runsEach = (hook, commands) => eachOf(commands, async (command) =>
  assert.equal(await refusalOf(hook, command), null, `${hook}: ${JSON.stringify(command)}`));

const HOOK_CONFIGS = [
  {
    name: 'Claude Code',
    publishHook: '.claude/hooks/block-npm-publish.sh',
    settingsFile: '.claude/settings.json',
    expectedCommands: [
      '"${CLAUDE_PROJECT_DIR:-.}/.claude/hooks/block-generated-edit.sh"',
      '"${CLAUDE_PROJECT_DIR:-.}/.claude/hooks/block-manual-landing.sh"',
      '"${CLAUDE_PROJECT_DIR:-.}/.claude/hooks/block-npm-publish.sh"',
      // The shell, WebFetch, and an MCP tool that opens a page.
      '"${CLAUDE_PROJECT_DIR:-.}/.claude/hooks/block-refused-source.sh"',
      '"${CLAUDE_PROJECT_DIR:-.}/.claude/hooks/block-refused-source.sh"',
      '"${CLAUDE_PROJECT_DIR:-.}/.claude/hooks/block-refused-source.sh"',
      '"${CLAUDE_PROJECT_DIR:-.}/.claude/hooks/block-unsafe-git.sh"',
      '"${CLAUDE_PROJECT_DIR:-.}/.claude/hooks/fast-sensor.sh"',
      // Once: a matcher-less SessionStart also fires for the `compact` source,
      // and PreCompact stdout never reaches the model.
      '"${CLAUDE_PROJECT_DIR:-.}/.claude/hooks/inject-ontology-summary.sh"',
      '"${CLAUDE_PROJECT_DIR:-.}/.claude/hooks/main-health.sh"',
      '"${CLAUDE_PROJECT_DIR:-.}/.claude/hooks/session-length.sh"',
    ],
    expectedPreToolMatchers: ['Bash', 'Edit|Write|MultiEdit|NotebookEdit', 'WebFetch', '^mcp__.*(?:fetch|navigate|browse|scrape|crawl)'],
  },
  {
    name: 'Codex',
    publishHook: '.codex/hooks/block-npm-publish.sh',
    settingsFile: '.codex/hooks.json',
    expectedCommands: [
      'bash .codex/hooks/block-generated-edit.sh',
      // The landing guard, in all three shell matcher groups. Counted, not
      // named once, so a missing group fails here.
      'bash .codex/hooks/block-manual-landing.sh',
      'bash .codex/hooks/block-manual-landing.sh',
      'bash .codex/hooks/block-manual-landing.sh',
      'bash .codex/hooks/block-npm-publish.sh',
      'bash .codex/hooks/block-npm-publish.sh',
      'bash .codex/hooks/block-npm-publish.sh',
      'bash .codex/hooks/block-refused-source.sh',
      'bash .codex/hooks/block-refused-source.sh',
      'bash .codex/hooks/block-refused-source.sh',
      'bash .codex/hooks/block-secret-read.sh',
      'bash .codex/hooks/block-secret-read.sh',
      'bash .codex/hooks/block-secret-read.sh',
      'bash .codex/hooks/block-unsafe-git.sh',
      'bash .codex/hooks/block-unsafe-git.sh',
      'bash .codex/hooks/block-unsafe-git.sh',
      'bash .codex/hooks/fast-sensor.sh',
      // Once: Codex PreCompact/PostCompact output carries no model context.
      'bash .codex/hooks/inject-ontology-summary.sh',
      'bash .codex/hooks/main-health.sh',
    ],
    expectedPreToolMatchers: [
      'Bash',
      'Edit|Write|MultiEdit|NotebookEdit|apply_patch|functions.apply_patch',
      'exec_command',
      'functions.exec_command',
    ],
  },
];

describe('agent hooks', () => {
  it('keeps configured hook commands present and executable', async () => {
    for (const config of HOOK_CONFIGS) {
      const settings = JSON.parse(await readFile(config.settingsFile, 'utf8'));
      const commands = configuredHookCommands(settings);

      assert.deepEqual(commands.sort(), config.expectedCommands, config.name);
      assert.deepEqual(
        configuredPreToolMatchers(settings).sort(),
        config.expectedPreToolMatchers,
        `${config.name}: PreToolUse matcher coverage`,
      );

      for (const command of commands) {
        await access(executablePathFromHookCommand(command), constants.X_OK);
      }
    }
  });

  it('keeps one implementation per shared hook: each Codex entry only runs the Claude script', async () => {
    const { readdir } = await import('node:fs/promises');
    const codexOnly = new Set(['block-secret-read.sh']);
    const entries = (await readdir('.codex/hooks')).filter((name) => name.endsWith('.sh') && !codexOnly.has(name));
    assert.ok(entries.length >= 5, 'no Codex entries found; this sweep would pass vacuously');
    for (const name of entries) {
      const code = (await readFile(`.codex/hooks/${name}`, 'utf8'))
        .split('\n')
        .filter((line) => line.trim() && !line.startsWith('#'));
      // Exactly this, so what the Claude script does with a call is what the Codex entry does: the
      // tables below give each spelling to the Claude script, and each Codex guard a refusal and a pass.
      assert.deepEqual(code, [
        'here="${BASH_SOURCE[0]%/*}"; [[ "$here" == "${BASH_SOURCE[0]}" ]] && here=.',
        'unset CLAUDE_PROJECT_DIR',
        `ATLAS_HOOK_ENTRY=.codex/hooks/${name} exec bash "$here/../../.claude/hooks/${name}"`,
      ], `.codex/hooks/${name} carries its own logic or runs another file; put it in .claude/hooks/${name}`);
      await access(`.claude/hooks/${name}`, constants.R_OK);
    }
  });

  it('blocks publish commands at shell command boundaries', async () => {
    const [claude, codex] = HOOK_CONFIGS;
    await refusesEach(claude.publishHook, [
      'npm publish',
      'cd mcp && npm publish',
      'echo ok\nnpm publish',
      'pnpm publish --access public',
      'echo ok; yarn publish',
      { tool_name: 'functions.exec_command', tool_input: { cmd: 'pnpm publish --access public' } },
      'pnpm --dir mcp publish',
      'pnpm -C mcp publish',
      'npm --prefix mcp publish',
      'bun publish',
      '(cd mcp; npm publish)',
      'env NPM_CONFIG_TAG=next npm publish',
      'NPM_TOKEN=x sudo -u root npm publish',
      'npx -y npm@10 publish',
      "bash -lc 'cd mcp && pnpm publish'",
      'echo "$(npm publish)"',
      "npm publish 'unbalanced",
      'npm pu',
      'npm pub',
      'npm publ --access public',
      'npm publi',
      'npm publis',
      'npm exec -- npm pub',
      'pnpm exec npm pub',
      // A comment, a quoted `<<` and a here-string end where the shell ends them.
      'echo ok # note\nnpm publish',
      'echo "a <<EOF"\nnpm publish',
      'cat <<<EOF\nnpm publish',
      // A loop, a wrapper no list names, and a here-document a shell or the shell itself runs.
      'for a in b; do npm publish; done',
      'timeout 60 npm publish',
      "bash <<'EOF'\nnpm publish\nEOF",
      'cat <<EOF\n$(npm publish)\nEOF',
      // A shifted number is no here-document.
      'x=$((1<<2))\nnpm publish',
      '((n = 1 << 4))\nnpm publish --access public',
      // Nor are two arrows inside `${…}`.
      'echo ${x#*<<}\nnpm publish\n}',
    ], /^npm publish guard: A package publish/);
    await refusesEach(claude.publishHook, ['npm pack', 'npm pa', 'npm pac'], /^npm publish guard: 'npm pack'/);
    await refusesEach(codex.publishHook, [
      'cd mcp && npm publish',
      { tool_name: 'functions.exec_command', tool_input: { cmd: 'pnpm publish --access public' } },
    ], /^npm publish guard/);
  });

  it('allows read-only package commands and non-Bash tools', async () => {
    const [claude, codex] = HOOK_CONFIGS;
    await runsEach(claude.publishHook, [
      'npm pack --dry-run',
      'npm whoami && npm view ontology-atlas-mcp',
      'cat <<EOF\nnpm publish\nEOF',
      { tool_name: 'Read', tool_input: { command: 'npm publish' } },
      'git commit -m "npm publish"',
      'echo npm publish && rg "pnpm publish" docs',
      'pnpm vitest run scripts/publish.test.mjs',
      'npm pa --dry-run && npm view publisher && npm run build',
    ]);
    await runsEach(codex.publishHook, [{ tool_name: 'exec_command', tool_input: { cmd: 'npm pack --dry-run' } }]);
  });

  /**
   * Each command goes round `pnpm pr:land`: its checks on the trial merge, or its single CI run.
   */
  const [LANDING, CODEX_LANDING] = ['.claude/hooks/block-manual-landing.sh', '.codex/hooks/block-manual-landing.sh'];

  it('refuses landing a pull request by hand', async () => {
    // A refusal that does not name the replacement is a wall, not a gate.
    const refused = (command) => new RegExp(`^merge guard: \`${command}[^]*pnpm pr:land`);
    await refusesEach(LANDING, [
      'gh pr merge 1',
      'gh pr merge 1572 --squash --delete-branch',
      'cd /repo && gh pr merge 12 --admin',
      'echo ok\ngh pr merge 3',
      'pnpm pr:land 1 && gh pr merge 2',
      'gh api -X PUT repos/o/r/pulls/12/merge -f merge_method=squash',
      { tool_name: 'functions.exec_command', tool_input: { cmd: 'gh pr merge 3' } },
      'gh -R o/r pr merge 1',
      'gh pr -R o/r merge 1',
      'gh pr --repo=o/r merge 1',
      'gh pr "merge" 1',
      "bash -lc 'gh pr merge 1'",
      'gh \\\n  pr merge 1',
      'gh api -X PUT "repos/o/r/pulls/$N/merge"',
    ], refused('gh pr merge'));
    await refusesEach(LANDING, [
      'gh pr update-branch 1572',
      'gh pr -R o/r update-branch 1572',
      'gh api -X PUT repos/o/r/pulls/12/update-branch',
    ], refused('gh pr update-branch'));
    await refusesEach(LANDING, [
      'gh pr create --title x --body y',
      'gh pr create --fill',
      { tool_name: 'exec_command', tool_input: { cmd: 'gh pr create --title x' } },
      'gh -R o/r pr create --fill',
      'gh pr new --fill',
      'gh pr create --fill --draft=false',
      // Another command's `-d`, and a body that only mentions the option, make no draft.
      'gh pr create --fill; ls -d x',
      'gh pr create --title x --body "opened without --draft on purpose"',
    ], refused('gh pr create'));
    await refusesEach(CODEX_LANDING, [
      { tool_name: 'functions.exec_command', tool_input: { cmd: 'gh pr merge 3' } },
      { tool_name: 'exec_command', tool_input: { cmd: 'gh pr create --title x' } },
    ], /^merge guard/);
  });

  it('passes the lander, a draft pull request, and every read-only gh command', async () => {
    await runsEach(LANDING, [
      'pnpm pr:land 1572',
      'pnpm pr:land 1572 --cleanup /tmp/wt',
      'pnpm pr:land 1572 # not gh pr merge',
      'pnpm run pr:land 1572',
      'pnpm pr:ci 1572',
      'node scripts/landing/pr-land.mjs 1572',
      'pnpm integration:start -- --name fixes && pnpm integration:add fix/a fix/b',
      'pnpm integration:pr -- --title "fix: join two fixes" --body-file body.md',
      'gh pr create --draft --title x --body y',
      'gh pr create -d --fill',
      'gh -R o/r pr create --draft=true --fill',
      'gh pr view 1572 --json state',
      'gh pr -R o/r view 1572 --json mergeable',
      'gh pr checks 1572',
      'gh pr list --state open --search merge',
      'gh api repos/o/r/pulls/12',
      // A pull request body may quote the very commands this guard refuses.
      'gh pr create --draft --body "$(cat <<EOF\nnever gh pr merge by hand\nEOF\n)"',
      { tool_name: 'Read', tool_input: { command: 'gh pr merge 1' } },
    ]);
    await runsEach(CODEX_LANDING, [{ tool_name: 'exec_command', tool_input: { cmd: 'pnpm pr:land 1572' } }]);
  });
});

describe('guards that cannot run', () => {
  /** `check` with a PATH on which `program` does not work. */
  async function without(program, check) {
    const bin = await mkdtemp(join(tmpdir(), `atlas-no-${program}-`));
    try {
      await writeFile(join(bin, program), '#!/bin/sh\nexit 127\n', { mode: 0o755 });
      await check({ env: { PATH: `${bin}:${process.env.PATH}` } });
    } finally {
      await rm(bin, { recursive: true, force: true });
    }
  }
  const bothHosts = (name) => [`.claude/hooks/${name}.sh`, `.codex/hooks/${name}.sh`];

  it('refuse every call instead of letting it through, when their interpreter does not work', async () => {
    await without('node', (options) => eachOf(['block-npm-publish', 'block-unsafe-git', 'block-manual-landing'].flatMap(bothHosts), async (hook) =>
      assert.match((await refusalOf(hook, 'ls', options)) ?? 'ran', /node does not run here/, hook)));
    await without('python3', async (options) => {
      await eachOf(bothHosts('block-generated-edit'), async (hook) =>
        assert.match((await refusalOf(hook, 'ls', options)) ?? 'ran', /python3 does not run here/, hook));
      assert.match((await refusalOf('.codex/hooks/block-secret-read.sh', { tool_name: 'exec_command', tool_input: { cmd: 'cat .env' } }, options)) ?? 'ran', /python3/);
    });
  });

  it('refuse a call they cannot read', async () => {
    await eachOf(['block-npm-publish', 'block-unsafe-git', 'block-manual-landing'], async (name) => {
      const result = await runHook(`.claude/hooks/${name}.sh`, 'not json');
      assert.match(JSON.parse(result.stdout).hookSpecificOutput.permissionDecisionReason, /could not be read/, name);
      assert.match((await refusalOf(`.claude/hooks/${name}.sh`, `${'eval '.repeat(9)}ls`)) ?? 'ran', /nested too deep/, name);
    });
  });

  // The host runs a command whose guard is late. These have an answer of their own, before the limit in the hook gives one.
  it('answer a long or a tangled command, and refuse one that takes too much to read', async () => {
    const quoted = (text) => `'${text.replaceAll("'", "'\\''")}'`;
    const hidden = 'git push -uf origin feat/x';
    const shells = (many, levels) => Array.from({ length: levels }).reduce((inner) => `${'bash '.repeat(many)}-c ${quoted(inner)}`, hidden);
    const names = [...'abcdefghijklmnopqrstuvwxyz'];
    const [GIT, LANDING, PUBLISH] = ['block-unsafe-git', 'block-manual-landing', 'block-npm-publish'];
    await eachOf([
      [GIT, `git push origin 'x:${'*'.repeat(40)}z'; ${hidden}`],
      [GIT, `ls ${'a '.repeat(60_000)}; ${hidden}`],
      [GIT, 'git push '.repeat(10_000)],
      [GIT, shells(60, 5)],
      [GIT, `a=xxxxxxxxxx; ${names.slice(1).map((name, at) => `${name}=$${names[at]}$${names[at]};`).join('')} ${hidden}`],
      [GIT, `${'cat <<a\n$('.repeat(40)}${hidden}`],
      [GIT, `f0() { ls; }\n${names.map((_, at) => `f${at + 1}() { f${at}; f${at}; }`).join('\n')}\nf26; ${hidden}`],
      [GIT, `${names.map((name) => `cd ${name}; `).join('')}${hidden}`],
      [GIT, `${'$(('.repeat(20_000)}${hidden}`],
      [PUBLISH, `npm publish; ls ${'a '.repeat(60_000)}`],
      [PUBLISH, `npm publish;${'a;'.repeat(50_000)}`],
      [LANDING, `${'gh api '.repeat(3_000)}; gh pr merge 3`],
    ], async ([name, command]) => assert.match(
      (await refusalOf(`.claude/hooks/${name}.sh`, command)) ?? 'ran',
      /^(?!.*longer than 5 seconds)(?:git safety|merge|npm publish) guard: /,
      `${name} ${command.slice(0, 60)}`,
    ));
    // Nothing to refuse, so the old patterns read this one too.
    assert.equal(await refusalOf(`.claude/hooks/${GIT}.sh`, `git commit${' '.repeat(100_000)}x`), null);
  });

  it('refuse a call when no answer comes in five seconds, and do not wait for a pipe', async () => {
    const bin = await mkdtemp(join(tmpdir(), 'atlas-late-guard-'));
    try {
      // Gives no answer until the test takes the folder away, or is gone itself.
      await writeFile(join(bin, 'node'), `#!/bin/sh\nwhile [ -d '${bin}' ] && kill -0 ${process.pid}; do sleep 0.1; done\n`, { mode: 0o755 });
      await eachOf(['block-npm-publish', 'block-unsafe-git', 'block-manual-landing'], async (name) => {
        const reason = await refusalOf(`.claude/hooks/${name}.sh`, 'ls', { env: { PATH: `${bin}:${process.env.PATH}` } });
        assert.match(reason ?? 'ran', /longer than 5 seconds/, name);
      });
      assert.equal(spawnSync('mkfifo', [join(bin, '.git')]).status, 0, 'fixture requires mkfifo');
      const call = (command) => ({ tool_name: 'Bash', tool_input: { command }, cwd: bin });
      assert.match((await refusalOf('.claude/hooks/block-unsafe-git.sh', call('git push; git push -uf origin feat/x'))) ?? 'ran', /A force push/);
    } finally {
      await rm(bin, { recursive: true, force: true });
    }
  });
});

// What is refused and what passes is `scripts/research/source-guard.test.mjs`; here, that the hook
// reads each host's payload, knows the web-researcher, and cannot be switched off by an agent.
describe('source guard', () => {
  const GUARDS = ['.claude/hooks/block-refused-source.sh', '.codex/hooks/block-refused-source.sh'];
  const ask = async (hook, payload, env = {}) => {
    const result = await runHook(hook, payload, { env: { ATLAS_RESEARCH_ALLOW: '', ...env } });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout === '' ? null : JSON.parse(result.stdout).hookSpecificOutput;
  };
  const page = (url) => ({ tool_name: 'WebFetch', tool_input: { url, prompt: 'What does it say?' } });
  const shell = (command, agent) => ({ tool_name: 'Bash', tool_input: { command }, ...(agent && { agent_type: agent }) });

  it('refuses a refused page and shell fetch for every agent, says what to do instead, and opens a fine page', async () => {
    const [claude, codex] = GUARDS;
    const refused = [
      page('https://x.com/a/status/1'),
      { ...page('https://open.example/?u=https%3A%2F%2FX.com%2Fa'), agent_type: 'web-fetch' },
      { tool_name: 'mcp__browser__navigate', tool_input: { url: 'https://www.youtube.com/watch?v=1' } },
      shell('curl https://old.reddit.com/r/rust'),
      shell('curl https://old.reddit.com/r/rust', 'implementer'),
      { tool_name: 'functions.exec_command', tool_input: { cmd: 'wget https://old.reddit.com/r/rust' } },
    ];
    await eachOf([...refused.map((payload) => [claude, payload]), [codex, refused.at(-1)]], async ([hook, payload]) => {
      const decision = await ask(hook, payload);
      assert.equal(decision?.permissionDecision, 'deny', `${hook}: ${JSON.stringify(payload)}`);
      assert.match(decision.permissionDecisionReason, /Instead: /);
    });
    const opened = [
      page('https://code.claude.com/docs/en/hooks'),
      shell('curl -fsS http://127.0.0.1:3000/'),
      { tool_name: 'Read', tool_input: { file_path: 'docs/README.md' } },
    ];
    await eachOf([...opened.map((payload) => [claude, payload]), [codex, opened[1]]], async ([hook, payload]) =>
      assert.equal(await ask(hook, payload), null, `${hook}: ${JSON.stringify(payload)}`));
  });

  it('holds only the web-researcher to reading commands', async () => {
    const [hook] = GUARDS;
    assert.match((await ask(hook, shell('curl https://open.example/', 'web-researcher'))).permissionDecisionReason, /reading commands only/);
    assert.equal(await ask(hook, shell('curl https://open.example/', 'implementer')), null);
    assert.equal(await ask(hook, shell('git log -3', 'web-researcher')), null);
    assert.equal(await ask(hook, { ...shell('git log -3', 'web-researcher'), cwd: process.cwd() }), null);
    assert.match((await ask(hook, { ...shell('git log -3', 'web-researcher'), cwd: tmpdir() })).permissionDecisionReason, /only in this repository/);
  });

  it('opens one page the owner named when the session started, and refuses an agent that sets the switch', async () => {
    const [hook] = GUARDS;
    const env = { ATLAS_RESEARCH_ALLOW: 'https://x.com/a/status/1' };
    assert.equal(await ask(hook, page('https://x.com/a/status/1'), env), null);
    assert.ok(await ask(hook, page('https://x.com/a/status/2'), env));
    assert.match((await ask(hook, shell('ATLAS_RESEARCH_ALLOW=https://x.com/b claude -p hi'))).permissionDecisionReason, /owner's own switch/);
    assert.equal((await ask(hook, page('https://x.com/b?note=ATLAS_RESEARCH_ALLOW=https://x.com/b'))).permissionDecision, 'deny');
  });

  it('refuses when it cannot read the call, and only what could reach the web when node does not run', async () => {
    const [hook] = GUARDS;
    assert.equal((await ask(hook, 'not json')).permissionDecision, 'deny');
    const bin = await mkdtemp(join(tmpdir(), 'atlas-nonode-'));
    try {
      await writeFile(join(bin, 'node'), '#!/bin/sh\nexit 127\n', { mode: 0o755 });
      const broken = async (call) => (await ask(hook, call, { PATH: `${bin}:${process.env.PATH}` }))?.permissionDecision ?? 'allow';
      assert.equal(await broken(shell('curl open.example')), 'deny');
      assert.equal(await broken({ tool_name: 'WebFetch', tool_input: { url: 'open.example' } }), 'deny');
      assert.equal(await broken(shell('ls', 'web-researcher')), 'deny');
      // The shell that repairs the guard keeps working.
      assert.equal(await broken(shell('git checkout --ours a.mjs')), 'allow');
    } finally {
      await rm(bin, { recursive: true, force: true });
    }
  });
});

describe('Git safety guard', () => {
  const [CLAUDE, CODEX] = ['.claude/hooks/block-unsafe-git.sh', '.codex/hooks/block-unsafe-git.sh'];

  const SAYS = {
    bypass: /^git safety guard: `--no-verify` bypasses/,
    shortBypass: /^git safety guard: `-n` is shorthand/,
    force: /^git safety guard: A force push/,
    main: /^git safety guard: This pushes straight to main/,
    reset: /^git safety guard: `git reset --hard`/,
    hooksOff: /^git safety guard: This leaves out this repository's Git hooks/,
    onMain: /^git safety guard: This checkout is on main/,
  };

  /** Stand-in checkouts, made of the files the guard reads. */
  const at = {};
  before(async () => {
    at.root = await mkdtemp(join(tmpdir(), 'atlas-guard-'));
    const checkout = async (name, head, { gitdir = join(at.root, name, '.git'), shared } = {}) => {
      at[name] = join(at.root, name);
      await mkdir(join(at[name], 'src'), { recursive: true });
      await mkdir(gitdir, { recursive: true });
      await writeFile(join(gitdir, 'HEAD'), `ref: refs/heads/${head}\n`);
      if (!shared) return;
      await writeFile(join(gitdir, 'commondir'), `${shared}\n`);
      await writeFile(join(at[name], '.git'), `gitdir: ${gitdir}\n`);
    };
    await checkout('onMain', 'main');
    await checkout('onFeature', 'feat/x');
    // Its Git folder is gone, as after a removed main checkout.
    at.unreadable = join(at.root, 'unreadable');
    await mkdir(at.unreadable);
    await writeFile(join(at.unreadable, '.git'), `gitdir: ${join(at.root, 'gone')}\n`);
    await checkout('worktree', 'feat/y', { gitdir: join(at.root, 'onMain/.git/worktrees/worktree'), shared: '../..' });
    // Another worktree of this repository, by its shared Git folder.
    const ours = spawnSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8' }).stdout.trim();
    await checkout('ourWorktree', 'feat/z', { gitdir: join(at.root, 'our-worktree-git'), shared: ours });
  });
  after(() => rm(at.root, { recursive: true, force: true }));
  const runIn = (cwd, commands) => commands.map((command) => ({ tool_name: 'Bash', tool_input: { command }, cwd }));

  it('refuses skipping the hooks', async () => {
    await refusesEach(CLAUDE, [
      'git commit --no-verify -m x',
      'git push --no-verify origin feat/x',
      'git commit "--no-verify" -m x',
      'git commit --no-veri -m x',
    ], SAYS.bypass);
    await refusesEach(CLAUDE, ['git commit -n -m x', 'git commit -nm x', 'git commit -anm x', 'git commit "-n" -m x', 'git am -n a.patch'], SAYS.shortBypass);
  });

  it('refuses leaving the hooks out through their setting', async () => {
    const keys = 'GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.hooksPath GIT_CONFIG_VALUE_0=/dev/null';
    const away = `cd ${at.onFeature}`;
    const commit = 'git -c core.hooksPath=/dev/null commit -m x';
    await refusesEach(CLAUDE, [
      'git -c core.hooksPath=/dev/null commit -m x',
      'git -c CORE.HOOKSPATH= push origin feat/x',
      'git -c user.name=a -c core.hooksPath=/dev/null merge feat/x',
      'git --config-env=core.hooksPath=NONE commit -m x',
      'git --config-env core.hooksPath=NONE commit -m x',
      'KEY=core.hooksPath; git -c "$KEY=/dev/null" commit -m x',
      `${keys} git commit -m x`,
      `env ${keys} git push origin feat/x`,
      `export ${keys}; git commit -m x`,
      `GIT_CONFIG_PARAMETERS="'core.hooksPath=/dev/null'" git commit -m x`,
      'git config core.hooksPath /dev/null',
      'git config --local core.hooksPath ""',
      'git config set core.hooksPath /dev/null',
      'git config --unset core.hooksPath',
      'git config --unset-all core.hooksPath',
      'git config unset core.hooksPath',
      'git config --remove-section core',
      // Not known to be another repository, so it counts as this one.
      `cd ${at.ourWorktree} && git -c core.hooksPath=/dev/null commit -m x`,
      'cd /no-such-folder; git -c core.hooksPath=/dev/null commit -m x',
      'cd "$ATLAS_NO_SUCH_NAME" && git config core.hooksPath /dev/null',
      `cd ${at.onFeature}; cd -; git config core.hooksPath /dev/null`,
      `(cd ${at.onFeature}); git config core.hooksPath /dev/null`,
      // A redirect right before the bracket does not keep the subshell open.
      `(cd ${at.onFeature} && ls >/dev/null); ${commit}`,
      `cd ${at.onFeature} && git config --file ${process.cwd()}/.git/config core.hooksPath /dev/null`,
      `cd ${at.onFeature} && git --git-dir=${process.cwd()}/.git -c core.hooksPath=/dev/null commit -m x`,
      `cd ${at.onFeature} && GIT_DIR=${process.cwd()}/.git git config core.hooksPath /dev/null`,
      // The `cd` did not run, not here, or perhaps not.
      `${away} | true; ${commit}`,
      `true | ${away}; ${commit}`,
      `false && ${away}; ${commit}`,
      `${away} & ${commit}`,
      `${away} && ls & ${commit}`,
      `f() { ${away}; }; ${commit}`,
      `[ -d a ] && ${away}; ${commit}`,
      `if ls; then ${away}; fi; ${commit}`,
      `for a in b; do ${away}; done; ${commit}`,
      `{ ${away}; } | cat; ${commit}`,
      `cd /no-such-folder && ${away}; ${commit}`,
      'git worktree add /no-such-folder && git -C /no-such-folder -c core.hooksPath=/dev/null commit -m x',
      ...runIn(at.onFeature, ['git -C "$ATLAS_NO_SUCH_NAME" config core.hooksPath /dev/null']),
    ], SAYS.hooksOff);
  });

  it('refuses a command or a settings file given to Git on the line itself', async () => {
    await refusesEach(CLAUDE, [
      "git -c alias.p='push --force' p origin feat/x",
      "git -c alias.c='!git commit -n' c -m x",
      'git --config-env=ALIAS.p=NONE p',
      'git -c include.path=/tmp/x -c alias.p=status p',
      'git -c include.path=/tmp/x commit -m x',
      'git -c includeIf.onbranch:main.path=/tmp/x p',
      "GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=alias.p GIT_CONFIG_VALUE_0='push --force' git p",
      `GIT_CONFIG_PARAMETERS="'alias.p=push --force'" git p`,
    ], /^git safety guard: This gives Git a command of its own/);
    await runsEach(CLAUDE, ['git config alias.st status', 'git config --get-regexp "^alias"', 'git commit -m "-c alias.p=push is refused"']);
  });

  it('lets a command read the hook setting, switch our hooks on, and use it where no hook of ours would run', async () => {
    await runsEach(CLAUDE, [
      'git config core.hooksPath',
      'git config --type path core.hooksPath',
      'git config --show-origin --get-all core.hooksPath',
      'git config get core.hooksPath',
      'git config --get core.hooksPath "^/"',
      // What `scripts/prepare-worktree.mjs` runs on every install.
      'git config core.hooksPath .githooks',
      'git -c core.hooksPath=.githooks commit -m x',
      'git -c core.hooksPath=/dev/null checkout feat/x',
      'git -c core.hooksPath=/dev/null diff --stat',
      'GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=user.email GIT_CONFIG_VALUE_0=a@b.invalid git commit -m x',
      'git config user.name "core.hooksPath"',
      'git commit -m "core.hooksPath=/dev/null is refused"',
      `git -C ${at.onFeature} config core.hooksPath hooks`,
      `D=${at.root}; cd "$D/onFeature" && git -c core.hooksPath=/dev/null commit -m x`,
      ...runIn(at.onFeature, ['git config --unset core.hooksPath']),
    ]);
  });

  it('refuses a push that names no branch while main is checked out', async () => {
    await refusesEach(CLAUDE, [
      ...runIn(at.onMain, [
        'git push',
        'git push origin',
        'git push origin HEAD',
        'git push -u origin HEAD',
        'git push origin @',
        'git push -o ci.skip origin',
        'git push -q 2>&1 | tail -1',
        "bash -lc 'git push'",
        'cd src && git push',
        'git checkout HEAD~1 -- a.ts && git push',
        'git rebase origin/main && git push',
        // Another folder's branch says nothing about this one.
        `git -C ${at.onFeature} switch feat/w && git push`,
        `git switch feat/w && git -C ${at.onFeature} switch main && git switch main && git push`,
        // This restores a file or folder; it switches nothing.
        'git checkout src && git push',
        'git checkout ./src; git push origin HEAD',
        // Nobody can name the folder, so it may still be this one.
        'cd "$ATLAS_NO_SUCH_NAME/x" && git push',
        'cd "$(git rev-parse --show-toplevel)" && git push',
        'git -C "$(git rev-parse --show-toplevel)" push',
        'cd /no-such-folder; git push',
        `cd ${at.onFeature} | cat; git push`,
        `cd ${at.onFeature} & git push`,
        `(cd ${at.onFeature} && ls 2>/dev/null); git push`,
      ]),
      ...runIn(at.onFeature, [
        `cd ${at.onMain} && git push`,
        `D=${at.root}; cd "\${D}/onMain"; git push origin HEAD`,
        `git -C ${at.onMain} push`,
        'git -C .. -C onMain push',
        `(cd ${at.onMain}; git push)`,
        `cd ${at.onMain} && X=$(git push)`,
        'git switch main && git push',
        'git checkout -q main; git push origin HEAD',
        `ls && cd ${at.onMain}; git push`,
        `if cd ${at.onMain}; then git push; fi`,
        `f() { cd ${at.onMain}; }; f; git push`,
        `f() { git push; }; cd ${at.onMain}; f`,
        `for a in b c; do git push; cd ${at.onMain}; done`,
        `cd ${at.onMain} && cat <<EOF\n$(git push)\nEOF`,
      ]),
    ], SAYS.onMain);
    await refusesEach(CODEX, [{ tool_name: 'exec_command', tool_input: { cmd: 'git push', workdir: 'onMain' }, cwd: at.root }], SAYS.onMain);
  });

  it('counts a folder nobody can name as the checkout the guard stands in', async () => {
    await cp('scripts/lib/guards', join(at.onMain, 'scripts/lib/guards'), { recursive: true });
    await cp(CLAUDE, join(at.onMain, CLAUDE));
    const [unknown, named] = runIn(at.onFeature, ['cd "$ATLAS_NO_SUCH_NAME" && git push', 'cd "$ATLAS_NO_SUCH_NAME" && git push origin feat/x']);
    assert.match((await refusalOf(join(at.onMain, CLAUDE), unknown)) ?? 'ran', SAYS.onMain);
    assert.equal(await refusalOf(join(at.onMain, CLAUDE), named), null);
  });

  it('lets a plain push run from another branch, or where the branch cannot be read', async () => {
    await runsEach(CLAUDE, [
      ...runIn(at.onFeature, [
        `(cd ${at.onMain} && git pull -q 2>/dev/null) && git push`,
        'git push',
        'git push -u origin HEAD',
        `(cd ${at.onMain} && git log -1); git push`,
        `X="$(cd ${at.onMain} && git log -1)"; git push`,
        `git -C ${at.onMain} log -1 && git push`,
        `git -C ${at.onMain} switch main && git push`,
        `cd ${at.onMain} | cat; git push`,
        `f() { cd ${at.onMain}; }; git push`,
      ]),
      ...runIn(at.onMain, [
        'git checkout feat/x && git push',
        `ls && cd ${at.onFeature} && git push`,
        `cd ${at.onFeature}; git push`,
        'cd /no-such-folder || exit 1; git push',
        `for a in b; do cd ${at.onFeature} && git push; done`,
        'git switch -c feat/x && git push -u origin HEAD',
        'git switch -c feat/x && cd src && git push',
        'git checkout -b feat/x origin/main && git commit -m x && git push',
        'git branch -m feat/x && git push',
        'gh pr checkout 12 && git push',
        `cd ${at.worktree} && git push`,
        'git push origin feat/x',
        'git push origin HEAD:feat/x',
        'git push --tags',
        'git push --dry-run',
        'cd "$ATLAS_NO_SUCH_NAME/x" && git push origin feat/x',
        `cd ${at.unreadable} && git push`,
        `git switch feat/w && git -C ${at.onFeature} switch main && git push`,
        `git --git-dir=${at.onFeature}/.git push`,
      ]),
    ]);
  });

  it('refuses a force push', async () => {
    await refusesEach(CLAUDE, [
      'git push --force origin feat/x',
      'git push --force-with-lease',
      'git push --force-with-lease=feat/x:abc origin feat/x',
      'git -C ../wt push -f origin feat/x',
      'pnpm lint && git push --force',
      'git push -uf origin feat/x',
      'git push origin +feat/x',
      'git push origin "+HEAD:feat/x"',
      'git push --mirror origin',
    ], SAYS.force);
    await refusesEach(CODEX, ['git push --force origin feat/x', { tool_name: 'exec_command', tool_input: { cmd: 'git push origin +feat/x' } }], SAYS.force);
  });

  it('refuses a push to main', async () => {
    await refusesEach(CLAUDE, [
      'git push origin main',
      'git push origin main;',
      'git push origin HEAD:main',
      'git push origin feat/x:refs/heads/main',
      'git push origin "main"',
      "git push origin 'HEAD:main'",
      'git push origin refs/heads/main',
      'git push -u origin feat/x HEAD:heads/master',
      'git push origin --delete main',
      'git push origin :main',
      "git push origin 'refs/heads/*'",
      "git push origin 'refs/heads/ma*'",
      "git push origin 'x:refs/*/m*n'",
      'git push origin :',
      'git push --all origin',
    ], SAYS.main);
  });

  it('refuses reset --hard', async () => {
    await refusesEach(CLAUDE, [
      'git reset --hard origin/main',
      'git reset --hard;',
      'git -c core.x=1 reset --hard',
      'git --no-pager reset --hard',
      'git --git-dir a/.git --work-tree a reset --hard',
      'git reset "--hard" HEAD~1',
      'git reset -q --har',
    ], SAYS.reset);
  });

  it('finds the Git command wherever a shell would start it', async () => {
    await refusesEach(CLAUDE, [
      'env A=1 git push --force',
      '/usr/bin/git push --force',
      "bash -lc 'git push --force'",
      "sudo -u root sh -c 'cd a && git push --force'",
      'eval "git push --force"',
      '(git push --force)',
      '{ git push --force; }',
      'if git push --force; then echo ok; fi',
      'for a in b; do git push --force; done',
      'timeout 60 git push --force',
      'echo a | xargs git push --force',
      'git submodule foreach git push --force',
      'echo ok # note\ngit push --force',
      'git push \\\n  --force origin feat/x',
      'echo "$(git push --force)"',
      'echo `git push --force`',
      "bash <<'EOF'\ngit push --force\nEOF",
      'echo "git push --force" | sh',
      'echo "git push --force" | bash -s x',
      'bash <<< "git push --force"',
      'cat <<EOF\n$(git push --force)\nEOF',
      'echo "a <<EOF"\ngit push --force',
      // One quoted word for another program, as the guard already caught it before it read words.
      "ssh host 'cd a && git push --force origin b'",
      "git push --force 'unbalanced",
      // What only looks like a here-document or a quote hides nothing after it.
      'x=$((1<<2))\ngit push -uf origin feat/x',
      'x=$((1<<2))\ngit push -uf origin feat/x\n2',
      '((n = 1 << 4 ))\ngit push -uf origin feat/x\n4',
      'echo ${x:1<<2}\ngit push -uf origin feat/x\n2',
      'echo "$(cat <<<EOF\n)"\ngit push -uf origin feat/x\necho "\nEOF\n)"',
      'cat <<EOF\ngit push -uf origin feat/x',
      'echo "unb\ngit push -uf origin feat/x',
      '{ echo "git push -uf" | sh; }',
      'echo "$(case x in x) git push -uf;; esac)"',
      'echo "$(cat <<<EOF\ngit push -uf\nEOF\n)"',
    ], SAYS.force);
  });

  it('passes ordinary pushes, branches named after main, and commands that only mention a refused one', async () => {
    await runsEach(CLAUDE, [
      'git push -u origin chore/harness',
      'git push origin main-5',
      'git push -u origin fix/main-window',
      'git push origin HEAD:refs/heads/feat/main',
      'git push origin feat/x:feat/main',
      'git push origin v2.5.0',
      // Deleting a merged branch on the remote.
      'git push origin --delete feat/x',
      'git push origin :feat/x',
      'git push -d origin feat/x',
      'git push --dry-run origin feat/x',
      'git push --follow-tags origin feat/x',
      'git -C /a/b status',
      'git reset --soft HEAD~1',
      'git reset -q HEAD -- a.ts',
      'git log --oneline main',
      'git log --grep=reset',
      "git log --grep 'reset --hard' main",
      'git commit -m "say why --force is refused"',
      'git commit -m "git push --force to main is refused"',
      'git commit -m "-n: name the option"',
      'git commit --message "-n: name the option"',
      'git commit -uno -am "a fix"',
      'git push -of origin feat/x',
      'git commit -F notes/main.txt',
      'git commit -m "$(cat <<EOF\nnever --no-verify\nEOF\n)"',
      "git commit -F - <<'EOF'\nfix: a\n\ngit push --force and `git reset --hard` stay refused\nEOF",
      "x=$((1<<2)); git commit -F - <<'EOF'\nit's git push -uf that is refused\nEOF",
      'git switch main && git pull --ff-only origin main && git push -u origin feat/x',
      'git fetch origin main && git merge -n origin/main',
      'rg "git push --force" docs && echo git reset --hard',
      'printf %s git push --force',
      // The text is what a script reads, not what a shell runs.
      'echo "git push --force" | bash scripts/ask.sh',
      'pnpm pr:land 12',
      'pnpm integration:prune -- --yes',
      { tool_name: 'Read', tool_input: { command: 'git push --force' } },
    ]);
    await runsEach(CODEX, ['git push -u origin chore/harness']);
  });
});

// The SessionStart inject hook pushes a vault summary into the agent context.
// These verify that the mirrors for both agent runtimes (Claude Code, Codex) keep
// the same output convention, and that both honour the contract "silent when
// healthy, speak at the first moment when not".
const INJECT_HOOKS = [
  '.claude/hooks/inject-ontology-summary.sh',
  '.codex/hooks/inject-ontology-summary.sh',
];

// The hook asks the checkout's MCP server for an overview; here a stand-in server answers. These tests
// prove how the hook turns an answer or a refusal into session context. A real server tied them to
// a program built from the current Rust sources, so every push after a Rust change failed with "the
// built MCP server is older than this checkout" until someone rebuilt it (2026-12-20). The fields
// the stand-in answers with are `OverviewAnswer` in
// `src-tauri/crates/ontology-graph/src/query/selection/graph_summary.rs`.
const overview = ({ nodes, unresolvedEdges = 0, issues = 0 }) => JSON.stringify({
  operation: 'overview',
  byKind: nodes ? { capability: nodes } : {},
  graph: { nodes, edges: 1, resolvedEdges: 1 - unresolvedEdges, unresolvedEdges, ambiguousAliases: 0, issues },
});

// python3 builds the summary body, so silence is correct where it is absent —
// skip.
const hasPython = spawnSync('python3', ['--version']).status === 0;

/** Runs both inject hooks in a checkout whose MCP server prints `answer` or refuses with `refusal`. */
async function runInjectHooks(t, { answer, refusal, hasVault = true }) {
  const root = await mkdtemp(join(tmpdir(), 'ontology-atlas-hook-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const checkout = join(root, 'checkout');
  const vault = join(root, 'vault');
  await mkdir(join(checkout, 'mcp', 'scripts'), { recursive: true });
  if (hasVault) await mkdir(vault);
  assert.equal(spawnSync('git', ['init', '-q', checkout]).status, 0, 'fixture requires git init');
  await writeFile(join(checkout, 'mcp', 'scripts', 'call-tool.mjs'), answer === undefined
    ? `process.stderr.write(${JSON.stringify(`${refusal}\n`)}); process.exit(1);\n`
    : `process.stdout.write(${JSON.stringify(`${answer}\n`)});\n`);
  return INJECT_HOOKS.map((hook) => ({
    hook,
    result: spawnSync('bash', [resolve(hook)], {
      cwd: checkout,
      env: { ...process.env, CLAUDE_PROJECT_DIR: '', OATLAS_VAULT: hasVault ? vault : '' },
      encoding: 'utf8',
    }),
  }));
}

describe('inject-ontology-summary health awareness', () => {
  it('injects census but stays silent on health when the vault is clean', async (t) => {
    if (!hasPython) {
      t.skip('python3 unavailable — hook is silent by design');
      return;
    }
    for (const { hook, result } of await runInjectHooks(t, { answer: overview({ nodes: 2 }) })) {
      assert.equal(result.status, 0, `${hook}: ${result.stderr}`);
      // The hook's stdout names the fix when the tools cannot start (`pnpm mcp:build-local`).
      assert.match(result.stdout, /Ontology vault: 2 nodes/, `${hook}: census present\n${result.stdout}`);
      assert.ok(result.stdout.length < 500, `${hook}: session context stays compact`);
      assert.doesNotMatch(
        result.stdout,
        /Needs attention/,
        `${hook}: clean vault must not emit a health warning (no noise)`,
      );
    }
  });

  it('surfaces actionable drift (unresolved edges / compile issues) at session start', async (t) => {
    if (!hasPython) {
      t.skip('python3 unavailable — hook is silent by design');
      return;
    }
    for (const { hook, result } of await runInjectHooks(t, { answer: overview({ nodes: 2, unresolvedEdges: 1, issues: 1 }) })) {
      assert.equal(result.status, 0, `${hook}: ${result.stderr}`);
      assert.match(result.stdout, /Needs attention/, `${hook}: drift surfaced\n${result.stdout}`);
      assert.match(result.stdout, /unresolved edge/, `${hook}: names the unresolved edge`);
      assert.match(
        result.stdout,
        /call-tool\.mjs .* query_ontology '\{"operation":"health"\}'/,
        `${hook}: points to a fix command`,
      );
    }
  });

  // The hook's silence convention had a hole: the old code was
  // `2>/dev/null … || exit 0`, which flattened **could not invoke the tool** and
  // **found the vault but could not read it** into the same silence. The latter is
  // the moment a session most needs to hear about — and adding one node by hand (no
  // `uid:`) puts you in exactly that state.
  it('speaks up: a vault that is found but will not compile is never silent', async (t) => {
    if (!hasPython) {
      t.skip('python3 unavailable — hook is silent by design');
      return;
    }
    const refusal = 'Error: vault does not compile: alpha.md: missing-uid (every node needs a uid)';
    for (const { hook, result } of await runInjectHooks(t, { refusal })) {
      // It never blocks the session — a SessionStart hook always exits 0.
      assert.equal(result.status, 0, `${hook}: ${result.stderr}`);
      assert.match(result.stdout, /will not compile/, `${hook}: does not stay silent\n${result.stdout}`);
      assert.match(result.stdout, /missing-uid/, `${hook}: names what is broken`);
      assert.match(result.stdout, /call-tool\.mjs .* query_ontology '\{"operation":"health"\}'/, `${hook}: names the command that fixes it`);
      assert.ok(result.stdout.length < 700, `${hook}: session context stays short`);
    }
  });

  // The silence convention itself must hold — adding no noise to a repository with
  // no vault is this hook's original contract. This measures that the check above
  // did not widen it.
  it('stays silent in an empty vault, and without asking when there is no vault at all', async (t) => {
    const runs = [
      ...(await runInjectHooks(t, { answer: overview({ nodes: 0 }) })),
      ...(await runInjectHooks(t, { answer: overview({ nodes: 3 }), hasVault: false })),
    ];
    for (const { hook, result } of runs) {
      assert.equal(result.status, 0, `${hook}: ${result.stderr}`);
      assert.equal(result.stdout, '', hook);
    }
  });
});

function configuredHookCommands(settings) {
  const commands = [];
  for (const event of Object.values(settings.hooks ?? {})) {
    for (const group of event) {
      for (const hook of group.hooks ?? []) {
        if (hook.type === 'command') commands.push(hook.command);
      }
    }
  }
  return commands;
}

function configuredPreToolMatchers(settings) {
  return (settings.hooks?.PreToolUse ?? []).map((group) => group.matcher ?? '');
}

/**
 * Extracts the file that will run from **the command string exactly as
 * configured**.
 *
 * The old implementation resolved only `bash <path>` and returned everything else
 * verbatim. So once the Claude-side command became `"${CLAUDE_PROJECT_DIR:-.}/…"`
 * it was checking a path that did not exist. An unrecognised shape now **throws
 * rather than passing quietly** — going green without knowing what is being
 * measured is exactly what this file did for two weeks.
 */
function executablePathFromHookCommand(command) {
  let path = command.trim().replace(/^bash\s+/, '');
  if (path.startsWith('"') && path.endsWith('"')) path = path.slice(1, -1);
  // Hooks run from the project root, so the default `.` is the repository root.
  path = path.replace('${CLAUDE_PROJECT_DIR:-.}/', '');
  if (!/^\.(claude|codex)\/hooks\/[\w-]+\.sh$/.test(path)) {
    throw new Error(`hook command shape not recognised: ${command}`);
  }
  return path;
}

// The commit-message language gate. Its first draft used `grep -P`, which BSD
// grep does not have, so on macOS `sh` resolved `/usr/bin/grep`, the `|| true`
// swallowed the error and every Korean subject passed. It looked alive from an
// interactive shell with GNU grep on PATH. So the real hook runs through `sh`, the way Git invokes
// it, for an accepted message, each kind of refusal and a message of comments; it ends by handing
// the file to `commit-msg-language.mjs`, which the other spellings ask directly.
describe('commit-msg language gate', () => {
  const judged = (message) => {
    const verdict = checkCommitMessage(message);
    return { status: verdict.ok ? 0 : 1, stderr: verdict.ok ? '' : formatRejection(verdict) };
  };
  const runGitHook = async (message) => {
    const directory = await mkdtemp(join(tmpdir(), 'commit-msg-'));
    try {
      const file = join(directory, 'COMMIT_EDITMSG');
      await writeFile(file, message, 'utf8');
      const result = spawnSync('sh', ['.githooks/commit-msg', file], {
        cwd: process.cwd(),
        encoding: 'utf8',
      });
      return { status: result.status, stderr: result.stderr ?? '' };
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  };

  it('is wired as an executable hook where Git looks for it', async () => {
    await access('.githooks/commit-msg', constants.X_OK);
    await access('.githooks/commit-msg-language.mjs', constants.R_OK);
    // Comments are allowed to name the trap; executable lines are not.
    const code = (await readFile('.githooks/commit-msg', 'utf8'))
      .split('\n')
      .filter((line) => !/^\s*#/.test(line))
      .join('\n');
    assert.ok(
      !/grep\s+-[a-zA-Z]*P/.test(code),
      'commit-msg must not use grep -P: BSD grep has no PCRE and the gate fails open',
    );
    assert.equal(code.trim().split('\n').at(-1), 'exec node "$(dirname "$0")/commit-msg-language.mjs" "$msg_file"');
  });

  it('refuses to run on a Node that does not say which file was started', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'old-node-'));
    try {
      await writeFile(join(directory, 'node'), '#!/bin/sh\n[ "$1" = -v ] && echo v24.1.0\nexit 1\n', { mode: 0o755 });
      const message = join(directory, 'COMMIT_EDITMSG');
      await writeFile(message, 'fix: restore the alpha token\n');
      for (const hook of ['commit-msg', 'pre-commit', 'pre-push']) {
        const code = await readFile(`.githooks/${hook}`, 'utf8');
        const check = code.slice(code.indexOf('if ! node --input-type=module'));
        const { status, stderr } = spawnSync('sh', ['-c', check, hook, message], { encoding: 'utf8', env: { PATH: `${directory}:/usr/bin:/bin` } });
        assert.equal(status, 1, hook);
        assert.match(stderr, /needs Node 24\.2 or newer on PATH; found v24\.1\.0/, hook);
      }
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('accepts an English subject and body', async () => {
    const { status } = await runGitHook('fix: restore the alpha token\n\nThe ramp move dropped it.\n');
    assert.equal(status, 0);
  });

  it('rejects a non-English subject and names the offending line', async () => {
    const { status, stderr } = await runGitHook('feat: 관문 모션 셋\n');
    assert.equal(status, 1, 'a Korean subject must not commit');
    assert.match(stderr, /must be English/);
    assert.match(stderr, /rules\/git\.md/);
  });

  it('rejects a non-English body under an English subject', async () => {
    const { status } = await runGitHook('fix: restore tokens\n\n토큰이 빠졌다.\n');
    assert.equal(status, 1);
  });

  it('catches kana and Han, not only Hangul', async () => {
    assert.equal(judged('chore: テスト\n').status, 1);
    assert.equal(judged('docs: 测试\n').status, 1);
  });

  it('catches jamo-only Korean and halfwidth kana too (bug sweep 2026-09-01)', async () => {
    // Compatibility jamo (laughter shorthand, U+3131) and halfwidth forms sat
    // outside the class while the markdown HANGUL inventory counts them.
    assert.equal(judged(`fix: ${'\u3131\u3131'} cleanup\n`).status, 1);
    assert.equal(judged(`chore: ${'\uFF76\uFF80\uFF76\uFF85'} pass\n`).status, 1);
  });

  it('refuses a subject with no conventional prefix and quotes the allowed list', async () => {
    const subjects = ['wip', 'wip2', 'WIP: the library work', 'just fixing things'];
    for (const { subject, status, stderr } of [
      { subject: subjects[0], ...await runGitHook(`${subjects[0]}\n`) },
      ...subjects.map((subject) => ({ subject, ...judged(`${subject}\n`) })),
    ]) {
      assert.equal(status, 1, `"${subject}" must not commit`);
      assert.match(stderr, /conventional prefix/);
      // A blocked agent reads only the refusal, so the whole list has to be in it.
      for (const prefix of ['feat:', 'fix:', 'docs:', 'refactor:', 'chore:', 'test:', 'style:', 'perf:', 'design:']) {
        assert.match(stderr, new RegExp(prefix.replace(':', ':')), `${prefix} missing from the refusal`);
      }
      assert.match(stderr, /commit-msg-language\.mjs/);
      assert.match(stderr, /"wip" is not a prefix/);
    }
  });

  it('accepts every prefix the rule lists, with and without a scope', async () => {
    for (const prefix of ['feat', 'fix', 'docs', 'refactor', 'chore', 'test', 'style', 'perf', 'design']) {
      assert.equal(judged(`${prefix}: make the thing clearer\n`).status, 0, prefix);
      assert.equal(judged(`${prefix}(map): make the thing clearer\n`).status, 0, `${prefix}(map)`);
    }
  });

  it('refuses a near-miss shape rather than guessing what was meant', async () => {
    // No space after the colon, a capitalised prefix, and a prefix that is not on
    // the list. Each one looks conventional and is not.
    assert.equal(judged('feat:no space\n').status, 1);
    assert.equal(judged('Feat: capitalised\n').status, 1);
    assert.equal(judged('build: not on the list\n').status, 1);
    assert.equal(judged('feat(): empty scope\n').status, 1);
  });

  // Shapes this repository's history carries, injected so the test never reads live history.
  const PRACTICE_SUBJECTS = [
    'fix(door): keep the folder chip when the vault is empty',
    'feat(workshop): open a draft from the map (#4301)',
    'docs(records): record the 2.10.14 release',
    'chore(release): 2.10.14',
    'chore(deps): bump vite to 7.2.1',
    'test(e2e): wait for the census before the map',
    'refactor(stage): split the pane model by responsibility',
    'perf(map): keep admitted names across the element-name threshold (#4307)',
    'style(git): format the new Rust tests',
    'design(header): one title bar height',
    'chore: drop a stale script',
    "Merge remote-tracking branch 'origin/main' into fix/app-shell-motion",
    "Merge branch 'feat/door-examples' into integration/empty-states-motion-2026-12-01",
    'Merge pull request #4336 from owner/claude/sharp-keller',
  ];

  it('refuses none of the subject shapes this repository writes', async () => {
    const refused = PRACTICE_SUBJECTS.filter((subject) => !checkCommitMessage(`${subject}\n`).ok);
    assert.deepEqual(refused, [], `the gate refuses subjects this repository writes:\n${refused.join('\n')}`);
  });

  it('refuses a link to an agent session, and says to delete the line', async () => {
    const session = 'https://claude.ai/code/session_01TESTtestTESTtest';
    for (const line of [`Claude-Session: ${session}`, `See ${session}`]) {
      const { status, stderr } = await runGitHook(`fix(map): keep the seat\n\nWhy.\n\n${line}\n`);
      assert.equal(status, 1, line);
      assert.match(stderr, /leave the agent session link out/);
      assert.ok(stderr.includes(line));
    }
    const kept = await runGitHook('fix(map): keep the seat\n\nA session link is refused now.\n\nCo-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>\n');
    assert.equal(kept.status, 0);
  });

  it('leaves generated subjects alone — merge, revert, fixup', async () => {
    assert.equal(judged("Merge branch 'x' into main\n").status, 0);
    assert.equal(judged('Revert "feat: 관문 모션 셋"\n').status, 0);
    assert.equal(judged('fixup! feat: 관문 모션 셋\n').status, 0);
  });

  it('ignores Git comment lines, which never ship', async () => {
    const { status } = await runGitHook('# Please enter the commit message\n# 한국어 안내문\n');
    assert.equal(status, 0);
  });
});

// The Codex-side secret read guard. It exists because the Claude side has a
// committable mechanism and Codex does not: deny-read filesystem policies are
// documented only for the user-level `~/.codex/config.toml`, and `.codexignore`
// was asked for repeatedly and never shipped. A project can still refuse the
// command, which is what this does.
//
// Its two failure modes pull against each other. Too narrow and a secret walks
// out through `head` or a pipeline; too broad and it refuses `cat .env.example`,
// which is tracked precisely so people can read it. Both directions are asserted.
describe('Codex secret read guard', () => {
  const HOOK = '.codex/hooks/block-secret-read.sh';
  const root = process.cwd();

  const fire = async (command) => {
    const result = await runHook(HOOK, shellCall(command), { env: { ATLAS_HOOK_ROOT: root } });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  const refuses = async (command) => assert.notEqual(await fire(command), '', `${command} must be refused`);
  const passes = async (command) => assert.equal(await fire(command), '', `${command} must not be refused`);

  it('is executable where .codex/hooks.json points', async () => {
    await access(HOOK, constants.X_OK);
  });

  it('refuses a direct read of every name .gitignore treats as a secret', async () => {
    const names = (await readFile('.gitignore', 'utf8'))
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => /^\.env(\.[A-Za-z0-9._-]+)?$/.test(line));
    assert.ok(names.length >= 3, '.gitignore lists no .env names — this sweep would pass vacuously');
    await eachOf(names.map((name) => `cat ${name}`), refuses);
  });

  it('follows the secret through pipelines, chains and command substitution', async () => {
    await eachOf([
      'pnpm build && cat .env',
      'echo hi; sed -n 1p .env',
      'xxd .env | head',
      'echo $(cat .env)',
      'grep KEY .env.prod',
      'cat config/.env',
    ], refuses);
  });

  it('leaves the tracked placeholder and ordinary work alone', async () => {
    await eachOf([
      'cat .env.example',
      'cp .env.example .env.local',
      'cat README.md',
      'pnpm test',
      'git commit -m "document .env handling"',
      'rg SECRET .',
    ], passes);
  });

  it('treats a heredoc body as data, not as a command', async () => {
    await passes("cat <<'EOF'\ncat .env\nEOF");
  });

  const KEY_SAMPLES = {
    'Read(**/*.pem)': 'cat certs/server.pem',
    'Read(**/*.p8)': 'cat ~/Downloads/AuthKey_ABC123.p8',
    'Read(**/*.p12)': 'base64 < build/developer-id.p12',
    'Read(**/*.key)': 'head -1 tauri-updater.key',
    'Read(**/id_rsa)': 'cat deploy/id_rsa',
    'Read(**/id_ed25519)': 'cat id_ed25519',
    'Read(**/id_ecdsa*)': 'cat keys/id_ecdsa',
    'Read(~/.ssh/**)': 'cat ~/.ssh/config',
    'Read(~/.ontology-atlas-signing/**)': 'cat ~/.ontology-atlas-signing/notes.txt',
    'Read(~/.config/gh/**)': 'cat ~/.config/gh/hosts.yml',
    'Read(~/.npmrc)': 'cat ~/.npmrc',
    'Read(~/.netrc)': 'cat $HOME/.netrc',
    'Read(~/.aws/**)': 'cat /Users/someone/.aws/credentials',
  };

  it('refuses every key and credential file the Claude deny list names', async () => {
    const deny = JSON.parse(await readFile('.claude/settings.json', 'utf8')).permissions.deny;
    const keyRules = deny.filter((rule) => !/^Read\(\.env/.test(rule));
    assert.ok(keyRules.length >= 10, 'the Claude deny list names no key files');
    assert.deepEqual(keyRules.filter((rule) => !(rule in KEY_SAMPLES)), [], 'a Claude deny rule has no Codex sample');
    await eachOf(keyRules.map((rule) => KEY_SAMPLES[rule]), refuses);
    await eachOf(['cat src/keyboard.ts', 'ls ~/.ssh', 'cat docs/DESKTOP-MACOS.md'], passes);
  });

  it('names the file, the rule, and the readable alternative when it refuses', async () => {
    const parsed = JSON.parse(await fire('cat .env'));
    assert.equal(parsed.hookSpecificOutput.permissionDecision, 'deny');
    const reason = parsed.hookSpecificOutput.permissionDecisionReason;
    assert.match(reason, /\.env/);
    assert.match(reason, /local-first\.md/);
    assert.match(reason, /\.env\.example/);
  });
});

// The fixture's stand-in for the markdown-language gate always fails, exercising the Markdown
// branch without this repository's docs.
async function sensorFixture() {
  const { mkdir } = await import('node:fs/promises');
  const directory = await mkdtemp(join(tmpdir(), 'fast-sensor-'));
  await mkdir(join(directory, 'scripts/quality/markdown-language'), { recursive: true });
  await writeFile(
    join(directory, 'scripts/quality/markdown-language/check.mjs'),
    'console.error("planted language finding"); process.exit(1);\n',
  );
  await mkdir(join(directory, 'docs'), { recursive: true });
  return directory;
}

describe('fast-sensor lane', () => {
  const SENSOR = '.claude/hooks/fast-sensor.sh';

  const fireHook = (hook, payload, projectDir) =>
    spawnWithInput('bash', [hook], {
      input: JSON.stringify(payload),
      encoding: 'utf8',
      env: { ...process.env, CLAUDE_PROJECT_DIR: projectDir },
    });

  const editPayload = (file) => ({ tool_name: 'Edit', tool_input: { file_path: file } });

  it('hands a Markdown gate finding back as additional context', async () => {
    const directory = await sensorFixture();
    try {
      const doc = join(directory, 'docs', 'note.md');
      await writeFile(doc, 'A note.\n');
      const result = fireHook(SENSOR, editPayload(doc), directory);
      assert.equal(result.status, 0, result.stderr);
      assert.match(result.stdout, /additionalContext/);
      assert.match(result.stdout, /planted language finding/);
      assert.match(result.stdout, /docs\/note\.md/);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('hands an ESLint warning back as additional context, and does not block', async () => {
    const directory = await sensorFixture();
    try {
      // The real ESLint, with one rule at the level that alone would exit 0.
      await symlink(join(process.cwd(), 'node_modules'), join(directory, 'node_modules'));
      // This repository's pnpm: a newer default one installs first, and empties the linked `node_modules`.
      const { packageManager } = JSON.parse(await readFile('package.json', 'utf8'));
      await writeFile(join(directory, 'package.json'), JSON.stringify({ name: 'sensor-fixture', type: 'module', packageManager }));
      await writeFile(join(directory, 'eslint.config.mjs'), 'export default [{ rules: { "no-var": "warn" } }];\n');
      const source = join(directory, 'scripts', 'example.mjs');
      await writeFile(source, 'export var planted = 1;\n');
      const result = fireHook(SENSOR, editPayload(source), directory);
      assert.equal(result.status, 0, result.stderr);
      const { additionalContext } = JSON.parse(result.stdout).hookSpecificOutput;
      assert.match(additionalContext, /eslint on scripts\/example\.mjs:[\s\S]*no-var/);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('stays silent for a clean real source file, and never blocks', () => {
    const result = fireHook(SENSOR, editPayload(join(process.cwd(), 'src/shared/lib/cn.ts')), process.cwd());
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, '');
  });

  it('leaves a file outside the repository alone', async () => {
    const directory = await sensorFixture();
    const elsewhere = await mkdtemp(join(tmpdir(), 'sensor-elsewhere-'));
    try {
      const doc = join(elsewhere, 'note.md');
      await writeFile(doc, 'A note that is not ours.\n');
      const result = fireHook(SENSOR, editPayload(doc), directory);
      assert.equal(result.status, 0, result.stderr);
      assert.equal(result.stdout, '', 'a scratch file outside the root must not be judged');
    } finally {
      await rm(directory, { recursive: true, force: true });
      await rm(elsewhere, { recursive: true, force: true });
    }
  });
});

// Codex sends an edit as `apply_patch` with a patch envelope in `tool_input.command` and no
// `file_path` key; these cases pin that payload.
describe('Codex apply_patch payload parity', () => {
  const codexEdit = (path) => ({
    hook_event_name: 'PreToolUse',
    tool_name: 'apply_patch',
    session_id: 'codex-parity',
    tool_input: {
      command: `*** Begin Patch\n*** Update File: ${path}\n@@\n-old\n+new\n*** End Patch`,
    },
  });

  const fire = (hook, payload, projectDir = process.cwd()) =>
    spawnWithInput('bash', [hook], {
      input: JSON.stringify(payload),
      encoding: 'utf8',
      env: { ...process.env, ATLAS_HOOK_ROOT: projectDir, CLAUDE_PROJECT_DIR: projectDir },
    });

  it('refuses a generated-output file named inside a patch envelope', () => {
    for (const path of [
      'public/docs-vault/manifest.json',
      `${process.cwd()}/src/entities/docs-vault/data/content.json`,
    ]) {
      const result = fire('.codex/hooks/block-generated-edit.sh', codexEdit(path));
      assert.equal(result.status, 0, result.stderr);
      assert.match(result.stdout, /"permissionDecision": "deny"/, path);
    }
  });

  it('leaves an ordinary file in a patch envelope alone', () => {
    const result = fire('.codex/hooks/block-generated-edit.sh', codexEdit('src/app/page.tsx'));
    assert.equal(result.stdout, '');
  });

  it('the Codex sensor reads a patch envelope, including a symlinked root', async () => {
    const directory = await sensorFixture();
    try {
      const { realpath } = await import('node:fs/promises');
      await writeFile(join(directory, 'docs', 'probe.md'), 'A probe.\n');
      // macOS reports /private/tmp for a /tmp root; the sensor must still judge
      // the file as repository-relative rather than silently finding nothing.
      const reported = join(await realpath(directory), 'docs', 'probe.md');
      const result = fire(
        '.codex/hooks/fast-sensor.sh',
        { ...codexEdit(reported), hook_event_name: 'PostToolUse' },
        directory,
      );
      assert.equal(result.status, 0, result.stderr);
      assert.match(result.stdout, /planted language finding/);
      assert.match(result.stdout, /docs\/probe\.md/);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});

/**
 * Links each program into `bin`, and what stands behind it on PATH into `${bin}-next`: Claude Code puts a
 * checking `rm` first on PATH that then starts the next one.
 */
async function linkPrograms(commands, bin) {
  await mkdir(`${bin}-next`);
  for (const command of commands) {
    const [first, next] = spawnSync('which', ['-a', command], { encoding: 'utf8' }).stdout.trim().split('\n');
    assert.ok(first, `fixture requires ${command}`);
    await symlink(first, join(bin, command));
    if (next) await symlink(next, join(`${bin}-next`, command));
  }
}

// The census comes from the checkout's own MCP server, never from a command found on PATH.
describe('inject-ontology-summary server resolution', () => {
  it('asks the checkout server, not an ontology-atlas found on PATH, from any folder of the checkout', async (t) => {
    if (!hasPython) {
      t.skip('python3 unavailable — hook is silent by design');
      return;
    }
    const root = await mkdtemp(join(tmpdir(), 'atlas-hook-server-order-'));
    const checkout = join(root, 'checkout');
    const nested = join(checkout, 'docs', 'notes');
    const bin = join(root, 'bin');
    const marker = join(root, 'path-cli-ran');
    const census = (nodes) => JSON.stringify({ byKind: { capability: nodes }, graph: { nodes, unresolvedEdges: 0 } });
    const run = (hook, cwd, projectDir) => spawnSync(join(bin, 'bash'), [resolve(hook)], {
      cwd,
      encoding: 'utf8',
      env: { ...process.env, PATH: `${bin}:${bin}-next`, CLAUDE_PROJECT_DIR: projectDir, OATLAS_VAULT: join(checkout, 'vault') },
    });
    try {
      await mkdir(join(checkout, 'mcp', 'scripts'), { recursive: true });
      await mkdir(join(checkout, 'vault'));
      await mkdir(nested, { recursive: true });
      await mkdir(bin);
      await linkPrograms(['bash', 'cat', 'sed', 'grep', 'head', 'mktemp', 'rm', 'python3', 'git'], bin);
      assert.equal(spawnSync('git', ['init', '-q', checkout]).status, 0, 'fixture requires git init');
      await symlink(process.execPath, join(bin, 'node'));
      await writeFile(join(checkout, 'mcp', 'scripts', 'call-tool.mjs'), `console.log(${JSON.stringify(census(2))});\n`);
      await writeFile(join(bin, 'ontology-atlas'), `#!/bin/sh\n/usr/bin/touch '${marker}'\necho '${census(9)}'\n`, { mode: 0o755 });
      const [claudeHook] = INJECT_HOOKS;
      const outsideAnyWorkTree = root;
      const sessions = [
        ...INJECT_HOOKS.flatMap((hook) => [[hook, checkout, ''], [hook, nested, '']]),
        [claudeHook, outsideAnyWorkTree, checkout],
      ];
      for (const [hook, cwd, projectDir] of sessions) {
        const result = run(hook, cwd, projectDir);
        assert.equal(result.status, 0, result.stderr);
        assert.match(result.stdout, /Ontology vault: 2 nodes/, `${hook} from ${cwd}: ${result.stdout}`);
        await assert.rejects(access(marker), `${hook} from ${cwd} ran the ontology-atlas found on PATH`);
      }
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe('inject-ontology-summary executable recovery', () => {
  for (const scenario of ['broken', 'drift', 'missing-current', 'missing-legacy', 'missing-start-failed', 'building', 'unsupported']) {
    it(`runs the suggested recovery (or names none) for ${scenario} in a source checkout`, async () => {
      const root = await mkdtemp(join(tmpdir(), 'atlas-hook-recovery-'));
      const checkout = join(root, "checkout with 'quote $dollar;");
      const vault = join(checkout, 'vault with spaces');
      const bin = join(root, 'bin');
      try {
        await mkdir(join(checkout, 'mcp', 'scripts'), { recursive: true });
        await mkdir(join(checkout, 'mcp', 'node_modules'), { recursive: true });
        await mkdir(vault);
        await mkdir(bin);
        await writeFile(join(checkout, 'mcp', 'package.json'), '{}');
        await linkPrograms(['bash', 'cat', 'sed', 'grep', 'head', 'mktemp', 'rm', 'python3'], bin);
        await symlink(process.execPath, join(bin, 'node'));
        await writeFile(join(bin, 'pnpm'), '#!/usr/bin/env node\n' +
          'require("fs").writeFileSync(process.env.INSTALL_LOG, JSON.stringify(process.argv.slice(2)));',
          { mode: 0o755 });
        await writeFile(join(checkout, 'mcp', 'scripts', 'call-tool.mjs'), `
          if (process.argv[4] === '{"operation":"health"}') {
            console.log(JSON.stringify(process.argv.slice(2)));
          } else if (process.env.SCENARIO === 'drift') {
            console.log(JSON.stringify({ byKind: { capability: 1 }, graph: { nodes: 1, unresolvedEdges: 1 } }));
          } else {
            const reasons = {
              'missing-current': '[ontology-atlas-mcp] The MCP server is now a compiled program, and this checkout has not built it.',
              'missing-legacy': '[ontology-atlas-mcp] The built MCP server is older than this checkout, so it was not started.',
              'missing-start-failed': '[ontology-atlas-mcp] Could not start /x/ontology-atlas-mcp-rust: spawn EACCES',
              building: '[ontology-atlas-mcp] The MCP server is being built after a pull, so it was not started.',
              unsupported: '[ontology-atlas-mcp] The MCP server does not support win32 arm64 yet.',
            };
            console.error(reasons[process.env.SCENARIO] ?? 'missing-uid');
            process.exit(1);
          }
        `);
        for (const hook of INJECT_HOOKS) {
          const installLog = join(root, 'install.json');
          await rm(installLog, { force: true });
          const env = { ...process.env, PATH: `${bin}:${bin}-next`, CLAUDE_PROJECT_DIR: '', OATLAS_VAULT: vault,
            SCENARIO: scenario, INSTALL_LOG: installLog };
          const result = spawnSync(join(bin, 'bash'), [resolve(hook)], {
            cwd: checkout, env, encoding: 'utf8',
          });
          assert.equal(result.status, 0, result.stderr);
          if (scenario === 'unsupported') {
            assert.match(result.stdout, /not supported on this platform yet/u);
            assert.doesNotMatch(result.stdout, /`|Vault will not compile|mcp:build-local/u);
            await assert.rejects(access(installLog));
            continue;
          }
          const command = result.stdout.match(/`([^`]+)`/u)?.[1];
          assert.ok(command, `${hook}: no recovery command: ${result.stdout}`);
          const repair = spawnSync(join(bin, 'bash'), ['-c', command], {
            cwd: checkout, env, encoding: 'utf8',
          });
          assert.equal(repair.status, 0, `${hook}: ${repair.stderr}`);
          assert.deepEqual(JSON.parse(repair.stdout), [vault, 'query_ontology', '{"operation":"health"}']);
          if (scenario === 'building') {
            assert.match(result.stdout, /Wait for the build to finish/u);
            assert.doesNotMatch(result.stdout, /Vault will not compile|pnpm mcp:build-local/u);
          }
          if (scenario.startsWith('missing')) {
            assert.deepEqual(JSON.parse(await readFile(installLog, 'utf8')),
              ['mcp:build-local']);
          } else {
            await assert.rejects(access(installLog));
          }
        }
      } finally {
        await rm(root, { recursive: true, force: true });
      }
    });
  }
});

describe('session length notice', () => {
  const runNotice = async (responses, directory) => {
    const transcript = join(directory, 'session.jsonl');
    const lines = [];
    for (let i = 0; i < responses; i += 1) {
      lines.push(JSON.stringify({ type: 'assistant', timestamp: new Date().toISOString(), message: { id: `msg_${i}` } }));
      lines.push(JSON.stringify({ type: 'assistant', message: { id: `msg_${i}` } }));
    }
    await writeFile(transcript, `${lines.join('\n')}\n`, 'utf8');
    return spawnWithInput('bash', ['.claude/hooks/session-length.sh'], {
      input: JSON.stringify({ transcript_path: transcript, session_id: 'notice' }),
      encoding: 'utf8',
      env: { ...process.env, TMPDIR: directory },
    });
  };

  it('tells the owner once a session passes the turn budget, counting each response once', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'session-length-'));
    try {
      assert.equal((await runNotice(299, directory)).stdout, '');
      const first = await runNotice(300, directory);
      assert.match(JSON.parse(first.stdout).systemMessage, /300 turns .* start a fresh session with \/clear/);
      assert.equal((await runNotice(301, directory)).stdout, '');
      assert.match(JSON.parse((await runNotice(450, directory)).stdout).systemMessage, /450 turns/);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
