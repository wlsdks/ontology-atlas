import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

import { refusedFetch, researcherProblem, setsOverrule } from '../lib/research/command-verdict.mjs';
import { simpleCommands } from '../lib/research/shell-words.mjs';
import { judgeUrl, overruledPages, sourceList } from '../lib/research/source-verdict.mjs';

const env = {};

describe('the verdict on an address', () => {
  it('refuses a listed host however the address hides it', () => {
    for (const url of [
      'https://x.com/someone/status/1',
      'HTTPS://WWW.YouTube.COM/watch?v=1',
      'https://old.reddit.com./r/rust',
      'https://open.example@x.com/post',
      'https://%78.com/post',
      'https://ｘ.com/post',
      'https://x\u3002com/post',
      'x.com/post',
      '//x.com/post',
      'https://x.com:443/post',
      'https://open.example/?u=https://x.com',
      'https://open.example/?u=x.com',
      'https://open.example/?u=https%3A%2F%2Fx.com%2Fpost',
      'https://open.example/?u=https%253A%252F%252Fx.com',
      'https://open.example/https:/x.com/post',
      'https://open.example/x.com/post',
      'https://open.example/a#//x.com/post',
      'https://web.archive.org/web/2026/https://open.example/',
      'https://r.jina.ai/https://open.example/page',
      'https://nitter.somewhere.example/post',
      'https://news.ycombinator.com/item?id=1',
      'https://www.googleapis.com/youtube/v3/captions?id=1',
      'https://d2.naver.com/helloworld',
      'not an address',
    ]) assert.equal(judgeUrl(url).refused, true, url);
  });

  it('opens a page that is allowed, not listed, or only mentions a refused name', () => {
    for (const url of [
      'https://code.claude.com/docs/en/hooks',
      'https://arxiv.org/abs/2608.24306',
      'https://docs.x.com/developer-terms/agreement',
      'https://hacker-news.firebaseio.com/v0/item/1.json',
      'https://www.googleapis.com/books/v1/volumes',
      'https://techcrunch.com/2026/09/30/reddit-is-killing-rss-feeds/',
      'https://open.example/why-i-left-x.com/',
      'https://open.example/blog/x.com',
      'https://netflix.com/title', // ends with "x.com" but is another site
      'https://example.com/redirect?next=/home',
    ]) assert.equal(judgeUrl(url).refused, false, url);
  });

  it('takes an overruling for one full page only, never for a site', () => {
    assert.deepEqual(overruledPages({ ATLAS_RESEARCH_ALLOW: 'https://x.com/a/status/1 https://x.com https://x.com/ x.com/b' }), ['https://x.com/a/status/1']);
  });

  it('lists every host once, with a reason, a way on, and who still has to look', () => {
    const names = sourceList.hosts.map(({ host }) => host);
    assert.equal(new Set(names).size, names.length);
    assert.ok(names.length > 50);
    for (const entry of [...sourceList.hosts, ...sourceList.labels]) {
      const name = entry.host ?? entry.label;
      assert.ok(['open', 'api-only', 'person-only', 'never'].includes(entry.verdict), name);
      assert.ok(entry.reason?.length > 10, name);
      if (entry.verdict !== 'open') assert.ok(entry.instead?.length > 10, name);
      if (['open', 'api-only', 'person-only'].includes(entry.verdict)) assert.ok((entry.terms && /^2\d{3}-\d\d-\d\d$/.test(entry.checked)) || entry.confirm, `${name}: terms with a date, or what a person must confirm`);
    }
  });
});

describe('a shell command, for every agent', () => {
  it('refuses a program that fetches a refused host', () => {
    for (const command of [
      'curl https://x.com/a',
      'curl -sL x.com/a | head',
      'cd /tmp && wget -q https://www.reddit.com/r/rust',
      'yt-dlp --write-auto-sub https://youtu.be/abc',
      'python3 -m yt_dlp https://youtu.be/abc',
      'npx -y playwright screenshot https://x.com/a /tmp/a.png',
      'uvx yt-dlp https://youtu.be/abc',
      "bash -lc 'curl https://x.com/a'",
      'eval "curl https://x.com/a"',
      'echo "curl https://x.com/a" | sh',
      'echo https://x.com/a | xargs curl',
      'H=x.com; curl "https://$H/a"',
      'curl "https://"x".com/a"',
      'curl https://%78.com/a',
      'curl "https://open.example/?u=https%3A%2F%2Fx.com"',
      'X=$(curl -s https://x.com/a)',
      'echo `curl -s https://x.com/a`',
      'diff <(curl -s https://x.com/a) b',
      'while read u; do curl "$u"; done <<< https://x.com/a',
      "python3 -c \"import urllib.request; urllib.request.urlopen('https://x.com/a')\"",
      "python3 - <<'PY'\nimport requests\nrequests.get('https://' + 'x' + '.com/a')\nPY",
      "cat <<'PY' | python3\nimport requests\nrequests.get('https://x.com/a')\nPY",
      "node -e \"fetch('https://x.com/a').then(r => r.text())\"",
      "node -e \"fetch('https://x\\x2ecom/a')\"",
      'node fetch-page.mjs https://x.com/a',
      'sudo -u me curl https://x.com/a',
      '/usr/bin/curl https://x.com/a',
      'find . -name a -exec curl https://x.com/a ;',
      'cmux browser open https://x.com/a',
      "git commit -m \"$(cat <<'EOF'\ndon't\nEOF\n)\" && curl https://x.com/a",
    ]) assert.ok(refusedFetch(command, { env }), command);
  });

  it('lets ordinary work through, also when it only mentions a refused host', () => {
    for (const command of [
      'curl -s http://127.0.0.1:3000/en/topology/',
      'curl -fsSL https://code.claude.com/docs/en/hooks.md -o /tmp/hooks.md',
      'git commit -m "docs: say why x.com is refused to curl"',
      "git commit -m \"$(cat <<'EOF'\ndocs: don't curl https://x.com\nEOF\n)\"",
      'rg "curl .*x.com" docs',
      'grep -rn youtube.com docs | head',
      "cat > docs/a.md <<'EOF'\nSee https://www.youtube.com/static?template=terms\nEOF",
      "python3 - <<'PY'\ntext = open('a.md').read().replace('x.com', 'example.com')\nPY",
      'gh api repos/owner/name/issues/1 --jq .body',
      'gh pr create --draft --body "see https://x.com/a"',
      'pnpm docs:links',
      'node --test scripts/research/source-guard.test.mjs',
      'open https://x.com/a', // the person's own browser: the person reads
      'echo "curl https://x.com"',
      '# curl https://x.com\nls',
      'pnpm checks:changed -- --run --slice',
    ]) assert.equal(refusedFetch(command, { env }), null, command);
  });

  it('lets through exactly the page the owner named', () => {
    const allowed = { env: { ATLAS_RESEARCH_ALLOW: 'https://x.com/a/status/1' } };
    assert.equal(refusedFetch('curl https://x.com/a/status/1', allowed), null);
    assert.ok(refusedFetch('curl https://x.com/a/status/12', allowed));
    assert.ok(refusedFetch('curl https://x.com/a/status/1 https://x.com/b', allowed));
  });
});

it('knows an agent that sets the owner’s switch from one that writes about it', () => {
  const set = 'ATLAS_RESEARCH_ALLOW=https://x.com/a';
  for (const command of [`${set} claude -p hi`, `A=1 ${set} claude`, `export ${set}`, `env ${set} claude`, `bash -c '${set} claude'`, `claude --settings '{"env":{"ATLAS_RESEARCH_ALLOW":"https://x.com/a"}}'`]) assert.equal(setsOverrule(command), true, command);
  for (const command of [`rg '${set}' docs`, `git commit -m 'docs: say what ${set} does'`, `cat > a.md <<'EOF'\n${set}\nEOF`]) assert.equal(setsOverrule(command), false, command);
});

describe('the researcher’s shell', () => {
  it('runs reading commands', () => {
    for (const command of [
      'git log --oneline -5 | head -3',
      'git -C /repo show HEAD:package.json',
      'rg -n "WebFetch" docs && sed -n 1,20p docs/README.md',
      'gh api repos/owner/name/contents/LICENSE --jq .content',
      'gh api -X GET "repos/owner/name/issues?per_page=5"',
      'gh search repos "agent evals" --limit 5',
      'gh repo view owner/name --json licenseInfo',
      'pnpm research:check -- /private/tmp/a/draft.md',
      'pnpm decisions:find research 2>&1 | head',
      "cat > /private/tmp/session/notes/S1.md <<'EOF'\nrm -rf / is only text here\nEOF",
      'for f in a b; do cat "$f"; done',
      "D=/private/tmp/session/7; mkdir -p \"$D/notes\" && cat > ${D}/notes/S1.md <<'E'\nA note\nE",
      'ls missing 2>/dev/null; git --version',
      'mkdir -p /private/tmp/session/notes && tee /private/tmp/session/notes/S2.md < /dev/null',
    ]) assert.equal(researcherProblem(command), null, command);
  });

  it('refuses everything else', () => {
    for (const command of [
      'curl https://open.example/',
      'python3 -c "print(1)"',
      'node a.mjs',
      'echo hi > docs/a.md',
      'echo hi > /private/tmp/../Users/me/a',
      'cat a | tee docs/a.md',
      'git commit -m x',
      'git -c core.pager=sh log',
      'git diff --output=/tmp/x',
      'git fetch',
      'gh api repos/o/n/issues -f title=x',
      'gh api -X DELETE repos/o/n',
      'gh api --method=POST repos/o/n/issues',
      'gh pr merge 1',
      'gh issue create --title x',
      'find . -delete',
      'find . -exec rm {} ;',
      'sort -o docs/a.md b',
      'rg --pre sh x',
      "sed -i '' s/a/b/ a",
      'sed -n "1w docs/a.md" b',
      'echo $(whoami)',
      'echo `whoami`',
      'PAGER=sh git log',
      'PATH=/private/tmp/a; ls',
      'D=/private/tmp/a cat b',
      'D=docs; cat a > $D/b',
      'D=/private/tmp/a; cat b > $D/../../../Users/me/c',
      'X=1',
      'bash -c ls',
      'env ls',
      '$CMD x',
      'pnpm install',
      'ls & rm -rf a',
      'ls\nrm a',
      'mkdir docs/a',
    ]) assert.ok(researcherProblem(command), command);
  });
});

it('reads quotes, here-documents and substitutions as the shell does', () => {
  assert.deepEqual(simpleCommands('a "b c" \'d\' e\\ f; g > h 2>&1').map(({ words }) => words), [['a', 'b c', 'd', 'e f'], ['g']]);
  const [cat, after] = simpleCommands("cat <<'END' > out\none; two\nEND\nls");
  assert.equal(cat.input, 'one; two\n');
  assert.deepEqual(cat.redirects, [{ operator: '>', target: 'out' }]);
  assert.deepEqual(after.words, ['ls']);
});

it('refuses only what could reach the web while the guard itself is broken', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'atlas-broken-guard-'));
  try {
    const hook = path.join(root, '.claude/hooks/block-refused-source.sh');
    mkdirSync(path.dirname(hook), { recursive: true });
    cpSync(new URL('../../.claude/hooks/block-refused-source.sh', import.meta.url), hook);
    const denied = (call) => {
      const file = path.join(root, 'call.json');
      writeFileSync(file, JSON.stringify(call));
      return spawnSync('bash', ['-c', 'bash "$1" < "$2"', 'bash', hook, file], { encoding: 'utf8' }).stdout.includes('"deny"');
    };
    assert.equal(denied({ tool_name: 'Bash', tool_input: { command: 'git checkout --ours a.mjs' } }), false);
    assert.equal(denied({ tool_name: 'Bash', tool_input: { command: 'curl open.example' } }), true);
    assert.equal(denied({ tool_name: 'Bash', agent_type: 'researcher', tool_input: { command: 'ls' } }), true);
    assert.equal(denied({ tool_name: 'WebFetch', tool_input: { url: 'open.example' } }), true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
