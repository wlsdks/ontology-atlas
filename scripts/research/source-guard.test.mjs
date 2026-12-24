import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';

import { refusedFetch, setsOverrule } from '../lib/research/command-verdict.mjs';
import { GH_READS, GIT_VERBS, PROGRAMS } from '../lib/research/reading-commands.mjs';
import { programsInSettings, researcherProblem as problemIn } from '../lib/research/researcher-shell.mjs';
import { simpleCommands } from '../lib/guards/shell-words.mjs';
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
      'cat <<EOF\n$(curl -s https://x.com/a)\nEOF',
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

describe('the web-researcher’s shell', () => {
  const researcherProblem = (command, options) => problemIn(command, { programsSetFor: () => [], ...options });

  it('runs reading commands', () => {
    for (const command of [
      'git log --oneline -5 | head -3',
      "git --no-pager log -n 5 --since='2 weeks ago' --format='%h %an %s' -- docs/*.md",
      'git show HEAD:package.json && git show --stat HEAD~2',
      'git diff main...HEAD --name-only -- src',
      'git grep -n "WebFetch" -- docs',
      'git log -Sneedle -p --no-textconv --no-ext-diff -3',
      'git blame -L 10,20 README.md',
      'cd docs && git status --short',
      'rg -n "WebFetch" docs && sed -n 1,20p docs/README.md',
      "rg -il -g '!node_modules' -g '*.md' -e 'a{2}$' --max-count=3 docs | head -20",
      'grep -rnE --include=*.md "x|y" docs | cut -d: -f1 | sort -u | uniq -c | sort -k1,1nr',
      "find docs -maxdepth 2 -name '*.md' -mtime -7 \\( -size +1k -o -empty \\) -print",
      "jq -r '.hosts[] | .host' scripts/data/research-sources.json | tr -d '\"' | wc -l",
      "jq -n --arg a b '$a'",
      'diff -u a b; comm -12 a b; stat -f %m a; file -b a; tail -n +5 a; ls -la docs/*.md',
      'date +%F; date -u -r 0 "+%Y-%m-%d"; sleep 2',
      'gh api repos/owner/name/contents/LICENSE --jq .content',
      'gh api -X GET "repos/owner/name/issues?per_page=5"',
      "gh api -H 'Accept: application/vnd.github.raw+json' repos/owner/name/readme | head -50",
      "gh api 'search/code?q=repo:owner/name+evals' --paginate -q '.items[].path'",
      'gh search repos "agent evals" --limit 5',
      'gh search code --repo owner/name evals --json path,url -L 5',
      'gh repo view owner/name --json licenseInfo',
      'gh issue view 12 -R owner/name --comments',
      'gh pr list --repo owner/name --state merged --search "flaky" --limit 10',
      'gh release list -R https://github.com/owner/name',
      'pnpm research:check -- /private/tmp/a/draft.md; echo "exit $?"',
      'pnpm -s decisions:find research --limit=3 2>&1 | head',
      'pnpm research:overlap -- /private/tmp/a/draft.md',
      "cat > /private/tmp/session/notes/S1.md <<'EOF'\nrm -rf / is $(only) text here\nEOF",
      "cat >> /private/tmp/session/notes/S1.md <<\\EOF\n- `more` of it\nEOF",
      'for f in a b; do cat "$f"; done',
      'for f in docs/*.md; do\n  echo "== $f"\n  head -5 "$f"\ndone',
      "D=/private/tmp/session/7; mkdir -p \"$D/notes\" && cat > ${D}/notes/S1.md <<'E'\nA note\nE",
      'D=/private/tmp/session/7\n\ncat "$D"/notes/*.md > "$D/draft.md"',
      'grep -n needle *.md; for d in *; do echo === "$d"; done; ls ~/notes',
      'cd /private/tmp/a && gh api repos/owner/name --jq .license && gh release list -R owner/name && sort ./*',
      'if [ -f docs/README.md ]; then wc -l docs/README.md; fi',
      'ls missing 2>/dev/null; git --version',
      "printf '%s\\n' 'costs $5' | tee /dev/null",
      'mkdir -p /private/tmp/session/notes && tee /private/tmp/session/notes/S2.md < /dev/null',
    ]) assert.equal(researcherProblem(command), null, command);
  });

  it('refuses everything else', () => {
    for (const command of [
      'curl https://open.example/',
      'python3 -c "print(1)"',
      'node a.mjs',
      '/private/tmp/a/ls',
      'bash -c ls',
      'env ls',
      '$CMD x',
      'ls & rm -rf a',
      'ls\nrm a',
      'git commit -m x',
      'git fetch',
      'gh pr merge 1',
      'gh issue create --title x',
      'pnpm install',
      'pnpm --script-shell=a research:check',
      'find . -delete',
      'find . -exec rm {} ;',
      'rg --pre sh x',
      "sed -i '' s/a/b/ a",
      'sed -n "1w docs/a.md" b',
      'date 010100002027',
    ]) assert.ok(researcherProblem(command), command);
  });

  it('refuses an option it does not know, however it is shortened, grouped or placed', () => {
    for (const command of [
      'sort -o docs/a.md b',
      'sort -uo docs/a.md b',
      'sort --outpu=docs/a.md b',
      'git diff --output=/tmp/x',
      'git diff --outpu=/tmp/x',
      'git grep --open-files=true x',
      'git grep -nOtrue x',
      'git log -p --ext-d',
      'git log --format=%G?',
      "git log --pretty='%h %G?'",
      'git cat-file --filters HEAD:a',
      'gh api repos/o/n/issues -f title=x',
      'gh api repos/o/n/issues -iftitle=x',
      'gh api repos/o/n/issues --raw-field=title=x',
      'gh api -X DELETE repos/o/n',
      'gh api -iXDELETE repos/o/n',
      'gh api -X=DELETE repos/o/n',
      'gh api --method=POST repos/o/n/issues',
      "gh api -H 'X-HTTP-Method-Override: DELETE' repos/o/n",
      'gh repo view owner/name -w',
      'file -C -m a',
      'diff -l a b',
      'rg -nz x',
      'grep --filter=x:true a',
      'printf -v PATH /private/tmp/a',
      'head -n --x a',
    ]) assert.match(researcherProblem(command) ?? '', /option|may only|starts another program|`Accept`/, command);
  });

  it('refuses a second file where that one is written', () => {
    assert.match(researcherProblem('uniq a docs/b'), /at most 1/);
    assert.match(researcherProblem('uniq -c -- a docs/b'), /at most 1/);
    assert.match(researcherProblem('uniq docs/*'), /not as a pattern/);
  });

  it('writes below the scratchpad only', () => {
    for (const command of [
      'echo hi > docs/a.md',
      'echo hi > /private/tmp/../Users/me/a',
      'cat a | tee docs/a.md',
      'cat a | tee /private/tmp/{a,..}/b',
      'cat <> docs/a.md',
      'mkdir docs/a',
      'D=docs; cat a > $D/b',
      'D=/private/tmp/a; cat b > $D/../../../Users/me/c',
      // zsh reads `:h` as "the folder above".
      'D=/private/tmp/a; cat b > $D:h:h:h/Users/me/c',
      // The name is set in another shell, or perhaps not at all, so `$D` can be empty.
      '(D=/private/tmp/a); cat b > $D/Users/me/c',
      'false && D=/private/tmp/a; cat b > $D/Users/me/c',
      'for f in /private/tmp/a; do ls; done; cat b > $f/Users/me/c',
      'for f in /private/tmp/a docs; do cat b > "$f/c"; done',
    ]) assert.ok(researcherProblem(command), command);
  });

  it('never reads a secret file or the whole home folder, and still reads what research needs', () => {
    for (const command of [
      'cat ~/.zshrc.local',
      `cat ${homedir()}/.zshrc.local`,
      'cat ~/.aws/credentials',
      'cat ~/.ssh/config',
      'cat .env.local',
      'cat docs/../.env',
      'grep -r KEY ~/.config',
      'grep -r KEY ~',
      `grep -r KEY ${homedir()}`,
      `rg KEY ${dirname(homedir())}`,
      'for f in ~/.netrc; do cat "$f"; done',
      'cat < ~/.ssh/id_ed25519',
      'cd ~; cat .ssh/config',
    ]) assert.ok(researcherProblem(command), command);
    for (const command of ['cat docs/research/README.md', 'rg "process.env" src', 'ls .', 'grep -rn "a" docs']) assert.equal(researcherProblem(command), null, command);
  });

  it('refuses what the shell would turn into another command or option', () => {
    for (const command of [
      'echo $(whoami)',
      'echo `whoami`',
      "echo $'a\\'' ; rm b ; echo 'c'",
      "sort $'\\x2do' docs/a.md b",
      'cat <<EOF\n$(whoami)\nEOF',
      'PAGER=sh git log',
      'PATH=/private/tmp/a; ls',
      'path=/private/tmp/a; ls',
      'D=/private/tmp/a cat b',
      'X=1',
      'for HOME in /private/tmp/a; do git log; done',
      'for f in -o; do sort "$f" docs/a.md b; done',
      'cd /private/tmp/a; sort *',
      'cd /private/tmp/a; for f in *; do sort "$f"; done',
      'cd /private/tmp/a; for f in ./*; do sort $f; done',
      'cd ~/../../private/tmp/a; git status',
      'sort {-o,docs/a.md,b}',
      'sort -{o,n} docs/a.md',
      'cat "$UNKNOWN"',
      "D=/private/tmp/a; printf '%d' 'D[$(whoami)]'",
      "[ 'D[$(whoami)]' -eq 0 ]",
    ]) assert.ok(researcherProblem(command), command);
  });

  it('runs Git, gh and pnpm in this repository only, where nobody can have planted their settings', () => {
    for (const command of [
      'git -C /private/tmp/a status',
      'git -C docs status',
      'git --git-dir=/private/tmp/a/.git log',
      'git -c core.pager=sh log',
      'git diff /private/tmp/a/x docs/x',
      'cd /private/tmp/a && git status',
      'cd /private/tmp/a; pnpm research:check',
      'cd /private/tmp/a; gh repo view',
      "cd /private/tmp/a; gh api 'repos/{owner}/{repo}'",
      'D=/private/tmp/a; cd "$D" && git status',
      'cd .. && cd tmp/a && git status',
      'cd docs || cd /private/tmp/a; git status',
      'cd; git status',
      'cd - && git status',
      'gh api https://open.example/',
      'gh repo view open.example/owner/name',
      'gh issue list -R open.example/owner/name',
    ]) assert.ok(researcherProblem(command), command);
    assert.match(researcherProblem('git status', { cwd: tmpdir() }), /only in this repository/);
    assert.equal(researcherProblem('cd /private/tmp/a && ls'), null);
  });

  it('does not run Git where the checkout’s own settings start a program', () => {
    const repository = mkdtempSync(join(tmpdir(), 'atlas-git-settings-'));
    const git = (...args) => assert.equal(spawnSync('git', args, { cwd: repository }).status, 0, args.join(' '));
    try {
      git('init', '--quiet');
      git('config', 'core.fsmonitor', 'true');
      assert.deepEqual(programsInSettings(repository), []);
      git('config', 'core.fsmonitor', 'a-program');
      git('config', 'diff.Notes.textconv', 'a-program');
      assert.deepEqual(programsInSettings(repository), ['core.fsmonitor', 'diff.Notes.textconv']);
    } finally {
      rmSync(repository, { recursive: true, force: true });
    }
    assert.match(problemIn('git status', { programsSetFor: () => ['core.fsmonitor'] }), /core\.fsmonitor/);
    assert.equal(problemIn('ls', { programsSetFor: () => ['core.fsmonitor'] }), null);
  });

  it('names every option as one word the program knows', () => {
    const lists = [...Object.values(PROGRAMS).map(({ options }) => options ?? ''), ...Object.values(GIT_VERBS), ...Object.values(GH_READS)];
    for (const option of lists.flatMap((list) => list.split(/\s+/).filter(Boolean))) assert.match(option, /^(?:-#|--?[A-Za-z\d][\w-]*)(?:=|==|=\?)?$/, option);
  });
});

it('reads quotes, here-documents and substitutions as the shell does', () => {
  assert.deepEqual(simpleCommands('a "b c" \'d\' e\\ f; g > h 2>&1').map(({ words }) => words), [['a', 'b c', 'd', 'e f'], ['g']]);
  const [cat, after] = simpleCommands("cat <<'END' > out\none; two\nEND\nls");
  assert.equal(cat.input, 'one; two\n');
  assert.deepEqual(cat.redirects, [{ operator: '>', target: 'out', live: 'out' }]);
  assert.deepEqual(after.words, ['ls']);
  assert.deepEqual(simpleCommands("echo $'a\\'b' c; ls").map(({ words }) => words), [['echo', "a\\'b", 'c'], ['ls']]);
  assert.deepEqual(simpleCommands("cat <<A <<'B'").map(({ expandsInput }) => expandsInput), [true]);
  assert.deepEqual(simpleCommands("cat <<'A'").map(({ expandsInput }) => expandsInput), [false]);
});

it('marks which characters the shell still acts on', () => {
  const [{ words, live }] = simpleCommands(`a* 'b*' "$c*" \\$d`);
  assert.deepEqual(words, ['a*', 'b*', '$c*', '$d']);
  assert.deepEqual(live, ['a*', '\0\0', '"\0\0', '\0d']);
});
