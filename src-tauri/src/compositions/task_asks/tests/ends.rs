//! What came of a started task, as a stand-in for Claude Code tells it through the hooks it was handed.

use std::fs;

use serde_json::{Value, json};

use super::{Desk, until};

/// It runs the person's own hooks and those it was handed, as Claude Code does, for each report the test
/// writes down.
const STAND_IN: &str = r#"#!/usr/bin/env node
use strict; use JSON::PP; use IPC::Open2; use Time::HiRes qw(sleep);
if ("@ARGV" =~ /--version/) { print "2.1.358 (Claude Code)\n"; exit 0 }
my ($given) = map { /^--settings=(.*)/s ? $1 : () } @ARGV;
sub hooks_in { open(my $file, "<", $_[0]) or return {}; decode_json(join "", <$file>)->{hooks} }
my @all = map { hooks_in($_) } "$ENV{HOME}/.claude/settings.json", $given;
while (1) {
  sleep 0.01;
  open(my $told, "<", "$ENV{HOME}/tells") or next;
  my @reports = <$told>; close $told;
  for my $report (@reports) {
    exit 0 if $report =~ /^leaves/;
    my $event = decode_json($report)->{hook_event_name};
    for my $hook (map { @{$_->{hooks}} } map { @{$_->{$event} // []} } @all) {
      my $pid = open2(my $out, my $in, $hook->{command}, @{$hook->{args} // []});
      print $in $report; close $in; waitpid($pid, 0);
    }
  }
  unlink "$ENV{HOME}/tells";
}
"#;

pub(crate) struct Telling(pub(crate) Desk);

impl Telling {
    pub(crate) fn new() -> Self {
        Self(Desk::running(STAND_IN, &[]))
    }

    fn home(&self, name: &str) -> std::path::PathBuf {
        self.0.root.join("home").join(name)
    }

    pub(crate) fn tells(&self, reports: &[Value]) {
        let lines: String = reports.iter().map(|report| format!("{report}\n")).collect();
        fs::write(self.home("telling"), lines).unwrap();
        fs::rename(self.home("telling"), self.home("tells")).unwrap();
        until("each report", || !self.home("tells").exists());
    }
}

pub(crate) fn asked(prompt: &str) -> Value {
    json!({ "hook_event_name": "UserPromptSubmit", "prompt": prompt })
}

pub(crate) fn answered(last: &str) -> Value {
    json!({
        "hook_event_name": "Stop", "last_assistant_message": last, "background_tasks": [],
    })
}

#[test]
fn a_started_task_reports_its_last_message_beside_the_persons_own_hooks() {
    let desk = Telling::new();
    let own = desk.home(".claude/settings.json");
    fs::create_dir(own.parent().unwrap()).unwrap();
    let heard = desk.home("heard");
    let hook = desk.home("own-hook");
    fs::write(&hook, format!("cat >> '{}'\n", heard.display())).unwrap();
    let hook = json!({ "type": "command", "command": "/bin/sh", "args": [hook] });
    let settings = json!({ "hooks": { "Stop": [{ "hooks": [hook] }] } }).to_string();
    fs::write(&own, &settings).unwrap();
    // It reads its settings as it begins.
    desk.0.goes_on_in_another_terminal();

    desk.tells(&[asked("fix it"), answered("Both links are fixed.")]);

    let of = desk.0.talk_of(1);
    until("the last message", || {
        let lines = desk.0.reads.talks.of(&of, |talk| {
            Some(serde_json::to_string(talk.view()).unwrap())
        });
        lines.unwrap().contains("Both links are fixed.")
    });
    assert!(
        fs::read_to_string(heard)
            .unwrap()
            .contains("Both links are fixed.")
    );
    assert_eq!(fs::read_to_string(own).unwrap(), settings);
}
