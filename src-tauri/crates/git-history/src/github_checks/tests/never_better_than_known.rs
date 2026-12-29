//! Where GitHub's answer could be read as better than it is.

use serde_json::{Value, json};

use super::{ELSEWHERE, Opened, at, page, run, with};

#[test]
fn a_run_of_another_event_or_branch_does_not_hide_a_failure() {
    let (opened, line) = Opened::with_line("github-two-questions", 1);
    let done =
        |id, commit: usize, ended| run(id, 1, "main", &line[commit], "completed", Some(ended));
    let of_a_pull_request = |run, from: &str| {
        let run = with(run, "event", json!("pull_request"));
        with(run, "head_repository", json!({ "full_name": from }))
    };
    opened.answers(&page(&[
        done(1, 0, "failure"),
        of_a_pull_request(done(2, 0, "success"), "owner/name"),
        done(3, 1, "failure"),
        with(done(4, 1, "success"), "head_branch", json!("other")),
        with(
            done(5, 1, "success"),
            "head_repository",
            json!({ "full_name": "stranger/name" }),
        ),
    ]));
    let answer = opened.runs()["ok"].clone();
    for hash in &line {
        assert_eq!(answer["commits"][hash]["state"], "failed");
    }
    let main = &answer["branches"].as_array().unwrap()[..];
    let main = main
        .iter()
        .find(|row| row["name"] == "main" && row["owner"].is_null());
    let main = main.expect("main failed, so it has its row");
    assert_eq!(main["workflows"], json!(["Workflow 1"]));
}

#[test]
fn running_an_old_commit_again_leaves_the_branch_at_its_newest_one() {
    let (opened, line) = Opened::with_line("github-again", 1);
    let old = run(1, 1, "main", &line[0], "completed", Some("success"));
    opened.answers(&page(&[
        with(old, "run_started_at", json!(at(30))),
        run(2, 1, "main", &line[1], "completed", Some("failure")),
    ]));
    let answer = opened.runs()["ok"].clone();
    assert_eq!(answer["branches"][0]["hash"], line[1].as_str());
    assert_eq!(answer["counts"]["failed"], 1);
}

#[test]
fn only_a_commit_github_had_when_asked_is_told_to_have_no_run() {
    let (opened, line) = Opened::with_line("github-no-run", 1);
    opened.scratch.git(&["checkout", "-q", "--detach"]);
    let made_before = opened.commit("made before, pushed after");
    opened.answers(&page(&[run(
        1,
        1,
        "main",
        &line[1],
        "completed",
        Some("success"),
    )]));
    let told = opened.runs()["ok"]["withoutRun"].clone();
    assert_eq!(told, json!([line[0]]));
    opened
        .scratch
        .git(&["update-ref", "refs/remotes/origin/main", &made_before]);
    let place = opened.place();
    assert_eq!(place["line"]["commits"][0]["hash"], made_before.as_str());
    assert_eq!(place["answer"]["withoutRun"], json!([line[0]]));

    let later_than_the_line = with(
        run(1, 1, "other", ELSEWHERE, "completed", Some("success")),
        "created_at",
        json!("2099-01-01T00:00:00Z"),
    );
    opened.answers(&json!({ "total_count": 2, "workflow_runs": [later_than_the_line] }));
    assert_eq!(opened.runs()["ok"]["withoutRun"], json!([]));
}

#[test]
fn jobs_of_a_later_attempt_are_not_told_as_ended() {
    let (opened, line) = Opened::with_line("github-attempts", 0);
    let ended = run(1, 1, "main", &line[0], "completed", Some("failure"));
    opened.answers(&page(&[with(ended, "run_attempt", json!(1))]));
    opened.runs();
    let job = |attempt: u32, status: &str, ended: Option<&str>| {
        json!({
            "name": "build", "status": status, "conclusion": ended, "run_attempt": attempt,
            "started_at": at(20 + attempt), "completed_at": ended.map(|_| at(40)),
        })
    };
    let jobs = |jobs: &[Value]| json!({ "total_count": jobs.len(), "jobs": jobs });
    for later in [
        jobs(&[
            job(1, "completed", Some("success")),
            job(2, "in_progress", None),
        ]),
        jobs(&[job(2, "completed", Some("success"))]),
    ] {
        opened.answers(&later);
        let told = opened.run("1", true)["ok"].clone();
        assert_eq!(told["endedAt"], Value::Null);
        assert_eq!(told["startedAt"], "2026-12-30T00:22:00.000Z");
    }
    opened.answers(&jobs(&vec![job(1, "completed", Some("failure")); 101]));
    let told = opened.run("1", true)["ok"].clone();
    assert_eq!(told["endedAt"], "2026-12-30T00:02:00.000Z");
    assert_eq!(told["jobs"].as_array().unwrap().len(), 100);
    assert_eq!(told["jobsTotal"], 101);
    assert_eq!(opened.run("1", true)["ok"], told, "nothing is asked again");
}

#[test]
fn a_failure_on_the_pull_requests_target_is_told() {
    let (opened, line) = Opened::with_line("github-target", 0);
    let failed = run(2, 2, "main", &line[0], "completed", Some("failure"));
    opened.answers(&page(&[
        run(1, 1, "main", &line[0], "completed", Some("success")),
        with(failed, "event", json!("pull_request_target")),
    ]));
    let state = opened.runs()["ok"]["commits"][&line[0]]["state"].clone();
    assert_eq!(state, "failed");
}
