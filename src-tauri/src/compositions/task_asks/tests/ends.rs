//! What came of a started task, as a stand-in for Claude Code tells it through the hooks it was handed.

use std::fs;
use std::thread;
use std::time::Duration;

use act_door::{CatalogueBuilder, Door};
use serde_json::{Value, json};

use super::{Desk, TASK, UntilItArrived, act, asked_of, one, until};
use crate::act_crash_tests::Scene;
use crate::compositions::task_asks::operations::TaskEndSettle;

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

    /// What the page is told came of the task.
    fn came(&self) -> Option<Value> {
        let told = asked_of(&self.0.acts(), "task_ends", &json!({})).unwrap();
        let ends = told["ends"].as_array().unwrap();
        assert!(ends.iter().all(|end| end["task"] == TASK), "{told}");
        ends.first().map(|end| end["came"].clone())
    }

    fn settles(&self, end: &Value, settled: &str) -> Result<String, &'static str> {
        let input = json!({ "task": TASK, "end": end["id"], "settled": settled });
        act(&self.0.acts(), "task_end_settle", &input).map(|told| one(&told))
    }

    fn leaves(&self) {
        fs::write(self.home("telling"), "leaves\n").unwrap();
        fs::rename(self.home("telling"), self.home("tells")).unwrap();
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

#[test]
fn what_came_of_a_task_is_told_until_the_person_put_it_away() {
    let desk = Telling::new();
    assert_eq!(desk.came(), None);
    let report = "Did:\n- Fixed `src/login.ts`\n\nDecided:\n- None\n\nLeft out:\n- [[capabilities/sign-in]]\n\n\
                  Not checked:\n- Safari";
    desk.tells(&[asked("fix it"), answered(report)]);
    until("the end", || desk.came().is_some());
    let came = desk.came().unwrap();
    assert_eq!(
        came["how"],
        json!({ "kind": "at-rest", "stillRuns": "nothing" })
    );
    let report = &came["told"]["report"];
    let line = |text: &str, names: Value| json!({ "kind": "told", "lines": [{ "text": text, "names": names }] });
    let file = json!([{ "kind": "file", "path": "src/login.ts" }]);
    assert_eq!(report["did"], line("Fixed `src/login.ts`", file), "{came}");
    assert_eq!(report["decided"], json!({ "kind": "said-none" }));
    let concept = json!([{ "kind": "concept", "concept": "capabilities/sign-in" }]);
    assert_eq!(report["leftOut"], line("[[capabilities/sign-in]]", concept));

    assert_eq!(desk.settles(&came, "read").as_deref(), Ok("done"));
    assert_eq!(desk.came().unwrap()["settled"], "read");
    assert_eq!(came["lastEnded"], json!(null), "nothing came behind it");

    desk.tells(&[asked("and the page?"), answered("It is fixed too.")]);
    until("a later turn", || {
        !desk.came().unwrap()["lastEnded"].is_null()
    });
    let behind = desk.came().unwrap();
    assert_eq!(behind["id"], came["id"], "the report stands");
    assert_eq!(behind["since"], "went-on");
    assert_eq!(behind["lastEnded"]["how"], came["how"]);

    assert_eq!(desk.settles(&came, "put-away").as_deref(), Ok("done"));
    assert_eq!(desk.came().unwrap()["settled"], "put-away");
    desk.tells(&[asked("thanks"), answered("Glad to help.")]);
    until("words in place of a report that was put away", || {
        desk.came().unwrap()["id"] != came["id"]
    });
    let no_such = Err("task-end-settle-no-such-end");
    assert_eq!(desk.settles(&came, "read"), no_such);
    assert_eq!(desk.came().unwrap()["settled"], "not");
}

#[test]
fn an_agent_that_leaves_in_the_middle_is_told_apart_from_one_at_rest() {
    let desk = Telling::new();
    desk.tells(&[asked("fix it")]);
    desk.leaves();
    until("the end", || desk.came().is_some());
    let came = desk.came().unwrap();
    let how = json!({ "kind": "before-its-end", "why": "agent-left" });
    assert_eq!(
        (&came["how"], &came["told"]["kind"]),
        (&how, &json!("nothing"))
    );
}

/// The place `read` stands beside the line once the line has that the end was read.
pub(crate) fn end_settle_scene(door: Door) -> Scene {
    let desk = Telling::new();
    desk.tells(&[asked("fix it"), answered("Done.")]);
    until("the end", || desk.came().is_some());
    let input = json!({ "task": TASK, "end": desk.came().unwrap()["id"], "settled": "read" });
    let line = desk.home(&format!("started-work/{TASK}.json"));
    let flips = desk.home("read");
    let mark = flips.clone();
    thread::spawn(move || {
        while let Ok(kept) = fs::read_to_string(&line) {
            if kept.contains(r#""settled":"read""#) {
                return fs::write(&mark, "").unwrap();
            }
            thread::sleep(Duration::from_millis(5));
        }
    });
    let mut catalogue = CatalogueBuilder::with_door(door);
    catalogue.act::<TaskEndSettle>(UntilItArrived(desk.0.reads.clone(), flips.clone()));
    Scene {
        catalogue,
        input,
        flips,
        keeps: Box::new(desk),
    }
}
