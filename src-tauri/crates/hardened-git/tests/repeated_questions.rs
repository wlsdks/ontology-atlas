//! A question over a kept index is answered as plain `git` answers it on the repository's own, after
//! each named change that once made a difference and after steps drawn by chance; and what is kept
//! stays private, few and small.
//!
//! An index is kept on a Mac alone. Elsewhere the same questions go to the repository's own, and the
//! answers have to be the same there too.

#![expect(
    dead_code,
    reason = "the support module is shared with other test files, and no question here takes a turn"
)]

mod support;

use std::ffi::OsString;
use std::fs::{self, File};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{Duration, SystemTime};

use hardened_git::{GitInvocation, KeptIndexes, run_git};
use support::{
    TempDir, for_git, isolated_environment, new_repository, plain_git, plain_git_lenient,
};

const STATUS: [&str; 6] = [
    "status",
    "--porcelain=v2",
    "-z",
    "--branch",
    "--untracked-files=all",
    "--ignore-submodules=none",
];
const COUNT: [&str; 7] = [
    "diff",
    "--numstat",
    "-z",
    "--no-color",
    "--ignore-submodules=all",
    "-M",
    "HEAD",
];

/// A repository, and what is kept for the questions about it.
struct Asked {
    /// As a person writes it: `git` gets files of this folder in settings and in the environment.
    base: PathBuf,
    _folder: TempDir,
    repo: PathBuf,
    kept: KeptIndexes,
    environment: Vec<(OsString, OsString)>,
}

impl Asked {
    /// Sixteen committed files in five folders, whose index was refreshed since.
    fn new() -> Self {
        let folder = TempDir::new("kept");
        new_repository(&folder, "repo");
        let base = PathBuf::from(for_git(folder.path()));
        let repo = base.join("repo");
        for number in 0..12 {
            let file = format!("src/d{}/f{number}.txt", number % 4);
            write(&repo, &file, &format!("line {number}\n").repeat(3));
        }
        write(&repo, "a.txt", "one\n");
        write(&repo, "crlf.txt", "one\r\ntwo\r\n");
        write(&repo, "id.txt", "$Id$\n");
        write(&repo, ".gitignore", "*.log\n");
        plain_git(&repo, &["add", "-A"]);
        plain_git(&repo, &["commit", "-qm", "one"]);
        let kept = KeptIndexes::inside(base.join("all"));
        let mut environment = isolated_environment();
        environment.push(("HOME".into(), base.join("home").into()));
        Self {
            base,
            _folder: folder,
            repo,
            kept,
            environment,
        }
    }

    fn ask(&self, args: &[&str]) -> Vec<u8> {
        let args: Vec<String> = args.iter().map(|arg| (*arg).to_string()).collect();
        let mut invocation = GitInvocation::new(&self.repo, &args);
        invocation.kept = Some(&self.kept);
        invocation.environment = Some(self.environment.clone());
        let output = run_git(invocation).expect("git runs");
        assert!(output.success(), "{args:?}: {}", output.stderr_text());
        output.stdout
    }

    /// What `git` says of a fresh copy of the repository's index, which it may refresh.
    fn plain(&self, args: &[&str]) -> Vec<u8> {
        let index = self.repo.join(".git/index");
        let copy = self.base.join("plain-index");
        fs::copy(&index, &copy).expect("a copy");
        let written = fs::metadata(&index).and_then(|index| index.modified());
        set_time(&copy, written.expect("a time"));
        let output = Command::new("git")
            .args(["-c", "diff.autoRefreshIndex=true"])
            .args(args)
            .current_dir(&self.repo)
            .env_clear()
            .envs(self.environment.iter().cloned())
            .env("GIT_INDEX_FILE", &copy)
            .output()
            .expect("git runs");
        assert!(output.status.success(), "{args:?}");
        output.stdout
    }

    #[track_caller]
    fn answers_like_git(&self, after: &str) {
        for (question, args) in [("status", &STATUS[..]), ("count", &COUNT)] {
            let shown = |answer: Vec<u8>| String::from_utf8_lossy(&answer).replace('\0', "\n");
            let (kept, plain) = (shown(self.ask(args)), shown(self.plain(args)));
            assert_eq!(kept, plain, "the {question} after {after}");
        }
    }

    /// Asked at once, and twice more when the second is over in which `after` happened.
    #[track_caller]
    fn answers_like_git_from_now_on(&self, after: &str) {
        self.answers_like_git(after);
        next_second();
        self.answers_like_git(after);
        self.answers_like_git(after);
    }

    /// The folder of this process.
    fn folder(&self) -> PathBuf {
        self.base.join("all").join(std::process::id().to_string())
    }

    fn kept_files(&self) -> Vec<PathBuf> {
        let Ok(found) = fs::read_dir(self.folder()) else {
            return Vec::new();
        };
        found.map(|entry| entry.expect("an entry").path()).collect()
    }
}

fn write(repo: &Path, name: &str, text: &str) {
    let file = repo.join(name);
    fs::create_dir_all(file.parent().expect("a folder")).expect("the folder");
    fs::write(file, text).expect("a file");
}

/// Of a file or a folder. Windows sets a time only through a handle opened for it, and opens a folder
/// only when told to.
fn set_time(path: &Path, to: SystemTime) {
    let mut opening = File::options();
    #[cfg(unix)]
    opening.read(true);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt as _;
        const FILE_WRITE_ATTRIBUTES: u32 = 0x100;
        const FILE_FLAG_BACKUP_SEMANTICS: u32 = 0x0200_0000;
        opening
            .access_mode(FILE_WRITE_ATTRIBUTES)
            .custom_flags(FILE_FLAG_BACKUP_SEMANTICS);
    }
    let open = opening.open(path).and_then(|open| open.set_modified(to));
    open.expect("the time is set");
}

fn time_of(path: &Path) -> SystemTime {
    let found = fs::symlink_metadata(path).expect("it is there");
    found.modified().expect("a time")
}

/// Changes `path`, or what stands in it, and puts its time back.
fn unseen_by_time(path: &Path, change: impl FnOnce()) {
    let time = time_of(path);
    change();
    set_time(path, time);
}

const NAMES_ATTRIBUTES: &str = "[core]\nattributesFile = ../attributes\n";

/// Has `setting` include `path`, and touches a file that is another one under `NAMES_ATTRIBUTES`.
fn include(repo: &Path, setting: &str, path: &str) {
    write(repo, "../attributes", "crlf.txt text\n");
    plain_git(repo, &["config", "--add", setting, path]);
    set_time(&repo.join("crlf.txt"), SystemTime::now());
}

/// Who may read `path`: its owner, or nobody.
fn let_read(path: &Path, is_readable: bool) {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = if is_readable { 0o755 } else { 0 };
        fs::set_permissions(path, fs::Permissions::from_mode(mode)).expect("the mode");
    }
    #[cfg(not(unix))]
    let _ = (path, is_readable);
}

/// `git` tells times apart by whole seconds, and what it saw in the second of a change is not kept.
fn next_second() {
    let second = || SystemTime::UNIX_EPOCH.elapsed().expect("a clock").as_secs();
    let now = second();
    while second() == now {
        std::thread::sleep(Duration::from_millis(5));
    }
}

type Step = fn(&Path);

/// Each change in the order it is made. Those of one name are made to one repository.
const CHANGES: &[(&str, &[Step])] = &[
    (
        "an attribute, after a touch",
        &[
            |repo| {
                for name in ["crlf.txt", "id.txt"] {
                    set_time(&repo.join(name), SystemTime::now());
                }
            },
            |repo| write(repo, ".gitattributes", "crlf.txt text\nid.txt ident\n"),
            |repo| fs::remove_file(repo.join(".gitattributes")).expect("removed"),
            |repo| write(repo, ".git/info/attributes", "crlf.txt text\n"),
        ],
    ),
    (
        "an attribute further in, after a touch",
        &[
            |repo| {
                write(repo, "src/d1/crlf", "one\r\n");
                plain_git(repo, &["add", "src/d1/crlf"]);
                plain_git(repo, &["commit", "-qm", "two"]);
            },
            |repo| set_time(&repo.join("src/d1/crlf"), SystemTime::now()),
            |repo| write(repo, "src/d1/.gitattributes", "crlf text\n"),
        ],
    ),
    (
        "a setting, after a touch",
        &[
            |repo| set_time(&repo.join("crlf.txt"), SystemTime::now()),
            |repo| drop(plain_git(repo, &["config", "core.autocrlf", "input"])),
            |repo| drop(plain_git(repo, &["config", "--unset", "core.autocrlf"])),
        ],
    ),
    (
        "a file the settings name, after a touch",
        &[
            |repo| {
                write(repo, "../attributes", "#\n");
                write(repo, "../ignored", "#\n");
                write(repo, "src/new.tmp", "x");
                plain_git(repo, &["config", "core.attributesFile", "../attributes"]);
                plain_git(repo, &["config", "core.excludesFile", "../ignored"]);
                set_time(&repo.join("crlf.txt"), SystemTime::now());
            },
            |repo| write(repo, "../attributes", "crlf.txt text\n"),
            |repo| write(repo, "../attributes", "#\n"),
            |repo| write(repo, "../ignored", "*.tmp\n"),
        ],
    ),
    (
        "an included file that was not there, after a touch",
        &[
            |repo| include(repo, "include.path", "../../included"),
            |repo| write(repo, "../included", NAMES_ATTRIBUTES),
            |repo| fs::remove_file(repo.join("../included")).expect("removed"),
            |repo| write(repo, "../included", NAMES_ATTRIBUTES),
        ],
    ),
    (
        "an included file that said nothing, after a touch",
        &[
            |repo| {
                write(repo, "../included", "# nothing\n");
                include(repo, "include.path", "../../included");
            },
            |repo| write(repo, "../included", NAMES_ATTRIBUTES),
        ],
    ),
    (
        "an included file at home, after a touch",
        &[
            |repo| include(repo, "include.path", "~/included"),
            |repo| write(repo, "../home/included", NAMES_ATTRIBUTES),
        ],
    ),
    (
        "a file included on a condition, after a touch",
        &[
            |repo| include(repo, "includeIf.gitdir:repo/.path", "../../included"),
            |repo| write(repo, "../included", NAMES_ATTRIBUTES),
        ],
    ),
    (
        "a file an included one includes, after a touch",
        &[
            |repo| {
                write(repo, "../home/outer", "[include]\npath = in/inner\n");
                include(repo, "include.path", "~/outer");
            },
            |repo| write(repo, "../home/in/inner", NAMES_ATTRIBUTES),
        ],
    ),
    (
        "who may read a rule or a folder",
        &[
            |repo| {
                write(repo, "new/.gitignore", "*.tmp\n");
                write(repo, "new/x.tmp", "x");
                write(repo, "src/d1/.gitignore", "*.tmp\n");
                write(repo, "src/d1/x.tmp", "x");
            },
            |repo| let_read(&repo.join("new/.gitignore"), false),
            |repo| let_read(&repo.join("new/.gitignore"), true),
            |repo| let_read(&repo.join("src/d1/.gitignore"), false),
            |repo| let_read(&repo.join("src/d1/.gitignore"), true),
            |repo| let_read(&repo.join("new"), false),
            |repo| let_read(&repo.join("new"), true),
        ],
    ),
    (
        "a repository among new files",
        &[
            |repo| {
                write(repo, "o/in/a", "x");
                write(repo, "o/b", "x");
                fs::create_dir_all(repo.join("empty/in")).expect("a folder");
                write(repo, "hidden/x.log", "x");
            },
            |repo| drop(plain_git(&repo.join("o/in"), &["init", "-q"])),
            |repo| fs::remove_dir_all(repo.join("o/in/.git")).expect("removed"),
            |repo| drop(plain_git(&repo.join("empty/in"), &["init", "-q"])),
            |repo| drop(plain_git(&repo.join("hidden"), &["init", "-q"])),
        ],
    ),
    (
        "a repository that comes whole",
        &[
            |repo| {
                write(repo, "o/in/a", "x");
                plain_git(&repo.join("o/in"), &["init", "-q"]);
            },
            |repo| fs::remove_dir_all(repo.join("o/in/.git")).expect("removed"),
        ],
    ),
    (
        "a repository in a folder of the index",
        &[
            |repo| drop(plain_git(&repo.join("src/d1"), &["init", "-q"])),
            |repo| fs::remove_dir_all(repo.join("src/d1/.git")).expect("removed"),
        ],
    ),
    (
        "a working tree inside",
        &[
            |repo| write(repo, "trees/keep", "x"),
            |repo| drop(plain_git(repo, &["worktree", "add", "-q", "trees/one"])),
            |repo| write(repo, "trees/one/new", "x"),
            |repo| {
                plain_git(repo, &["worktree", "remove", "--force", "trees/one"]);
            },
        ],
    ),
    (
        "a mark that a file is not to be there",
        &[
            |repo| {
                plain_git(repo, &["config", "core.sparseCheckout", "true"]);
                plain_git(repo, &["update-index", "--skip-worktree", "a.txt"]);
                fs::remove_file(repo.join("a.txt")).expect("removed");
            },
            |repo| write(repo, "a.txt", "other\n"),
            |repo| fs::remove_file(repo.join("a.txt")).expect("removed"),
        ],
    ),
    (
        "a rule on what is ignored",
        &[
            |repo| {
                write(repo, "src/d1/x.tmp", "x");
                write(repo, "new/deep/x.tmp", "x");
            },
            |repo| write(repo, ".git/info/exclude", "*.tmp\n"),
            |repo| write(repo, ".git/info/exclude", "#.tmp\n"),
            |repo| write(repo, "src/.gitignore", "*.tmp\n"),
            |repo| write(repo, "new/.gitignore", "deep/\n"),
            |repo| write(repo, "new/.gitignore", "#eep/\n"),
        ],
    ),
    (
        "the index",
        &[
            |repo| write(repo, "a.txt", "two\n"),
            |repo| drop(plain_git(repo, &["add", "a.txt"])),
            |repo| drop(plain_git(repo, &["commit", "-qm", "two"])),
            |repo| drop(plain_git(repo, &["reset", "-q", "--soft", "HEAD~1"])),
            |repo| {
                write(repo, "meant.txt", "x\n");
                plain_git(repo, &["add", "--intent-to-add", "meant.txt"]);
            },
            |repo| drop(plain_git(repo, &["rm", "-q", "--cached", "id.txt"])),
        ],
    ),
    (
        "a place",
        &[
            |repo| fs::rename(repo.join("src/d1"), repo.join("src/D1")).expect("moved"),
            |repo| fs::rename(repo.join("a.txt"), repo.join("A.txt")).expect("moved"),
            |repo| fs::rename(repo.join("src/d2"), repo.join("moved")).expect("moved"),
            |repo| {
                fs::remove_dir_all(repo.join("src/d3")).expect("removed");
                write(repo, "src/d3", "a file\n");
            },
        ],
    ),
    (
        "nothing its time tells",
        &[
            |repo| unseen_by_time(&repo.join("a.txt"), || write(repo, "a.txt", "two\n")),
            |repo| unseen_by_time(&repo.join("src/d1"), || write(repo, "src/d1/new", "x")),
            |repo| {
                unseen_by_time(&repo.join("src/d1"), || {
                    fs::remove_file(repo.join("src/d1/new")).expect("removed");
                });
            },
        ],
    ),
];

#[test]
fn after_each_change_the_answers_are_those_of_plain_git() {
    std::thread::scope(|scope| {
        for (name, steps) in CHANGES {
            scope.spawn(move || {
                let asked = Asked::new();
                asked.answers_like_git_from_now_on("a commit");
                #[cfg(target_os = "macos")]
                assert_eq!(asked.kept_files().len(), 1, "{name}: one is kept");
                for (number, step) in steps.iter().enumerate() {
                    step(&asked.repo);
                    asked.answers_like_git_from_now_on(&format!("{name}, step {number}"));
                }
            });
        }
    });
}

/// The environment says where these are, and neither is there at the first question.
#[test]
fn settings_of_the_person_and_of_the_computer_that_come_later_count() {
    for variable in ["GIT_CONFIG_GLOBAL", "GIT_CONFIG_SYSTEM"] {
        let mut asked = Asked::new();
        asked
            .environment
            .retain(|(name, _)| name != "GIT_CONFIG_NOSYSTEM");
        let settings = asked.base.join("settings");
        asked.environment.push((variable.into(), settings.into()));
        write(&asked.repo, "../attributes", "crlf.txt text\n");
        set_time(&asked.repo.join("crlf.txt"), SystemTime::now());
        asked.answers_like_git_from_now_on("a touch");
        write(&asked.repo, "../settings", NAMES_ATTRIBUTES);
        asked.answers_like_git_from_now_on(variable);
    }
}

/// The change comes between two questions of the second in which the file, or its folder, had just got
/// an older time, so `git` finds the times it wrote down.
#[test]
fn a_change_in_the_second_of_a_question_is_found_later() {
    let asked = Asked::new();
    asked.answers_like_git_from_now_on("a commit");
    let older = SystemTime::now() - Duration::from_secs(100);
    let file = asked.repo.join("a.txt");
    for text in ["two\n", "six\n"] {
        next_second();
        set_time(&file, older);
        asked.answers_like_git("a file got an older time");
        unseen_by_time(&file, || write(&asked.repo, "a.txt", text));
        asked.answers_like_git_from_now_on("another text in the same second");
    }
    // One name for another: a folder on a Mac has a size, which counts its names.
    let folder = asked.repo.join("src/d1");
    write(&asked.repo, "src/d1/new0", "x");
    for number in 0..2 {
        next_second();
        set_time(&folder, older);
        asked.answers_like_git("a folder got an older time");
        let [from, to] = [number, number + 1].map(|number| folder.join(format!("new{number}")));
        unseen_by_time(&folder, || fs::rename(from, to).expect("renamed"));
        asked.answers_like_git_from_now_on("another name in the same second");
    }
}

/// Numbers in a fixed order, so that a failure comes again.
struct Drawn(u64);

impl Drawn {
    fn below(&mut self, limit: usize) -> usize {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        usize::try_from(self.0 % u64::try_from(limit).expect("a number")).expect("a number")
    }

    fn one_of<'a, T>(&mut self, all: &'a [T]) -> &'a T {
        all.get(self.below(all.len())).expect("one of them")
    }
}

/// Every file and folder outside a `.git`, each named from `repo`.
fn found_in(repo: &Path) -> (Vec<PathBuf>, Vec<PathBuf>) {
    let (mut files, mut folders) = (Vec::new(), vec![PathBuf::new()]);
    let mut at = 0;
    while let Some(folder) = folders.get(at).cloned() {
        at += 1;
        let mut entries: Vec<_> = fs::read_dir(repo.join(&folder))
            .expect("the folder")
            .map(|entry| entry.expect("an entry"))
            .filter(|entry| entry.file_name() != ".git")
            .collect();
        entries.sort_by_key(fs::DirEntry::file_name);
        for entry in entries {
            let is_folder = entry.file_type().expect("a kind").is_dir();
            let found = if is_folder { &mut folders } else { &mut files };
            found.push(folder.join(entry.file_name()));
        }
    }
    (files, folders)
}

/// One change to a file or a folder drawn by chance. What it cannot do there it leaves out.
fn step_by_chance(repo: &Path, drawn: &mut Drawn) -> String {
    let (files, folders) = found_in(repo);
    let file = drawn.one_of(&files).clone();
    let folder = drawn.one_of(&folders).clone();
    let name = |path: &Path| path.to_str().expect("a name").to_string();
    let inside = |entry: &str| name(&folder.join(entry));
    let git = |args: &[&str]| drop(plain_git_lenient(repo, args));
    let text = *drawn.one_of(&["one\n", "two\n", "a\r\nb\r\n", "$Id$\n"]);
    let number = drawn.below(6);
    let what = drawn.below(22);
    match what {
        0 | 1 => write(repo, &name(&file), text),
        2 => unseen_by_time(&repo.join(&file), || {
            let content = fs::read(repo.join(&file)).expect("the file");
            let turned: Vec<u8> = content.into_iter().rev().collect();
            fs::write(repo.join(&file), turned).expect("written");
        }),
        3 => write(repo, &inside(&format!("n{number}.txt")), text),
        4 => unseen_by_time(&repo.join(&folder), || {
            write(repo, &inside(&format!("m{number}.log")), text);
        }),
        5 => fs::create_dir_all(repo.join(inside(&format!("k{number}/l")))).expect("a folder"),
        6 if folder != Path::new("") => {
            fs::remove_dir_all(repo.join(&folder)).expect("removed");
        }
        7 => {
            let moved = repo.join(format!("{}x", name(&file)));
            fs::rename(repo.join(&file), moved).expect("moved");
        }
        8 => {
            let rule = *drawn.one_of(&["*.log\n", "k*/\n", "#\n", "n*\n!n1*\n"]);
            write(repo, &inside(".gitignore"), rule);
        }
        9 => {
            let rule = *drawn.one_of(&["* text\n", "*.txt ident\n", "#\n", "* -text\n"]);
            write(repo, &inside(".gitattributes"), rule);
        }
        10 => {
            let rule = *drawn.one_of(&["*.log\n", "m*\n"]);
            write(repo, ".git/info/exclude", rule);
        }
        11 => {
            let line_ends = *drawn.one_of(&["input", "true", "false"]);
            git(&["config", "core.autocrlf", line_ends]);
        }
        12 => git(&["add", "-A"]),
        13 => git(&["commit", "-qm", "more"]),
        14 => git(&["init", "-q", &inside("")]),
        15 => {
            for folder in folders.iter().skip(1) {
                let _ = fs::remove_dir_all(repo.join(folder).join(".git"));
            }
        }
        16 => {
            for file in &files {
                set_time(&repo.join(file), SystemTime::now());
            }
        }
        17 => git(&["rm", "-q", "--cached", "-f", "--", &name(&file)]),
        18 => git(&["reset", "-q", "--soft", "HEAD~1"]),
        19 => {
            let included = *drawn.one_of(&["../included", "../home/included"]);
            match *drawn.one_of(&["", "#\n", NAMES_ATTRIBUTES, "[include]\npath = inner\n"]) {
                "" => drop(fs::remove_file(repo.join(included))),
                text => write(repo, included, text),
            }
        }
        20 => {
            let named = *drawn.one_of(&["../inner", "../home/inner", "../attributes"]);
            let texts = match named {
                "../attributes" => ["* text\n", "*.txt ident\n", "#\n"],
                _ => ["[core]\nautocrlf = input\n", NAMES_ATTRIBUTES, "#\n"],
            };
            write(repo, named, drawn.one_of(&texts));
        }
        _ => git(&["status"]),
    }
    format!("{what} at {} and {}", file.display(), folder.display())
}

#[test]
fn after_steps_drawn_by_chance_the_answers_are_those_of_plain_git() {
    std::thread::scope(|scope| {
        for walk in 1..=8_u64 {
            scope.spawn(move || {
                let asked = Asked::new();
                let mut drawn = Drawn(walk << 32 | 0x9E37_79B9);
                include(&asked.repo, "include.path", "../../included");
                include(&asked.repo, "include.path", "~/included");
                asked.answers_like_git_from_now_on("a commit");
                let mut steps = Vec::new();
                for _ in 0..24 {
                    steps.push(step_by_chance(&asked.repo, &mut drawn));
                    if drawn.below(3) == 0 {
                        next_second();
                    }
                    asked.answers_like_git(&format!("walk {walk}: {steps:#?}"));
                }
            });
        }
    });
}

/// Nothing the repository names starts for a question whose index `git` writes, which is what tells
/// its hooks about a changed index.
#[cfg(unix)]
#[test]
fn no_program_of_the_repository_starts() {
    use std::os::unix::fs::PermissionsExt;
    let asked = Asked::new();
    let repo = &asked.repo;
    let ran = asked.base.join("ran");
    fs::create_dir(&ran).expect("a folder");
    let program = |name: &str| {
        let path = asked.base.join(name);
        let mark = ran.join(name);
        let body = format!("#!/bin/sh\ntouch '{}'\ncat\n", mark.display());
        fs::write(&path, body).expect("a program");
        fs::set_permissions(&path, fs::Permissions::from_mode(0o755)).expect("the mode");
        path.to_str().expect("a name").to_string()
    };
    write(repo, ".gitattributes", "*.txt filter=evil diff=evil\n");
    fs::create_dir_all(repo.join(".git/hooks")).expect("a folder");
    fs::rename(program("hook"), repo.join(".git/hooks/post-index-change")).expect("a hook");
    for (setting, name) in [
        ("hook.evil.command", "named-hook"),
        ("core.fsmonitor", "monitor"),
        ("filter.evil.clean", "clean"),
        ("diff.evil.textconv", "textconv"),
    ] {
        plain_git(repo, &["config", setting, &program(name)]);
    }
    plain_git(repo, &["config", "hook.evil.event", "post-index-change"]);
    let touch_all = || {
        for name in ["a.txt", "id.txt", "src/d1/f1.txt"] {
            set_time(&repo.join(name), SystemTime::now());
        }
        write(repo, "crlf.txt", "edited\n");
        next_second();
    };
    let started = || {
        let found = fs::read_dir(&ran).expect("the folder");
        let names = found.map(|entry| entry.expect("an entry").file_name());
        let mut names: Vec<_> = names.collect();
        names.sort();
        names
    };

    touch_all();
    for _ in 0..3 {
        asked.ask(&STATUS);
        asked.ask(&COUNT);
        asked.ask(&["diff", "HEAD"]);
        next_second();
    }
    assert!(started().is_empty(), "{:?}", started());

    plain_git(repo, &["status", "--porcelain"]);
    plain_git(repo, &["diff", "HEAD"]);
    let names = ["clean", "hook", "monitor", "named-hook", "textconv"];
    assert_eq!(
        started(),
        names,
        "each does under a `git` that nobody hardened"
    );
}

#[cfg(target_os = "macos")]
mod kept {
    use super::*;
    use std::collections::BTreeSet;
    use std::os::unix::fs::PermissionsExt;

    fn remembers(index: &Path) -> bool {
        let index = fs::read(index).expect("an index");
        index.windows(4).any(|mark| mark == b"UNTR")
    }

    /// What `git` found out the first time is there the second, and after a commit by anybody else
    /// it is found out anew.
    #[test]
    fn one_index_is_kept_until_the_repositorys_own_moves() {
        let asked = Asked::new();
        let own = asked.repo.join(".git/index");
        for name in ["a.txt", "id.txt"] {
            set_time(&asked.repo.join(name), SystemTime::now());
        }
        next_second();
        let before = fs::read(&own).expect("an index");
        asked.answers_like_git("a touch");
        let [index] = asked.kept_files().try_into().expect("one file");
        assert!(remembers(&index), "the folders");
        assert_ne!(fs::read(&index).expect("an index"), before, "the files");
        assert_eq!(fs::read(&own).expect("an index"), before);

        asked.answers_like_git("nothing");
        assert_eq!(asked.kept_files(), std::slice::from_ref(&index), "the same");
        plain_git(&asked.repo, &["commit", "-q", "--allow-empty", "-m", "two"]);
        write(&asked.repo, "a.txt", "two\n");
        plain_git(&asked.repo, &["add", "a.txt"]);
        asked.answers_like_git("an add");
        let [renewed] = asked.kept_files().try_into().expect("one file");
        assert_ne!(renewed, index);
    }

    #[test]
    fn only_this_user_reads_it_and_nothing_stays_when_it_is_cleared() {
        let asked = Asked::new();
        let all = asked.base.join("all");
        fs::create_dir(&all).expect("a folder");
        let gone = Command::new("true").spawn().map(|mut child| {
            child.wait().expect("it ends");
            child.id().to_string()
        });
        let gone = all.join(gone.expect("a process"));
        let another = all.join("1");
        for folder in [&gone, &another, &all.join("notes")] {
            write(folder, "0.index", "x");
        }
        asked.kept.sweep();
        let left: BTreeSet<_> = fs::read_dir(&all)
            .expect("the folder")
            .map(|entry| entry.expect("an entry").path())
            .collect();
        let expected = [another, all.join("notes")];
        assert_eq!(left, expected.into(), "what an ended process left goes");
        asked.answers_like_git("a commit");
        let mode = fs::metadata(asked.folder()).expect("the folder");
        assert_eq!(mode.permissions().mode() & 0o777, 0o700);
        assert!(!asked.kept_files().is_empty());

        asked.kept.clear();
        assert!(!asked.folder().exists());
        asked.answers_like_git("everything was cleared");
        assert_eq!(asked.kept_files().len(), 1);
        // As a person who empties the caches does.
        fs::remove_dir_all(&all).expect("removed");
        asked.answers_like_git("the folder was removed");
        asked.answers_like_git("the folder was removed");
        assert_eq!(asked.kept_files().len(), 1);
    }

    #[test]
    fn those_of_a_removed_working_tree_and_the_oldest_past_the_limit_go() {
        let asked = Asked::new();
        let args: Vec<String> = STATUS.iter().map(ToString::to_string).collect();
        let ask = |tree: &Path| {
            let mut invocation = GitInvocation::new(tree, &args);
            invocation.kept = Some(&asked.kept);
            invocation.environment = Some(isolated_environment());
            assert!(run_git(invocation).expect("git runs").success());
        };
        let trees: Vec<PathBuf> = (0..34)
            .map(|number| {
                let tree = asked.base.join(format!("tree{number}"));
                let name = tree.to_str().expect("a name");
                plain_git(&asked.repo, &["worktree", "add", "-q", "--detach", name]);
                tree
            })
            .collect();
        for tree in &trees {
            ask(tree);
        }
        assert_eq!(asked.kept_files().len(), 32);
        let [.., stays, _, deleted] = trees.as_slice() else {
            panic!("three of them");
        };
        fs::remove_dir_all(deleted).expect("removed");
        plain_git(&asked.repo, &["worktree", "remove", "tree32"]);
        ask(stays);
        assert_eq!(asked.kept_files().len(), 30);
    }

    /// Each says something of its index or its files that only `git` follows.
    #[test]
    fn some_repositories_are_asked_with_their_own_index() {
        let changes: &[(&str, &[&str])] = &[
            ("two parts", &["update-index", "--split-index"]),
            ("a mark", &["update-index", "--skip-worktree", "a.txt"]),
            ("a setting", &["config", "core.trustctime", "false"]),
            ("another tree", &["config", "attr.tree", "HEAD"]),
            (
                "a file of another person",
                &["config", "include.path", "~nobody/included"],
            ),
            (
                "a branch",
                &["config", "includeIf.onbranch:main.path", "elsewhere"],
            ),
        ];
        for (name, change) in changes {
            let asked = Asked::new();
            plain_git(&asked.repo, change);
            asked.answers_like_git(name);
            assert!(asked.kept_files().is_empty(), "{name}");
        }

        let asked = Asked::new();
        let commit = plain_git(&asked.repo, &["rev-parse", "HEAD"]);
        let entry = format!("160000,{},inner", commit.trim());
        let record = ["update-index", "--add", "--cacheinfo", &entry];
        plain_git(&asked.repo, &record);
        asked.answers_like_git("a repository in the index");
        assert!(asked.kept_files().is_empty(), "a repository in the index");
    }

    #[test]
    fn questions_at_once_and_one_that_is_ended_leave_the_answers_as_they_are() {
        let asked = Asked::new();
        for name in ["new/one", "new/two"] {
            write(&asked.repo, name, "x");
        }
        next_second();
        let plain = [asked.plain(&STATUS), asked.plain(&COUNT)];
        std::thread::scope(|scope| {
            for _ in 0..6 {
                scope.spawn(|| {
                    for _ in 0..5 {
                        assert_eq!([asked.ask(&STATUS), asked.ask(&COUNT)], plain);
                    }
                });
            }
        });
        let args: Vec<String> = STATUS.iter().map(ToString::to_string).collect();
        let mut invocation = GitInvocation::new(&asked.repo, &args);
        invocation.kept = Some(&asked.kept);
        invocation.environment = Some(isolated_environment());
        invocation.max_output = 1;
        assert!(run_git(invocation).is_err(), "it says more than that");
        assert_eq!(asked.kept_files().len(), 1, "no copy of a run is left");
        assert_eq!([asked.ask(&STATUS), asked.ask(&COUNT)], plain);
    }
}
