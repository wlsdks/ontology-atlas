//! Auto-pull over real repositories with an origin on this disk, a clock the test moves and app data of
//! its own.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicI64, Ordering};
use std::time::{Duration, SystemTime};

use act_door::{Door, Turns};
use atlas_contract::Moment;
use confined_files::repository_folder;
use granted_vault::{AskedVault, EnforcedScope};
use serde_json::{Value, json};
use test_folder::TestFolder;

use crate::AutoPull;
use crate::kept::Agreed;
use crate::looking::AgentIn;
use crate::origin::LONGEST;
use crate::rules::AgentThere;
use crate::state::AutoPullNow;

mod agreed;
#[cfg(unix)]
mod halfway;
mod moves;
#[cfg(unix)]
mod network;
mod persons_turn;
mod switch;
mod waits;

const MINUTE: i64 = 60_000;

struct World {
    dir: TestFolder,
    /// What everybody else pushes from.
    others: PathBuf,
    /// A clone that has `main` checked out.
    work: PathBuf,
    /// The folder a page has open.
    open: PathBuf,
    door: Door,
    #[cfg_attr(
        not(unix),
        expect(dead_code, reason = "the tests with stand-in programs take it")
    )]
    turns: Turns,
    clock: Arc<AtomicI64>,
    is_agent_there: Arc<AtomicBool>,
    pull: AutoPull,
    /// One at a time: the end of one takes the grants of its thread away.
    scope: Option<EnforcedScope>,
}

fn git_in(folder: &Path, args: &[&str]) -> String {
    let mut git = Command::new("git");
    machine_calls::no_console::hide_console(&mut git);
    let out = git.args(args).current_dir(folder).output().unwrap();
    let said = String::from_utf8_lossy(&out.stderr);
    assert!(out.status.success(), "git {args:?}: {said}");
    String::from_utf8_lossy(&out.stdout).trim_end().to_string()
}

fn commit_in(folder: &Path, files: &[(&str, &str)], title: &str) -> String {
    for (name, text) in files {
        fs::write(folder.join(name), text).unwrap();
        git_in(folder, &["add", "-f", "--", name]);
    }
    git_in(folder, &["commit", "-q", "--allow-empty", "-m", title]);
    git_in(folder, &["rev-parse", "HEAD"])
}

impl World {
    /// The clock stands an hour after everything the test makes, so no folder moved lately.
    fn new(label: &str) -> Self {
        let dir = TestFolder::canonical(label);
        let (others, origin) = (dir.join("others"), dir.join("origin.git"));
        test_git_settings::repository(&others, &test_git_settings::TESTER);
        commit_in(
            &others,
            &[("a.md", "one\n"), (".gitignore", ".env\n")],
            "first",
        );
        let origin = origin.to_str().unwrap();
        git_in(&dir, &["clone", "-q", "--bare", "others", origin]);
        git_in(&others, &["remote", "add", "origin", origin]);
        git_in(&dir, &["clone", "-q", origin, "work"]);
        let work = dir.join("work");
        test_git_settings::set(&work, &test_git_settings::TESTER);
        let now = confined_files::epoch_milliseconds(SystemTime::now()) + 60 * MINUTE;
        let clock = Arc::new(AtomicI64::new(now));
        let is_agent_there = Arc::new(AtomicBool::new(false));
        let turns = Turns::shared_with_nobody();
        let door = Door::with_log_in(dir.join("app"), turns.clone());
        let says = Arc::clone(&is_agent_there);
        let agent_in =
            Box::new(move |_: &Path| says.load(Ordering::SeqCst).then_some(AgentThere::Works));
        let pull = auto_pull(&dir, &door, &clock, agent_in);
        let scope = Some(EnforcedScope::as_the_app(&work, &[]));
        Self {
            open: work.clone(),
            dir,
            others,
            work,
            door,
            turns,
            clock,
            is_agent_there,
            pull,
            scope,
        }
    }

    /// With the switch pressed on `open`.
    fn switched_on(label: &str) -> Self {
        let world = Self::new(label);
        world.switch(true);
        world
    }

    fn switch(&self, is_on: bool) {
        let origin = || self.git(&["remote", "get-url", "origin"]);
        let agreed = is_on.then(|| Agreed::on(&self.open, "main", &origin()));
        let repository = repository_folder(&self.work);
        assert!(self.pull.switch(&repository, agreed.as_ref()));
    }

    /// The page shows another folder from here on.
    fn opens(&mut self, folder: PathBuf) {
        self.scope = None;
        self.scope = Some(EnforcedScope::as_the_app(&folder, &[]));
        self.open = folder;
    }

    /// Atlas as it starts again, which knows only what its files say.
    fn starts_again(&mut self) {
        self.agent_in(Box::new(|_| None));
    }

    fn agent_in(&mut self, says: Box<AgentIn>) {
        self.pull = auto_pull(&self.dir, &self.door, &self.clock, says);
    }

    fn git(&self, args: &[&str]) -> String {
        git_in(&self.work, args)
    }

    /// Origin gets `files`, in a commit each, from somebody else.
    fn others_push(&self, files: &[(&str, &str)]) -> String {
        let mut newest = String::new();
        for file in files {
            newest = commit_in(&self.others, &[*file], &format!("bring {}", file.0));
        }
        git_in(&self.others, &["push", "-q", "origin", "main"]);
        newest
    }

    fn after_minutes(&self, minutes: i64) {
        self.clock.fetch_add(minutes * MINUTE, Ordering::SeqCst);
        self.pull.check_all();
    }

    fn set_clock(&self, at: SystemTime) {
        let at = confined_files::epoch_milliseconds(at);
        self.clock.store(at, Ordering::SeqCst);
    }

    fn time(&self) -> Moment {
        Moment::at_epoch_ms(self.clock.load(Ordering::SeqCst)).unwrap()
    }

    fn read(&self) -> AutoPullNow {
        let vault = AskedVault::from(self.open.as_path());
        self.pull.read(&vault).unwrap()
    }

    /// As the page gets it.
    fn state(&self) -> Value {
        serde_json::to_value(self.read().state).unwrap()
    }

    fn main(&self) -> String {
        self.git(&["rev-parse", "refs/heads/main"])
    }

    /// The lines of the act that moves `main`.
    fn move_lines(&self) -> Vec<Value> {
        let log = fs::read_to_string(self.dir.join("app/acts.log")).unwrap_or_default();
        let lines: Vec<Value> = log
            .lines()
            .map(|line| serde_json::from_str(line).unwrap())
            .collect();
        let is_move = |line: &&Value| line["act"] == "main_forward";
        let ids: Vec<Value> = (lines.iter().filter(is_move))
            .map(|line| line["id"].clone())
            .collect();
        lines
            .into_iter()
            .filter(|line| ids.contains(&line["id"]))
            .collect()
    }

    #[cfg(unix)]
    fn asks(&self) {
        self.pull.asks_now(self.open.to_str().unwrap());
    }

    fn need_kinds(&self) -> Vec<Value> {
        let needs = self.needs().into_iter();
        needs.map(|need| need["state"]["kind"].clone()).collect()
    }

    fn needs(&self) -> Vec<Value> {
        let mut news = self.pull.0.news.follow();
        let now = tokio::runtime::Builder::new_current_thread()
            .build()
            .unwrap()
            .block_on(news.next())
            .unwrap();
        let needs = now.needs_person.iter();
        needs
            .map(|need| serde_json::to_value(need).unwrap())
            .collect()
    }
}

fn auto_pull(dir: &Path, door: &Door, clock: &Arc<AtomicI64>, agent_in: Box<AgentIn>) -> AutoPull {
    let clock = Arc::clone(clock);
    let clock = move || Moment::at_epoch_ms(clock.load(Ordering::SeqCst)).unwrap();
    let data = Some(dir.join("app"));
    AutoPull::by_clock(
        data.as_deref(),
        door.clone(),
        agent_in,
        Box::new(clock),
        LONGEST,
    )
}

/// `file` was last written at `at`.
fn date(file: &Path, at: Moment) {
    let since = Duration::from_millis(u64::try_from(at.epoch_ms()).unwrap());
    let opened = fs::File::options().append(true).open(file).unwrap();
    opened.set_modified(SystemTime::UNIX_EPOCH + since).unwrap();
}

/// Every file's bytes outside `.git`, the index, what is checked out and every branch.
fn everything_in(folder: &Path) -> (BTreeMap<PathBuf, Vec<u8>>, Vec<String>) {
    let mut files = BTreeMap::new();
    for entry in fs::read_dir(folder).unwrap() {
        let path = entry.unwrap().path();
        if path.is_file() {
            files.insert(path.clone(), fs::read(&path).unwrap());
        }
    }
    let git = [
        &["ls-files", "-s", "-v"][..],
        &["rev-parse", "HEAD"],
        &["for-each-ref", "refs/heads"],
        &["stash", "list"],
    ];
    (files, git.map(|args| git_in(folder, args)).to_vec())
}
