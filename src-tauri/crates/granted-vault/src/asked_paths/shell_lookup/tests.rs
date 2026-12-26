use std::path::{Path, PathBuf};

use super::{PlainCommands, is_read_only_lookup};

/// A project with its vault at `atlas/`, a dot folder, secrets, Git's folder and a link that
/// leaves it, beside a folder outside.
struct Project {
    base: crate::test_folder::TestFolder,
    code: PathBuf,
    vault: PathBuf,
}

impl Project {
    fn new(name: &str) -> Self {
        let base = crate::test_folder::TestFolder::new(&format!("shell-{name}"));
        let code = base.join("code");
        for folder in [
            "src",
            "atlas",
            ".github",
            ".git/objects",
            ".git/refs",
            ".docker",
        ] {
            std::fs::create_dir_all(code.join(folder)).unwrap();
        }
        std::fs::create_dir_all(base.join("outside")).unwrap();
        for file in [
            "src/app.js",
            ".github/ci.yml",
            ".env",
            ".git/config",
            ".docker/config.json",
            "deploy_key",
        ] {
            std::fs::write(code.join(file), "").unwrap();
        }
        std::fs::write(code.join(".git/HEAD"), "ref: refs/heads/main\n").unwrap();
        std::fs::write(base.join("outside").join("notes.txt"), "").unwrap();
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(
                base.join("outside").join("notes.txt"),
                code.join("src").join("escape.txt"),
            )
            .unwrap();
            std::os::unix::fs::symlink(code.join("deploy_key"), code.join("src").join("note"))
                .unwrap();
            std::os::unix::fs::symlink(base.join("outside"), code.join("src").join("out")).unwrap();
        }
        let code = confined_files::verbatim::canonicalize(&code).unwrap();
        let vault = code.join("atlas");
        Self { base, code, vault }
    }

    fn reads(&self, command: &str) -> bool {
        let command = command.replace("<P>", &self.code.to_string_lossy());
        self.passes(&self.vault, &command, PlainCommands::ThatNeverStartAnother)
    }

    fn passes(&self, base: &Path, command: &str, passes: PlainCommands) -> bool {
        is_read_only_lookup(&[&self.code, &self.vault], base, command, passes)
    }

    /// As a talk asks it, in the project's own folder.
    fn claude_code_reads(&self, command: &str) -> bool {
        let command = command.replace("<P>", &self.code.to_string_lossy());
        self.passes(
            &self.code,
            &command,
            PlainCommands::ThatClaudeCodeRunsUnasked,
        )
    }

    /// In the project's own folder: as a talk asks it, and as every other chat does.
    fn both_read(&self, command: &str) -> [bool; 2] {
        let in_code = self.passes(&self.code, command, PlainCommands::ThatNeverStartAnother);
        [self.claude_code_reads(command), in_code]
    }

    fn reads_from(&self, base: &Path, command: &str) -> bool {
        self.passes(base, command, PlainCommands::ThatNeverStartAnother)
    }
}

#[test]
fn a_look_around_the_project_passes() {
    let project = Project::new("passes");
    for command in [
        "ls",
        "ls -la <P>",
        "pwd",
        "cat <P>/src/app.js",
        "head -n 40 <P>/src/app.js",
        "find <P> -type f -name \"*.js\" | head -50",
        "find <P> -not -path '*/node_modules/*' -name '*.ts' 2>/dev/null | sort | head -100",
        "grep -n \"createSession\" <P>/src/app.js 2>/dev/null",
        "wc -l <P>/src/*.js",
        "ls <P> && ls <P>/src",
        "tree -L 2 <P>",
        "cat <P>/.github/ci.yml",
        "git --no-pager rev-parse --abbrev-ref HEAD",
        "git rev-parse --verify feat/x",
        "git rev-parse --short HEAD",
        "git rev-parse 9f86d081884c7d659a2feaa0c55ad015a3bf4f1b",
        "git rev-parse v1-0-g5400",
        "tree -aL2 <P>",
        "ls <P> 2>&1",
        "ls ./s*",
        "ls s*",
        "find ./* -name x",
        "grep -n '^x=~y' <P>/src/app.js",
        "git rev-parse --show-toplevel",
        "head -20 <P>/src/app.js",
        "grep -n -A3 --ignore-case x <P>/src/app.js",
        "ls -1 <P>/src",
    ] {
        assert!(project.reads(command), "{command} should pass");
    }
}

#[test]
fn anything_that_writes_runs_or_leaves_the_project_asks() {
    let project = Project::new("asks");
    for command in [
        // Outside the project, or a path the shell turns into another one.
        "ls /etc",
        "ls ~",
        "cat ~/.ssh/id_rsa",
        "ls ..",
        "ls ../..",
        "ls <P>/../outside",
        "cat <P>/src/escape.txt",
        "cat <P>/src/out/../outside/notes.txt",
        "ls <P>/src/out/..",
        "cat <P>/src/out/notes.txt",
        "ls $(pwd)",
        "ls `pwd`",
        "ls l\\s",
        // Secrets, Git's folder and credential folders, by name or by a pattern that matches them.
        "cat <P>/.env",
        "cat <P>/.git/config",
        "cat <P>/.docker/config.json",
        "cat <P>/deploy_key",
        "cat <P>/.e*",
        "cat <P>/*.env",
        "ls <P>/.*",
        "grep -r password <P>",
        // A walk over a folder's file text, which would print the secret files in it.
        "grep -rn x <P>/src",
        "grep -Rn x <P>",
        "grep --recursive x <P>",
        "grep -d recurse x <P>",
        "rg -n x <P>/src",
        "cat <P>/src/*.js",
        "head -5 <P>/src/*",
        // A long flag cut short, which both macOS and GNU tools accept, and flags off the list.
        "grep --recur -n x <P>",
        "grep --direc=recurse x <P>",
        "sort --outp=out.txt <P>/src/app.js",
        "sort -S 1K --compress-prog=sh <P>/src/app.js",
        "sort --files0-from=<P>/src/app.js",
        // A folder handed to a program that prints text, which some greps search inside.
        "grep -n x <P>/src",
        "cat <P>/src",
        // Flags that follow a link out of the project.
        "ls -L <P>/src",
        "ls -laL <P>/src",
        "find -L <P> -name '*.txt'",
        "find <P> -follow -name '*.txt'",
        "tree -l <P>",
        "du -L <P>",
        // Writes, other programs and ways to start one.
        "rm <P>/src/app.js",
        "npm test",
        "/bin/ls",
        "FOO=1 ls",
        "ls > out.txt",
        "ls 2> out.txt",
        "cat < <P>/src/app.js",
        "ls &",
        "cd .. && ls",
        "find <P> -delete",
        "find <P> -execdir cat {} +",
        "find <P> -fprint0 out",
        "rg --pre cat x <P>",
        "rg -zl x <P>",
        "sort -o out.txt <P>/src/app.js",
        "sort -uoout.txt <P>/src/app.js",
        "tree -o out.txt <P>",
        "file -C",
        "grep -f/etc/passwd <P>",
        "git push",
        "git -c core.pager=cat log",
        "git -C /tmp log",
        "git diff --output=x",
        "git log --ext-diff",
        "git grep -Oless x",
        // Git reads that run a hook, a diff driver or GPG, or print committed file text.
        "git status",
        "git diff",
        "git show HEAD",
        "git blame <P>/src/app.js",
        "git ls-files",
        "git log -p",
        "git log -S AKIA --all",
        "git log --stat",
        "git log --show-signature",
        "git log --format=%G?",
        "git log --pretty='format:%h %GS'",
        // A setting of the repository starts GPG or a way to fetch, whatever the flags.
        "git log",
        "git log --oneline -20",
        "git shortlog",
        "git ls-tree -r --name-only HEAD",
        // A file named like a flag stands where the wildcard was.
        "find *",
        "find ?delete",
        "find [-]*",
        "tree *",
        "file *",
        "git rev-parse *",
        "ls *",
        "du [-]*",
        // In quotes it is a name, which may be a link out of the folder.
        "ls 2>'&1'",
        "cat nofile 2>'&1'",
        "ls '2>'&1",
        "cat '2>/dev/null'",
        "cat '2>&1'",
        "cat \"2>&1\"",
        // `tree` reads the letters after a value as flags of their own.
        "tree -L1o out.txt",
        "tree -Io zzz out.txt",
        "tree -Po zzz out.txt",
        // A revision that leads Git to an object it lacks, or to the index.
        "git rev-parse :src/app.js",
        "git rev-parse HEAD:src",
        "git rev-parse HEAD~1",
        "git rev-parse 'HEAD^{tree}'",
        "git rev-parse 'HEAD@{1}'",
        "git rev-parse a..b",
        "git rev-parse 5400",
        "git rev-parse --short FEED",
        "cat <P>/src/note",
        // Words that a shell makes the path of a program or a home folder of.
        "cat =ls",
        "ls =ls",
        "cat src/a:~/x",
        "cat ^x",
        // Not a command this reads for certain.
        "ls 'unclosed",
        "ls |",
        "; ls",
        "ls {a,b}",
        "",
    ] {
        assert!(!project.reads(command), "{command} should ask");
    }
}

#[test]
fn the_folder_it_runs_in_must_be_inside_the_project() {
    let project = Project::new("base");
    assert!(project.reads_from(&project.code.join("src"), "ls"));
    assert!(!project.reads_from(&project.base.join("outside"), "ls"));
    assert!(!project.reads_from(Path::new("relative"), "ls"));
}

/// The shell ends a word only at a plain space, so it opens one file where a split at any other
/// space would judge two harmless names.
#[cfg(unix)]
#[test]
fn a_space_the_shell_does_not_split_at_asks() {
    let project = Project::new("odd-spaces");
    for space in [
        '\u{A0}', '\u{1680}', '\u{2003}', '\u{202F}', '\u{205F}', '\u{3000}',
    ] {
        let name = format!("a{space}b");
        std::os::unix::fs::symlink(
            project.base.join("outside/notes.txt"),
            project.code.join("src").join(&name),
        )
        .unwrap();
        let command = format!("cat <P>/src/{name}");
        assert!(!project.reads(&command), "{}", command.escape_unicode());
    }
}

#[cfg(unix)]
#[test]
fn a_wildcard_that_may_match_a_link_out_of_the_project_asks() {
    let project = Project::new("wildcard-links");
    std::fs::create_dir_all(project.code.join("src/deep/er")).unwrap();
    std::fs::write(project.code.join("src/deep/app.js"), "").unwrap();
    std::os::unix::fs::symlink(
        project.base.join("outside"),
        project.code.join("src/deep/er/away"),
    )
    .unwrap();
    // As a Mac's archive writes it, in parts; zsh reads the name composed.
    std::os::unix::fs::symlink(
        project.base.join("outside"),
        project.code.join("src/deep/e\u{301}t"),
    )
    .unwrap();
    std::os::unix::fs::symlink(
        project.base.join("outside"),
        project.code.join("src/deep/er/.hidden"),
    )
    .unwrap();
    for command in [
        "ls <P>/src/deep/\u{e9}*",
        // An option of the shell makes a pattern ignore case, or reach names that start with a dot.
        "ls <P>/src/O*",
        "ls <P>/src/deep/er/*en",
        "ls <P>/src/o*",
        "ls <P>/src/ou?",
        "ls <P>/src/[o]ut",
        "ls <P>/src/*",
        "ls <P>/sr*/out",
        "ls <P>/src/deep/*/away",
        "ls <P>/src/o*/notes.txt",
        "wc -l <P>/src/*.txt",
        // zsh walks every folder below.
        "ls <P>/src/**/away",
    ] {
        assert!(!project.reads(command), "{command} should ask");
    }
    for command in [
        "ls <P>/src/a*",
        "wc -l <P>/src/*.js",
        "ls <P>/sr*/app.js",
        "ls <P>/src/deep/a*",
        "ls <P>/src/nothing-*",
    ] {
        assert!(project.reads(command), "{command} should pass");
    }
}

#[test]
fn what_claude_code_runs_unasked_goes_without_a_card() {
    let project = Project::new("as-claude-code");
    std::fs::create_dir_all(project.code.join("src/deep")).unwrap();
    for command in [
        "ls",
        "git status",
        "git status --short --branch",
        "git --no-pager log -n 5 --name-only --format='%h %s' HEAD~3",
        "git ls-tree -r --name-only HEAD",
        "git diff",
        "git diff --stat HEAD~2 -- src/app.js",
        "git show HEAD",
        "git show HEAD:src/app.js",
        "git log --oneline -20 --stat",
        "git blame src/app.js",
        "git branch -a",
        "git branch --show-current && git status -s",
        "git remote",
        "grep -rn 'a => b' src",
        "grep -rnE \"foo|bar\" src --include='*.js'",
        "grep -rn 'foo\\|bar$' src | head -20",
        "grep -rn password src",
        "grep -A 3 -n foo src/app.js",
        // Only what may be a script is opened, whatever else lies there.
        "grep -rn foo . --include=\"*.js\"",
        "cat src/app.js | grep -v '^$'",
        "cd src && ls",
        "echo \"--- src/app.js ---\" && cat src/app.js",
        "which node",
        "sed -n '1,40p' src/app.js",
        "sed -n '3p;8,$p' src/app.js",
        "diff -u src/app.js .github/ci.yml",
    ] {
        assert!(project.claude_code_reads(command), "{command} should pass");
    }
}

#[test]
fn a_lookup_that_writes_starts_a_program_or_leaves_the_folder_is_not_passed_to_claude_code() {
    let project = Project::new("claude-code-asks");
    std::fs::create_dir_all(project.code.join("vendored/.git")).unwrap();
    for command in [
        // A redirect, a substitution, and a pipe to what writes or runs.
        "git status > out.txt",
        "ls 2> out.txt",
        "echo x >> src/app.js",
        "echo $(rm -rf src)",
        "echo `id`",
        "echo \"$(id)\"",
        "echo \"$HOME\"",
        "cat <(ls)",
        "ls | tee out.txt",
        "ls | xargs rm",
        "ls | sh",
        "echo 'rm -rf src' | sh",
        "grep -rl foo src | xargs sed -i s/a/b/",
        // Outside the folder.
        "ls ..",
        "cd .. && ls",
        "cd / && ls",
        "cd - && ls",
        "cd && ls",
        "cat ../outside/notes.txt",
        "grep -rn foo ..",
        "grep -rn foo <P>/../outside",
        "sed -n '1p' /etc/hosts",
        "diff src/app.js /etc/hosts",
        "git -C /tmp status",
        "git diff --no-index /etc/hosts src/app.js",
        // A search that would open a secret, or follows links.
        "grep -rn foo .",
        "grep -rn foo",
        "grep -rn foo . --include='*.{js,env}'",
        "grep -rn foo . --include='.e*'",
        "grep -Rn foo src",
        "grep -rn --exclude-dir='.g*' foo .",
        "grep -rn -f /etc/passwd src",
        "git show HEAD:.env",
        "git show HEAD:deploy_key",
        "git diff -- .env",
        "sed -n '1,4p' .env",
        // The same programs where they write or start another.
        "sed -i s/a/b/ src/app.js",
        "sed -n '1w out.txt' src/app.js",
        "sed -n '1,4p' -i src/app.js",
        "sed 's/a/id/e' src/app.js",
        "git diff --output=x",
        "git diff --ext-diff",
        "git branch new",
        "git branch -D main",
        "git remote add x y",
        // An address may hold a password.
        "git remote -v",
        "cd src && git log",
        "git status --porcelain && git push",
        "git log --show-signature",
        "git stash",
        "git -c core.fsmonitor=id status",
        // Whose settings name what runs there is not the person.
        "cd vendored && git status",
        "which -i node",
        "which ../outside/tool",
        "FOO=1 git status",
        "ls &",
        "",
    ] {
        assert!(!project.claude_code_reads(command), "{command} should ask");
    }
    let vendored = project.code.join("vendored");
    let passes = PlainCommands::ThatClaudeCodeRunsUnasked;
    assert!(!project.passes(&vendored, "git status", passes));
    assert!(project.passes(&vendored, "ls", passes));
    assert!(!project.passes(&project.base.join("outside"), "ls", passes));
}

#[test]
fn a_word_the_shell_may_make_a_program_a_home_or_other_names_of_asks() {
    let project = Project::new("made-words");
    for command in ["cat =ls", "ls =ls", "cat src/a:~/x", "cat ^x", "ls ^src"] {
        assert!(!project.reads(command), "{command} should ask");
        assert!(!project.claude_code_reads(command), "{command} should ask");
    }
    for command in ["echo 'a=b'", "grep -n '^x' src/app.js", "echo a=b"] {
        assert!(project.claude_code_reads(command), "{command} should pass");
    }
}

/// A file named `-delete` may come between the answer and the run, so no look at the folder tells. Of `ls` and
/// `du` a `-L` follows links out of the folder.
#[test]
fn a_wildcard_that_begins_a_word_asks_whatever_stands_in_the_folder() {
    let project = Project::new("flag-names");
    for command in [
        "find *",
        "find ?delete",
        "find [-]*",
        "tree *",
        "file *",
        "git log *",
        "git ls-files *",
        "grep foo *",
        "ls *",
        "wc -l [-]*",
        "stat *",
        "du -sh *",
    ] {
        assert_eq!(
            project.both_read(command),
            [false; 2],
            "{command} should ask"
        );
    }
    std::fs::write(project.code.join("-delete"), "").unwrap();
    for command in ["ls ./*", "ls s*", "find s*", "file ./*"] {
        assert_eq!(
            project.both_read(command),
            [true; 2],
            "{command} should pass"
        );
    }
}

#[test]
fn a_redirection_in_quotes_is_the_name_of_a_file() {
    let project = Project::new("quoted-names");
    let outside = project.base.join("outside");
    std::os::unix::fs::symlink(outside.join("notes.txt"), project.code.join("2>&1")).unwrap();
    std::os::unix::fs::symlink(&outside, project.code.join("2>")).unwrap();
    for command in [
        "ls 2>'&1'",
        "cat nofile 2>'&1'",
        "ls '2>'&1",
        "cat '2>/dev/null'",
        "cat '2>&1'",
        "cat \"2>&1\"",
        "sed -n 1p '2>/dev/null'",
        "diff src/app.js '2>/dev/null'",
        "grep -n foo '2>/dev/null'",
        "git diff '2>/dev/null'",
    ] {
        assert_eq!(
            project.both_read(command),
            [false; 2],
            "{command} should ask"
        );
    }
    assert_eq!(project.both_read("ls src 2>&1"), [true; 2]);
}

#[test]
fn no_value_hides_a_flag_and_no_link_a_secret() {
    let project = Project::new("hidden-flags");
    for command in [
        "tree -L1o out.txt",
        "tree -Io zzz out.txt",
        "tree -Po zzz out.txt",
        "grep -A -f src/app.js foo",
        "grep -C -r foo",
        "grep -nm -r foo .",
        "cat src/note",
        "sed -n 1p src/note",
        "grep -n foo src/note",
        "grep -rn foo src/note",
        "diff src/note src/app.js",
    ] {
        assert_eq!(
            project.both_read(command),
            [false; 2],
            "{command} should ask"
        );
    }
    for command in ["tree -aL2 src", "tree -L 2 src", "grep -A 3 foo src/app.js"] {
        assert_eq!(
            project.both_read(command),
            [true; 2],
            "{command} should pass"
        );
    }
}

/// Where nobody says in which folder the agent's shell stands, no look at a repository's settings holds.
#[test]
fn git_is_asked_for_plain_names_alone_where_the_folder_of_the_run_is_not_told() {
    let project = Project::new("git-names");
    let in_code = |command: &str| {
        project.passes(&project.code, command, PlainCommands::ThatNeverStartAnother)
    };
    for command in [
        "git --no-pager rev-parse --abbrev-ref HEAD",
        "git rev-parse --verify feat/x",
        "git rev-parse --show-toplevel",
    ] {
        assert!(in_code(command), "{command} should pass");
    }
    for command in [
        "git log --oneline",
        "git shortlog HEAD",
        "git ls-tree HEAD",
        "git rev-parse :src/app.js",
        "git rev-parse HEAD:src",
        "git rev-parse HEAD~1",
        "git rev-parse 'HEAD^{tree}'",
        "git rev-parse 'HEAD@{1}'",
        "git rev-parse a..b",
        "git rev-parse 5400",
    ] {
        assert!(!in_code(command), "{command} should ask");
    }
}

/// A form that takes a revision may lead Git to an object that is not here, and it fetches that by what these name.
#[test]
fn git_asks_where_a_repository_names_whom_to_fetch_a_missing_object_from() {
    let project = Project::new("promised");
    let config = project.code.join(".git/config");
    for named in [
        "[core]\n\tdisambiguate = commit\n",
        "[extensions]\n\tpartialClone = origin\n",
        "[remote \"origin\"]\n\tpromisor = true\n",
        "[remote \"origin\"]\n\tpartialclonefilter = blob:none\n",
        "[remote \"origin\"]\n\tuploadpack = ./x\n",
        "[remote \"origin\"]\n\treceivepack = ./x\n",
    ] {
        for command in [
            "git show HEAD~1",
            "git log",
            "git ls-tree HEAD",
            "git rev-parse HEAD:src",
            "git rev-parse 5400",
        ] {
            std::fs::write(&config, "[remote \"origin\"]\n\turl = /x\n").unwrap();
            assert!(project.claude_code_reads(command), "{command} should pass");
            std::fs::write(&config, named).unwrap();
            assert!(
                !project.claude_code_reads(command),
                "{command} should ask: {named}"
            );
        }
    }
}

/// As after a `cd` that the person let through: the agent names the folder it is in by then.
#[test]
fn git_asks_in_a_repository_within_the_folder_though_the_agent_moved_there() {
    let project = Project::new("nested-git");
    let nested = project.code.join("src/vendored");
    for folder in [".git/objects", ".git/refs"] {
        std::fs::create_dir_all(nested.join(folder)).unwrap();
    }
    std::fs::write(nested.join(".git/HEAD"), "ref: refs/heads/main\n").unwrap();
    let passes = PlainCommands::ThatClaudeCodeRunsUnasked;
    for config in [
        "",
        "[log]\n\tshowSignature = true\n[gpg]\n\tprogram = ./x\n",
    ] {
        std::fs::write(nested.join(".git/config"), config).unwrap();
        assert!(!project.passes(&nested, "git log", passes));
        assert!(!project.passes(&nested, "cd . && git log", passes));
        assert!(project.passes(&nested, "ls", passes));
    }
}

#[test]
fn git_asks_where_its_repository_is_not_the_agent_s_or_names_what_it_would_start() {
    let project = Project::new("whose-git");
    let config = project.code.join(".git/config");
    for command in [
        "git log --oneline",
        "git status",
        "git diff",
        "git rev-parse HEAD",
    ] {
        std::fs::write(&config, "[core]\n\tbare = false\n").unwrap();
        assert!(project.claude_code_reads(command), "{command} should pass");
        std::fs::write(&config, "[core]\n\tfsmonitor = ./x\n").unwrap();
        assert!(!project.claude_code_reads(command), "{command} should ask");
    }
    std::fs::write(&config, "").unwrap();
    let vault_alone = |command: &str| {
        let passes = PlainCommands::ThatClaudeCodeRunsUnasked;
        is_read_only_lookup(&[&project.vault], &project.vault, command, passes)
    };
    assert!(vault_alone("ls"));
    assert!(
        !vault_alone("git status"),
        "it reads the project around the folder"
    );
}
