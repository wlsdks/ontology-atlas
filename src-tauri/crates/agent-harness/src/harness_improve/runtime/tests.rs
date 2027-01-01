//! The runtime against a fake clock, load and memory pressure, with every config-home call
//! logged: criteria 2, 5, 7 and 8 of the spec, then commands during a check, the session
//! boundary and the memory wiring. They drive the real Keep and Undo, which exist on macOS only.
#![cfg(target_os = "macos")]

mod during_a_check;
mod memory_wiring;
mod newer_history;
mod numbers_only;
mod session_boundary;
mod store;
mod unread_files;
mod when_it_runs;

use crate::harness_improve::contract::*;
use crate::harness_improve::memory::folders::{Discovered, Looked, folder_name};
use crate::harness_improve::memory::index::{Hold, IndexFacts};
use crate::harness_improve::memory::writes::Undone;
use crate::harness_improve::runtime::check::CheckEnd;
use crate::harness_improve::runtime::env::{
    Clock, ContractParts, Env, Gauge, Parts, Pressure, sha256_hex,
};
use crate::harness_improve::runtime::schedule::{HOUR_MS, MINUTE_MS, SESSION_IDLE_MS};
use crate::harness_improve::runtime::store::{FOLDER, Store, repo_key};
use crate::harness_improve::runtime::{Runtime, actions, progress, view};
use crate::harness_improve::test_support::scratch;
use std::collections::{BTreeMap, HashSet};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, UNIX_EPOCH};

/// 2027-01-15, so every file time below is in the past of the real clock too.
const T0: u64 = 1_800_000_000_000;
const SECOND: u64 = 1000;
const DAY: u64 = 24 * HOUR_MS;

type OnSleep = Box<dyn Fn() + Send + Sync>;

struct FakeClock(AtomicU64, Mutex<Option<OnSleep>>);

impl FakeClock {
    fn set(&self, ms: u64) {
        self.0.store(ms, Ordering::SeqCst);
    }
    fn advance(&self, ms: u64) {
        self.0.fetch_add(ms, Ordering::SeqCst);
    }
}

impl Clock for FakeClock {
    fn now_ms(&self) -> u64 {
        self.0.load(Ordering::SeqCst)
    }
    fn sleep_ms(&self, ms: u64) {
        self.advance(ms);
        if let Some(on_sleep) = self.1.lock().unwrap().as_ref() {
            on_sleep();
        }
    }
}

type Reading = (Option<Pressure>, Option<(f64, f64)>);
type Signal = (u64, String, Option<Status>);

/// Readings that take effect from a clock time on; 18 logical cores, as measured.
struct FakeGauge {
    clock: Arc<FakeClock>,
    schedule: Mutex<Vec<(u64, Reading)>>,
}

const QUIET: Reading = (Some(Pressure::Normal), Some((1.0, 1.0)));

impl FakeGauge {
    fn reading(&self) -> Reading {
        let now = self.clock.now_ms();
        self.schedule
            .lock()
            .unwrap()
            .iter()
            .rev()
            .find(|(from, _)| *from <= now)
            .map_or(QUIET, |(_, reading)| *reading)
    }
    /// From now on.
    fn set(&self, reading: Reading) {
        self.at(self.clock.now_ms(), reading);
    }
    fn at(&self, from: u64, reading: Reading) {
        let mut schedule = self.schedule.lock().unwrap();
        schedule.push((from, reading));
        schedule.sort_by_key(|(at, _)| *at);
    }
}

impl Gauge for FakeGauge {
    fn pressure(&self) -> Option<Pressure> {
        self.reading().0
    }
    fn load_averages(&self) -> Option<(f64, f64)> {
        self.reading().1
    }
    fn logical_cores(&self) -> u32 {
        18
    }
}

/// Reads each file through the door in 8-byte steps, one second of the fake clock each, and
/// raises one proposal once two main sessions exist. Records every command key it is given.
struct StepParts {
    clock: Arc<FakeClock>,
    keys: Mutex<Vec<[u8; 32]>>,
    folders: Mutex<Vec<MemoryFolder>>,
    looked: Mutex<Looked>,
    /// Runs once, inside the next session read: a command arriving mid-check.
    during_read: Mutex<Option<OnSleep>>,
    /// Runs once, inside the next memory folder discovery: after every session file is read.
    during_discover: Mutex<Option<OnSleep>>,
    /// A reader that returns what it read when the door refuses, as a careless one might.
    swallow_refusal: AtomicBool,
    /// The index SHA-256 `index_facts` reports for every folder.
    index_sha: Mutex<Option<String>>,
    /// The index SHA-256 each Keep was given.
    kept_over: Mutex<Vec<Option<String>>>,
    held: Mutex<Vec<Kind>>,
    /// Whether organisation-managed settings are in force now.
    managed: AtomicBool,
}

impl Parts for StepParts {
    fn read_session(
        &self,
        fs: &dyn ConfigFs,
        file: &SessionFile,
        key: &CommandKey,
        _salt: &[u8],
    ) -> Result<SessionRow, Reason> {
        self.keys.lock().unwrap().push(key.0);
        let during = self.during_read.lock().unwrap().take();
        if let Some(during) = during {
            during();
        }
        let mut reader = fs.open_read(&file.path)?;
        let mut buffer = [0_u8; 8];
        let mut bytes = 0;
        loop {
            self.clock.advance(SECOND);
            match reader.read(&mut buffer) {
                Ok(0) => break,
                Ok(read) => bytes += read,
                Err(_) if self.swallow_refusal.load(Ordering::SeqCst) => break,
                Err(_) => return Err(Reason::Unreadable),
            }
        }
        let stem = file
            .path
            .file_stem()
            .map_or_default(|stem| stem.to_string_lossy().into_owned());
        Ok(SessionRow {
            session8: stem.chars().take(8).collect(),
            started_at_ms: file.changed_at_ms,
            figures: vec![KindFigure {
                kind: Kind::BigOutput,
                figure: Some(answer_format::number::of_count(bytes)),
                count: 1,
                cost: 0.0,
            }],
            ..SessionRow::default()
        })
    }

    fn findings(&self, input: &FindingsInput) -> Findings {
        let mut evidence: Vec<Evidence> = input
            .sessions
            .iter()
            .filter(|row| !row.subagent)
            .map(|row| Evidence {
                session8: row.session8.clone(),
                at_ms: row.started_at_ms,
                agent: None,
                figure: 1.0,
                at_once: None,
            })
            .collect();
        evidence.sort_by(|left, right| left.session8.cmp(&right.session8));
        let proposals = if evidence.len() >= 2 {
            vec![Proposal {
                kind: Kind::BigOutput,
                net_share: 0.05,
                cost: Cost::default(),
                problem: ProblemArgs {
                    sessions: Some(evidence.len()),
                    ..ProblemArgs::default()
                },
                evidence,
                learning: None,
                trigger_at_ms: 0,
                file: Kind::BigOutput.note_file().into(),
                bytes_added: 90,
            }]
        } else {
            Vec::new()
        };
        Findings {
            checked_at_ms: input.now_ms,
            proposals,
            ..Findings::default()
        }
    }

    fn discover(&self, _fs: &dyn ConfigFs, _config_home: &Path, _repo_root: &Path) -> Discovered {
        let during = self.during_discover.lock().unwrap().take();
        if let Some(during) = during {
            during();
        }
        Discovered {
            folders: self.folders.lock().unwrap().clone(),
            refused: None,
            looked: *self.looked.lock().unwrap(),
        }
    }

    fn keep(
        &self,
        memory_folder: &Path,
        _versions: &Path,
        kind: Kind,
        _locale: &str,
        _managed: bool,
        index_sha256: Option<&str>,
    ) -> Result<KeepWrite, WriteError> {
        self.kept_over
            .lock()
            .unwrap()
            .push(index_sha256.map(str::to_string));
        Ok(KeepWrite {
            memory_folder: memory_folder.to_path_buf(),
            note_file: kind.note_file().into(),
            bytes_added: 90,
            ..KeepWrite::default()
        })
    }

    fn undo(&self, _write: &KeepWrite, _versions: &Path) -> Undone {
        Undone {
            result: Ok(()),
            index_left: None,
        }
    }

    fn settle(
        &self,
        _memory_folder: &Path,
        _versions: &Path,
        _kind: Kind,
        _locale: &str,
    ) -> Result<Option<KeepWrite>, WriteError> {
        Ok(None)
    }

    fn index_facts(
        &self,
        _fs: &dyn ConfigFs,
        _memory_folder: &Path,
    ) -> Result<Option<IndexFacts>, Reason> {
        Ok(self
            .index_sha
            .lock()
            .unwrap()
            .clone()
            .map(|sha256| IndexFacts {
                sha256,
                ..IndexFacts::default()
            }))
    }

    fn hold(
        &self,
        _fs: &dyn ConfigFs,
        _memory_folder: &Path,
        kind: Kind,
        _locale: &str,
    ) -> Result<Option<Hold>, Reason> {
        Ok(self
            .held
            .lock()
            .unwrap()
            .contains(&kind)
            .then_some(Hold::NoteExists))
    }

    fn managed(&self, _fs: &dyn ConfigFs) -> bool {
        self.managed.load(Ordering::SeqCst)
    }
}

/// The real analysis and memory parts, with each command key they are given recorded.
struct KeyedContractParts {
    keys: Mutex<Vec<[u8; 32]>>,
}

impl Parts for KeyedContractParts {
    fn read_session(
        &self,
        fs: &dyn ConfigFs,
        file: &SessionFile,
        key: &CommandKey,
        salt: &[u8],
    ) -> Result<SessionRow, Reason> {
        self.keys.lock().unwrap().push(key.0);
        ContractParts.read_session(fs, file, key, salt)
    }
    fn findings(&self, input: &FindingsInput) -> Findings {
        ContractParts.findings(input)
    }
    fn discover(&self, fs: &dyn ConfigFs, config_home: &Path, repo_root: &Path) -> Discovered {
        ContractParts.discover(fs, config_home, repo_root)
    }
    fn keep(
        &self,
        memory_folder: &Path,
        versions: &Path,
        kind: Kind,
        locale: &str,
        managed: bool,
        index_sha256: Option<&str>,
    ) -> Result<KeepWrite, WriteError> {
        ContractParts.keep(memory_folder, versions, kind, locale, managed, index_sha256)
    }
    fn undo(&self, write: &KeepWrite, versions: &Path) -> Undone {
        ContractParts.undo(write, versions)
    }
    fn settle(
        &self,
        memory_folder: &Path,
        versions: &Path,
        kind: Kind,
        locale: &str,
    ) -> Result<Option<KeepWrite>, WriteError> {
        ContractParts.settle(memory_folder, versions, kind, locale)
    }
    fn index_facts(
        &self,
        fs: &dyn ConfigFs,
        memory_folder: &Path,
    ) -> Result<Option<IndexFacts>, Reason> {
        ContractParts.index_facts(fs, memory_folder)
    }
    fn hold(
        &self,
        fs: &dyn ConfigFs,
        memory_folder: &Path,
        kind: Kind,
        locale: &str,
    ) -> Result<Option<Hold>, Reason> {
        ContractParts.hold(fs, memory_folder, kind, locale)
    }
    fn instruction_bytes(&self, fs: &dyn ConfigFs, repo_root: &Path) -> Option<u64> {
        ContractParts.instruction_bytes(fs, repo_root)
    }
    fn bytes_added(&self, kind: Kind, locale: &str) -> Option<u64> {
        ContractParts.bytes_added(kind, locale)
    }
    fn managed(&self, fs: &dyn ConfigFs) -> bool {
        ContractParts.managed(fs)
    }
    fn cleanup_days(&self, fs: &dyn ConfigFs, config_home: &Path) -> Option<u32> {
        ContractParts.cleanup_days(fs, config_home)
    }
}

/// `StepParts`' sessions and memory folders with the real memory writes, and a second kind
/// proposed beside its one, so two Keeps can land in one folder.
struct RealWrites {
    step: Arc<StepParts>,
    /// Runs once, inside the check's next hold read: after it hashed the index.
    during_hold: Mutex<Option<OnSleep>>,
    /// Where the next Keep stops as if the app ended there.
    crash: Mutex<Option<Crash>>,
}

#[derive(Clone, Copy)]
enum Crash {
    /// The note is written, the index line is not.
    AfterNote,
    /// Note and index line are written, the ledger row is not.
    AfterIndex,
}

struct EndBetweenNoteAndIndex;

impl crate::harness_improve::memory::writes::Pause for EndBetweenNoteAndIndex {
    fn between_note_and_index(&mut self) {
        panic!("the app ends after the note");
    }
}

impl Parts for RealWrites {
    fn read_session(
        &self,
        fs: &dyn ConfigFs,
        file: &SessionFile,
        key: &CommandKey,
        salt: &[u8],
    ) -> Result<SessionRow, Reason> {
        self.step.read_session(fs, file, key, salt)
    }
    fn findings(&self, input: &FindingsInput) -> Findings {
        let mut findings = self.step.findings(input);
        if let Some(first) = findings.proposals.first().cloned() {
            findings.proposals.push(Proposal {
                kind: Kind::LongCall,
                file: Kind::LongCall.note_file().into(),
                ..first
            });
        }
        findings
    }
    fn discover(&self, fs: &dyn ConfigFs, config_home: &Path, repo_root: &Path) -> Discovered {
        self.step.discover(fs, config_home, repo_root)
    }
    fn keep(
        &self,
        memory_folder: &Path,
        versions: &Path,
        kind: Kind,
        locale: &str,
        managed: bool,
        index_sha256: Option<&str>,
    ) -> Result<KeepWrite, WriteError> {
        let crash = self.crash.lock().unwrap().take();
        match crash {
            Some(Crash::AfterNote) => {
                let _ = crate::harness_improve::memory::writes::keep_with(
                    memory_folder,
                    versions,
                    kind,
                    locale,
                    managed,
                    index_sha256,
                    &mut EndBetweenNoteAndIndex,
                );
                panic!("the app ended before the index line");
            }
            Some(Crash::AfterIndex) => {
                let _ = ContractParts.keep(
                    memory_folder,
                    versions,
                    kind,
                    locale,
                    managed,
                    index_sha256,
                );
                panic!("the app ends before the ledger row");
            }
            None => {
                ContractParts.keep(memory_folder, versions, kind, locale, managed, index_sha256)
            }
        }
    }
    fn undo(&self, write: &KeepWrite, versions: &Path) -> Undone {
        ContractParts.undo(write, versions)
    }
    fn settle(
        &self,
        memory_folder: &Path,
        versions: &Path,
        kind: Kind,
        locale: &str,
    ) -> Result<Option<KeepWrite>, WriteError> {
        ContractParts.settle(memory_folder, versions, kind, locale)
    }
    fn index_facts(
        &self,
        fs: &dyn ConfigFs,
        memory_folder: &Path,
    ) -> Result<Option<IndexFacts>, Reason> {
        ContractParts.index_facts(fs, memory_folder)
    }
    fn hold(
        &self,
        fs: &dyn ConfigFs,
        memory_folder: &Path,
        kind: Kind,
        locale: &str,
    ) -> Result<Option<Hold>, Reason> {
        let during = self.during_hold.lock().unwrap().take();
        if let Some(during) = during {
            during();
        }
        ContractParts.hold(fs, memory_folder, kind, locale)
    }
    fn managed(&self, fs: &dyn ConfigFs) -> bool {
        self.step.managed(fs)
    }
}

struct World {
    base: PathBuf,
    data: PathBuf,
    home: PathBuf,
    repo: PathBuf,
    fs: Arc<RecordingConfigFs>,
    clock: Arc<FakeClock>,
    gauge: Arc<FakeGauge>,
    parts: Arc<StepParts>,
    granted: Arc<Mutex<HashSet<PathBuf>>>,
    /// (clock, key, the check's status then) per changed signal.
    changed: Arc<Mutex<Vec<Signal>>>,
    logs: Arc<Mutex<Vec<String>>>,
}

impl World {
    fn new(name: &str) -> Self {
        let base = confined_files::verbatim::canonicalize(scratch(name)).expect("real scratch");
        let repo = base.join("repo");
        std::fs::create_dir_all(&repo).expect("repo");
        let home = base.join("claude-home");
        std::fs::create_dir_all(home.join("projects")).expect("projects");
        let clock = Arc::new(FakeClock(AtomicU64::new(T0), Mutex::new(None)));
        Self {
            data: base.join("app-data"),
            home,
            repo: repo.clone(),
            fs: Arc::new(RecordingConfigFs::new()),
            gauge: Arc::new(FakeGauge {
                clock: Arc::clone(&clock),
                schedule: Mutex::new(Vec::new()),
            }),
            parts: Arc::new(StepParts {
                clock: Arc::clone(&clock),
                keys: Mutex::new(Vec::new()),
                folders: Mutex::new(Vec::new()),
                looked: Mutex::default(),
                during_read: Mutex::new(None),
                during_discover: Mutex::new(None),
                swallow_refusal: AtomicBool::new(false),
                index_sha: Mutex::new(None),
                kept_over: Mutex::new(Vec::new()),
                held: Mutex::new(Vec::new()),
                managed: AtomicBool::new(false),
            }),
            clock,
            granted: Arc::new(Mutex::new(HashSet::from([repo]))),
            changed: Arc::new(Mutex::new(Vec::new())),
            logs: Arc::new(Mutex::new(Vec::new())),
            base,
        }
    }

    fn runtime_with(&self, parts: Arc<dyn Parts>) -> Runtime {
        let granted = Arc::clone(&self.granted);
        let changed = Arc::clone(&self.changed);
        let logs = Arc::clone(&self.logs);
        let clock = Arc::clone(&self.clock);
        let home = self.home.clone();
        Runtime::new(Env {
            data: self.data.clone(),
            homes: Arc::new(move |_: &dyn ConfigFs| vec![home.clone()]),
            fs: Arc::clone(&self.fs) as Arc<dyn ConfigFs>,
            clock: Arc::clone(&self.clock) as Arc<dyn Clock>,
            gauge: Arc::clone(&self.gauge) as Arc<dyn Gauge>,
            parts,
            granted: Arc::new(move |path: &Path| granted.lock().unwrap().contains(path)),
            changed: Arc::new(move |key: &str| {
                changed.lock().unwrap().push((
                    clock.now_ms(),
                    key.to_string(),
                    progress(key).map(|running| running.kind),
                ));
            }),
            log: Arc::new(move |line: &str| logs.lock().unwrap().push(line.to_string())),
            opened_at_ms: T0,
            supported: true,
        })
    }

    fn runtime(&self) -> Runtime {
        self.runtime_with(Arc::clone(&self.parts) as Arc<dyn Parts>)
    }

    fn project_folder(&self, repo: &Path) -> PathBuf {
        self.home
            .join("projects")
            .join(folder_name(&repo.to_string_lossy()))
    }

    /// A main session file of `repo` last written at `changed_at_ms`.
    /// A main session file of `repo`, its first record naming `repo` as its `cwd`.
    fn session_of(&self, repo: &Path, id: &str, body: &str, changed_at_ms: u64) -> PathBuf {
        self.session_in(&self.project_folder(repo), repo, id, body, changed_at_ms)
    }

    /// A main session file in `folder` whose first `cwd` is `cwd`.
    #[expect(
        clippy::unused_self,
        reason = "a step of the fixture, called on it like the others"
    )]
    fn session_in(
        &self,
        folder: &Path,
        cwd: &Path,
        id: &str,
        body: &str,
        changed_at_ms: u64,
    ) -> PathBuf {
        std::fs::create_dir_all(folder).expect("project folder");
        let path = folder.join(format!("{id}.jsonl"));
        let first = serde_json::json!({ "type": "system", "cwd": cwd.to_string_lossy() });
        std::fs::write(&path, format!("{first}\n{body}")).expect("session");
        set_changed(&path, changed_at_ms);
        path
    }

    fn session(&self, id: &str, changed_at_ms: u64) -> PathBuf {
        self.session_of(
            &self.repo.clone(),
            id,
            "{\"type\":\"user\"}\n{\"type\":\"assistant\"}\n",
            changed_at_ms,
        )
    }

    fn key(&self) -> String {
        repo_key(&self.repo)
    }

    fn store(&self) -> Store {
        Store::new(&self.data)
    }

    fn state(&self) -> ImproveState {
        view::build(&self.store(), &self.repo, true).expect("state read")
    }

    fn rows(&self) -> usize {
        self.store()
            .ledger(&self.key())
            .expect("read")
            .sessions
            .len()
    }
}

impl Drop for World {
    fn drop(&mut self) {
        std::fs::remove_dir_all(&self.base).ok();
    }
}

fn set_changed(path: &Path, at_ms: u64) {
    let file = std::fs::File::options()
        .write(true)
        .open(path)
        .expect("open to time");
    file.set_modified(UNIX_EPOCH + Duration::from_millis(at_ms))
        .expect("change time");
}

fn id(n: u32) -> String {
    format!("{n:08x}-0000-4000-8000-000000000000")
}

fn started(ended: &[(String, CheckEnd)]) -> bool {
    ended
        .iter()
        .any(|(_, end)| matches!(end, CheckEnd::Done { .. }))
}

/// The clock time of the first changed signal that reported `Paused`.
fn paused_at(world: &World) -> Option<u64> {
    world
        .changed
        .lock()
        .unwrap()
        .iter()
        .find(|(_, _, status)| *status == Some(Status::Paused))
        .map(|(at, _, _)| *at)
}

fn check(world: &World, runtime: &Runtime) {
    assert!(actions::check_now(runtime, &world.repo).expect("asked"));
    assert!(started(&runtime.run_pending()));
}

/// A world with two checked sessions, a proposal and one memory folder, and a third session
/// for the next check to read.
fn checked_world(name: &str) -> (World, Arc<Runtime>) {
    let world = World::new(name);
    for n in 1..=2 {
        world.session(&id(n), T0 - u64::from(n) * HOUR_MS);
    }
    *world.parts.folders.lock().unwrap() = vec![MemoryFolder {
        id: "m1".into(),
        path: world.base.join("memory").to_string_lossy().into_owned(),
        notes: 2,
        changed_at_ms: Some(T0 - DAY),
        chosen: false,
    }];
    let runtime = Arc::new(world.runtime());
    actions::notice_shown(&runtime, &world.repo).expect("notice");
    check(&world, &runtime);
    assert_eq!(world.rows(), 2);
    world.clock.advance(HOUR_MS);
    world.session(&id(3), world.clock.now_ms() - HOUR_MS);
    (world, runtime)
}

fn check_now_ends(world: &World, runtime: &Runtime) -> Vec<(String, CheckEnd)> {
    assert!(actions::check_now(runtime, &world.repo).expect("asked"));
    runtime.run_pending()
}
