//! A stand-in for Claude Code asks the person about each call, and carries the call out the moment it has the
//! key that answers, as the real one does.

#![expect(clippy::unwrap_used, reason = "a test fails by panicking")]

use std::fs;
use std::io::Write as _;
use std::path::PathBuf;
use std::sync::Arc;

use agent_steps::{Limits, Settings, Step, StepDesk};
use serde_json::{Value, json};

use super::WatchesTasks;
use crate::compositions::task_asks::tests::{Desk, until};
use crate::test_folder::TestFolder;

/// A number or a Return answers it.
const ASKS_AND_WRITES_AT_ONCE: &str = r#"#!/usr/bin/env node
use strict; use JSON::PP; use IPC::Open2;
if ("@ARGV" =~ /--version/) { print "2.1.358 (Claude Code)\n"; exit 0 }
my ($settings) = map { /^--settings=(.*)/s ? $1 : () } @ARGV;
open(my $file, "<", $settings // die) or die;
my $hooks = decode_json(join "", <$file>)->{hooks};
open(my $requests, "<", "$ENV{HOME}/requests") or die;
system "stty", "-icanon", "-echo";
my $call;
for my $request (<$requests>) {
  my $told = decode_json($request);
  my $name = $told->{hook_event_name};
  my $hook = $hooks->{$name}[0]{hooks}[0];
  my $pid = open2(my $out, my $in, $hook->{command}, @{$hook->{args}});
  print $in $request; close $in;
  $call = $told if $name eq "PreToolUse";
  if ($name ne "PermissionRequest") { waitpid($pid, 0); next }
  my $key = "";
  until ($key =~ /[1\r\n]/) { sysread(STDIN, $key, 1) or die }
  chdir $told->{cwd} or die;
  my $given = $call->{tool_input};
  if (defined $given->{command}) { system "sh", "-c", $given->{command}; next }
  open(my $written, ">", $given->{file_path}) or die;
  print $written $given->{content}; close $written;
}
<STDIN>;
"#;

fn asked_turn(at: usize, tool: &str, input: &Value) -> [Value; 5] {
    let told = |event: &str| {
        json!({
            "hook_event_name": event, "tool_name": tool, "tool_input": input,
            "tool_use_id": format!("call-{at}"), "tool_response": {}, "prompt": "go on",
        })
    };
    let mut asks = told("PermissionRequest");
    // Only the call itself has its id.
    asks.as_object_mut().unwrap().remove("tool_use_id");
    [
        told("UserPromptSubmit"),
        told("PreToolUse"),
        asks,
        told("PostToolUse"),
        told("Stop"),
    ]
}

struct AskedTask {
    desk: Desk,
    steps: Arc<StepDesk>,
    _kept: TestFolder,
}

impl AskedTask {
    fn about(calls: &[(&str, Value)]) -> Self {
        let turns = calls.iter().enumerate();
        let reports: Vec<Value> = turns
            .flat_map(|(at, (tool, input))| asked_turn(at, tool, input))
            .collect();
        let desk = Desk::resting(ASKS_AND_WRITES_AT_ONCE, &reports);
        let kept = TestFolder::canonical("answered-calls");
        let steps = Arc::new(StepDesk::new(Settings {
            folder: kept.join("agent-steps"),
            indexes: kept.join("indexes"),
            environment: || std::env::vars_os().collect(),
            is_withheld: crate::is_withheld,
            limits: Limits::default(),
        }));
        WatchesTasks::stand_by(&desk.reads.work, &steps);
        desk.goes_on();
        Self {
            desk,
            steps,
            _kept: kept,
        }
    }

    fn file(&self, name: &str) -> PathBuf {
        self.desk.folder().join(name)
    }

    fn answered_with(&self, keys: &[&str]) {
        until("its question", || !self.desk.asks().is_empty());
        for key in keys {
            self.desk.type_in(key);
        }
    }

    fn undoes(&self, steps: &[Step]) {
        // The turn is over once its agent was heard to rest.
        let all = steps.iter().map(|step| step.id).collect();
        until("its undo", || {
            let plan = self.steps.plan(&self.desk.folder(), &all).unwrap();
            self.steps.take_back(&plan).is_ok()
        });
    }

    fn steps_once(&self, calls: usize) -> Vec<Step> {
        let steps = || self.steps.steps(&self.desk.folder().join("../shop/.git"));
        until("its step", || steps().len() >= calls);
        steps()
    }
}

const DOWN: &str = "\x1b[B";
const UP: &str = "\x1b[A";

#[test]
fn what_a_call_wrote_right_after_the_keys_of_an_answer_can_be_undone() {
    let orders: [&[&str]; 4] = [
        &["\t", "\t", "1"],
        &[DOWN, UP, "\r"],
        &["x", "1"],
        &["\t", "b", "u", "t", " ", "s", "o", "\r"],
    ];
    let rounds: Vec<&[&str]> = orders.iter().copied().cycle().take(12).collect();
    let calls = (0..rounds.len()).map(|at| {
        let writes = json!({ "file_path": format!("new-{at}.txt"), "content": "ours\n" });
        ("Write", writes)
    });
    let task = AskedTask::about(&calls.collect::<Vec<_>>());
    for (at, keys) in rounds.iter().enumerate() {
        task.answered_with(keys);
        task.steps_once(at + 1);
    }
    let steps = task.steps_once(rounds.len());
    let unsure = steps.iter().filter(|step| !step.untold.unsure.is_empty());
    assert_eq!(unsure.count(), 0, "of {}: {steps:#?}", rounds.len());
    let shown = |at: usize| task.file(&format!("new-{at}.txt")).exists();
    assert!((0..rounds.len()).all(shown));
    task.undoes(&steps);
    assert!(!(0..rounds.len()).any(shown));
}

#[test]
fn what_the_person_wrote_while_they_were_asked_survives_the_undo() {
    let ours = json!({ "command": "echo ours >> both.txt; echo ours > ours.txt" });
    let task = AskedTask::about(&[("Bash", ours)]);
    let by_hand = |line: &str| {
        let mut file = fs::File::options()
            .append(true)
            .create(true)
            .open(task.file("both.txt"))
            .unwrap();
        writeln!(file, "{line}").unwrap();
    };
    until("its question", || !task.desk.asks().is_empty());
    by_hand("before a key");
    task.desk.type_in("x");
    by_hand("between two keys");
    task.desk.type_in("1");
    let steps = task.steps_once(2);
    until("the command", || task.file("ours.txt").exists());
    task.undoes(&steps);
    let text = fs::read_to_string(task.file("both.txt")).unwrap();
    assert_eq!(text, "before a key\nbetween two keys\n");
    assert!(!task.file("ours.txt").exists());
}
