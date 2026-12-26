//! Claude Code as a panel has it opened: past what the person made of its name, under rules it cannot leave,
//! with servers that nobody else reads of.

use agent_talk::{AnsweredBy, SessionName, WhyNotBegun};
use serde_json::{Map, Value, json};
use turn_engine::{AnswerGiven, LineBody, Talk};

use super::*;
use crate::ruled_run::{LetsGo, Mode, OwnSettings, RuledRun, RuledStart, Servers, Tools};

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
struct HeardAlone {
    talk: Mutex<Talk>,
    session: Mutex<Option<SessionName>>,
}

impl HearsTalk for HeardAlone {
    fn opened(&self, _: &str) {}

    fn hear(&self, _: &str, heard: Vec<Heard>, now: Instant) -> Option<Instant> {
        let mut talk = self.talk.lock().unwrap();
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

fn run(message: &str) -> RuledRun {
    RuledRun {
        start: RuledStart::Anew(Uuid::nil()),
        message: message.into(),
        instructions: None,
        rules: Arc::new(|folders| {
            let folders = folders.iter().map(|one| one.to_str().unwrap());
            Some(Map::from_iter([(
                "permissions".to_owned(),
                json!({ "ask": ["Bash"], "deny": folders.collect::<Vec<_>>() }),
            )]))
        }),
        servers: Servers::default(),
        tools: Tools::TheUsual,
        settings: OwnSettings::AreRead,
        mode: Mode::Asks,
        model: None,
        atlas_server: None,
        lets_go: None,
    }
}

struct Panel {
    desk: Desk,
    heard: Arc<HeardAlone>,
}

impl Panel {
    fn new(shell: &str) -> Self {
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

    fn home(&self) -> &Path {
        &self.desk.account.home
    }

    fn starts_with(&self, lines: &str) {
        for file in [".zshrc", ".bash_profile"] {
            let file = self.home().join(file);
            let before = fs::read_to_string(&file).unwrap();
            fs::write(&file, format!("{before}{lines}\n")).unwrap();
        }
    }

    fn reports(&self, reports: &[Value]) {
        let lines: String = reports.iter().map(|one| format!("{one}\n")).collect();
        fs::write(self.home().join("reports"), lines).unwrap();
    }

    fn open(&self, run: RuledRun) -> String {
        self.desk.open(Program::Ruled(Box::new(run)))
    }

    fn told(&self, name: &str) -> String {
        let file = self.home().join(name);
        until(name, || file.exists(), String::new);
        fs::read_to_string(file).unwrap()
    }

    fn seen(&self) -> Value {
        serde_json::from_str(&self.told("seen")).unwrap()
    }

    fn not_begun(&self) -> Option<WhyNotBegun> {
        self.heard.talk.lock().unwrap().view().not_begun
    }

    fn ends(&self, id: &str) {
        until(
            "its end",
            || self.desk.state(id) == State::Ended,
            String::new,
        );
    }

    fn leaves(&self, status: &str) {
        fs::write(self.home().join("leaving"), status).unwrap();
        fs::rename(self.home().join("leaving"), self.home().join("leave")).unwrap();
    }
}

fn args(seen: &Value) -> Vec<&str> {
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
        assert_eq!(session.as_ref().map(SessionName::as_str), name);
        assert_eq!(panel.not_begun(), None);
    }
}

fn asks(input: &Value, more: &Value) -> Value {
    let mut asked = json!({ "tool_name": "Bash", "tool_input": input });
    asked
        .as_object_mut()
        .unwrap()
        .extend(more.as_object().unwrap().clone());
    report("PermissionRequest", "s1", &asked)
}

#[test]
fn a_plain_lookup_is_answered_by_the_rule_in_the_folder_the_agent_names_and_is_never_asked() {
    let panel = Panel::new("/bin/zsh");
    let looks_in = Arc::new(Mutex::new(Vec::new()));
    let noted = Arc::clone(&looks_in);
    let lets_go: LetsGo = Arc::new(move |command: &str, folder: &Path| {
        noted.lock().unwrap().push(folder.to_path_buf());
        command == "ls"
    });
    let nested = panel.desk.work().join("nested");
    panel.reports(&[asks(
        &json!({ "command": "ls", "description": "Look" }),
        &json!({ "cwd": nested }),
    )]);
    panel.open(RuledRun {
        lets_go: Some(lets_go),
        ..run("a")
    });
    let answer: Value = serde_json::from_str(&panel.told("answer-0")).unwrap();
    assert_eq!(
        answer["hookSpecificOutput"]["decision"],
        json!({ "behavior": "allow" })
    );
    assert_eq!(*looks_in.lock().unwrap(), [nested]);
    let by_rule = || {
        let talk = panel.heard.talk.lock().unwrap();
        let mut lines = talk.view().lines.iter();
        talk.view().asks.is_empty()
            && lines.any(|line| {
                matches!(
                    &line.body,
                    LineBody::Answer {
                        answer: AnswerGiven::Allowed {
                            by: AnsweredBy::Rule
                        },
                        ..
                    }
                )
            })
    };
    until("a line", by_rule, String::new);
}

#[test]
fn whatever_the_rule_does_not_know_for_certain_goes_to_the_person() {
    let folder = json!({ "cwd": "/work" });
    for asked in [
        asks(&json!({ "command": "rm -r src" }), &folder),
        asks(
            &json!({ "command": "ls", "run_in_background": true }),
            &folder,
        ),
        asks(
            &json!({ "command": "ls", "dangerouslyDisableSandbox": true }),
            &folder,
        ),
        asks(&json!({ "command": "ls" }), &json!({})),
        asks(&json!({ "command": "ls" }), &json!({ "cwd": "work" })),
        asks(
            &json!({ "command": "ls" }),
            &json!({ "cwd": "/work", "tool_name": "Monitor" }),
        ),
    ] {
        let panel = Panel::new("/bin/zsh");
        panel.reports(std::slice::from_ref(&asked));
        panel.open(RuledRun {
            lets_go: Some(Arc::new(|command, _| command == "ls")),
            ..run("a")
        });
        let is_asked = || panel.heard.talk.lock().unwrap().view().asks.len() == 1;
        until("a question", is_asked, || asked.to_string());
        assert!(!panel.home().join("answer-0").exists(), "{asked}");
    }
}

/// `git status` and `git diff` write the index of any other run, and an index that is written runs a hook of the
/// repository's. The rule lets both go only because no ruled run does.
#[test]
fn a_status_and_a_diff_of_a_ruled_run_write_no_index_and_start_no_hook() {
    for startup in [
        "",
        "export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=user.name GIT_CONFIG_VALUE_0=mine",
    ] {
        let panel = Panel::new("/bin/zsh");
        panel.starts_with(startup);
        let work = panel.desk.work();
        let git = |args: &[&str]| {
            let git = std::process::Command::new("git")
                .args(args)
                .current_dir(&work)
                .output();
            assert!(git.unwrap().status.success(), "{args:?}");
        };
        git(&["init", "-q"]);
        fs::write(work.join("a"), "one\n").unwrap();
        git(&["add", "a"]);
        let ran = panel.home().join("hook-ran");
        let hook = work.join(".git/hooks/post-index-change");
        fs::create_dir_all(hook.parent().unwrap()).unwrap();
        fs::write(&hook, format!("#!/bin/sh\n: > '{}'\n", ran.display())).unwrap();
        fs::set_permissions(&hook, fs::Permissions::from_mode(0o755)).unwrap();
        // The same text at another time, which both would write down.
        let later = fs::File::options()
            .write(true)
            .open(work.join("a"))
            .unwrap();
        later
            .set_modified(std::time::SystemTime::now() + Duration::from_secs(60))
            .unwrap();
        let index = fs::read(work.join(".git/index")).unwrap();
        fs::write(
            panel.home().join("runs"),
            "git status > \"$HOME/status\"; git diff; git config user.name > \"$HOME/name\"",
        )
        .unwrap();
        panel.open(run("a"));
        panel.told("ready");
        assert!(panel.told("status").contains("new file"));
        assert_eq!(fs::read(work.join(".git/index")).unwrap(), index);
        assert!(!ran.exists());
        if !startup.is_empty() {
            assert_eq!(panel.told("name"), "mine\n", "the person's own stays");
        }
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
