use std::path::{Path, PathBuf};

use super::is_read_only_lookup;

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
        for folder in ["src", "atlas", ".github", ".git", ".docker"] {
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
        is_read_only_lookup(&self.code, &self.vault, &self.vault, &command)
    }

    fn reads_from(&self, base: &Path, command: &str) -> bool {
        is_read_only_lookup(&self.code, &self.vault, base, command)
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
