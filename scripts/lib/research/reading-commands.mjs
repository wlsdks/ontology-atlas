// The commands the web-researcher may run, as data: each program with every option it may be given.
// An option that is not here is refused, so a new or shortened way to write a file or start a
// program is refused without being known.
//
// `-x` takes no value, `-x=` one, `--x==` two, `--x=?` one only after `=`; `-#` is a bare number.

/** A folder where notes may be written: below the system's folders for temporary files. */
export const inScratch = (file) => /^(?:\/private)?\/(?:tmp|var\/folders)\/./.test(file) && !file.split('/').includes('..');

const onlyInScratch = (program) => ({ text, changes }) =>
  (inScratch(text) && !changes ? null : `\`${program}\` may only write under the session scratchpad, given by its full address`);

const printsNumbers = (format) => format.replace(/%[-+ #\d.]*[sbcq%]/g, '').includes('%');

const GREP = '-a -c -E -F -G -h -H -i -I -l -L -n -o -P -q -r -R -s -v -w -x -A= -B= -C= -e= -m= --after-context= --before-context= --color=? --context= --count --exclude= --exclude-dir= --extended-regexp --files-with-matches --files-without-match --fixed-strings --ignore-case --include= --invert-match --line-number --max-count= --no-filename --only-matching --perl-regexp --quiet --recursive --regexp= --text --with-filename --word-regexp';

/**
 * `most` is how many files or other words a program may be given, and `writtenOut` refuses a pattern
 * among them. `check` judges one of them and returns what is wrong, or null.
 */
export const PROGRAMS = {
  cd: { options: '-P -L', most: 1 },
  pwd: { options: '-P -L', most: 0 },
  ls: { options: '-1 -a -A -c -d -F -g -G -h -i -k -l -L -n -o -p -q -r -R -s -S -t -T -u -x --all --almost-all --color=? --directory --human-readable --recursive --reverse' },
  cat: { options: '-A -b -e -E -n -s -t -T -u -v --number --show-all' },
  head: { options: '-# -c= -n= -q -v --bytes= --lines=' },
  tail: { options: '-# -c= -n= -q -r -v --bytes= --lines=' },
  wc: { options: '-c -l -L -m -w --bytes --chars --lines --words' },
  grep: { options: GREP },
  egrep: { options: GREP },
  fgrep: { options: GREP },
  rg: { options: '-a -c -F -H -i -I -l -L -n -N -o -p -P -q -s -S -u -U -v -w -x -0 -A= -B= -C= -d= -e= -g= -j= -m= -M= -r= -t= -T= --after-context= --before-context= --case-sensitive --color= --column --context= --count --count-matches --crlf --files --files-with-matches --files-without-match --fixed-strings --follow --glob= --heading --hidden --iglob= --ignore-case --invert-match --json --line-number --max-columns= --max-count= --max-depth= --multiline --multiline-dotall --no-config --no-filename --no-heading --no-ignore --no-ignore-vcs --no-line-number --no-messages --only-matching --passthru --pcre2 --pretty --quiet --regexp= --replace= --smart-case --sort= --sortr= --stats --text --trim --type= --type-list --type-not= --unrestricted --vimgrep --with-filename --word-regexp' },
  // Its options are words behind one dash, so `-delete` is never read as `-d -e -l ...`.
  find: { words: true, options: '-H -L -P -E -x -a -and -daystart -depth -empty -executable -false -follow -ls -mount -not -o -or -print -print0 -prune -readable -true -xdev -amin= -anewer= -atime= -cmin= -cnewer= -ctime= -group= -iname= -inum= -ipath= -iregex= -links= -maxdepth= -mindepth= -mmin= -mtime= -name= -newer= -newermt= -path= -perm= -printf= -regex= -regextype= -samefile= -size= -type= -user= -wholename=' },
  sort: { options: '-b -c -C -d -f -g -h -i -m -M -n -r -R -s -u -V -z -k= -t= --check --field-separator= --general-numeric-sort --human-numeric-sort --ignore-case --key= --merge --numeric-sort --reverse --stable --unique --version-sort --zero-terminated' },
  // It writes to its second file, so a pattern that finds two is one too many.
  uniq: { writtenOut: true, options: '-c -d -D -i -u -z -f= -s= -w= --count --ignore-case --repeated --skip-chars= --skip-fields= --unique', most: 1 },
  cut: { options: '-n -s -b= -c= -d= -f= --bytes= --characters= --complement --delimiter= --fields= --only-delimited --output-delimiter=' },
  tr: { options: '-c -C -d -s -t -u --complement --delete --squeeze-repeats', most: 2 },
  jq: { options: '-a -c -C -e -j -M -n -r -R -s -S -f= --arg== --argjson== --ascii-output --color-output --compact-output --exit-status --from-file= --indent= --join-output --monochrome-output --null-input --raw-input --raw-output --rawfile== --slurp --slurpfile== --sort-keys --stream --tab' },
  diff: { options: '-a -b -B -c -d -e -i -n -N -p -q -r -s -t -T -u -w -y -U= -C= -W= -I= -x= --brief --color=? --exclude= --ignore-all-space --ignore-blank-lines --ignore-case --ignore-space-change --label= --minimal --new-file --recursive --report-identical-files --side-by-side --strip-trailing-cr --suppress-common-lines --text --unified=? --width=', most: 2 },
  comm: { options: '-1 -2 -3 -i', most: 2 },
  stat: { options: '-f= -t= -c= -F -l -L -n -q -r -s -x --dereference --format= --printf=' },
  file: { options: '-b -h -i -I -k -L -N -0 --brief --dereference --mime --mime-encoding --mime-type' },
  // A word without `+` sets the clock.
  date: { options: '-R -u -d= -r= -v= -I=? --date= --iso-8601=? --reference= --rfc-3339= --rfc-email --utc', most: 1, check: ({ text }) => (text.startsWith('+') ? null : '`date` may only print: `date +%F`') },
  echo: { free: true },
  // `-v` would set a variable, and a shell can be made to run what a number is printed from.
  printf: { free: true, check: ({ text }, index, words) => (index === 0 ? (text.startsWith('-') ? '`printf` takes no option here' : null) : printsNumbers(words[0].text) && /[$`[]/.test(text) ? '`printf` prints a number from digits only' : null) },
  basename: { options: '-a -s=' },
  dirname: { options: '' },
  realpath: { options: '-e -m -q -s' },
  test: { words: true, options: '-a -d -e -f -h -L -n -o -r -s -w -x -z -eq -ge -gt -le -lt -ne -nt -ot', check: ({ text }) => (/[$`]/.test(text) ? '`test` compares plain words only' : null) },
  true: { options: '' },
  mkdir: { options: '-p -v --parents', check: onlyInScratch('mkdir') },
  tee: { options: '-a --append', check: (word) => (word.text === '/dev/null' ? null : onlyInScratch('tee')(word)) },
  sleep: { options: '', check: ({ text }) => (/^\d+(?:\.\d+)?[smhd]?$/.test(text) ? null : '`sleep` takes a number') },
  sed: { options: '-n -E', check: ({ text }, index) => (index > 0 || /^[\d,$]+p$/.test(text) ? null : '`sed` may only print lines: `sed -n 10,20p <file>`') },
};
PROGRAMS['['] = PROGRAMS.test;

const COMMITS = '-# -i -E -F -P -n= -S= -G= --after= --all --all-match --ancestry-path=? --author= --author-date-order --before= --boundary --branches=? --cherry-mark --cherry-pick --committer= --date-order --exclude= --extended-regexp --first-parent --fixed-strings --full-history --glob= --grep= --invert-grep --left-only --left-right --max-count= --max-parents= --merges --min-parents= --no-max-parents --no-merges --no-min-parents --perl-regexp --regexp-ignore-case --remotes=? --reverse --right-only --since= --skip= --tags=? --topo-order --until=';
const PATCH = '-b -c -m -p -s -u -w -z -B=? -C=? -M=? -U= --abbrev=? --cc --check --color=? --color-words=? --compact-summary --diff-filter= --diff-merges= --exit-code --find-copies=? --find-copies-harder --find-renames=? --full-index --function-context --histogram --ignore-all-space --ignore-blank-lines --ignore-space-at-eol --ignore-space-change --minimal --name-only --name-status --no-color --no-ext-diff --no-patch --no-prefix --no-renames --no-textconv --numstat --patch --patch-with-stat --patience --pickaxe-all --pickaxe-regex --quiet --raw --relative=? --shortstat --stat=? --summary --text --unified= --word-diff=?';
const SHOWN = '--abbrev-commit --children --date= --decorate=? --encoding= --follow --format= --graph --no-abbrev-commit --no-decorate --no-notes --no-walk=? --oneline --parents --pretty=?';

/** Before the verb, as in `git --no-pager log`. */
export const GIT_OPTIONS = '-P --no-pager --no-optional-locks';
/** What `git` may be asked. Options that start a program the configuration names are left out: `--ext-diff`, `--textconv`, `--filters`, `--show-signature`, `-O`. */
export const GIT_VERBS = {
  log: `${COMMITS} ${PATCH} ${SHOWN} -L=`,
  show: `${COMMITS} ${PATCH} ${SHOWN}`,
  diff: `${PATCH} -a -R -S= -G= --cached --merge-base --staged`,
  status: '-b -s -u=? -v -z --branch --ignored=? --long --no-renames --porcelain=? --short --show-stash --untracked-files=?',
  grep: '-# -a -c -E -F -G -h -H -i -I -l -L -n -o -p -P -q -r -v -w -W -z -A= -B= -C= -e= -m= --after-context= --all-match --and --before-context= --break --cached --color=? --column --context= --count --extended-regexp --files-with-matches --files-without-match --fixed-strings --function-context --heading --ignore-case --invert-match --line-number --max-count= --max-depth= --name-only --no-color --not --only-matching --or --perl-regexp --quiet --recursive --show-function --text --untracked --word-regexp',
  'ls-files': '-c -d -m -o -s -t -u -v -z -x= --abbrev=? --cached --deleted --eol --error-unmatch --exclude= --exclude-standard --full-name --ignored --modified --others --stage --unmerged --with-tree=',
  'ls-tree': '-d -l -r -t -z --abbrev=? --format= --full-name --full-tree --long --name-only --name-status --object-only',
  blame: '-c -e -f -l -n -p -s -t -w -C=? -M=? -L= --abbrev= --date= --first-parent --ignore-rev= --incremental --line-porcelain --porcelain --reverse --root --show-email --show-name --show-number --show-stats --since=',
  'rev-parse': '-q --abbrev-ref=? --absolute-git-dir --all --branches=? --git-common-dir --git-dir --git-path= --is-bare-repository --is-inside-work-tree --quiet --remotes=? --short=? --show-cdup --show-prefix --show-superproject-working-tree --show-toplevel --symbolic --symbolic-full-name --tags=? --verify',
  'cat-file': '-e -p -s -t --batch=? --batch-all-objects --batch-check=? --unordered',
  // Here `-n` sorts by number and takes none: the later entry counts.
  shortlog: `${COMMITS} -c -e -n -s --email --format= --group= --numbered --summary`,
  describe: '--abbrev= --all --always --candidates= --contains --exact-match --exclude= --first-parent --long --match= --tags',
  'merge-base': '-a --all --fork-point --independent --is-ancestor --octopus',
};

const PRINTED = '-q= -t= --jq= --json= --template=';
const ONE_OF_MANY = `-R= --repo= ${PRINTED}`;
const A_LIST = `-L= -l= -S= -s= -A= -a= --app= --assignee= --author= --label= --limit= --search= --state= ${ONE_OF_MANY}`;
const A_SEARCH = `-L= --archived=? --assignee= --author= --author-date= --committer= --committer-date= --closed= --commenter= --comments= --created= --extension= --filename= --followers= --forks= --good-first-issues= --hash= --help-wanted-issues= --include-forks= --include-prs --interactions= --involves= --label= --language= --license= --limit= --locked --match= --mentions= --merge --merged=? --milestone= --number-topics= --order= --owner= --reactions= --size= --sort= --stars= --state= --topic= --updated= --visibility= ${ONE_OF_MANY}`;
/** What `gh` may be asked. Left out: `--web` opens a browser, and a field or an input sends data. */
export const GH_READS = {
  api: `-i -p= -X= -H= --cache= --header= --include --method= --paginate --preview= --silent --slurp --verbose ${PRINTED.replace('--json= ', '')}`,
  'search repos': A_SEARCH,
  'search code': A_SEARCH,
  'search issues': A_SEARCH,
  'search prs': A_SEARCH,
  'search commits': A_SEARCH,
  'repo view': `-b= --branch= ${PRINTED}`,
  'repo list': `-L= -l= --archived --fork --language= --limit= --no-archived --source --topic= --visibility= ${PRINTED}`,
  'release view': ONE_OF_MANY,
  'release list': `-L= -O= --exclude-drafts --exclude-pre-releases --limit= --order= ${ONE_OF_MANY}`,
  'issue view': `-c --comments ${ONE_OF_MANY}`,
  'issue list': `-m= --mention= --milestone= ${A_LIST}`,
  'pr view': `-c --comments ${ONE_OF_MANY}`,
  'pr list': `-B= -d -H= --base= --draft --head= ${A_LIST}`,
  'pr diff': '-R= -e= --color= --exclude= --name-only --patch --repo=',
};

/** The repository's own scripts that only read; `research:overlap` opens no page an agent may not. */
export const PNPM_SCRIPTS = new Set(['research:check', 'research:overlap', 'decisions:find']);
