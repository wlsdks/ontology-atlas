//! A throwaway repository for the tests of the changed files, with fixed authors and dates so that
//! its commits have the same hashes on every computer.

use std::cell::Cell;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Output};

/// 2026-12-20T09:00:00+09:00.
const START: u64 = 1_797_724_800;

/// "Map" in Korean, with whole syllables and with their letters apart. A Mac's disk takes both for
/// one name, and Git there prints what `core.precomposeUnicode` says.
pub(in crate::git) const WHOLE: &str = "\u{c9c0}\u{b3c4}";
pub(in crate::git) const APART: &str = "\u{110c}\u{1175}\u{1103}\u{1169}";

pub(in crate::git) struct Planted {
    dir: crate::test_folder::TestFolder,
    pub(in crate::git) work: PathBuf,
    hours: Cell<u64>,
}

impl Planted {
    /// A repository with no commit.
    pub(in crate::git) fn unborn(label: &str) -> Self {
        let dir = crate::test_folder::TestFolder::plain(label);
        let work = dir.join("work");
        start(&work);
        Self {
            dir,
            work,
            hours: Cell::new(0),
        }
    }

    /// One with a first commit of `files`.
    pub(in crate::git) fn new(label: &str, files: &[(&str, &str)]) -> Self {
        Self::made(label, &format!("{files:?}"), |planted| {
            for (path, text) in files {
                planted.write(path, text);
            }
            planted.commit_all("first");
        })
    }

    /// One after `build`, which runs once for all tests that ask for `recipe` from one line: see
    /// [`test_git_settings::ready`].
    #[track_caller]
    pub(in crate::git) fn made(label: &str, recipe: &str, build: impl FnOnce(&Self)) -> Self {
        const HOURS: &str = "hours";
        let dir = crate::test_folder::TestFolder::plain(label);
        test_git_settings::ready(recipe, &dir, |folder| {
            let mut planted = Self::unborn("building");
            fs::create_dir(folder).unwrap();
            let work = folder.join("work");
            fs::rename(&planted.work, &work).unwrap();
            planted.work = work;
            build(&planted);
            fs::write(folder.join(HOURS), planted.hours.get().to_string()).unwrap();
        });
        let hours = fs::read_to_string(dir.join(HOURS)).unwrap();
        fs::remove_file(dir.join(HOURS)).unwrap();
        Self {
            work: dir.join("work"),
            dir,
            hours: Cell::new(hours.parse().unwrap()),
        }
    }

    fn run(&self, folder: &Path, args: &[&str]) -> Output {
        let date = format!("{} +0900", START + self.hours.get() * 3600);
        let nothing = if cfg!(windows) { "NUL" } else { "/dev/null" };
        Command::new("git")
            .args(args)
            .current_dir(folder)
            .env("HOME", self.dir.as_ref() as &Path)
            .env("GIT_CONFIG_GLOBAL", nothing)
            .env("GIT_CONFIG_NOSYSTEM", "1")
            .env("GIT_AUTHOR_NAME", "Mina")
            .env("GIT_COMMITTER_NAME", "Mina")
            .env("GIT_AUTHOR_EMAIL", "mina@example.invalid")
            .env("GIT_COMMITTER_EMAIL", "mina@example.invalid")
            .env("GIT_AUTHOR_DATE", &date)
            .env("GIT_COMMITTER_DATE", &date)
            .env("GIT_EDITOR", "true")
            .output()
            .unwrap()
    }

    pub(in crate::git) fn git_in(&self, folder: &Path, args: &[&str]) -> String {
        let out = self.run(folder, args);
        assert!(
            out.status.success(),
            "git {args:?}: {}",
            String::from_utf8_lossy(&out.stderr)
        );
        String::from_utf8_lossy(&out.stdout).trim().to_string()
    }

    pub(in crate::git) fn git(&self, args: &[&str]) -> String {
        self.git_in(&self.work, args)
    }

    /// Sets `key`, or takes it out of the repository's own config.
    pub(in crate::git) fn set(&self, key: &str, value: Option<bool>) {
        match value {
            Some(value) => self.git(&["config", key, &value.to_string()]),
            None => self.git(&["config", "--unset-all", key]),
        };
    }

    /// Git's index holds `text` as `name`, whatever stands on disk: some disks spell a name their own
    /// way, and Git would take it from there.
    pub(in crate::git) fn hold(&self, name: &str, text: &str) {
        let made = ".git/held-text";
        self.write(made, text);
        let id = self.git(&["hash-object", "-w", "--no-filters", made]);
        self.remove(made);
        let entry = format!("100644,{id},{name}");
        self.git(&["update-index", "--add", "--cacheinfo", &entry]);
    }

    /// The last commit has `known`, and `text` stands on disk under `on_disk` instead. Git takes
    /// every name as it is written, and tells two names apart.
    pub(in crate::git) fn respelled(label: &str, known: &str, on_disk: &str, text: &str) -> Self {
        let planted = Self::unborn(label);
        planted.set("core.precomposeUnicode", Some(false));
        planted.set("core.ignoreCase", Some(false));
        planted.hold(known, "one\n");
        planted.git(&["commit", "-qm", "first"]);
        planted.write(on_disk, text);
        planted
    }

    /// Whether this disk finds what stands as `name` by `other` as well.
    pub(in crate::git) fn finds_by(&self, other: &str) -> bool {
        fs::symlink_metadata(self.work.join(other)).is_ok()
    }

    /// A command that Git may refuse or stop in the middle of; whether it ended well.
    pub(in crate::git) fn tries(&self, args: &[&str]) -> bool {
        self.run(&self.work, args).status.success()
    }

    pub(in crate::git) fn write(&self, path: &str, text: impl AsRef<[u8]>) {
        let file = self.work.join(path);
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(file, text).unwrap();
    }

    pub(in crate::git) fn remove(&self, path: &str) {
        fs::remove_file(self.work.join(path)).unwrap();
    }

    pub(in crate::git) fn commit_all(&self, message: &str) -> String {
        self.hours.set(self.hours.get() + 1);
        self.git(&["add", "-f", "--all"]);
        self.git(&["commit", "-qm", message]);
        self.head()
    }

    /// The commit checked out, read off the branch's own file where it has one.
    fn head(&self) -> String {
        let folder = self.work.join(".git");
        let head = fs::read_to_string(folder.join("HEAD")).unwrap();
        let commit = match head.strip_prefix("ref: ") {
            Some(branch) => fs::read_to_string(folder.join(branch.trim_end())),
            None => Ok(head),
        };
        commit.map_or_else(
            |_| self.git(&["rev-parse", "HEAD"]),
            |commit| commit.trim_end().to_string(),
        )
    }

    /// Another repository at `path`, with one commit.
    pub(in crate::git) fn nested(&self, path: &str) -> PathBuf {
        let folder = self.work.join(path);
        start(&folder);
        fs::write(folder.join("inner.txt"), "one\n").unwrap();
        self.commit_in(&folder);
        folder
    }

    pub(in crate::git) fn commit_in(&self, folder: &Path) {
        self.hours.set(self.hours.get() + 1);
        self.git_in(folder, &["add", "--all"]);
        self.git_in(folder, &["commit", "-qm", "inner"]);
    }

    /// `side` and `main` each changed the second line of `file`, and `main` is checked out.
    pub(in crate::git) fn two_sides(&self, file: &str) {
        self.write(file, "one\ntwo\nthree\n");
        self.commit_all("common");
        self.git(&["switch", "-qc", "side"]);
        self.write(file, "one\ntheirs\nthree\n");
        self.commit_all("theirs");
        self.git(&["switch", "-q", "main"]);
        self.write(file, "one\nours\nthree\n");
        self.commit_all("ours");
    }

    pub(in crate::git) fn vault(&self) -> String {
        self.work.to_string_lossy().into_owned()
    }
}

/// Makes `folder` a repository that prints no advice on a conflict.
pub(in crate::git) fn start(folder: &Path) {
    test_git_settings::repository(folder, &[("advice.mergeConflict", "false")]);
}

/// `count` lines, each its number.
pub(in crate::git) fn numbered(count: usize) -> String {
    (1..=count).map(|line| format!("line {line}\n")).collect()
}
