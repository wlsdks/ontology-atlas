//! Codex in a terminal, by a stand-in that is made up from its source (`rust-v0.180.0`) and draws, asks for
//! trust and runs its hooks as that reads. No Codex runs here.

use agent_programs::Codex;
use agent_talk::program::Settings;
use agent_talk::{SessionName, TurnLimit, WhyNotBegun};
use serde_json::{Value, json};
use turn_engine::Hears;

use super::ruled::{Panel, args, run};
use super::*;
use crate::ruled_run::{RuledRun, RuledStart};

pub(super) const SESSION: &str = "0199a2f3-0000-7000-8000-000000000001";

/// Its conversations are named by itself. `trusted` in the home holds what the person said yes to, and
/// `answers` what they pick where it asks. Of `reports` one that `keeps` a line goes to its file of the
/// conversation, and one that `waits_for` a file waits; the others are given to their hook. TOML on one
/// line is JSON with another sign before each value.
const STAND_IN: &str = r#"#!/usr/bin/env node
use strict; use JSON::PP; use IPC::Open2; use POSIX qw(strftime); use File::Path qw(make_path); use Time::HiRes qw(sleep gettimeofday); $| = 1;
my $home = $ENV{HOME}; my $json = JSON::PP->new->canonical;
sub held { my ($file) = @_; open(my $in, "<", "$home/$file") or return undef; local $/; <$in> }
sub note { my ($name, $text) = @_; open(my $out, ">", "$home/writing") or die; print $out $text; close $out; rename "$home/writing", "$home/$name" }
my %config; for (@ARGV) { next unless /^--config=(\w+)=(.*)/s; my ($name, $value) = ($1, $2);
  $value =~ s/("(?:[^"\\]|\\.)*")|=/defined $1 ? $1 : ":"/ge; $config{$name} = decode_json($value) }
note("seen", $json->encode({ args => [@ARGV], env => {%ENV}, config => \%config }));
if (grep { $_ eq "resume" } @ARGV and -e "$home/forgot") { print "No saved session found\n"; exit 1 }
my $hooks = $config{hooks} || {}; my $asked = $json->encode($hooks); my $runs = %$hooks && (held("trusted") // "") eq $asked;
if (%$hooks && !$runs) {
  print "\e[2J\e[H  Hooks need review\r\n  8 hooks are new or changed.\r\n\r\n\xe2\x80\xba 1. Review hooks\r\n  2. Trust all and continue\r\n  3. Continue without trusting (hooks won't run)\r\n\r\n  enter confirm \xc2\xb7 esc skip\r\n";
  note("asks", ""); sleep 0.01 until -e "$home/answers";
  if (held("answers") eq "trust") { note("trusted", $asked); $runs = 1 }
}
print "\e[2J\e[H\xe2\x80\xba \e[2mAsk Codex to do anything\e[22m\r\n\r\n  \e[2mdefault \xc2\xb7 /work\e[22m\r\n";
my $session = "0199a2f3-0000-7000-8000-000000000001"; my $day = "$home/.codex/sessions/2026/12/27"; make_path($day);
my $file = "$day/rollout-2026-12-27T10-00-00-$session.jsonl"; my $wire = JSON::PP->new->utf8;
sub keep { my ($line) = @_; my ($seconds, $micros) = gettimeofday;
  $line->{timestamp} //= strftime("%Y-%m-%dT%H:%M:%S", gmtime $seconds) . sprintf(".%03dZ", $micros / 1000);
  open(my $out, ">>", $file) or die; print $out $wire->encode($line) . "\n"; close $out }
keep({ type => "session_meta", payload => { id => $session, session_id => $session, cwd => "/work" } });
my $n = 0; for my $line ($runs ? split(/\n/, held("reports") // "") : ()) {
  my $told = $wire->decode($line);
  if ($told->{waits_for}) { sleep 0.01 until -e "$home/$told->{waits_for}"; next }
  if ($told->{keeps}) { keep($told->{keeps}); next }
  $told->{transcript_path} = $file; my $report = $wire->encode($told);
  my $hook = $hooks->{$told->{hook_event_name}}[0]{hooks}[0];
  my $pid = open2(my $out, my $in, $ENV{SHELL}, "-lc", $hook->{command});
  print $in $report; close $in; my $said = join "", <$out>; waitpid($pid, 0); note("answer-" . $n++, $said);
}
note("ready", ""); sleep 0.01 until -e "$home/leave"; exit(held("leave") || 0);
"#;

pub(super) fn panel(shell: &str) -> Panel {
    let panel = Panel::new(shell);
    panel.desk.program("codex", STAND_IN);
    panel
}

pub(super) fn of_codex(message: &str) -> RuledRun {
    RuledRun {
        program: &Codex,
        rules: Arc::new(|_| Some(serde_json::Map::new())),
        mode: crate::Mode::ThePersons,
        ..run(message)
    }
}

pub(super) fn reported(event: &str, beside: &Value) -> Value {
    let mut report = json!({
        "hook_event_name": event, "session_id": SESSION,
        "transcript_path": null, "cwd": "/work", "model": "gpt-5.6",
    });
    let fields = report.as_object_mut().unwrap();
    fields.extend(beside.as_object().unwrap().clone());
    report
}

fn hears(panel: &Panel) -> Hears {
    panel.heard.talk.lock().unwrap().view().hears
}

#[test]
fn what_the_person_trusted_once_holds_for_the_next_run_too() {
    for shell in ["/bin/zsh", "/bin/bash"] {
        let panel = panel(shell);
        panel.reports(&[reported("SessionStart", &json!({ "source": "startup" }))]);
        let id = panel.open(of_codex("look"));
        panel.told("asks");
        assert_eq!(hears(&panel), Hears::NotYet, "{shell}");
        fs::write(panel.home().join("answers"), "trust").unwrap();
        until("a word", || hears(&panel) == Hears::Yes, String::new);
        assert_eq!(
            panel.told("answer-0"),
            "",
            "a hook that says prints nothing"
        );
        let first = panel.seen();
        panel.leaves("0");
        panel.ends(&id);

        for file in ["leave", "seen", "ready", "asks"] {
            fs::remove_file(panel.home().join(file)).unwrap();
        }
        panel.open(of_codex("again"));
        panel.told("ready");
        assert!(
            !panel.home().join("asks").exists(),
            "{shell}: it asked again"
        );
        let second = panel.seen();
        assert_eq!(first["config"]["hooks"], second["config"]["hooks"]);
        let folder = |seen: &Value| seen["env"]["ATLAS_RUN_FOLDER"].clone();
        assert!(folder(&first).is_string() && folder(&first) != folder(&second));
    }
}

#[test]
fn a_person_who_trusts_no_hook_has_their_codex_and_the_panel_hears_nothing() {
    let panel = panel("/bin/zsh");
    fs::write(panel.home().join("answers"), "continue").unwrap();
    let id = panel.open(of_codex("look"));
    let since = Instant::now();
    while hears(&panel) == Hears::NotYet && since.elapsed() < PATIENCE * 2 {
        thread::sleep(LOOK_GAP);
    }
    assert_eq!(hears(&panel), Hears::Nothing);
    assert_eq!(args(&panel.seen()).last(), Some(&"look"));
    let screen = panel.desk.watch(&id);
    screen.wait_for("Ask Codex to do anything");
}

#[test]
fn codex_is_begun_and_gone_on_with_by_its_own_words_and_gets_the_server() {
    let goes_on = RuledStart::GoesOn(SessionName::read(SESSION).unwrap());
    for (start, words) in [
        (RuledStart::Anew(Uuid::nil()), &[][..]),
        (goes_on, &["resume", SESSION]),
    ] {
        let panel = panel("/bin/zsh");
        let mut asked = of_codex(HOSTILE);
        asked.start = start;
        let server = json!({
            "type": "stdio", "command": "/atlas server", "args": ["mcp"],
            "env": { "OATLAS_VAULT": "/work" },
        });
        asked.servers.0.insert("atlas-vault-k3".into(), server);
        panel.open(asked);
        let seen = panel.seen();
        let args = args(&seen);
        assert!(
            args.starts_with(words) && args.ends_with(&["--", HOSTILE]),
            "{args:?}"
        );
        assert!(
            !args
                .iter()
                .any(|one| one.contains(&Uuid::nil().to_string()))
        );
        assert!(!args.iter().any(|one| one.contains("bypass")));
        let server = &seen["config"]["mcp_servers"]["atlas-vault-k3"];
        let expected = json!({
            "command": "/atlas server", "args": ["mcp"], "env": { "OATLAS_VAULT": "/work" }
        });
        assert_eq!(*server, expected);
    }
}

#[test]
fn a_run_that_codex_cannot_be_held_to_is_not_started() {
    let panel = panel("/bin/zsh");
    let secret = json!({
        "type": "stdio", "command": "x", "args": [], "env": { "TOKEN": "s3cret" }
    });
    let header =
        json!({ "type": "http", "url": "https://x.example", "headers": { "A": "s3cret" } });
    let of = |change: &dyn Fn(&mut RuledRun)| {
        let mut run = of_codex("look");
        change(&mut run);
        run
    };
    for run in [
        of(&|run| run.settings = Settings::TheRulesAlone),
        of(&|run| run.tools = crate::Tools::None),
        of(&|run| run.attaches = crate::Attaches::Nothing),
        of(&|run| run.limit = TurnLimit::ReadsOnly),
        of(&|run| run.limit_of_talk = TurnLimit::AsksEachWrite),
        of(&|run| run.instructions = Some("Be brief.".into())),
        of(&|run| run.rules = Arc::new(|_| json!({ "a": 1 }).as_object().cloned())),
        of(&|run| drop(run.servers.0.insert("a".into(), secret.clone()))),
        of(&|run| drop(run.servers.0.insert("a".into(), header.clone()))),
    ] {
        let opened = panel.desk.try_open(Program::Ruled(Box::new(run)));
        assert!(matches!(opened, Err(Refusal::NotStarted(_))));
    }
    assert!(!panel.home().join("seen").exists());
}

#[test]
fn a_word_that_opens_another_codex_and_a_conversation_it_forgot_are_told() {
    let wrapped = panel("/bin/zsh");
    wrapped.starts_with("alias codex='codex --profile work'");
    let id = wrapped.open(of_codex("look"));
    wrapped.ends(&id);
    until("why", || wrapped.not_begun().is_some(), String::new);
    assert_eq!(wrapped.not_begun(), Some(WhyNotBegun::Wrapped));
    assert!(!wrapped.home().join("seen").exists());

    let forgot = panel("/bin/zsh");
    fs::write(forgot.home().join("forgot"), "").unwrap();
    let mut asked = of_codex("look");
    asked.start = RuledStart::GoesOn(SessionName::read("a").unwrap());
    forgot.open(asked);
    until("why", || forgot.not_begun().is_some(), String::new);
    assert_eq!(forgot.not_begun(), Some(WhyNotBegun::DidNotGoOn));
}

/// As a task opens one: by the word, with the hooks beside it where the word is Codex itself.
#[test]
fn a_task_on_codex_is_heard_too() {
    let panel = panel("/bin/zsh");
    fs::write(panel.home().join("answers"), "trust").unwrap();
    panel.reports(&[reported("SessionStart", &json!({ "source": "startup" }))]);
    let start = TalkStart::First {
        session: Uuid::nil(),
        message: "look".into(),
    };
    panel.desk.open(Program::Talk(&Codex, start));
    until("a word", || hears(&panel) == Hears::Yes, String::new);
    let seen = panel.seen();
    assert_eq!(args(&seen).last(), Some(&"look"));
    assert!(seen["config"]["hooks"].is_object());
}
