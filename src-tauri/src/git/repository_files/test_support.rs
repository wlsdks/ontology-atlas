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
    /// A repository with no commit. Its own settings outweigh whatever the person set for all.
    pub(in crate::git) fn unborn(label: &str) -> Self {
        let dir = crate::test_folder::TestFolder::plain(label);
        let work = dir.join("work");
        fs::create_dir_all(&work).unwrap();
        let planted = Self {
            dir,
            work,
            hours: Cell::new(0),
        };
        planted.start(&planted.work);
        planted
    }

    /// One with a first commit of `files`.
    pub(in crate::git) fn new(label: &str, files: &[(&str, &str)]) -> Self {
        let planted = Self::unborn(label);
        for (path, text) in files {
            planted.write(path, text);
        }
        planted.commit_all("first");
        planted
    }

    /// Makes `folder` a repository.
    pub(in crate::git) fn start(&self, folder: &Path) {
        fs::create_dir_all(folder).unwrap();
        self.git_in(
            folder,
            &["init", "-q", "--object-format=sha1", "-b", "main"],
        );
        for (key, value) in [
            ("core.autocrlf", "false"),
            ("core.hooksPath", ".git/hooks"),
            ("core.excludesFile", ""),
            ("core.attributesFile", ""),
            ("commit.gpgsign", "false"),
            ("merge.conflictStyle", "merge"),
            ("advice.mergeConflict", "false"),
        ] {
            self.git_in(folder, &["config", key, value]);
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
        self.git(&["rev-parse", "HEAD"])
    }

    /// Another repository at `path`, with one commit.
    pub(in crate::git) fn nested(&self, path: &str) -> PathBuf {
        let folder = self.work.join(path);
        self.start(&folder);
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

/// `count` lines, each its number.
pub(in crate::git) fn numbered(count: usize) -> String {
    (1..=count).map(|line| format!("line {line}\n")).collect()
}
