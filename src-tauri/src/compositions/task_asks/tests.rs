//! A started task whose stand-in for Claude Code runs the hook it was handed for each report the test
//! writes down, and notes what the hook answers.

#![expect(
    clippy::indexing_slicing,
    clippy::unwrap_used,
    reason = "a test fails by panicking"
)]

pub(crate) mod ends;
pub(crate) mod panel;

use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::thread;
use std::time::{Duration, Instant};

use act_door::{
    Became, Catalogue, CatalogueBuilder, Cleared, Dispatched, Door, OfferOf, Performs, Record,
};
use agent_accounts::Accounts;
use agent_programs::CLAUDE_WITH_A_LINE;
use agent_programs::CODEX_WITH_HOOKS;
use atlas_contract::{Act, Budget};
use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use serde_json::{Value, json};
use started_work::{BaseLine, OwnMessage, OwnStatusLine, Settings, Size, StartedWork};
use terminal_host::{SignIns, Terminals};
use turn_engine::{Hears, TalkStanding};
use uuid::Uuid;

use super::operations::{
    TalkPartShown, TalkPass, TalkPictureKeep, TalkSend, TalkStop, TaskAsk, TaskAskAnswer,
    TaskEndSettle, TaskEnds,
};
use super::panel_run::OfTheApp;
use super::reads::Reads;
use super::talks::{OfTalk, Whose};
use crate::act_crash_tests::Scene;
use crate::test_folder::TestFolder;
use crate::transports::page::tests::MINT;

pub(super) const SETTINGS: Settings = Settings {
    program: &agent_programs::ClaudeCode,
    others: &[&agent_programs::Codex],
    other_agents: &agent_programs::PLAIN_AGENTS,
    is_granted: |_| true,
    environment: crate::environment_before_hardening,
    base_line: |_| {
        Some(BaseLine {
            branch: "main".into(),
            reference: "refs/heads/main".into(),
        })
    },
    have_begun: |_, _| Vec::new(),
    holds_conversation: |_, _, _| false,
    own_status_line: |_, _| OwnStatusLine::None,
    denied_reads: |_, _| Ok(Vec::new()),
};
pub(crate) const TASK: &str = "00000000-0000-4000-8000-000000000001";
/// Another task of the same project, which nobody works on now.
pub(crate) const BESIDE: &str = "00000000-0000-4000-8000-000000000002";
pub(crate) const ANOTHER_PROJECTS_TASK: &str = "00000000-0000-4000-8000-000000000003";
const PATIENCE: Duration = Duration::from_secs(30);

/// Its first line is that of the package for Node.js: another script would be taken for the person's own.
const STAND_IN: &str = r#"#!/usr/bin/env node
use strict; use JSON::PP; use IPC::Open2;
if ("@ARGV" =~ /--version/) { print "2.1.358 (Claude Code)\n"; exit 0 }
my ($settings) = map { /^--settings=(.*)/s ? $1 : () } @ARGV;
open(my $file, "<", $settings // die) or die;
my $hooks = decode_json(join "", <$file>)->{hooks};
open(my $requests, "<", "$ENV{HOME}/requests") or die;
my @asked;
for my $request (<$requests>) {
  my $name = decode_json($request)->{hook_event_name};
  my $hook = $hooks->{$name}[0]{hooks}[0];
  my $pid = open2(my $out, my $in, $hook->{command}, @{$hook->{args}});
  print $in $request; close $in;
  waitpid($pid, 0) if $name ne "PermissionRequest"; # What it tells comes in the order it is told.
  push @asked, $out;
}
my $n = 0;
for my $out (@asked) {
  my $said = join "", <$out>;
  open(my $answer, ">", "$ENV{HOME}/writing") or die;
  print $answer $said; close $answer;
  rename "$ENV{HOME}/writing", "$ENV{HOME}/" . (length $said ? "answer" : "none") . "-" . $n++;
}
<STDIN>;
"#;

pub(crate) struct Desk {
    root: TestFolder,
    pub(super) host: Terminals,
    pub(crate) reads: Reads,
}

impl Drop for Desk {
    fn drop(&mut self) {
        self.host.end_all();
    }
}

pub(crate) fn until(what: &str, mut is_so: impl FnMut() -> bool) {
    let limit = Instant::now() + PATIENCE;
    while !is_so() {
        assert!(Instant::now() < limit, "{what}");
        thread::sleep(Duration::from_millis(10));
    }
}

fn kept_talk(root: &Path) -> PathBuf {
    root.join(format!("home/.claude/projects/-task/{TASK}.jsonl"))
}

fn git(folder: &Path, args: &[&str]) {
    let ended = Command::new("git").args(args).current_dir(folder).status();
    assert!(ended.unwrap().success(), "git {args:?}");
}

impl Desk {
    /// The task's agent asks for each of `tools`, given with its input.
    pub(crate) fn asking(tools: &[(&str, Value)]) -> Self {
        let requests: Vec<Value> = tools
            .iter()
            .map(|(tool, input)| {
                json!({
                    "hook_event_name": "PermissionRequest",
                    "tool_name": tool, "tool_input": input,
                })
            })
            .collect();
        Self::reporting(&requests)
    }

    /// The task's agent has each of `reports` told.
    pub(crate) fn reporting(reports: &[Value]) -> Self {
        let desk = Self::running(STAND_IN, reports);
        let asks = reports.iter();
        let asks = asks.filter(|report| report["hook_event_name"] == "PermissionRequest");
        let asks = asks.count();
        until("each request", || desk.asks().len() == asks);
        desk
    }

    /// The task's agent takes messages, was heard and rests.
    pub(crate) fn with_a_line() -> Self {
        Self::with_a_line_beside(&[])
    }

    /// The same, beside a task of its project and one of another project.
    pub(crate) fn with_a_line_beside_others() -> Self {
        Self::with_a_line_beside(&[(BESIDE, "shop"), (ANOTHER_PROJECTS_TASK, "blog")])
    }

    fn with_a_line_beside(others: &[(&str, &str)]) -> Self {
        let desk = Self::resting_beside(CLAUDE_WITH_A_LINE, &[], others);
        desk.goes_on();
        desk.agent_did("starts");
        let terminal = desk.talk_of(0);
        let hears = || {
            desk.reads
                .talks
                .of(&terminal, |talk| Some(talk.view().hears))
        };
        until("a word", || hears() == Some(Hears::Yes));
        desk
    }

    /// Has the agent that takes messages do `word`, and waits until it did.
    pub(crate) fn agent_does(&self, word: &str) {
        let home = self.root.join("home");
        fs::write(home.join("doing"), word).unwrap();
        fs::rename(home.join("doing"), home.join("does")).unwrap();
        self.agent_did(word);
    }

    fn agent_did(&self, word: &str) {
        self.until_did(word);
        thread::sleep(Duration::from_millis(100));
    }

    pub(crate) fn until_did(&self, word: &str) {
        until(word, || self.did().lines().any(|line| line == word));
    }

    pub(crate) fn did(&self) -> String {
        fs::read_to_string(self.root.join("home/did")).unwrap_or_default()
    }

    /// Whether a Return took what stood in its line.
    pub(crate) fn has_entered(&self) -> bool {
        self.root.join("home/entered").exists()
    }

    pub(crate) fn has_pasted(&self) -> bool {
        self.root.join("home/pasted").exists()
    }

    fn running(claude_code: &str, reports: &[Value]) -> Self {
        let desk = Self::resting(claude_code, reports);
        desk.goes_on();
        desk
    }

    pub(crate) fn goes_on(&self) {
        let size = Size { cols: 80, rows: 24 };
        let task = Uuid::parse_str(TASK).unwrap();
        self.reads.work.continue_with(task, "", size).unwrap();
    }

    /// Where Claude Code keeps the conversation of the task.
    pub(crate) fn kept_talk(&self) -> PathBuf {
        kept_talk(&self.root)
    }

    /// A task that Codex works on, whose stand-in the person trusts. It has each of `reports` told, where one that
    /// `keeps` a line has Codex write that into its own file.
    pub(super) fn on_codex(reports: &[Value]) -> (Self, Uuid) {
        let desk = Self::resting(STAND_IN, &[]);
        let home = desk.root.join("home");
        let codex = home.join("bin/codex");
        fs::write(&codex, CODEX_WITH_HOOKS).unwrap();
        fs::set_permissions(&codex, fs::Permissions::from_mode(0o755)).unwrap();
        fs::write(home.join("answers"), "trust").unwrap();
        desk.codex_tells(reports);
        let ask = started_work::Ask {
            id: Uuid::new_v4(),
            repository: desk.root.join("shop"),
            message: "one".into(),
            branch: None,
            own: started_work::ForThisTask {
                program: Some(&agent_programs::Codex),
                ..started_work::ForThisTask::default()
            },
            conversation: None,
            report: started_work::ReportAsked::No,
            ticket: None,
            account: agent_accounts::AccountId::Terminal.into(),
            size: Size { cols: 80, rows: 24 },
        };
        let turns = act_door::Turns::shared_with_nobody();
        match desk.reads.work.start(&turns, &ask) {
            started_work::StartAnswer::Started { task } => (desk, task.id),
            other => unreachable!("{other:?}"),
        }
    }

    pub(super) fn codex_tells(&self, reports: &[Value]) {
        let lines: String = reports.iter().map(|one| format!("{one}\n")).collect();
        fs::write(self.root.join("home/reports"), lines).unwrap();
    }

    pub(super) fn home(&self) -> PathBuf {
        self.root.join("home")
    }

    /// A task of an earlier run of Atlas, whose agent would have each of `reports` told.
    pub(crate) fn resting_until_it_reports(reports: &[Value]) -> Self {
        Self::resting(STAND_IN, reports)
    }

    /// The same, where the script `claude_code` stands in for the program.
    pub(crate) fn resting(claude_code: &str, reports: &[Value]) -> Self {
        Self::resting_beside(claude_code, reports, &[])
    }

    /// `others`: more tasks, each with the folder of its project.
    fn resting_beside(claude_code: &str, reports: &[Value], others: &[(&str, &str)]) -> Self {
        let root = TestFolder::canonical("task-asks");
        let home = root.join("home");
        let kept = home.join("started-work");
        fs::create_dir_all(&kept).unwrap();
        fs::create_dir(home.join("bin")).unwrap();
        fs::write(home.join(".zshrc"), "PATH=$HOME/bin:/usr/bin:/bin\n").unwrap();
        std::os::unix::fs::symlink("/usr/bin/perl", home.join("bin/node")).unwrap();
        let claude = home.join("bin/claude");
        fs::write(&claude, claude_code).unwrap();
        fs::set_permissions(&claude, fs::Permissions::from_mode(0o755)).unwrap();
        let lines = reports.iter().map(|report| {
            let mut report = report.clone();
            report["cwd"] = json!(root.join("task"));
            report["session_id"] = json!(TASK);
            report["transcript_path"] = json!(kept_talk(&root));
            format!("{report}\n")
        });
        fs::write(home.join("requests"), lines.collect::<String>()).unwrap();

        let shop = root.join("shop");
        test_git_settings::repository(&shop, &test_git_settings::TESTER);
        git(&shop, &["commit", "-q", "--allow-empty", "-m", "start"]);
        git(&shop, &["branch", "-qM", "main"]);
        let task = root.join("task");
        let place = task.to_str().unwrap();
        git(&shop, &["worktree", "add", "-q", "-b", "task", place]);
        let line = json!({
            "format": 1, "repository": shop, "worktree": task, "branch": "task",
            "work": "task", "tool": "claude", "conversations": [TASK], "startedAt": 1,
        });
        fs::write(kept.join(format!("{TASK}.json")), line.to_string()).unwrap();
        for (id, project) in others {
            let project = root.join(project);
            if !project.exists() {
                test_git_settings::repository(&project, &test_git_settings::TESTER);
                git(&project, &["commit", "-q", "--allow-empty", "-m", "start"]);
            }
            let folder = root.join(id);
            let place = folder.to_str().unwrap();
            git(&project, &["worktree", "add", "-q", "-b", id, place]);
            let line = json!({
                "format": 1, "repository": project, "worktree": folder, "branch": id,
                "work": id, "tool": "claude", "conversations": [id], "startedAt": 2,
            });
            fs::write(kept.join(format!("{id}.json")), line.to_string()).unwrap();
        }
        let shell = Path::new("/bin/zsh");
        let host = Terminals::for_account("tester", &home, shell);
        let sign_ins = SignIns::for_account("tester", &home, shell);
        let work = StartedWork::new(SETTINGS, host.clone(), Accounts::default(), sign_ins);
        work.keep_in(&kept);
        let app = OfTheApp {
            conversation_of_task: Box::new({
                let kept = kept_talk(&root);
                move |_, _, session| {
                    let is_its_own = kept.file_stem()? == session.to_string().as_str();
                    (is_its_own && kept.exists()).then(|| kept.clone())
                }
            }),
            keeps_conversation: Box::new({
                let kept = kept_talk(&root);
                move |file, folder| file == kept && folder.ends_with("task")
            }),
            ..panel::nothing_of_the_app()
        };
        let reads = Reads::of(work, app);
        reads.work.list().unwrap();
        Self { root, host, reads }
    }

    /// Its agent ends, and the person has the task go on with another.
    pub(crate) fn goes_on_in_another_terminal(&self) {
        let last = self.host.list().unwrap().pop().unwrap();
        self.host.end(&last.id).unwrap();
        let task = Uuid::parse_str(TASK).unwrap();
        let size = Size { cols: 80, rows: 24 };
        until("the next agent", || {
            self.reads.work.continue_with(task, "", size).is_ok()
        });
    }

    pub(crate) fn holds_terminal(&self, id: &str) -> bool {
        self.host.list().unwrap().iter().any(|one| one.id == id)
    }

    /// The person types in the task's terminal.
    pub(crate) fn type_in(&self, text: &str) {
        let terminals = self.host.list().unwrap();
        self.host.write(&terminals[0].id, text).unwrap();
    }

    pub(crate) fn asks(&self) -> Vec<TaskAsk> {
        self.reads.talks.asks()
    }

    /// The id of the request whose command is `command`.
    pub(crate) fn id_of(&self, command: &str) -> String {
        let asks = serde_json::to_value(self.asks()).unwrap();
        let mut asks = asks.as_array().unwrap().iter();
        let ask = asks.find(|ask| ask["what"]["command"] == command).unwrap();
        ask["id"].as_str().unwrap().to_owned()
    }

    /// Where its agent works.
    pub(crate) fn folder(&self) -> PathBuf {
        self.root.join("task")
    }

    /// Where the stand-in puts the answer to its request `n`.
    fn answer_file(&self, n: usize) -> PathBuf {
        self.root.join(format!("home/answer-{n}"))
    }

    /// The decision the hook of request `n` gave to Claude Code.
    pub(crate) fn decision(&self, n: usize) -> Value {
        let file = self.answer_file(n);
        until("an answer", || file.exists());
        let said: Value = serde_json::from_slice(&fs::read(file).unwrap()).unwrap();
        said["hookSpecificOutput"]["decision"].clone()
    }

    /// Whether the hook of request `n` ended with no answer given back.
    pub(crate) fn said_nothing(&self, n: usize) -> bool {
        self.root.join(format!("home/none-{n}")).exists()
    }

    pub(crate) fn has_answered(&self, n: usize) -> bool {
        self.answer_file(n).exists()
    }

    fn talk_of(&self, nth_terminal: usize) -> OfTalk {
        let task = Uuid::parse_str(TASK).unwrap();
        OfTalk::new(Whose::Task(task), &self.nth_terminal(nth_terminal))
    }

    /// The terminal its agent runs in.
    pub(crate) fn terminal(&self) -> String {
        self.nth_terminal(0)
    }

    /// From the one that was opened first.
    pub(crate) fn nth_terminal(&self, n: usize) -> String {
        self.host.list().unwrap().remove(n).id
    }

    pub(crate) fn log(&self) -> PathBuf {
        self.root.join("app")
    }

    pub(crate) fn acts(&self) -> Catalogue {
        let turns = act_door::Turns::shared_with_nobody();
        let mut acts = CatalogueBuilder::with_door(Door::with_log_in(self.log(), turns));
        acts.act::<TaskAskAnswer>(self.reads.clone());
        acts.act::<TalkPass>(self.reads.clone());
        acts.act::<TalkSend>(self.reads.clone());
        acts.act::<TalkStop>(self.reads.clone());
        acts.act::<TaskEndSettle>(self.reads.clone());
        acts.fetch::<TalkPartShown>(self.reads.clone());
        acts.fetch::<TaskEnds>(self.reads.clone());
        acts.build().unwrap()
    }
}

/// Asks the act `name`, and says what it answered or the code of its refusal.
pub(crate) fn asked_of(acts: &Catalogue, name: &str, asked: &Value) -> Result<Value, &'static str> {
    let pool = tokio::runtime::Builder::new_multi_thread()
        .enable_time()
        .build()
        .unwrap();
    let pending = match acts.dispatch(&MINT.caller(), name, asked) {
        Err(failure) => return Err(failure.code()),
        Ok(Dispatched::Pending(offer)) => offer,
        Ok(Dispatched::Acting(press)) => press.telling(Box::new(|_| {})),
        Ok(_) => unreachable!("an act is offered and pressed"),
    };
    let answer = pool
        .block_on(pending.run())
        .map_err(|failure| failure.code())?;
    Ok(serde_json::from_str(&answer.into_string()).unwrap())
}

pub(crate) fn asked(acts: &Catalogue, asked: &Value) -> Result<Value, &'static str> {
    asked_of(acts, "task_ask_answer", asked)
}

/// Offers the act `name` and presses it. How each target ended, or the code of the offer's refusal.
pub(crate) fn act(acts: &Catalogue, name: &str, input: &Value) -> Result<Value, &'static str> {
    let offered = asked_of(acts, name, &json!({ "ask": "offer", "input": input }))?;
    asked_of(acts, name, &json!({ "ask": "press", "id": offered["id"] }))
}

pub(crate) fn offer(acts: &Catalogue, ask: &str, answer: &Value) -> Result<Value, &'static str> {
    asked(
        acts,
        &json!({ "ask": "offer", "input": { "ask": ask, "answer": answer } }),
    )
}

/// How the one target ended: `done`, or the code of why it did not.
pub(crate) fn press(acts: &Catalogue, offer: &Value) -> String {
    one(&asked(acts, &json!({ "ask": "press", "id": offer["id"] })).unwrap())
}

pub(crate) fn one(told: &Value) -> String {
    let ended = [&told[0]["failure"]["code"], &told[0]["kind"]];
    ended
        .into_iter()
        .find_map(Value::as_str)
        .unwrap()
        .to_owned()
}

/// The act, which waits until what it did is seen at the stand-in.
struct UntilItArrived(Reads, PathBuf);

impl<A: Act> Performs<A> for UntilItArrived
where
    Reads: Performs<A>,
{
    type Target = <Reads as Performs<A>>::Target;
    type Seen = <Reads as Performs<A>>::Seen;

    fn offer(&self, input: A::Input, budget: &Budget) -> OfferOf<A, Self> {
        let offered = Performs::<A>::offer(&self.0, input, budget)?;
        Ok(act_door::Offered {
            shown: offered.shown,
            targets: offered.targets,
        })
    }

    fn look(&self, target: &Self::Target) -> Result<Self::Seen, A::Failure> {
        Performs::<A>::look(&self.0, target)
    }

    fn recorded(target: &Self::Target, seen: &Self::Seen) -> Record {
        <Reads as Performs<A>>::recorded(target, seen)
    }

    fn perform(
        &self,
        cleared: Cleared<'_, Self::Target, Self::Seen>,
    ) -> Became<A::Did, A::Failure> {
        let became = Performs::<A>::perform(&self.0, cleared);
        until("what it did", || self.1.exists());
        became
    }
}

pub(crate) fn ask_answer_scene(door: Door) -> Scene {
    let desk = Desk::asking(&[("Bash", json!({ "command": "one" }))]);
    let flips = desk.answer_file(0);
    let mut catalogue = CatalogueBuilder::with_door(door);
    catalogue.act::<TaskAskAnswer>(UntilItArrived(desk.reads.clone(), flips.clone()));
    Scene {
        catalogue,
        input: json!({ "ask": desk.id_of("one"), "answer": { "kind": "allow-once" } }),
        flips,
        keeps: Box::new(desk),
    }
}

/// The stand-in writes the file `entered` as it takes a message.
pub(crate) fn talk_send_scene(door: Door) -> Scene {
    let desk = Desk::with_a_line();
    let flips = desk.root.join("home/entered");
    let input = json!({
        "terminal": desk.terminal(), "id": Uuid::new_v4().to_string(), "text": "one", "limit": "follows",
    });
    let mut catalogue = CatalogueBuilder::with_door(door);
    catalogue.act::<TalkSend>(UntilItArrived(desk.reads.clone(), flips.clone()));
    Scene {
        catalogue,
        input,
        flips,
        keeps: Box::new(desk),
    }
}

/// The stand-in writes the file `pasted` as words come to stand in its line.
pub(crate) fn talk_pass_scene(door: Door) -> Scene {
    let desk = Desk::with_a_line_beside_others();
    let flips = desk.root.join("home/pasted");
    let input = json!({
        "from": BESIDE, "terminal": desk.terminal(), "id": Uuid::new_v4().to_string(),
        "intro": "From another", "text": "one",
    });
    let mut catalogue = CatalogueBuilder::with_door(door);
    catalogue.act::<TalkPass>(UntilItArrived(desk.reads.clone(), flips.clone()));
    Scene {
        catalogue,
        input,
        flips,
        keeps: Box::new(desk),
    }
}

/// A second picture, beside a first whose folder tells where it will lie.
pub(crate) fn talk_picture_scene(door: Door) -> Scene {
    const PNG: &[u8] = b"\x89PNG\r\n\x1a\nthe rest";
    let desk = Desk::with_a_line();
    let first = desk.reads.work.keep_picture(PNG).unwrap();
    let mut catalogue = CatalogueBuilder::with_door(door);
    catalogue.act::<TalkPictureKeep>(desk.reads.clone());
    Scene {
        catalogue,
        input: json!({ "picture": STANDARD.encode(PNG) }),
        flips: first.file.with_file_name("picture-2.png"),
        keeps: Box::new(desk),
    }
}

/// And `escaped` as it is stopped.
pub(crate) fn talk_stop_scene(door: Door) -> Scene {
    let desk = Desk::with_a_line();
    let message = OwnMessage::new(Uuid::new_v4(), "WORKS").unwrap();
    let terminal = desk.terminal();
    desk.reads.work.send(&terminal, &message).unwrap();
    let of = OfTalk::new(Whose::Task(Uuid::parse_str(TASK).unwrap()), &terminal);
    let stands = || desk.reads.talks.of(&of, |talk| Some(talk.view().stands));
    until("work", || stands() == Some(TalkStanding::Works));
    let flips = desk.root.join("home/escaped");
    let mut catalogue = CatalogueBuilder::with_door(door);
    catalogue.act::<TalkStop>(UntilItArrived(desk.reads.clone(), flips.clone()));
    Scene {
        catalogue,
        input: json!({ "terminal": terminal }),
        flips,
        keeps: Box::new(desk),
    }
}
