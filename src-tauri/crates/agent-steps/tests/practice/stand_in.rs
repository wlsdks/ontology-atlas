//! A practice repository with the real Git. Scripts stand in for the agents.

use std::cell::RefCell;
use std::collections::{HashMap, HashSet, VecDeque};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use agent_steps::{
    AnswerKey, Becomes, CallWrites, Limits, Plan, Settings, Step, StepDesk, StepId, TakenBack,
    WatchedTalk, WhyLeft, WriterMark,
};
use confined_files::real_path;
use tempfile::TempDir;
use uuid::Uuid;

pub struct Practice {
    pub root: TempDir,
    pub desk: Arc<StepDesk>,
}

pub fn lines(name: &str) -> String {
    (1..=40).map(|at| format!("{name} line {at}\n")).collect()
}

pub fn sh(folder: &Path, script: &str) -> String {
    let ended = Command::new("sh")
        .args(["-ec", script])
        .current_dir(folder)
        .output();
    let ended = ended.unwrap();
    let said = String::from_utf8_lossy(&ended.stderr);
    assert!(ended.status.success(), "{script}: {said}");
    String::from_utf8(ended.stdout).unwrap()
}

/// Changes line `at` of a file as a command does.
pub fn over(file: &str, at: usize, word: &str) -> String {
    format!("sed 's/line {at}$/line {at} {word}/' {file} > x.tmp; cat x.tmp > {file}; rm x.tmp")
}

thread_local! {
    /// What goes on beside the next looks of this thread, each part as the desk turns to Git once more.
    static MEANWHILE: RefCell<VecDeque<Box<dyn FnOnce()>>> = const { RefCell::new(VecDeque::new()) };
}

/// A look turns to Git as it begins and once it has read all. Whoever waits for it waits on after that.
pub fn beside_the_look(as_it_begins: Box<dyn FnOnce()>, once_all_is_read: Box<dyn FnOnce()>) {
    MEANWHILE.set(VecDeque::from([as_it_begins, once_all_is_read]));
}

/// There was no look where there need not be one.
pub fn nothing_goes_on_beside() {
    MEANWHILE.set(VecDeque::new());
}

thread_local! {
    /// What macOS would say of these files. Of all others it says that Atlas or its agents wrote them.
    static MARKS: RefCell<HashMap<PathBuf, WriterMark>> = RefCell::default();
}

fn mark_in_practice(file: &Path) -> WriterMark {
    let told = MARKS.with_borrow(|marks| marks.get(file).cloned());
    told.unwrap_or_else(|| WriterMark::Of(vec![1]))
}

pub fn is_marked(file: &Path, mark: WriterMark) {
    MARKS.with_borrow_mut(|marks| marks.insert(file.to_path_buf(), mark));
}

pub fn nothing_is_marked() {
    MARKS.with_borrow_mut(HashMap::clear);
}

pub fn desk_in(root: &Path) -> Arc<StepDesk> {
    desk_with(root, Limits::default())
}

pub fn desk_with(root: &Path, limits: Limits) -> Arc<StepDesk> {
    let desk = StepDesk::new(Settings {
        folder: root.join("kept"),
        indexes: root.join("indexes"),
        environment: || {
            let now = MEANWHILE.with_borrow_mut(VecDeque::pop_front);
            if let Some(does) = now {
                does();
            }
            std::env::vars_os().collect()
        },
        is_withheld: |name| name.contains(".env") || name.ends_with(".key"),
        limits,
    });
    Arc::new(desk.with_marks_from(mark_in_practice))
}

impl Practice {
    pub fn new() -> Self {
        // A Mac reaches its temporary folder through a link, and a planted fault goes by the real path.
        let temporary = real_path(&std::env::temp_dir()).unwrap();
        let root = tempfile::tempdir_in(temporary).unwrap();
        let shop = root.path().join("shop");
        test_git_settings::repository(&shop, &test_git_settings::TESTER);
        for name in ["a.txt", "b.txt", "deep/c.txt"] {
            fs::create_dir_all(shop.join("deep")).unwrap();
            fs::write(shop.join(name), lines(name)).unwrap();
        }
        fs::write(shop.join("run.sh"), "echo hi\n").unwrap();
        fs::write(shop.join(".gitignore"), "out/\n").unwrap();
        sh(
            &shop,
            "git add -A; GIT_COMMITTER_DATE='2020-01-01T00:00:00Z' git commit -qm start",
        );
        let desk = desk_in(root.path());
        Self { root, desk }
    }

    /// The same folder, as Atlas finds it once it is opened again.
    pub fn opened_again(self) -> Self {
        self.opened_again_after("true")
    }

    /// The same, where `script` ran in the shop while Atlas was closed.
    pub fn opened_again_after(mut self, script: &str) -> Self {
        self.is_opened_again_after(script);
        self
    }

    pub fn is_opened_again_after(&mut self, script: &str) {
        sh(&self.shop(), script);
        self.desk = desk_in(self.root.path());
    }

    pub fn shop(&self) -> PathBuf {
        self.root.path().join("shop")
    }

    pub fn agent(&self, name: &str, folder: &Path) -> WatchedTalk {
        self.desk.watches(Uuid::new_v4(), name, folder)
    }

    pub fn steps(&self) -> Vec<Step> {
        self.desk.steps(&self.shop().join(".git"))
    }

    pub fn of(&self, agent: &str) -> HashSet<StepId> {
        let steps = self.steps().into_iter();
        let ours = steps.filter(|step| step.of().is_some_and(|of| of.agent == agent));
        ours.map(|step| step.id).collect()
    }

    pub fn plan(&self, picked: &HashSet<StepId>) -> Plan {
        self.desk.plan(&self.shop(), picked).unwrap()
    }

    pub fn take(&self, picked: &HashSet<StepId>) -> TakenBack {
        self.desk.take_back(&self.plan(picked)).unwrap()
    }

    pub fn text(&self, name: &str) -> String {
        fs::read_to_string(self.shop().join(name)).unwrap()
    }

    pub fn status(&self) -> String {
        sh(&self.shop(), "git status --porcelain --untracked-files=all")
    }
}

/// The files of the steps that can be taken back, and those that are named as unsure.
pub fn told(steps: &[Step]) -> (Vec<&str>, Vec<&str>) {
    let files = steps.iter().flat_map(|step| &step.files);
    let unsure = steps.iter().flat_map(|step| &step.untold.unsure);
    (
        files.map(|file| &*file.path).collect(),
        unsure.map(String::as_str).collect(),
    )
}

pub fn now() -> i64 {
    let since = SystemTime::now().duration_since(UNIX_EPOCH).unwrap();
    i64::try_from(since.as_millis()).unwrap()
}

/// A key that waits for the look, however long that takes.
pub fn held_key() -> AnswerKey {
    AnswerKey {
        pressed_at: now(),
        goes_at: Instant::now() + Duration::from_mins(1),
    }
}

/// One that waits for none.
pub fn key_at_once() -> AnswerKey {
    AnswerKey {
        pressed_at: now(),
        goes_at: Instant::now(),
    }
}

/// The bytes of every file that Atlas keeps.
pub fn size_kept(practice: &Practice) -> u64 {
    let size = sh(
        practice.root.path(),
        "find kept -type f -exec cat {} + | wc -c",
    );
    size.trim().parse().unwrap()
}

pub fn runs(agent: &WatchedTalk, folder: &Path, script: &str) {
    let call = Uuid::new_v4().to_string();
    agent.before(&call, &CallWrites::Anything);
    sh(folder, script);
    agent.ended(&call);
}

pub fn left(plan: &Plan) -> Vec<(&str, &WhyLeft)> {
    let left = plan.files.iter().filter_map(|file| match &file.becomes {
        Becomes::Left(why) => Some((&*file.path, why)),
        _ => None,
    });
    left.collect()
}

/// The one file that holds the steps of the shop.
pub fn step_file(practice: &Practice) -> PathBuf {
    let kept = fs::read_dir(practice.root.path().join("kept")).unwrap();
    let mut files = kept.map(|entry| entry.unwrap().path().join("steps.jsonl"));
    files.find(|file| file.is_file()).unwrap()
}

/// Numbers that are the same on every run.
pub struct Dice(pub u64);

impl Dice {
    pub fn below(&mut self, most: usize) -> usize {
        self.0 = self
            .0
            .wrapping_mul(6_364_136_223_846_793_005)
            .wrapping_add(1_442_695_040_888_963_407);
        usize::try_from((self.0 >> 33) % most as u64).unwrap()
    }

    /// Mostly none, and two at the most.
    pub fn few(&mut self) -> usize {
        self.below(4).saturating_sub(1)
    }

    pub fn one_of<'a, T>(&mut self, of: &'a [T]) -> &'a T {
        of.get(self.below(of.len())).unwrap()
    }
}
