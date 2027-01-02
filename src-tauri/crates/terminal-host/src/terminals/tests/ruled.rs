//! Claude Code as a panel has it opened: past what the person made of its name, under rules it cannot leave,
//! with servers that nobody else reads of.

use std::sync::atomic::{AtomicBool, Ordering};

use agent_programs::CLAUDE_WITH_A_LINE;
use agent_talk::program::{Attaches, Mode, Settings, Tools};
use agent_talk::{KeptSession, SessionName, TurnLimit, WhyHeldBack, WhyNotBegun};
use serde_json::{Map, Value, json};
use turn_engine::{Hears, SentState, Talk};

use super::*;
use crate::judging::{CallToJudge, Goes, Judged, JudgesCalls, KeepsTurns};
use crate::ruled_run::{RuledRun, RuledStart, Servers};

const SECRET: &str = "tok_secret_1";

/// Writes down all it was started with, tells each report the test wrote and what was answered, then waits
/// until the test has it leave.
const STAND_IN: &str = r#"#!/usr/bin/env node
use strict; use JSON::PP; use IPC::Open2; use Time::HiRes qw(sleep);
my $home = $ENV{HOME};
sub held { my ($file) = @_; open(my $in, "<", $file) or return undef; local $/; <$in> }
sub note { my ($name, $text) = @_; open(my $out, ">", "$home/writing") or die; print $out $text; close $out; rename "$home/writing", "$home/$name" }
my ($settings) = map { /^--settings=(.*)/s ? $1 : () } @ARGV;
my %after; for my $at (0 .. $#ARGV) { $after{$ARGV[$at]} = $ARGV[$at + 1] }
my $folder = $settings; $folder =~ s{/[^/]*$}{};
my %modes = map { my $file = $_; ($file => sprintf("%o", (stat "$folder/$file")[2] & 07777)) } (".", "settings.json", "servers.json");
note("seen", JSON::PP->new->encode({ args => [@ARGV], env => {%ENV}, folder => $folder, modes => \%modes,
  settings => decode_json(held($settings)), servers => decode_json(held($after{"--mcp-config"})),
  instructions => $after{"--append-system-prompt-file"} ? held($after{"--append-system-prompt-file"}) : undef }));
my $hooks = decode_json(held($settings))->{hooks};
my $n = 0;
for my $report (split /\n/, held("$home/reports") // "") {
  my $hook = $hooks->{decode_json($report)->{hook_event_name}}[0]{hooks}[0];
  my $pid = open2(my $out, my $in, $hook->{command}, @{$hook->{args}});
  print $in $report; close $in;
  my $said = join "", <$out>; waitpid($pid, 0);
  note("answer-" . $n++, $said);
}
system($ENV{SHELL}, "-c", held("$home/runs")) if -e "$home/runs";
note("ready", "");
sleep 0.01 until -e "$home/leave";
exit(held("$home/leave") || 0);
"#;

/// The conversation of the one terminal a test opens, and the last name it goes on under.
pub(super) struct HeardAlone {
    pub(super) talk: Mutex<Talk>,
    pub(super) session: Mutex<Option<KeptSession>>,
}

impl HearsTalk for HeardAlone {
    fn opened(&self, _: &str) {}

    fn hear(&self, _: &str, heard: Vec<Heard>, now: Instant) -> Option<Instant> {
        let mut talk = self.talk.lock().unwrap();
        talk.pass_time(now);
        for one in heard {
            if let Said::GoesOnAs { session } = &one.said {
                self.session.lock().unwrap().clone_from(session);
            }
            talk.hear(one, now);
        }
        talk.waits_until()
    }

    fn forgotten(&self, _: &str) {}
}

pub(super) fn run(message: &str) -> RuledRun {
    RuledRun {
        program: &ClaudeCode,
        start: RuledStart::Anew(Uuid::nil()),
        message: Some(message.into()),
        instructions: None,
        rules: Arc::new(|folders| {
            let folders = folders.iter().map(|one| one.to_str().unwrap());
            Some(Map::from_iter([(
                "permissions".to_owned(),
                json!({ "ask": ["Bash"], "deny": folders.collect::<Vec<_>>() }),
            )]))
        }),
        servers: Servers::default(),
        settings: Settings::ThePersons,
        tools: Tools::TheUsual,
        attaches: Attaches::WhatIsNamed,
        mode: Mode::Asks,
        model: None,
        effort: None,
        atlas_server: None,
        limit: TurnLimit::Follows,
        message_id: Uuid::nil(),
        written_by: None,
        limit_of_talk: TurnLimit::Follows,
        judge: None,
    }
}

pub(super) struct Panel {
    pub(super) desk: Desk,
    pub(super) heard: Arc<HeardAlone>,
}

impl Panel {
    pub(super) fn new(shell: &str) -> Self {
        let mut desk = Desk::with(shell);
        desk.program("claude", STAND_IN);
        let node = desk.account.home.join("bin/node");
        std::os::unix::fs::symlink("/usr/bin/perl", node).unwrap();
        let heard = Arc::new(HeardAlone {
            talk: Mutex::new(Talk::new(agent_talk::Can {
                answers: agent_talk::Answers::HereOrElsewhere,
            })),
            session: Mutex::default(),
        });
        desk.talk = Some(Arc::<HeardAlone>::clone(&heard) as _);
        Self { desk, heard }
    }

    pub(super) fn home(&self) -> &Path {
        &self.desk.account.home
    }

    pub(super) fn starts_with(&self, lines: &str) {
        for file in [".zshrc", ".bash_profile"] {
            let file = self.home().join(file);
            let before = fs::read_to_string(&file).unwrap();
            fs::write(&file, format!("{before}{lines}\n")).unwrap();
        }
    }

    pub(super) fn reports(&self, reports: &[Value]) {
        let lines: String = reports.iter().map(|one| format!("{one}\n")).collect();
        fs::write(self.home().join("reports"), lines).unwrap();
    }

    pub(super) fn open(&self, run: RuledRun) -> String {
        self.desk.open(Program::Ruled(Box::new(run)))
    }

    pub(super) fn told(&self, name: &str) -> String {
        let file = self.home().join(name);
        until(name, || file.exists(), String::new);
        fs::read_to_string(file).unwrap()
    }

    pub(super) fn seen(&self) -> Value {
        serde_json::from_str(&self.told("seen")).unwrap()
    }

    pub(super) fn not_begun(&self) -> Option<WhyNotBegun> {
        self.heard.talk.lock().unwrap().view().not_begun
    }

    pub(super) fn ends(&self, id: &str) {
        until(
            "its end",
            || self.desk.state(id) == State::Ended,
            String::new,
        );
    }

    pub(super) fn leaves(&self, status: &str) {
        fs::write(self.home().join("leaving"), status).unwrap();
        fs::rename(self.home().join("leaving"), self.home().join("leave")).unwrap();
    }
}

pub(super) fn args(seen: &Value) -> Vec<&str> {
    let args = seen["args"].as_array().unwrap().iter();
    args.map(|one| one.as_str().unwrap()).collect()
}

#[test]
fn a_ruled_run_gets_its_rules_its_servers_and_its_message_and_nothing_of_them_outlives_it() {
    for shell in ["/bin/zsh", "/bin/bash", "/bin/tcsh"] {
        let panel = Panel::new(shell);
        let mut asked = run(HOSTILE);
        asked.instructions = Some("Be brief.".into());
        asked.servers.0.insert(
            "notion".into(),
            json!({ "command": "x", "env": { "TOKEN": SECRET } }),
        );
        let id = panel.open(asked);
        let seen = panel.seen();
        let folder = PathBuf::from(seen["folder"].as_str().unwrap());
        assert_eq!(args(&seen).last(), Some(&HOSTILE), "{shell}");
        assert_eq!(seen["instructions"], "Be brief.");
        assert_eq!(
            seen["servers"]["mcpServers"]["notion"]["env"]["TOKEN"],
            SECRET
        );
        assert_eq!(
            seen["modes"],
            json!({ ".": "700", "settings.json": "600", "servers.json": "600" })
        );
        // Named as it was made and as it stands, so that the rule holds in both ways to spell it.
        let refused = &seen["settings"]["permissions"]["deny"];
        let real = folder.canonicalize().unwrap();
        assert_eq!(*refused, json!([folder, real]), "{shell}");
        for places in [&seen["args"], &seen["env"], &seen["settings"]] {
            assert!(!places.to_string().contains(SECRET), "{shell}");
        }
        assert!(
            seen["env"].get("ATLAS_FIRST").is_none() && seen["env"].get("ATLAS_SETTINGS").is_none()
        );
        panel.leaves("0");
        panel.ends(&id);
        assert!(!folder.exists(), "{shell}");
        assert_eq!(panel.desk.listed(&id).agent, Some(Agent::Left(0)));
        // It said nothing.
        let why = || panel.not_begun() == Some(WhyNotBegun::EndedAtOnce);
        until("a reason", why, String::new);
    }
}

/// Of each: what the person has, and what became of the run.
#[test]
fn a_claude_that_is_more_than_claude_code_is_not_started_and_says_so() {
    let wrapped = [
        ("alias claude='CLAUDE_CONFIG_DIR=~/b claude'", None),
        ("claude() { KEY=1 command claude \"$@\"; }", None),
        ("alias claude='claude --settings /mine.json'", None),
        // Those of pnpm and asdf are such scripts too.
        ("", Some("#!/bin/sh\nexec /opt/claude \"$@\"\n")),
    ];
    for shell in ["/bin/zsh", "/bin/bash"] {
        for (startup, script) in wrapped {
            let panel = Panel::new(shell);
            panel.starts_with(startup);
            if let Some(script) = script {
                panel.desk.program("claude", script);
            }
            let id = panel.open(run("a"));
            panel.ends(&id);
            let why = || panel.not_begun() == Some(WhyNotBegun::Wrapped);
            until("a reason", why, || format!("{shell} {startup}"));
            assert!(!panel.home().join("seen").exists(), "{shell} {startup}");
        }
        let panel = Panel::new(shell);
        fs::remove_file(panel.home().join("bin/claude")).unwrap();
        panel.starts_with("PATH=$HOME/bin:/usr/bin:/bin");
        let id = panel.open(run("a"));
        panel.ends(&id);
        let why = || panel.not_begun() == Some(WhyNotBegun::NoProgram);
        until("a reason", why, || shell.to_owned());
    }
}

/// npm, Homebrew, mise and the native installer all lead to Claude Code by a link or by its own first line, and
/// an alias with options of its own changes no account.
#[test]
fn a_claude_that_is_installed_as_usual_is_started_past_the_person_s_options() {
    for shell in ["/bin/zsh", "/bin/bash"] {
        for startup in [
            "",
            "alias claude='claude --dangerously-skip-permissions'",
            "claude() { command claude --model haiku \"$@\"; }",
            "export CLAUDE_CONFIG_DIR=$HOME/mine",
        ] {
            let panel = Panel::new(shell);
            panel.starts_with(startup);
            let (bin, kept) = (panel.home().join("bin/claude"), panel.home().join("cli.js"));
            fs::rename(&bin, &kept).unwrap();
            std::os::unix::fs::symlink(&kept, &bin).unwrap();
            panel.open(run("a"));
            let seen = panel.seen();
            let asked = args(&seen);
            assert_eq!(
                asked[..4],
                [
                    "--session-id",
                    &Uuid::nil().to_string(),
                    "--permission-mode",
                    "default"
                ]
            );
            assert!(
                !asked.contains(&"haiku") && !asked.contains(&"--dangerously-skip-permissions")
            );
            if startup.contains("export") {
                assert!(
                    seen["env"]["CLAUDE_CONFIG_DIR"]
                        .as_str()
                        .unwrap()
                        .ends_with("/mine")
                );
            }
        }
    }
}

/// A startup file and an alias may name another account, and neither has a say in the chosen one.
#[test]
fn a_ruled_run_opens_on_the_chosen_account_whatever_a_startup_file_names() {
    for shell in ["/bin/zsh", "/bin/bash"] {
        for startup in [
            "export CLAUDE_CONFIG_DIR=$HOME/mine",
            "alias claude='CLAUDE_CONFIG_DIR=~/b claude'",
        ] {
            let mut panel = Panel::new(shell);
            let chosen = panel.home().join("of work");
            panel.desk.chosen = Some(chosen.clone());
            panel.starts_with(startup);
            panel.open(run("a"));
            let env = &panel.seen()["env"];
            assert_eq!(env["CLAUDE_CONFIG_DIR"], json!(chosen), "{shell} {startup}");
            assert!(env.get("ATLAS_ACCOUNT").is_none());
        }
    }
}

#[test]
fn a_run_that_was_to_go_on_and_said_nothing_says_that_it_did_not() {
    let panel = Panel::new("/bin/zsh");
    let mut asked = run("more");
    asked.start = RuledStart::GoesOn(SessionName::read("gone-1").unwrap());
    panel.leaves("1");
    let id = panel.open(asked);
    assert_eq!(args(&panel.seen())[..2], ["--resume", "gone-1"]);
    panel.ends(&id);
    let why = || panel.not_begun() == Some(WhyNotBegun::DidNotGoOn);
    until("a reason", why, String::new);
}

fn report(event: &str, session: &str, more: &Value) -> Value {
    let mut report = json!({ "hook_event_name": event, "session_id": session });
    report
        .as_object_mut()
        .unwrap()
        .extend(more.as_object().unwrap().clone());
    report
}

#[test]
fn a_run_goes_on_under_the_name_of_what_was_said_last_and_under_none_once_it_was_cleared() {
    let starts = |source: &str| json!({ "source": source });
    let said = json!({ "prompt": "a" });
    let none = json!({});
    let began = [report("SessionStart", "s1", &starts("startup"))];
    let spoke = [&began[..], &[report("UserPromptSubmit", "s1", &said)]].concat();
    let cleared = [
        &spoke[..],
        &[
            report("SessionEnd", "s1", &none),
            report("SessionStart", "s2", &starts("clear")),
        ],
    ]
    .concat();
    let again = [&cleared[..], &[report("UserPromptSubmit", "s2", &said)]].concat();
    let hostile = [report("UserPromptSubmit", "--resume x", &said)];
    let resumed = [report("SessionStart", "s3", &starts("resume"))];
    for (reports, name) in [
        (&began[..], None),
        (&spoke, Some("s1")),
        (&cleared, None),
        (&again, Some("s2")),
        (&hostile, None),
        (&resumed, Some("s3")),
    ] {
        let panel = Panel::new("/bin/zsh");
        panel.reports(reports);
        panel.open(run("a"));
        panel.told("ready");
        thread::sleep(Duration::from_millis(150));
        let session = panel.heard.session.lock().unwrap().clone();
        assert_eq!(session.as_ref().map(|kept| kept.name.as_str()), name);
        assert_eq!(panel.not_begun(), None);
    }
}

#[test]
fn a_command_that_opens_claude_code_stands_in_its_call_and_is_told_as_entered() {
    let panel = Panel::new("/bin/zsh");
    let source = json!({ "source": "startup" });
    panel.reports(&[report("SessionStart", "s1", &source)]);
    panel.open(run("/usage"));
    let state = || {
        let talk = panel.heard.talk.lock().unwrap();
        let sending = talk.view().sending.clone();
        sending.map(|sent| (sent.text, sent.state))
    };
    let entered = ("/usage".to_owned(), turn_engine::SentState::CommandEntered);
    until(
        "a command",
        || state().as_ref() == Some(&entered),
        || format!("{:?}", state()),
    );
    let args = &panel.seen()["args"];
    assert_eq!(args.as_array().unwrap().last(), Some(&json!("/usage")));
}

#[test]
fn what_claude_code_offers_beside_a_question_can_be_taken_with_its_leave() {
    let panel = Panel::new("/bin/zsh");
    let accepts = json!({ "type": "setMode", "mode": "acceptEdits", "destination": "session" });
    let asked = json!({
        "tool_name": "Write", "tool_input": { "file_path": "/work/a.md", "content": "a" },
        "permission_suggestions": [accepts],
    });
    panel.reports(&[report("PermissionRequest", "s1", &asked)]);
    panel.open(run("a"));
    let first = || {
        let talk = panel.heard.talk.lock().unwrap();
        talk.view().asks.first().cloned()
    };
    until("a question", || first().is_some(), String::new);
    let ask = first().unwrap();
    assert_eq!(ask.offers.len(), 1);
    let taken = agent_talk::Leave::AsOffered { offer: 0 };
    let order = panel
        .heard
        .talk
        .lock()
        .unwrap()
        .let_go(ask.id.as_str(), taken, ());
    let Ok(order) = order else { panic!("it fits") };
    assert_eq!(panel.desk.terminals.answer(order), Arrived::Sent);
    let answer: Value = serde_json::from_str(&panel.told("answer-0")).unwrap();
    assert_eq!(
        answer["hookSpecificOutput"]["decision"],
        json!({ "behavior": "allow", "updatedPermissions": [accepts] })
    );
}

#[test]
fn a_question_from_before_every_call_was_refused_cannot_be_let_go_any_more() {
    let panel = Panel::new("/bin/zsh");
    let asked = json!({
        "tool_name": "Write", "tool_input": { "file_path": "/work/a.md", "content": "a" },
    });
    panel.reports(&[report("PermissionRequest", "s1", &asked)]);
    let is_over = Arc::new(AtomicBool::new(false));
    let mut asks = run("a");
    asks.judge = Some(Arc::new(RefusesOnceOver(Arc::clone(&is_over))));
    panel.open(asks);
    let first = || {
        let talk = panel.heard.talk.lock().unwrap();
        talk.view().asks.first().cloned()
    };
    until("a question", || first().is_some(), String::new);
    is_over.store(true, Ordering::Relaxed);
    let order = allow(&first().unwrap().id);
    assert_eq!(panel.desk.terminals.answer(order), Arrived::NotTaken);
    let answer: Value = serde_json::from_str(&panel.told("answer-0")).unwrap();
    assert_eq!(answer["hookSpecificOutput"]["decision"]["behavior"], "deny");
}

struct RefusesOnceOver(Arc<AtomicBool>);

impl JudgesCalls for RefusesOnceOver {
    fn judge(&self, call: &CallToJudge<'_>, limit: TurnLimit) -> Judged {
        LeavesAll.judge(call, limit)
    }

    fn refuses_all(&self) -> Option<WhyHeldBack> {
        let why = WhyHeldBack::FolderLeftTheList;
        self.0.load(Ordering::Relaxed).then_some(why)
    }

    fn keeps_turns(&self) -> Option<Box<dyn KeepsTurns>> {
        None
    }
}

#[test]
fn a_pause_is_taken_back_at_once_as_no_shell_is_beside_it() {
    let panel = Panel::new("/bin/zsh");
    fs::write(
        panel.home().join("runs"),
        "kill -TSTP $PPID; sleep 0.2; : > \"$HOME/went-on\"",
    )
    .unwrap();
    let id = panel.open(run("a"));
    panel.told("went-on");
    panel.told("ready");
    assert_eq!(panel.desk.listed(&id).agent, Some(Agent::Running));
    panel.leaves("0");
    panel.ends(&id);
}

#[test]
fn a_run_that_nothing_would_hear_or_whose_rules_cannot_be_written_does_not_start() {
    let mut panel = Panel::new("/bin/zsh");
    let mut unruled = run("a");
    unruled.rules = Arc::new(|_| None);
    let opened = |panel: &Panel, run: RuledRun| panel.desk.try_open(Program::Ruled(Box::new(run)));
    assert!(matches!(
        opened(&panel, unruled),
        Err(Refusal::NotStarted(_))
    ));
    panel.desk.talk = None;
    assert!(matches!(
        opened(&panel, run("a")),
        Err(Refusal::NotStarted(_))
    ));
    assert!(panel.desk.terminals.list().unwrap().is_empty());
}

pub(super) struct LeavesAll;

impl JudgesCalls for LeavesAll {
    fn judge(&self, _: &CallToJudge<'_>, _: TurnLimit) -> Judged {
        Judged {
            goes: Goes::AsTheProgramFinds,
            notes: Vec::new(),
            may_write: crate::judging::MayWrite::Nothing,
        }
    }

    fn keeps_turns(&self) -> Option<Box<dyn KeepsTurns>> {
        None
    }
}

/// It draws an input line, and says what it was started with and whether a limit stood as a message came.
fn with_a_line(waits: bool) -> Panel {
    let panel = Panel::new("/bin/zsh");
    let says = CLAUDE_WITH_A_LINE
        .replace("$| = 1;", r#"open(my $given, ">", "$ENV{HOME}/given"); print $given "@ARGV"; close $given; $| = 1;"#)
        .replace(
            "sub enter {",
            r#"sub enter { my $own = $settings; $own =~ s{/[^/]*$}{}; did(-e "$own/limit" ? "held" : "free");"#,
        );
    panel.desk.program("claude", &says);
    if waits {
        fs::write(panel.home().join("waits"), "").unwrap();
    }
    panel
}

fn limited(message: &str) -> RuledRun {
    let mut asked = run(message);
    asked.limit = TurnLimit::ReadsOnly;
    asked.judge = Some(Arc::new(LeavesAll));
    asked
}

#[test]
fn a_first_message_with_a_limit_is_handed_over_once_the_limit_holds() {
    let panel = with_a_line(false);
    panel.open(limited("only read"));
    let did = || fs::read_to_string(panel.home().join("did")).unwrap_or_default();
    until("the message", || did().contains("entered only read"), did);
    assert!(
        did().contains("held") && !did().contains("free"),
        "{}",
        did()
    );
    assert!(!panel.told("given").contains("only read"));
}

#[test]
fn a_run_with_no_message_stands_at_its_line_and_takes_one_sent_before_that_is_drawn() {
    let panel = with_a_line(false);
    let waits = CLAUDE_WITH_A_LINE.replace(
        r#"unless -e "$ENV{HOME}/waits"; draw();"#,
        r#"; sleep 0.01 until -e "$ENV{HOME}/draws"; draw(); open(my $given, ">", "$ENV{HOME}/given"); print $given "@ARGV"; close $given;"#,
    );
    panel.desk.program("claude", &waits);
    let asked = RuledRun {
        message: None,
        ..run("")
    };
    let id = panel.open(asked);
    let is_heard = || panel.heard.talk.lock().unwrap().view().hears == Hears::Yes;
    until("a word", is_heard, String::new);

    let message = crate::OwnMessage::new(Uuid::new_v4(), "one").unwrap();
    let sent = thread::scope(|scope| {
        let sends = scope.spawn(|| panel.desk.terminals.send(&id, &message));
        fs::write(panel.home().join("draws"), "").unwrap();
        sends.join().unwrap()
    });
    assert_eq!(sent, Ok(crate::Sent::Entered));
    // Its Return is typed then, and the agent has yet to read it.
    let did = || fs::read_to_string(panel.home().join("did")).unwrap();
    until("the message", || did().contains("entered one"), did);
    assert_eq!(did().matches("entered").count(), 1, "{}", did());
    let given = panel.told("given");
    assert!(!given.split(' ').any(|word| word == "--"), "{given}");
}

#[test]
fn where_hooks_say_nothing_a_limited_message_is_not_sent_and_another_runs_and_says_so() {
    let hears_nothing =
        |panel: &Panel| panel.heard.talk.lock().unwrap().view().hears == Hears::Nothing;
    let limits = with_a_line(true);
    limits.open(limited("only read"));
    let state = || {
        let talk = limits.heard.talk.lock().unwrap();
        talk.view().sending.as_ref().map(|one| one.state)
    };
    let why = agent_talk::WhyNotEntered::NothingHolds;
    until(
        "a refusal",
        || state() == Some(SentState::NotEntered { why }),
        || format!("{:?}", state()),
    );
    until("a word", || hears_nothing(&limits), String::new);
    assert!(!limits.home().join("did").exists());

    let follows = with_a_line(true);
    follows.open(run("go on"));
    until("a word", || hears_nothing(&follows), String::new);
    assert!(follows.told("given").ends_with("go on"));
}

#[test]
fn a_message_with_a_limit_goes_to_no_agent_that_nothing_holds() {
    let panel = with_a_line(false);
    let id = panel.open(run("a"));
    until(
        "a word",
        || panel.heard.talk.lock().unwrap().view().hears == Hears::Yes,
        String::new,
    );
    let message = |limit| {
        let message = crate::OwnMessage::new(Uuid::new_v4(), "b").unwrap();
        message.held_to(limit)
    };
    let sent = panel
        .desk
        .terminals
        .send(&id, &message(TurnLimit::ReadsOnly));
    let why = agent_talk::WhyNotEntered::NothingHolds;
    assert_eq!(sent, Ok(crate::Sent::NotEntered(why)));
    let sent = panel.desk.terminals.send(&id, &message(TurnLimit::Follows));
    assert_eq!(sent, Ok(crate::Sent::Entered));
}

/// Notes which process it is told the agent is.
#[derive(Default)]
struct NotesTheAgent(Mutex<Vec<u32>>);

impl JudgesCalls for NotesTheAgent {
    fn judge(&self, _: &CallToJudge<'_>, _: TurnLimit) -> Judged {
        unreachable!("no call is made")
    }

    fn keeps_turns(&self) -> Option<Box<dyn KeepsTurns>> {
        None
    }

    fn runs_as(&self, agent: ProcessKey) {
        self.0.lock().unwrap().push(agent.pid());
    }
}

#[test]
fn the_judge_is_told_the_process_of_the_agent_and_never_its_shell() {
    for shell in ["/bin/zsh", "/bin/bash"] {
        let panel = Panel::new(shell);
        fs::write(panel.home().join("runs"), "echo $PPID > \"$HOME/agent\"").unwrap();
        let judge = Arc::new(NotesTheAgent::default());
        let mut asked = run("a");
        asked.judge = Some(Arc::<NotesTheAgent>::clone(&judge) as _);
        let id = panel.open(asked);
        panel.told("ready");
        let agent: u32 = panel.told("agent").trim().parse().unwrap();
        let told = || judge.0.lock().unwrap().clone();
        until("the agent", || !told().is_empty(), String::new);
        assert_eq!(told(), [agent], "{shell}");
        let shell_of = panel.desk.terminals.shell_of(&id).unwrap();
        assert_ne!(agent, shell_of.pid(), "{shell}");
        panel.leaves("0");
        panel.ends(&id);
        assert_eq!(told(), [agent], "{shell}: told once");
    }
}

/// Another program of its leads the terminal from its first moment until after its first report, so nobody can
/// say meanwhile which it is.
#[test]
fn an_agent_that_is_heard_before_it_is_found_is_found_after_that() {
    let panel = Panel::new("/bin/zsh");
    let another_in_front = r#"use POSIX (); $SIG{TTOU} = "IGNORE";
my $other = fork(); if (!$other) { sleep 60; exit }
POSIX::setpgid($other, $other); POSIX::tcsetpgrp(0, $other);
my $hooks = decode_json"#;
    let itself_again = r#"sleep 0.5; POSIX::tcsetpgrp(0, getpgrp()); kill "KILL", $other; waitpid($other, 0);
note("ready", "");"#;
    let says = STAND_IN
        .replacen("my $hooks = decode_json", another_in_front, 1)
        .replacen(r#"note("ready", "");"#, itself_again, 1);
    panel.desk.program("claude", &says);
    panel.reports(&[report(
        "SessionStart",
        "s1",
        &json!({ "source": "startup" }),
    )]);
    let judge = Arc::new(NotesTheAgent::default());
    let mut asked = run("a");
    asked.judge = Some(Arc::<NotesTheAgent>::clone(&judge) as _);
    let id = panel.open(asked);
    panel.told("ready");
    let told = || judge.0.lock().unwrap().clone();
    until("the agent", || !told().is_empty(), String::new);
    assert_ne!(told()[0], panel.desk.terminals.shell_of(&id).unwrap().pid());
    panel.leaves("0");
    panel.ends(&id);
    assert_eq!(told().len(), 1);
}
