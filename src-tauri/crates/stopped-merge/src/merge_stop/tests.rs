//! Merges stopped by Git itself, pressed through the commands, with everything a person has compared
//! before and after.

use std::collections::BTreeMap;
use std::fs;
use std::path::Path;
use std::time::SystemTime;

use serde_json::{Value, json};

use super::*;
use crate::test_support::presses::{
    git_conflict_settle, git_merge_abort, git_merge_abort_ask, git_merge_finish,
};
use git_review::repository_files::test_support::Planted;
use git_review::test_support::presses::git_put_back;

mod abort;
mod abort_refused;
mod finish;
#[cfg(unix)]
mod half_way;
mod index_left_alone;
#[cfg(target_os = "macos")]
mod korean;
mod lines;
mod other_acts;
mod reading;
#[cfg(target_os = "macos")]
mod recorded;
mod settle;
#[cfg(unix)]
mod unfinished;

/// Everything of a repository that an act may not change unsaid.
#[derive(Debug, PartialEq, Eq)]
struct Whole {
    head: String,
    merge_head: Option<String>,
    /// Each entry with its stage, and with the letter Git gives to a file it does not look at.
    index: String,
    marks: String,
    files: BTreeMap<String, (Vec<u8>, SystemTime, bool)>,
}

impl Whole {
    fn of(planted: &Planted) -> Self {
        let mut files = BTreeMap::new();
        gather(&planted.work, &planted.work, &mut files);
        let merge_head = fs::read_to_string(planted.work.join(".git/MERGE_HEAD"));
        Self {
            head: planted.git(&["rev-parse", "HEAD"]),
            merge_head: merge_head.ok(),
            index: planted.git(&["ls-files", "--stage"]),
            marks: planted.git(&["ls-files", "-v"]),
            files,
        }
    }

    /// The texts alone, by name.
    #[cfg(unix)]
    fn texts(&self) -> BTreeMap<&str, &[u8]> {
        let texts = self.files.iter();
        texts
            .map(|(name, (text, ..))| (name.as_str(), text.as_slice()))
            .collect()
    }
}

fn gather(top: &Path, folder: &Path, files: &mut BTreeMap<String, (Vec<u8>, SystemTime, bool)>) {
    for entry in fs::read_dir(folder).unwrap().flatten() {
        let path = entry.path();
        if entry.file_name() == ".git" {
            continue;
        }
        if entry.file_type().unwrap().is_dir() {
            gather(top, &path, files);
            continue;
        }
        let name = path.strip_prefix(top).unwrap().to_string_lossy();
        let name = name.replace('\\', "/");
        let found = fs::symlink_metadata(&path).unwrap();
        let text = if found.is_symlink() {
            fs::read_link(&path)
                .unwrap()
                .to_string_lossy()
                .into_owned()
                .into_bytes()
        } else {
            fs::read(&path).unwrap()
        };
        files.insert(name, (text, found.modified().unwrap(), can_run(&path)));
    }
}

#[cfg(unix)]
fn can_run(file: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt;
    fs::symlink_metadata(file).unwrap().permissions().mode() & 0o100 != 0
}

#[cfg(not(unix))]
fn can_run(_file: &Path) -> bool {
    false
}

/// What each side did to the files both started from.
#[derive(Debug, Default)]
struct Sides<'a> {
    before: &'a [(&'a str, &'a str)],
    ours: &'a [Change<'a>],
    theirs: &'a [Change<'a>],
}

#[derive(Clone, Copy, Debug)]
enum Change<'a> {
    Write(&'a str, &'a [u8]),
    Remove(&'a str),
    Move(&'a str, &'a str),
}

impl Sides<'_> {
    /// `main` with `side` ready to be merged into it.
    fn commit(&self, label: &str) -> Planted {
        Planted::made(label, &format!("{self:?}"), |planted| {
            self.commit_in(planted);
        })
    }

    /// Stopped in the merge of `side`.
    fn stop(&self, label: &str) -> Planted {
        Planted::made(label, &format!("{self:?}"), |planted| {
            self.commit_in(planted);
            assert!(!planted.tries(&["merge", "side"]), "the merge stops");
        })
    }

    fn commit_in(&self, planted: &Planted) {
        planted.write("readme.txt", "read me\n");
        for (path, text) in self.before {
            planted.write(path, text);
        }
        planted.commit_all("common");
        planted.git(&["switch", "-qc", "side"]);
        make(planted, self.theirs);
        planted.commit_all("theirs");
        planted.git(&["switch", "-q", "main"]);
        make(planted, self.ours);
        planted.commit_all("ours");
    }
}

fn make(planted: &Planted, changes: &[Change<'_>]) {
    for change in changes {
        match *change {
            Change::Write(path, text) => planted.write(path, text),
            Change::Remove(path) => planted.remove(path),
            Change::Move(from, to) => {
                let to = planted.work.join(to);
                fs::create_dir_all(to.parent().unwrap()).unwrap();
                fs::rename(planted.work.join(from), to).unwrap();
            }
        }
    }
}

use Change::{Move, Remove, Write};

const COMMON: &str = "one\ntwo\nthree\n";
const OURS: &[u8] = b"one\nours\nthree\n";
const THEIRS: &[u8] = b"one\ntheirs\nthree\n";

/// `a.txt` in conflict, `brought.txt` changed and `added.txt` added by the other side alone.
fn usual(label: &str) -> Planted {
    let sides = Sides {
        before: &[
            ("a.txt", COMMON),
            ("brought.txt", "old\n"),
            ("other.txt", "other\n"),
        ],
        ours: &[Write("a.txt", OURS)],
        theirs: &[
            Write("a.txt", THEIRS),
            Write("brought.txt", b"new\n"),
            Write("added.txt", b"added\n"),
        ],
    };
    sides.stop(label)
}

fn stopped(planted: &Planted) -> Value {
    json!(git_stopped(planted.vault()).unwrap())
}

fn file(planted: &Planted, path: &str) -> Value {
    let stopped = stopped(planted);
    let mut files = stopped["files"].as_array().unwrap().iter();
    let found = files.find(|file| file["path"] == path);
    found.unwrap_or_else(|| panic!("{path} is listed")).clone()
}

fn settled(planted: &Planted, path: &str) -> Value {
    file(planted, path)["settled"].clone()
}

/// The names of the files listed.
fn listed(planted: &Planted) -> Vec<String> {
    let stopped = stopped(planted);
    let files = stopped["files"].as_array().unwrap().iter();
    files
        .map(|file| file["path"].as_str().unwrap().to_string())
        .collect()
}

fn choose(planted: &Planted, path: &str, choice: Choice) -> Value {
    press(planted, path, choice, None)
}

fn press(planted: &Planted, path: &str, choice: Choice, replace: Option<bool>) -> Value {
    let stamp = file(planted, path)["stamp"].as_str().unwrap().to_string();
    let answer = git_conflict_settle(planted.vault(), path.to_string(), stamp, choice, replace);
    json!(answer.unwrap())
}

fn asked(planted: &Planted) -> Value {
    json!(git_merge_abort_ask(planted.vault()).unwrap())
}

fn aborted(planted: &Planted, question: &Value) -> Value {
    let question = question["question"].as_str().expect("it asks").to_string();
    json!(git_merge_abort(planted.vault(), question).unwrap())
}

fn text(planted: &Planted, path: &str) -> Option<String> {
    fs::read_to_string(planted.work.join(path)).ok()
}

fn put_back(planted: &Planted, answer: &Value) -> Value {
    let number = answer["putBack"].as_u64();
    let number = number.unwrap_or_else(|| panic!("something is held: {answer}"));
    let number = u32::try_from(number).unwrap();
    json!(git_put_back(planted.vault(), number).unwrap())
}

/// The folder and the index are the last commit's, and no merge is unfinished.
#[track_caller]
fn assert_as_committed(planted: &Planted) {
    assert_eq!(planted.git(&["status", "--porcelain", "--ignored"]), "");
    assert!(!planted.work.join(".git/MERGE_HEAD").exists());
}

/// Fills what room the store of held texts has left.
fn fill_the_store(planted: &Planted) {
    use git_review::held_text::{Act, Left, MOST_HELD, Standing, Taking, has_room};
    let full = planted.work.with_file_name("full");
    fs::create_dir_all(&full).unwrap();
    let mut taking = Taking::begin(Act::Discard, &full);
    let halves = std::iter::successors(Some(MOST_HELD), |size| Some(size / 2));
    for size in halves.take_while(|size| *size > 0) {
        if has_room(size) {
            fs::write(full.join("full.bin"), vec![b'x'; size]).unwrap();
            let text = Standing::read(&full, "full.bin").unwrap();
            assert!(taking.hold("full.bin", text, false));
        }
    }
    taking.finish(|_| Left::Unknown);
    assert!(!has_room(1));
}

/// A Git first in this thread's search path that says it is `version` and, before 2.38, knows no
/// merge into a tree. `also` runs before the real one, in a shell.
#[cfg(unix)]
fn with_git(planted: &Planted, version: &str, also: &str) -> git_calls::test_git::stand_in::Guard {
    git_first_in_the_path(&planted.work, version, also)
}

#[cfg(unix)]
fn git_first_in_the_path(
    work: &Path,
    version: &str,
    also: &str,
) -> git_calls::test_git::stand_in::Guard {
    let folder = work.with_file_name("programs");
    fs::create_dir_all(&folder).unwrap();
    let path = std::env::var("PATH").unwrap().replace('\'', "'\\''");
    let knows_no_tree = if version == "2.37.7" { "exit 129" } else { ":" };
    let script = format!(
        "for argument in \"$@\"; do\n\
         [ \"$argument\" = --version ] && echo 'git version {version}' && exit 0\n\
         [ \"$argument\" = version ] && echo 'git version {version}' && exit 0\n\
         [ \"$argument\" = merge-tree ] && {{ {knows_no_tree}; }}\n\
         done\n\
         PATH='{path}'; export PATH\n{also}\n\
         exec git \"$@\""
    );
    test_git_settings::write_stand_in(&folder.join("git"), &script);
    git_calls::test_git::stand_in::install(&folder, std::time::Duration::from_secs(60))
}
