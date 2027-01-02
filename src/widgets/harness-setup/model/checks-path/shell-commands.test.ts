import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { classifyCommand, normalizeCommandWords, shellCommands } from './shell-commands';

const FIXTURES = join(__dirname, '../../../../../tests/fixtures/harness-checks-path');
const prePush = readFileSync(join(FIXTURES, 'pre-push'), 'utf8');

const written = (text: string) => shellCommands(text).map((command) => command.written);
const noDeclarations = () => null;
const classify = (text: string, checkScripts: readonly string[] = []) =>
  shellCommands(text).map((command) => classifyCommand(command, { checkScripts: new Set(checkScripts), declare: noDeclarations }));

describe('shellCommands', () => {
  it('reads the commands a pre-push hook runs, including quoted lane commands and substitutions', () => {
    expect(written(prePush)).toEqual([
      'node scripts/ci/prepush-unit-plan.mjs "--base=$MERGE_BASE"',
      "pnpm exec tsc -b",
      'pnpm exec eslint --max-warnings=0 --',
      "cargo test -p a",
      'pnpm docs-vault:build',
    ]);
  });

  it('reads the same commands where the lines end as Windows ends them', () => {
    const samples = [prePush, 'pnpm exec \\\n  tsc -b\npnpm lint', 'cat <<EOF\npnpm lint\nEOF\npnpm test', 'if true; then\n  pnpm lint\nfi'];
    for (const sample of samples) expect(written(sample.replaceAll('\n', '\r\n'))).toEqual(written(sample));
  });

  it('never reads a commented-out line, a heredoc body or an echoed string as a command', () => {
    const commands = written(prePush).join('\n');
    expect(commands).not.toContain('clippy');
    expect(commands).not.toContain('playwright');
    expect(commands).not.toContain('pnpm lint');
    expect(commands).not.toContain('vitest');
  });

  it('leaves setup lines out', () => {
    expect(
      written(['corepack enable', 'pnpm install --frozen-lockfile', 'npm ci', 'rustup toolchain install', 'git fetch', 'mkdir -p out', 'pnpm --version'].join('\n')),
    ).toEqual([]);
  });

  it('joins continuation lines and splits on shell operators', () => {
    expect(written('pnpm exec vitest run \\\n  --shard=1/3 && cargo fmt --check; node scripts/a.mjs | tee log')).toEqual([
      'pnpm exec vitest run --shard=1/3',
      'cargo fmt --check',
      'node scripts/a.mjs',
    ]);
  });

  it('keeps a GitHub expression and a quoted substitution inside one word', () => {
    const [command] = shellCommands('node scripts/ci/run-ci-lane.mjs --lane=unit --base="${PLAN_BASE:-origin/$BASE_REF}" --shard=${{ matrix.shard }}/3');
    expect(command.words).toEqual([
      'node',
      'scripts/ci/run-ci-lane.mjs',
      '--lane=unit',
      '--base=${PLAN_BASE:-origin/$BASE_REF}',
      '--shard=${{ matrix.shard }}/3',
    ]);
  });

  it('reads the command inside an if condition and drops redirections', () => {
    expect(written('if node scripts/proof.mjs --covers="$BASE" >/dev/null 2>&1; then proof=yes; fi')).toEqual([
      'node scripts/proof.mjs --covers="$BASE"',
    ]);
  });

  it('reads a program outside the runner list, a wrapper by the command it quotes, and leaves shell utilities out', () => {
    const shell = 'for attempt in 1 2; do pytest -q && break; done\nsleep "$((attempt * 30))"\n[ "$PLAN" != "success" ]';
    expect(written(`${shell}\n./gradlew test\nlane unit 'go test ./...'\nset -e\nexport A=1\ncat log | grep x\njq . out.json\ntest -f a`)).toEqual([
      'pytest -q',
      './gradlew test',
      'go test ./...',
    ]);
  });

  it('reads a program whose quoted argument holds plain words', () => {
    expect(written('pytest -m "not slow"')).toEqual(['pytest -m "not slow"']);
    expect(written("pytest -k 'test_login or test_logout'")).toEqual(["pytest -k 'test_login or test_logout'"]);
  });

  it('reads a wrapper that quotes a program outside the runner list, at least as itself', () => {
    expect(written("lane unit 'pytest -q'")).toEqual(["lane unit 'pytest -q'"]);
    expect(written("lane() { \"$@\"; }\nlane unit 'pytest -q'")).toEqual(['pytest -q']);
    expect(written("touched() { :; }\nif touched '^docs/|^scripts/(docs-vault/build|lib/(records|parse))'; then pnpm test; fi")).toEqual(['pnpm test']);
  });

  it('never reads a path inside a quoted pattern as a script the hook calls', () => {
    const touched = 'touched() { :; }\n';
    expect(written(`${touched}if touched '^docs/|^scripts/lib/frontmatter-codec\\.mjs'; then pnpm docs-vault:build; fi`)).toEqual(['pnpm docs-vault:build']);
    expect(written(`${touched}touched 'src/|scripts/lib/parse.mjs' && pnpm test`)).toEqual(['pnpm test']);
    expect(written(`${touched}touched '^(node|cargo)$' && pnpm test`)).toEqual(['pnpm test']);
    expect(written(`lane() { "$@"; }\nlane a 'scripts/check.sh'\nlane b "$ROOT/scripts/check.sh"\nlane c 'grep "\\.ts$" list | xargs eslint'`)).toEqual([
      'scripts/check.sh',
      '$ROOT/scripts/check.sh',
      'eslint',
    ]);
  });

  it('never reads a case pattern as a program', () => {
    expect(written('case "$EV" in\n  push|pull_request) pnpm test ;;\n  (release) pnpm lint ;;\n  *) echo skip ;;\nesac')).toEqual(['pnpm test', 'pnpm lint']);
    expect(written('while read a b c d; do\n  case "$c" in\n    refs/heads/main) pnpm test ;;\n  esac\ndone\npytest')).toEqual(['pnpm test', 'pytest']);
    expect(written('case $1 in lint) pnpm lint ;; test|unit) pnpm test ;; esac')).toEqual(['pnpm lint', 'pnpm test']);
  });

  it('never reads arithmetic or an array literal as a program', () => {
    expect(written('((n++))\nfor ((i=0; i<3; i++)); do pnpm test; done\nif (( n > 3 )); then exit 1; fi\nlet n++')).toEqual(['pnpm test']);
    expect(written('files=(a b c)\nBRANCHES+=(main develop)\npnpm test')).toEqual(['pnpm test']);
  });

  it.each([
    'TMP=$(mktemp -d)',
    'make -j"$(nproc)" verify',
    'for i in $(seq 1 3); do :; done',
    'i=$(expr $i + 1)',
    'shopt -s globstar',
    'ulimit -n 4096',
    'sudo apt update\nsudo apt install -y libfoo\nsudo apt-get update',
    'go version',
    'java -version',
    'docker compose up -d',
    'curl -fsSL https://example.test/install | bash',
    'curl -fsSL https://example.test/install | sh -s -- -y',
    'echo "version=$(node -p "require(\'./package.json\').version")" >> "$GITHUB_OUTPUT"',
    'VERSION=$(node -e "console.log(1)")',
    "python3 - <<'PY'\nprint(1)\nPY",
  ])('reads no check in the setup line %j', (text) => {
    expect(written(text).filter((command) => command !== 'make -j"$(nproc)" verify')).toEqual([]);
  });

  it('reads the program behind env, timeout and xvfb-run', () => {
    expect(written('env CI=true pnpm test\ntimeout 600 pnpm lint\ntimeout -k 5 10m pytest -q\nxvfb-run -a pnpm test:e2e\nxvfb-run -s "-screen 0 1x1x24" pytest')).toEqual([
      'pnpm test',
      'pnpm lint',
      'pytest -q',
      'pnpm test:e2e',
      'pytest',
    ]);
  });

  it('reads a long line in time linear in its length', () => {
    const long = `pnpm exec tsc ${'"a\\" b" '.repeat(20_000)}`;
    expect(shellCommands(long)).toHaveLength(1);
  });
});

describe('normalizeCommandWords', () => {
  it.each([
    [['pnpm', 'exec', 'tsc', '-b'], ['tsc', '-b']],
    [['npx', 'tsc', '-b'], ['tsc', '-b']],
    [['cargo', 'test'], ['cargo', 'test']],
  ])('strips the runner prefix from %j', (words, expected) => {
    expect(normalizeCommandWords(words)).toEqual(expected);
  });
});

describe('classifyCommand', () => {
  it.each([
    ['pnpm exec tsc -b', 'typeCheck', 'tsc'],
    ['npx eslint .', 'lint', 'eslint'],
    ['pnpm vitest run', 'unitTests', 'vitest'],
    ['pnpm exec node --test -- a.test.mjs', 'nodeTests', 'node --test'],
    ['pnpm exec playwright test', 'browserTests', 'playwright test'],
    ['cargo test -p a', 'rustTests', 'cargo test'],
    ['cargo nextest run', 'rustTests', 'cargo nextest'],
    ['cargo clippy --workspace', 'rustLint', 'cargo clippy'],
    ['cargo fmt --check', 'rustFormat', 'cargo fmt'],
    ['cargo audit --deny unsound', 'dependencyAudit', 'cargo audit'],
    ['pnpm audit --prod', 'dependencyAudit', 'pnpm audit'],
    ['pnpm tauri build --bundles deb', 'appBuild', 'tauri build'],
  ])('names %s as a check by the tool table', (text, tool, toolCommand) => {
    const [fact] = classify(text);
    expect(fact).toMatchObject({ kind: 'check', tool, toolCommand, checkScript: null, script: null });
  });

  it('names a check script by its package script name, whichever runner calls it', () => {
    for (const text of ['pnpm lint', 'pnpm run lint', 'npm run lint', 'yarn lint']) {
      expect(classify(text, ['lint'])[0]).toMatchObject({ kind: 'check', checkScript: 'lint', tool: null, name: 'lint' });
    }
    expect(classify('npm test', ['test'])[0]).toMatchObject({ kind: 'check', checkScript: 'test' });
  });

  it.each([
    ['node scripts/x.mjs --flag', 'scripts/x.mjs', 'x.mjs'],
    ['node ./scripts/x.mjs', 'scripts/x.mjs', 'x.mjs'],
    ['bash scripts/check.sh', 'scripts/check.sh', 'check.sh'],
    ['./scripts/check.sh', 'scripts/check.sh', 'check.sh'],
    ['pnpm docs-vault:build', 'docs-vault:build', 'docs-vault:build'],
    ['make verify', 'make verify', 'make verify'],
  ])('names %s as a script Atlas does not read', (text, script, name) => {
    expect(classify(text)[0]).toMatchObject({ kind: 'script', script, name, tool: null });
  });

  it('names the make target after flag values and assignments', () => {
    expect(classify('make -C sub test')[0]).toMatchObject({ kind: 'script', script: 'make test' });
    expect(classify('make -j 4 ARGS=x verify')[0]).toMatchObject({ kind: 'script', script: 'make verify' });
  });

  it('reads a build package script ending at a colon as a build', () => {
    expect(classify('pnpm build:web')[0]).toMatchObject({ builds: true });
    expect(classify('pnpm docs:build')[0]).toMatchObject({ builds: true });
    expect(classify('pnpm builder')[0]).toMatchObject({ builds: false });
  });

  it('names an inline program or a build step as neither a check nor a script', () => {
    expect(classify('node -p "require(\'./package.json\').version"')[0]).toMatchObject({ kind: 'other' });
    expect(classify('cargo check --workspace')[0]).toMatchObject({ kind: 'other' });
  });

  it('takes what the programs file declares over the command shape', () => {
    const [fact] = shellCommands('node scripts/ci/run-ci-lane.mjs --lane=gates').map((command) =>
      classifyCommand(command, { checkScripts: new Set(), declare: () => ['typecheck'] }),
    );
    expect(fact).toMatchObject({ kind: 'script', script: 'scripts/ci/run-ci-lane.mjs', declared: ['typecheck'] });
  });
});
