use act_door::{Offered, Performs};
use atlas_contract::{Budget, Fetch, Fetches, Moment};
use serde_json::{Value, json};
use std::sync::Arc;
use std::time::Duration;

use super::{DEPLOYMENTS, Opened, RUNS, page, run, sent};
use crate::github_checks::follow::FollowPlace;
use crate::operations::{GitGithubFollow, GitGithubFollowSet};

impl Opened {
    /// As though the runs and deployments had been asked about so long ago.
    fn earlier_answers(&self, seconds: i64) {
        let mut kept = self.reads.github.kept();
        for answers in kept.repositories.values_mut() {
            if let Some(runs) = answers.runs.as_mut().and_then(Arc::get_mut) {
                runs.asked_at = earlier(runs.asked_at, seconds);
            }
            if let Some(sent) = &mut answers.deployments {
                sent.asked_at = earlier(sent.asked_at, seconds);
            }
        }
    }

    fn follow(&self, pushed_ago: Option<u32>, open: &[&str]) -> Value {
        self.ask::<GitGithubFollow>(json!({ "pushedSecondsAgo": pushed_ago, "openRuns": open }))
    }

    fn switch(&self, is_on: bool) {
        let vault = serde_json::from_value(json!(self.scratch.work)).unwrap();
        let place = FollowPlace::of(&vault, &Budget::of(Duration::from_secs(30))).unwrap();
        assert!(self.reads.github.switch(&place, is_on));
    }

    /// As though the last request had been so long ago.
    fn later(&self, seconds: i64) {
        let mut kept = self.reads.github.kept();
        kept.last_at = kept.last_at.map(|at| at - seconds);
        for followed in kept.followed.values_mut() {
            followed.held_until = followed.held_until.map(|until| until - seconds);
            followed
                .held
                .values_mut()
                .for_each(|until| *until -= seconds);
        }
    }
}

fn earlier(at: Moment, seconds: i64) -> Moment {
    Moment::at_epoch_ms(at.epoch_ms() - seconds * 1_000).unwrap()
}

#[test]
fn nothing_is_asked_until_a_person_switched_it_on_and_after_it_is_off_again() {
    let (opened, line) = Opened::with_line("github-follow-off", 1);
    for _ in 0..3 {
        assert_eq!(opened.follow(None, &[]), json!({ "kind": "off" }));
    }
    assert_eq!(opened.place()["isFollowed"], false);
    assert_eq!(opened.asked(), Vec::<String>::new());

    opened.switch(true);
    assert_eq!(opened.place()["isFollowed"], true);
    opened.answers(&page(&[run(1, 1, "main", &line[1], "in_progress", None)]));
    let first = opened.follow(None, &[]);
    assert_eq!(
        (&first["kind"], &first["failure"]),
        (&json!("asked"), &Value::Null)
    );
    assert_eq!(opened.asked(), [RUNS]);
    assert_eq!(opened.follow(None, &[])["kind"], "waits");
    assert_eq!(opened.asked(), Vec::<String>::new());

    opened.later(600);
    opened.answers(&json!([sent(7, "production", &line[0])]));
    assert_eq!(opened.follow(None, &[])["kind"], "asked");
    assert_eq!(opened.asked(), [DEPLOYMENTS]);

    opened.later(600);
    opened.switch(false);
    assert_eq!(opened.follow(None, &["1"]), json!({ "kind": "off" }));
    assert_eq!(opened.asked(), Vec::<String>::new());
}

#[test]
fn another_origin_was_not_agreed_to() {
    let (opened, _) = Opened::with_line("github-follow-moved", 0);
    opened.switch(true);
    let elsewhere = "https://github.com/other/name.git";
    opened
        .scratch
        .git(&["remote", "set-url", "origin", elsewhere]);
    assert_eq!(opened.follow(None, &[]), json!({ "kind": "off" }));
    assert_eq!(opened.place()["isFollowed"], false);
}

#[test]
fn a_repository_github_does_not_show_is_left_alone_for_an_hour() {
    let (opened, _) = Opened::with_line("github-follow-private", 0);
    opened.switch(true);
    opened.answers_as(404, 59, "{}");
    assert_eq!(opened.follow(None, &[])["failure"]["kind"], "not-found");
    opened.later(3_000);
    assert_eq!(opened.follow(None, &[])["kind"], "waits");
    opened.later(700);
    opened.answers_as(404, 58, "{}");
    assert_eq!(opened.follow(None, &[])["kind"], "asked");
}

#[test]
fn one_deployment_github_does_not_show_holds_nothing_else_back() {
    let (opened, line) = Opened::with_line("github-follow-gone", 0);
    opened.switch(true);
    opened.answers(&page(&[]));
    opened.follow(None, &[]);
    opened.later(600);
    opened.answers(&json!([sent(7, "production", &line[0])]));
    opened.follow(None, &[]);
    opened.later(600);
    opened.asked();
    opened.answers_as(404, 57, "{}");
    let gone = opened.follow(None, &[]);
    assert_eq!(
        gone["about"],
        json!({ "kind": "arrival", "deploymentId": "7" })
    );
    assert_eq!(gone["failure"]["kind"], "not-found");
    for _ in 0..3 {
        opened.earlier_answers(700);
        opened.later(700);
        opened.answers(&page(&[]));
        opened.follow(None, &[]);
    }
    let asked = opened.asked();
    assert_eq!(asked[1..], [RUNS, RUNS, RUNS], "{asked:?}");
}

#[test]
fn a_press_that_github_answers_ends_the_hold() {
    let (opened, _) = Opened::with_line("github-follow-public", 0);
    opened.switch(true);
    opened.answers_as(404, 59, "{}");
    opened.follow(None, &[]);
    opened.answers(&page(&[]));
    opened.runs();
    opened.later(600);
    opened.answers(&json!([]));
    assert_eq!(opened.follow(None, &[])["kind"], "asked");
}

#[test]
fn what_waited_for_its_turn_is_not_sent_once_it_is_off() {
    let (opened, _) = Opened::with_line("github-follow-turn", 0);
    opened.switch(true);
    let turn = opened.reads.github.line.lock().unwrap();
    let said = std::thread::scope(|scope| {
        let follow = scope.spawn(|| opened.follow(None, &[]));
        std::thread::sleep(Duration::from_millis(300));
        opened.switch(false);
        drop(turn);
        follow.join().unwrap()
    });
    assert_eq!(said, json!({ "kind": "off" }));
    assert_eq!(opened.asked(), Vec::<String>::new());
}

#[test]
fn a_folder_that_cannot_be_read_is_not_taken_for_one_that_is_off() {
    let (opened, _) = Opened::with_line("github-follow-unread", 0);
    opened.switch(true);
    let input =
        json!({ "vaultPath": opened.scratch.work, "pushedSecondsAgo": null, "openRuns": [] });
    let spent = Budget::of(Duration::ZERO);
    let read = Fetches::<GitGithubFollow>::fetch(
        &opened.reads,
        serde_json::from_value(input).unwrap(),
        &spent,
    );
    assert_eq!(
        serde_json::to_value(read.unwrap()).unwrap(),
        json!({ "kind": "unread" })
    );
}

#[test]
fn the_jobs_of_a_run_open_on_the_page_are_asked_too() {
    let (opened, line) = Opened::with_line("github-follow-jobs", 1);
    opened.switch(true);
    opened.answers(&page(&[
        run(1, 1, "main", &line[1], "in_progress", None),
        run(2, 2, "main", &line[1], "completed", Some("success")),
    ]));
    opened.follow(None, &["1"]);
    opened.asked();
    opened.later(600);
    opened.answers(&json!([]));
    opened.follow(None, &["1", "9"]);
    opened.later(600);
    opened.answers(&json!({ "total_count": 0, "jobs": [] }));
    assert_eq!(
        opened.follow(None, &["1", "9"])["about"],
        json!({ "kind": "jobs", "runId": "1" })
    );
    let jobs = "repos/owner/name/actions/runs/1/jobs?filter=latest&per_page=100";
    assert_eq!(opened.asked(), [DEPLOYMENTS, jobs]);
}

#[test]
fn the_switch_says_what_it_was_before_and_stays_after_a_restart() {
    let (opened, _) = Opened::with_line("github-follow-act", 0);
    let input = serde_json::from_value(json!({ "vaultPath": opened.scratch.work, "isOn": true }));
    let budget = Budget::of(GitGithubFollow::DEADLINE);
    let offered = Performs::<GitGithubFollowSet>::offer(&opened.reads, input.unwrap(), &budget);
    let Ok(Offered { targets, .. }) = offered else {
        panic!("no offer");
    };
    let (choice, was_on) = &targets[0];
    assert!(Performs::<GitGithubFollowSet>::look(&opened.reads, choice).unwrap() == *was_on);
    opened.switch(true);
    assert!(Performs::<GitGithubFollowSet>::look(&opened.reads, choice).unwrap() != *was_on);
    let kept = std::fs::read_to_string(opened.app.path().join("github-follow.json")).unwrap();
    assert!(kept.contains("owner/name"), "{kept}");
}
