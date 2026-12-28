//! A repository of a test, the acts on it as a press makes them, and what a person would find after.

#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "it makes and reads a repository with the plain Git"
)]

use std::collections::BTreeMap;
#[cfg(unix)]
use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Output};

use act_door::Became;
use git_calls::test_git::a_turn;
use granted_vault::{AskedVault, EnforcedScope};
use test_folder::TestFolder;

use crate::act_failure::BranchActFailure;
use crate::here::Here;
use crate::refusal::{BranchRefusal, Halted};
use crate::stashes::returning::StashReturned;
use crate::stashes::{OneStash, StashDropped, StashMade, StashRestored, ToStash};
use crate::switching::{BranchSwitched, ChangesGo, Goal, Way, go};

pub(crate) type Ended<Did> = Became<Did, BranchActFailure>;

pub(crate) struct Planted {
    pub(crate) dir: TestFolder,
    pub(crate) work: PathBuf,
    _scope: EnforcedScope,
}

pub(crate) fn run_in(folder: &Path, args: &[&str]) -> Output {
    let mut git = Command::new("git");
    machine_calls::no_console::hide_console(&mut git);
    git.args(args).current_dir(folder).output().unwrap()
}

pub(crate) fn git_in(folder: &Path, args: &[&str]) -> String {
    let out = run_in(folder, args);
    let said = String::from_utf8_lossy(&out.stderr);
    assert!(out.status.success(), "git {args:?}: {said}");
    String::from_utf8_lossy(&out.stdout).trim().to_string()
}

pub(crate) fn write_in(folder: &Path, name: &str, text: &str) {
    let file = folder.join(name);
    fs::create_dir_all(file.parent().unwrap()).unwrap();
    fs::write(file, text).unwrap();
}

impl Planted {
    /// A repository whose folder has a space and Hangul in its name, with one commit of `files`.
    pub(crate) fn new(label: &str, files: &[(&str, &str)]) -> Self {
        let planted = Self::unborn(label);
        planted.commit(files);
        planted
    }

    pub(crate) fn unborn(label: &str) -> Self {
        let dir = TestFolder::plain(label);
        let work = dir.join("내 작업 work");
        test_git_settings::repository(&work, &test_git_settings::TESTER);
        Self::over(dir, work)
    }

    /// One that another program planted, and takes away.
    #[cfg(unix)]
    pub(crate) fn at(work: PathBuf) -> Self {
        Self::over(TestFolder::canonical("at"), work)
    }

    fn over(dir: TestFolder, work: PathBuf) -> Self {
        let scope = EnforcedScope::as_the_app(&work, &[]);
        Self {
            dir,
            work,
            _scope: scope,
        }
    }

    pub(crate) fn git(&self, args: &[&str]) -> String {
        git_in(&self.work, args)
    }

    pub(crate) fn write(&self, name: &str, text: &str) {
        write_in(&self.work, name, text);
    }

    pub(crate) fn text(&self, name: &str) -> String {
        fs::read_to_string(self.work.join(name)).unwrap_or_else(|_| "(none)".into())
    }

    /// Commits exactly these files with what is staged, and answers the commit.
    pub(crate) fn commit(&self, files: &[(&str, &str)]) -> String {
        for (name, text) in files {
            self.write(name, text);
            self.git(&["add", "-f", "--", name]);
        }
        self.git(&["commit", "-q", "--allow-empty", "-m", "커밋 one"]);
        self.head()
    }

    /// A commit of `files` on a new branch, with the first one checked out again.
    pub(crate) fn branch_with(&self, branch: &str, files: &[(&str, &str)]) -> String {
        self.git(&["switch", "-q", "-c", branch]);
        let commit = self.commit(files);
        self.git(&["switch", "-q", "-"]);
        commit
    }

    pub(crate) fn head(&self) -> String {
        self.git(&["rev-parse", "HEAD"])
    }

    /// Takes the text that `name` names out of the repository.
    pub(crate) fn lose(&self, name: &str) {
        let id = self.git(&["rev-parse", name]);
        let (folder, file) = id.split_at(2);
        fs::remove_file(self.work.join(".git/objects").join(folder).join(file)).unwrap();
    }

    pub(crate) fn here(&self) -> Here {
        Here::read(&self.work).unwrap()
    }

    pub(crate) fn vault(&self) -> AskedVault {
        self.work.as_path().into()
    }

    pub(crate) fn stashes(&self) -> Vec<String> {
        let list = self.git(&["stash", "list", "--format=%H"]);
        list.lines().map(String::from).collect()
    }

    /// All that an act may not change where it is refused: every file's bytes outside `.git`, the index,
    /// what is checked out, every ref, and the stashes.
    pub(crate) fn everything(&self) -> Everything {
        let mut files = BTreeMap::new();
        read_below(&self.work, &self.work, &mut files);
        Everything {
            files,
            git: vec![
                self.git(&["ls-files", "-s", "-v"]),
                fs::read_to_string(self.work.join(".git/HEAD")).unwrap(),
                self.git(&["for-each-ref"]),
                self.git(&["stash", "list", "--format=%H %gs"]),
                self.git(&["config", "--local", "--list"]),
            ],
        }
    }

    /// Every text a person can reach here: in a file, staged, or in a stash on the list.
    #[cfg(unix)]
    pub(crate) fn texts(&self) -> BTreeSet<Vec<u8>> {
        let mut texts: BTreeSet<Vec<u8>> = self.everything().files.into_values().collect();
        let staged = self.git(&["ls-files", "-s"]);
        let mut ids: BTreeSet<String> = BTreeSet::new();
        ids.extend(
            staged
                .lines()
                .filter_map(|it| Some(it.split(' ').nth(1)?.into())),
        );
        for stash in self.stashes() {
            for part in ["", "^2", "^3"] {
                let part = format!("{stash}{part}");
                let tree = run_in(&self.work, &["ls-tree", "-r", "--full-tree", &part]);
                let tree = String::from_utf8_lossy(&tree.stdout).into_owned();
                let id = |line: &str| Some(line.split(&[' ', '\t'][..]).nth(2)?.to_string());
                ids.extend(tree.lines().filter_map(id));
            }
        }
        for id in ids {
            let kept = run_in(&self.work, &["cat-file", "blob", &id]);
            if kept.status.success() {
                texts.insert(kept.stdout);
            }
        }
        texts
    }

    /// Runs `press` with a `git` that does `body` once, on its way to `word`, and is else the real one.
    #[cfg(unix)]
    pub(crate) fn beside<T>(&self, word: &str, body: &str, press: impl FnOnce() -> T) -> T {
        let folder = self.dir.join("stand-ins");
        fs::create_dir_all(&folder).unwrap();
        let once = folder.join("once");
        let _ = fs::remove_file(&once);
        let once = once.display();
        let path = std::env::var("PATH").unwrap();
        let on_the_way = format!(
            "PATH='{path}'\nfor argument in \"$@\"; do\n\
             if [ \"$argument\" = '{word}' ] && [ ! -e '{once}' ]; then : > '{once}'; {body}; fi\n\
             done\nexec git \"$@\""
        );
        test_git_settings::write_stand_in(&folder.join("git"), &on_the_way);
        let minute = std::time::Duration::from_mins(1);
        let _git = git_calls::test_git::stand_in::install(&folder, minute);
        press()
    }

    /// What `press` ends with, and each question it asks Git, in the order they were asked.
    #[cfg(unix)]
    pub(crate) fn asked<T>(&self, press: impl FnOnce() -> T) -> (T, Vec<String>) {
        let asked = self.dir.join("asked");
        fs::write(&asked, "").unwrap();
        let ended = self.before_each(&format!("echo \"$*\" >> '{}'", asked.display()), press);
        let asked = fs::read_to_string(asked).unwrap();
        (ended, asked.lines().map(str::to_string).collect())
    }

    /// Runs `press` with a `git` that does `body` at each run, and is else the real one.
    #[cfg(unix)]
    pub(crate) fn before_each<T>(&self, body: &str, press: impl FnOnce() -> T) -> T {
        let folder = self.dir.join("listening");
        fs::create_dir_all(&folder).unwrap();
        let path = std::env::var("PATH").unwrap();
        let listens = format!("PATH='{path}'\n{body}\nexec git \"$@\"");
        test_git_settings::write_stand_in(&folder.join("git"), &listens);
        let minute = std::time::Duration::from_mins(1);
        let _git = git_calls::test_git::stand_in::install(&folder, minute);
        press()
    }

    pub(crate) fn way(&self, to: Goal, changes: ChangesGo) -> Way {
        Way {
            vault: self.vault(),
            to,
            changes,
            shown: self.here(),
        }
    }

    /// Goes there as the door does: it looks, and where nothing refuses, Git acts.
    pub(crate) fn go(&self, to: Goal, changes: ChangesGo) -> Ended<BranchSwitched> {
        go_way(&self.way(to, changes))
    }

    pub(crate) fn switch(&self, branch: &str, changes: ChangesGo) -> Ended<BranchSwitched> {
        self.go(Goal::Branch(branch.into()), changes)
    }

    /// Why going there is refused, with nothing changed.
    pub(crate) fn no_way(&self, to: Goal, changes: ChangesGo) -> BranchRefusal {
        let before = self.everything();
        let Became::Done(BranchSwitched::Refused { why }) = self.go(to, changes) else {
            panic!("it was not refused");
        };
        assert_eq!(self.everything(), before);
        why
    }

    pub(crate) fn stash_as(&self, message: Option<&str>) -> Ended<StashMade> {
        let asked = ToStash {
            vault: self.vault(),
            message: message.map(String::from),
        };
        match asked.read() {
            Ok(stashable) => asked.make(&a_turn(), &stashable, &|_| true),
            Err(halted) => halted_as(halted, |why| StashMade::Refused { why }),
        }
    }

    pub(crate) fn stash(&self) -> String {
        match self.stash_as(None) {
            Became::Done(StashMade::Made { stash, left }) if left.is_empty() => stash,
            other => panic!("{other:?}"),
        }
    }

    pub(crate) fn no_stash(&self) -> BranchRefusal {
        let before = self.everything();
        let Became::Done(StashMade::Refused { why }) = self.stash_as(None) else {
            panic!("it was not refused");
        };
        assert_eq!(self.everything(), before);
        why
    }

    pub(crate) fn one(&self, stash: &str) -> OneStash {
        OneStash::of(self.vault(), stash)
    }

    pub(crate) fn give_back(&self, stash: &str) -> Ended<StashReturned> {
        let one = self.one(stash);
        match one.returnable() {
            Ok(returnable) => one.give_back(&a_turn(), &returnable),
            Err(halted) => halted_as(halted, |why| StashReturned::Refused { why }),
        }
    }

    pub(crate) fn no_return(&self, stash: &str) -> BranchRefusal {
        let before = self.everything();
        let Became::Done(StashReturned::Refused { why }) = self.give_back(stash) else {
            panic!("it was not refused");
        };
        assert_eq!(self.everything(), before);
        why
    }

    pub(crate) fn drop_stash(&self, stash: &str) -> Ended<StashDropped> {
        let one = self.one(stash);
        match one.listed() {
            Ok(kept) => one.drop_it(&a_turn(), &kept),
            Err(halted) => halted_as(halted, |why| StashDropped::Refused { why }),
        }
    }

    pub(crate) fn restore(&self, stash: &str) -> Ended<StashRestored> {
        let one = self.one(stash);
        match one.storable() {
            Ok(kept) => one.restore(&a_turn(), &kept),
            Err(halted) => halted_as(halted, |why| StashRestored::Refused { why }),
        }
    }
}

pub(crate) fn go_way(way: &Way) -> Ended<BranchSwitched> {
    match way.look() {
        Ok(Ok(ways)) => go(&a_turn(), way, &ways, &|_| true),
        Ok(Err(why)) => Became::Done(BranchSwitched::Refused { why }),
        Err(failure) => Became::NotDone(failure),
    }
}

fn halted_as<Did>(halted: Halted, refused: impl FnOnce(BranchRefusal) -> Did) -> Ended<Did> {
    match halted {
        Halted::Refused(why) => Became::Done(refused(why)),
        Halted::Failed(failure) => Became::NotDone(failure),
    }
}

#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Everything {
    pub(crate) files: BTreeMap<PathBuf, Vec<u8>>,
    pub(crate) git: Vec<String>,
}

fn read_below(top: &Path, folder: &Path, files: &mut BTreeMap<PathBuf, Vec<u8>>) {
    for entry in fs::read_dir(folder).unwrap() {
        let path = entry.unwrap().path();
        let name = path.strip_prefix(top).unwrap().to_path_buf();
        let kind = fs::symlink_metadata(&path).unwrap();
        if kind.is_symlink() {
            let target = fs::read_link(&path).unwrap();
            files.insert(name, target.to_string_lossy().into_owned().into_bytes());
        } else if kind.is_dir() {
            if path != top.join(".git") {
                files.insert(name, b"a folder".to_vec());
                read_below(top, &path, files);
            }
        } else {
            files.insert(name, fs::read(&path).unwrap());
        }
    }
}

pub(crate) fn switched(branch: &str) -> Ended<BranchSwitched> {
    Became::Done(BranchSwitched::Switched {
        branch: branch.into(),
        stash: None,
        is_hook_left_out: false,
        left_commit: None,
        not_written: Some(Vec::new()),
    })
}

/// The stash that the changes went into on the way.
pub(crate) fn stashed_on_the_way(went: Ended<BranchSwitched>) -> String {
    match went {
        Became::Done(BranchSwitched::Switched {
            stash: Some(stash), ..
        }) => stash,
        other => panic!("{other:?}"),
    }
}

pub(crate) fn returned() -> Ended<StashReturned> {
    Became::Done(StashReturned::Returned {
        kept: None,
        rewritten: Some(Vec::new()),
    })
}

pub(crate) fn names(names: &[&str]) -> Vec<String> {
    names.iter().map(|name| (*name).to_string()).collect()
}
