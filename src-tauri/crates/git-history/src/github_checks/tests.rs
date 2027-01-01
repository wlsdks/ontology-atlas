use std::collections::VecDeque;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches};
use model_calls::http::{Answer, Failure};
use serde_json::{Value, json};
use shown_changes::test_support::Scratch;

use super::follow::switches::Switches;
use super::{AsksGithub, GithubChecks, KnownLimit};
use crate::reads::Reads;

mod following;
mod never_better_than_known;

const RUNS: &str = "repos/owner/name/actions/runs?per_page=100&exclude_pull_requests=true";
const DEPLOYMENTS: &str = "repos/owner/name/deployments?per_page=100";
const ELSEWHERE: &str = "1111111111111111111111111111111111111111";

/// Stands in for GitHub: gives its answers in turn and keeps what was asked.
#[derive(Clone, Default)]
struct StandIn {
    answers: Arc<Mutex<VecDeque<Result<Answer, Failure>>>>,
    asked: Arc<Mutex<Vec<String>>>,
    /// Goes away while GitHub answers, as a folder on a drive that is pulled out.
    lost_on_the_way: Arc<Mutex<Option<PathBuf>>>,
}

impl AsksGithub for StandIn {
    fn get(&self, path: &str, _limit: Duration) -> Result<Answer, Failure> {
        self.asked.lock().unwrap().push(path.to_string());
        if let Some(folder) = self.lost_on_the_way.lock().unwrap().take() {
            std::fs::rename(&folder, folder.with_extension("away")).unwrap();
        }
        let answer = self.answers.lock().unwrap().pop_front();
        answer.unwrap_or_else(|| panic!("nobody expected {path}"))
    }
}

struct Opened {
    scratch: Scratch,
    github: StandIn,
    reads: Reads,
    /// Where the switches are kept.
    app: tempfile::TempDir,
}

impl Opened {
    fn with_origin(name: &str, origin: &str) -> Self {
        let scratch = Scratch::new(name);
        scratch.git(&["remote", "add", "origin", origin]);
        let github = StandIn::default();
        let app = tempfile::tempdir().unwrap();
        let reads = Reads {
            github: Arc::new(GithubChecks::asking(
                github.clone(),
                Switches::in_folder(Some(app.path())),
            )),
            ..Reads::default()
        };
        Self {
            scratch,
            github,
            reads,
            app,
        }
    }

    /// `commits` more on `main`, which origin holds as of the last fetch. Oldest first, the first of
    /// the repository too.
    fn with_line(name: &str, commits: usize) -> (Self, Vec<String>) {
        let opened = Self::with_origin(name, "https://github.com/owner/name.git");
        let mut hashes = vec![opened.head()];
        for number in 0..commits {
            hashes.push(opened.commit(&format!("change {number}")));
        }
        opened.fetched();
        (opened, hashes)
    }

    fn head(&self) -> String {
        self.scratch.git(&["rev-parse", "HEAD"]).trim().to_string()
    }

    fn commit(&self, title: &str) -> String {
        self.scratch
            .git(&["commit", "-q", "--allow-empty", "-m", title]);
        self.head()
    }

    fn fetched(&self) {
        let branch = self.scratch.git(&["branch", "--show-current"]);
        let remote = format!("refs/remotes/origin/{}", branch.trim());
        self.scratch.git(&["update-ref", &remote, "HEAD"]);
        self.scratch
            .git(&["symbolic-ref", "refs/remotes/origin/HEAD", &remote]);
    }

    fn answers(&self, body: &Value) -> &Self {
        self.answers_as(200, 59, body.to_string())
    }

    fn answers_as(&self, status: u16, left: u32, body: impl Into<Vec<u8>>) -> &Self {
        let mut headers = reqwest::header::HeaderMap::new();
        let resets = rfc3339_time::now_unix_seconds() + 1_800;
        headers.insert("x-ratelimit-remaining", left.into());
        headers.insert("x-ratelimit-reset", resets.into());
        self.answers_with(Ok(Answer {
            status,
            headers,
            body: body.into(),
        }))
    }

    fn answers_with(&self, answer: Result<Answer, Failure>) -> &Self {
        self.github.answers.lock().unwrap().push_back(answer);
        self
    }

    fn ask<F: Fetch>(&self, mut more: Value) -> Value
    where
        Reads: Fetches<F>,
    {
        more["vaultPath"] = json!(self.scratch.work);
        let input = serde_json::from_value(more).unwrap();
        let answer = Fetches::<F>::fetch(&self.reads, input, &Budget::of(F::DEADLINE));
        serde_json::to_value(answer.ok().expect("an answer in time")).unwrap()
    }

    fn place(&self) -> Value {
        let read = self.ask::<crate::operations::GitGithubPlace>(json!({}));
        assert_eq!(read["kind"], "read", "{read}");
        read["place"].clone()
    }

    fn runs(&self) -> Value {
        self.ask::<crate::operations::GitGithubRuns>(json!({}))
    }

    fn run(&self, id: &str, again: bool) -> Value {
        self.ask::<crate::operations::GitGithubRun>(json!({ "runId": id, "again": again }))
    }

    fn deployments(&self) -> Value {
        self.ask::<crate::operations::GitGithubDeployments>(json!({}))
    }

    fn arrival(&self, id: &str) -> Value {
        self.ask::<crate::operations::GitGithubDeployment>(json!({ "deploymentId": id }))
    }

    fn asked(&self) -> Vec<String> {
        std::mem::take(&mut *self.github.asked.lock().unwrap())
    }
}

fn at(minute: u32) -> String {
    format!("2026-12-30T{:02}:{:02}:00Z", minute / 60, minute % 60)
}

/// A run of `owner/name`; a later number is a later run.
fn run(
    id: u32,
    workflow: u32,
    branch: &str,
    hash: &str,
    status: &str,
    ended: Option<&str>,
) -> Value {
    json!({
        "id": id,
        "workflow_id": workflow,
        "name": format!("Workflow {workflow}"),
        "path": format!(".github/workflows/{workflow}.yml"),
        "head_branch": branch,
        "head_sha": hash,
        "event": "push",
        "status": status,
        "conclusion": ended,
        "html_url": format!("https://github.com/owner/name/actions/runs/{id}"),
        "created_at": at(id),
        "run_started_at": at(id),
        "updated_at": at(id + 1),
        "head_commit": { "message": "Title\n\nbody" },
        "head_repository": { "full_name": "owner/name" },
    })
}

fn with(mut run: Value, field: &str, value: Value) -> Value {
    run[field] = value;
    run
}

fn page(runs: &[Value]) -> Value {
    json!({ "total_count": runs.len(), "workflow_runs": runs })
}

fn sent(id: u32, environment: &str, hash: &str) -> Value {
    json!({
        "id": id, "sha": hash, "environment": environment, "created_at": at(id),
        "transient_environment": false, "production_environment": false,
    })
}

fn why(kind: &str) -> Value {
    json!({ "kind": "failed", "why": { "kind": kind } })
}

#[test]
fn each_press_asks_once_and_looking_asks_nothing() {
    let (opened, line) = Opened::with_line("github-presses", 1);
    for _ in 0..3 {
        assert_eq!(opened.place()["answer"], Value::Null);
    }
    assert_eq!(opened.asked(), Vec::<String>::new());

    opened.answers(&page(&[
        run(1, 1, "main", &line[1], "completed", Some("failure")),
        run(2, 2, "feat", &line[0], "in_progress", None),
    ]));
    let answered = opened.runs();
    assert_eq!(answered["kind"], "answered", "{answered}");
    assert_eq!(opened.asked(), [RUNS]);
    assert_eq!(opened.place()["answer"], answered["ok"]);

    let jobs = json!({ "total_count": 0, "jobs": [] });
    opened.answers(&jobs);
    let ended = opened.run("1", false);
    let asked = "repos/owner/name/actions/runs/1/jobs?filter=latest&per_page=100";
    assert_eq!(opened.asked(), [asked]);
    assert_eq!(opened.run("1", false), ended);
    assert_eq!(opened.run("1", true), ended, "an ended run stays as it was");
    assert_eq!(opened.asked(), Vec::<String>::new());

    opened.answers(&jobs).answers(&jobs);
    opened.run("2", false);
    opened.run("2", false);
    assert_eq!(
        opened.asked().len(),
        1,
        "opening it again shows what is kept"
    );
    opened.run("2", true);
    assert_eq!(
        opened.asked().len(),
        1,
        "Ask again asks of a run that was going"
    );

    opened.answers(&json!([
        sent(7, "production", &line[0]),
        sent(8, "staging", &line[0])
    ]));
    opened.deployments();
    assert_eq!(opened.asked(), [DEPLOYMENTS]);
    let told = json!([{ "state": "success", "created_at": at(9) }]);
    opened.answers(&told).answers(&told);
    opened.arrival("7");
    opened.arrival("8");
    let asked = [7, 8].map(|id| format!("repos/owner/name/deployments/{id}/statuses?per_page=1"));
    assert_eq!(opened.asked(), asked);
}

#[test]
fn an_id_that_the_last_answer_did_not_name_is_asked_of_nobody() {
    let (opened, line) = Opened::with_line("github-ids", 0);
    assert_eq!(opened.run("1", false), why("unreadable"));
    opened.answers(&page(&[run(
        1,
        1,
        "main",
        &line[0],
        "completed",
        Some("success"),
    )]));
    opened.runs();
    opened.answers(&json!([sent(7, "production", &line[0])]));
    opened.deployments();
    opened.asked();
    for id in ["2", "", "1/../../../other", "7"] {
        assert_eq!(opened.run(id, true), why("unreadable"), "{id}");
    }
    for id in ["8", "1", "7/x"] {
        assert_eq!(opened.arrival(id), why("unreadable"), "{id}");
    }
    assert_eq!(opened.asked(), Vec::<String>::new());
}

#[test]
fn a_request_names_the_repository_and_an_id_alone() {
    let (opened, line) = Opened::with_line("github-said-out", 1);
    opened.scratch.git(&["branch", "secret-plan"]);
    opened.answers(&page(&[run(1, 1, "secret-plan", &line[1], "queued", None)]));
    opened.runs();
    opened.answers(&json!({ "total_count": 0, "jobs": [] }));
    opened.run("1", false);
    opened.answers(&json!([sent(7, "production", &line[0])]));
    opened.deployments();
    opened.answers(&json!([]));
    opened.arrival("7");
    let asked = opened.asked();
    assert_eq!(asked.len(), 4);
    let folder = opened.scratch.work.to_string_lossy().into_owned();
    let folder_name = "github-said-out";
    for request in &asked {
        for told in [
            "secret-plan",
            "main",
            &line[0][..7],
            &line[1][..7],
            &folder,
            folder_name,
        ] {
            assert!(!request.contains(told), "{request} holds {told}");
        }
    }
}

#[test]
fn answers_live_in_memory_alone_and_leave_with_origin() {
    let (opened, line) = Opened::with_line("github-memory", 0);
    let files = || opened.scratch.git(&["status", "--porcelain", "--ignored"]);
    let in_git = || {
        let entries = std::fs::read_dir(opened.scratch.work.join(".git")).unwrap();
        let mut names: Vec<_> = entries.map(|entry| entry.unwrap().file_name()).collect();
        names.sort();
        names
    };
    let before = (files(), in_git());
    opened.answers(&page(&[run(
        1,
        1,
        "main",
        &line[0],
        "completed",
        Some("failure"),
    )]));
    opened.runs();
    assert_ne!(opened.place()["answer"], Value::Null);
    assert_eq!((files(), in_git()), before);

    let started_again = Opened {
        reads: Reads {
            github: Arc::new(GithubChecks::asking(
                opened.github.clone(),
                Switches::default(),
            )),
            ..Reads::default()
        },
        github: opened.github.clone(),
        scratch: opened.scratch,
        app: opened.app,
    };
    assert_eq!(started_again.place()["answer"], Value::Null);

    started_again.answers(&page(&[run(1, 1, "main", &line[0], "queued", None)]));
    started_again.runs();
    let set = |address: &str| {
        started_again
            .scratch
            .git(&["remote", "set-url", "origin", address])
    };
    set("git@github.com:owner/other.git");
    assert_eq!(started_again.place()["answer"], Value::Null);
    set("https://github.com/owner/name.git");
    assert_eq!(started_again.place()["answer"], Value::Null);
}

#[test]
fn a_commit_is_told_by_its_gravest_workflow_and_never_passed_by_an_unknown_word() {
    let (opened, line) = Opened::with_line("github-gravest", 4);
    let done = |id, workflow, commit: usize, ended| {
        run(
            id,
            workflow,
            "main",
            &line[commit],
            "completed",
            Some(ended),
        )
    };
    opened.answers(&page(&[
        done(1, 1, 0, "failure"),
        done(2, 1, 0, "success"),
        done(3, 1, 1, "success"),
        done(4, 2, 1, "cancelled"),
        done(5, 1, 2, "success"),
        done(6, 2, 2, "half_done"),
        done(7, 1, 3, "success"),
        done(8, 2, 3, "skipped"),
        with(done(9, 3, 3, "failure"), "event", json!("issue_comment")),
        run(10, 1, "main", &line[4], "a_new_state", None),
    ]));
    let answer = opened.runs()["ok"].clone();
    let commits = answer["commits"].clone();
    assert_eq!(answer["branches"][0]["githubWord"], "a_new_state");
    let states: Vec<_> = line
        .iter()
        .map(|hash| commits[hash]["state"].clone())
        .collect();
    assert_eq!(
        states,
        [
            "passed",
            "cancelled",
            "unrecognized",
            "passed",
            "unrecognized"
        ]
    );
    assert_eq!(commits[&line[2]]["githubWord"], "half_done");
    assert_eq!(commits[&line[4]]["githubWord"], "a_new_state");
    assert_eq!(commits[&line[0]]["runs"].as_array().unwrap().len(), 1);
    assert_eq!(commits[&line[0]]["runs"][0]["id"], "2");
}

#[test]
fn a_fork_whose_branch_is_called_main_stays_apart_from_main() {
    let (opened, line) = Opened::with_line("github-fork", 2);
    let of_a_fork = |id, branch, hash: &str, owner: &str| {
        let run = run(id, 1, branch, hash, "completed", Some("failure"));
        with(
            run,
            "head_repository",
            json!({ "full_name": format!("{owner}/name") }),
        )
    };
    opened.answers(&page(&[
        run(1, 1, "main", &line[2], "completed", Some("success")),
        of_a_fork(2, "main", ELSEWHERE, "stranger"),
        with(
            of_a_fork(3, "main", &"2".repeat(40), "gone"),
            "head_repository",
            Value::Null,
        ),
    ]));
    let answer = opened.runs()["ok"].clone();
    let place = opened.place();
    for commit in place["line"]["commits"].as_array().unwrap() {
        let state = &answer["commits"][commit["hash"].as_str().unwrap()]["state"];
        assert_ne!(state, "failed");
    }
    let rows = answer["branches"].as_array().unwrap();
    assert_eq!(rows.len(), 1, "main itself passed: {rows:?}");
    assert_eq!(rows[0]["owner"], "stranger");
    assert_eq!(rows[0]["name"], "main");
    assert_eq!(rows[0]["onThisComputer"], false);
    assert_eq!(rows[0]["newerHere"], Value::Null);
}

#[test]
fn a_branch_says_how_many_commits_here_were_not_checked() {
    let (opened, line) = Opened::with_line("github-newer", 0);
    opened.scratch.git(&["checkout", "-q", "-b", "feat/one"]);
    let checked = opened.commit("checked");
    opened.commit("after it");
    opened.commit("and again");
    opened.answers(&page(&[
        run(1, 1, "feat/one", &line[0], "completed", Some("failure")),
        run(2, 1, "feat/one", &checked, "completed", Some("success")),
        run(3, 2, "feat/one", &checked, "completed", Some("failure")),
    ]));
    let row = opened.runs()["ok"]["branches"][0].clone();
    assert_eq!(row["hash"], checked.as_str());
    assert_eq!(row["state"], "failed");
    assert_eq!(row["workflows"], json!(["Workflow 2"]));
    assert_eq!(
        (&row["otherPassed"], &row["passed"]),
        (&json!(1), &json!(1))
    );
    assert_eq!(row["title"], "Title");
    assert_eq!(row["newerHere"], 2);
    opened.scratch.git(&["reset", "-q", "--hard", &checked]);
    assert_eq!(opened.place()["answer"]["branches"][0]["newerHere"], 0);
}

#[test]
fn rows_stand_gravest_first_and_a_tag_is_no_branch() {
    let (opened, line) = Opened::with_line("github-order", 0);
    opened.scratch.git(&["tag", "v1.0.0"]);
    let of = |id: u32, branch: &str, status: &str, ended: Option<&str>| {
        run(id, 1, branch, &format!("{id:040}"), status, ended)
    };
    opened.answers(&page(&[
        of(1, "old", "completed", Some("success")),
        of(2, "new", "completed", Some("success")),
        of(3, "stopped", "completed", Some("cancelled")),
        of(4, "going", "in_progress", None),
        of(5, "asks", "waiting", None),
        of(6, "broken", "completed", Some("timed_out")),
        of(7, "main", "completed", Some("startup_failure")),
        run(8, 1, "v1.0.0", &line[0], "completed", Some("failure")),
    ]));
    let answer = opened.runs()["ok"].clone();
    let rows = answer["branches"].as_array().unwrap().iter();
    let names: Vec<_> = rows.map(|row| row["name"].as_str().unwrap()).collect();
    assert_eq!(
        names,
        ["asks", "main", "broken", "going", "stopped", "new", "old"]
    );
    assert_eq!(
        answer["counts"],
        json!({ "waiting": 1, "failed": 2, "running": 1 })
    );
}

#[test]
fn a_pull_requests_own_ref_is_a_row_only_where_no_branch_has_its_commit() {
    let (opened, _) = Opened::with_line("github-pull-ref", 0);
    let of = |id: u32, branch: &str, hash: &str, ended: &str| {
        run(id, 1, branch, hash, "completed", Some(ended))
    };
    let (shared, alone) = ("1".repeat(40), "2".repeat(40));
    opened.answers(&page(&[
        of(1, "feat/one", &shared, "success"),
        of(2, "refs/pull/7/head", &shared, "failure"),
        of(3, "refs/pull/8/head", &alone, "success"),
    ]));
    let answer = opened.runs()["ok"].clone();
    let rows = answer["branches"].as_array().unwrap().iter();
    let rows: Vec<_> = rows
        .map(|row| {
            (
                row["name"].as_str().unwrap(),
                row["state"].as_str().unwrap(),
            )
        })
        .collect();
    assert_eq!(
        rows,
        [("feat/one", "failed"), ("refs/pull/8/head", "passed")]
    );
    assert_eq!(answer["counts"]["failed"], 1);
}

#[test]
fn a_commit_older_than_the_page_is_not_told_as_passed_by_its_later_runs() {
    let (opened, line) = Opened::with_line("github-cut-page", 2);
    let made = |id, commit: usize, minute, ended| {
        let run = run(id, 1, "main", &line[commit], "completed", Some(ended));
        with(
            run,
            "head_commit",
            json!({ "message": "Title", "timestamp": at(minute) }),
        )
    };
    let runs = [
        made(9, 0, 1, "success"),
        made(8, 1, 2, "failure"),
        made(7, 2, 6, "success"),
        made(5, 0, 1, "success"),
    ];
    opened.answers(&json!({ "total_count": 5, "workflow_runs": runs }));
    let answer = opened.runs()["ok"].clone();
    assert_eq!(answer["partlySeen"], json!([line[0]]));
    assert_eq!(answer["commits"][&line[0]], Value::Null);
    assert_eq!(answer["commits"][&line[1]]["state"], "failed");
    assert_eq!(answer["commits"][&line[2]]["state"], "passed");
    assert_eq!(answer["oldestRunAt"], "2026-12-30T00:05:00.000Z");
    let row = &answer["branches"][0];
    assert_eq!(
        (&row["name"], &row["state"]),
        (&json!("main"), &json!("unknown"))
    );
    assert_eq!((&row["workflows"], &row["passed"]), (&json!([]), &json!(0)));

    opened.answers(&page(&runs));
    let answer = opened.runs()["ok"].clone();
    assert_eq!(answer["partlySeen"], json!([]), "it holds every run");
    assert_eq!(answer["commits"][&line[0]]["state"], "passed");
    assert_eq!(answer["oldestRunAt"], Value::Null);
}

#[test]
fn a_deployment_says_how_far_behind_it_is_and_nothing_of_its_arrival() {
    let (opened, line) = Opened::with_line("github-deployed", 60);
    opened.scratch.git(&["checkout", "-q", "-b", "aside"]);
    let aside = opened.commit("not on main");
    let ask = |environments: &[Value]| {
        opened.answers(&json!(environments));
        opened.deployments()["ok"].clone()
    };
    let told = ask(&[
        with(
            sent(9, "preview-1", &line[60]),
            "transient_environment",
            json!(true),
        ),
        sent(8, "staging", &aside),
        sent(7, "late", &line[2]),
        sent(6, "docs", ELSEWHERE),
        sent(5, "older", &line[60]),
        sent(2, "production", &line[57]),
        sent(1, "production", &line[60]),
    ]);
    let rows = told["environments"].as_array().unwrap();
    let of = |field: &str| {
        rows.iter()
            .map(|row| row[field].clone())
            .collect::<Vec<_>>()
    };
    assert_eq!(of("name"), ["production", "staging", "late"]);
    assert_eq!(of("behind"), [json!(3), Value::Null, json!(58)]);
    assert_eq!(of("onBranch"), [true, false, true]);
    assert_eq!(of("arrival"), [Value::Null, Value::Null, Value::Null]);
    assert_eq!(told["more"], 2);
    let place = opened.place();
    let commits = place["line"]["commits"].as_array().unwrap();
    assert_eq!(commits.len(), 36);
    assert_eq!(
        commits[3]["hash"], rows[0]["hash"],
        "the fourth mark from the right"
    );

    opened.answers(&json!([{ "state": "inactive", "created_at": at(9) }]));
    let arrival = opened.arrival("2")["ok"].clone();
    assert_eq!(arrival["state"], "inactive");
    let kept = opened.place()["deployments"]["environments"][0]["arrival"].clone();
    assert_eq!(kept, arrival);

    let of_a_whole_page = |count: u32| ask(&vec![sent(3, "preview", &line[0]); count as usize]);
    assert_eq!(of_a_whole_page(99)["isCut"], false);
    assert_eq!(of_a_whole_page(100)["isCut"], true);

    let elsewhere = &ask(&[sent(6, "docs", ELSEWHERE)])["environments"][0];
    assert_eq!(elsewhere["onThisComputer"], false);
    assert_eq!(elsewhere["behind"], Value::Null);
}

#[test]
fn at_the_limit_the_older_answer_stays_and_nothing_more_is_asked() {
    let (opened, line) = Opened::with_line("github-limit", 0);
    opened.answers(&page(&[run(
        1,
        1,
        "main",
        &line[0],
        "completed",
        Some("failure"),
    )]));
    opened.runs();
    assert_eq!(opened.place()["limit"]["left"], 59);
    opened.answers_as(403, 0, "{}");
    let refused = opened.runs();
    let resets_at = &refused["why"]["resetsAt"];
    assert_eq!(refused["why"]["kind"], "limited");
    assert!(resets_at.is_string(), "{refused}");
    let place = opened.place();
    assert_eq!(place["limit"], json!({ "left": 0, "resetsAt": resets_at }));
    assert_eq!(place["answer"]["commits"][&line[0]]["state"], "failed");
    assert_eq!(opened.asked().len(), 2);
    assert_eq!(opened.runs(), refused);
    assert_eq!(opened.asked(), Vec::<String>::new());

    let known = KnownLimit {
        left: 0,
        resets_at: 100,
    };
    assert!(known.shown(99).is_some());
    assert_eq!(
        known.shown(100),
        None,
        "a person may ask again, and nobody else does"
    );
}

#[test]
fn every_other_refusal_says_what_it_is_and_is_no_empty_list() {
    let (opened, line) = Opened::with_line("github-refusals", 0);
    let whole = page(&[run(1, 1, "main", &line[0], "queued", None)]).to_string();
    for (status, body, told) in [
        (404, "{}", "not-found"),
        (301, "{}", "not-found"),
        (500, "{}", "unreachable"),
        (403, "{}", "unreadable"),
        (200, &whole[..whole.len() / 2], "unreadable"),
        (200, "{}", "unreadable"),
        (200, "[]", "unreadable"),
    ] {
        opened.answers_as(status, 40, body);
        assert_eq!(opened.runs(), why(told), "{status} {body}");
        assert_eq!(opened.asked().len(), 1, "no press is tried twice");
    }
    for (failure, told) in [
        (Failure::HostNotFound, "unreachable"),
        (Failure::TimedOut, "unreachable"),
        (Failure::TooLarge, "unreadable"),
    ] {
        opened.answers_with(Err(failure));
        assert_eq!(opened.runs(), why(told));
        assert_eq!(opened.asked().len(), 1);
    }
    assert_eq!(opened.place()["answer"], Value::Null);
}

#[test]
fn a_run_tells_its_failing_step_and_only_addresses_of_the_repository() {
    let (opened, line) = Opened::with_line("github-jobs", 0);
    let evil = "https://github.com/other/name/actions/runs/1";
    let hostile = with(
        run(1, 1, "main", &line[0], "completed", Some("failure")),
        "name",
        json!("CI\u{202e}\u{7}"),
    );
    opened.answers(&page(&[with(hostile, "html_url", json!(evil))]));
    let shown = opened.runs()["ok"]["commits"][&line[0]]["runs"][0].clone();
    assert_eq!(shown["workflow"], "CI");
    assert_eq!(shown["url"], Value::Null);

    let step = |name: &str, ended: Option<&str>| json!({ "name": name, "status": "completed", "conclusion": ended, "started_at": at(3) });
    let job = |name: &str, status: &str, ended: Option<&str>, steps: Vec<Value>| {
        json!({
            "name": name, "status": status, "conclusion": ended, "steps": steps,
            "created_at": at(1), "started_at": at(2), "completed_at": ended.map(|_| at(4)),
            "html_url": "https://github.com/Owner/Name/actions/runs/1/job/2",
        })
    };
    let long = "s".repeat(301);
    let failing = vec![
        step("Set up", Some("success")),
        step(&long, Some("failure")),
        step("After", Some("skipped")),
    ];
    opened.answers(&json!({ "total_count": 3, "jobs": [
        job("late", "queued", None, vec![]),
        job("good", "completed", Some("success"), vec![step("Set up", Some("success"))]),
        job("bad", "completed", Some("failure"), failing),
    ]}));
    let answer = opened.run("1", false)["ok"].clone();
    let jobs = answer["jobs"].as_array().unwrap();
    let names: Vec<_> = jobs.iter().map(|job| &job["name"]).collect();
    assert_eq!(names, ["bad", "good", "late"]);
    assert_eq!(
        (&jobs[0]["steps"], &jobs[0]["step"]["number"]),
        (&json!(3), &json!(2))
    );
    let name = jobs[0]["step"]["name"].as_str().unwrap();
    assert_eq!((name.chars().count(), name.ends_with('…')), (300, true));
    assert_eq!(jobs[1]["step"], Value::Null);
    assert!(jobs[0]["url"].is_string());
}

#[test]
fn an_origin_elsewhere_is_told_by_its_host_and_asked_of_nobody() {
    for (origin, told) in [
        (
            "git@github-work:owner/name",
            json!({ "kind": "unclear", "host": "github-work" }),
        ),
        (
            "https://me:secret@gitlab.com/owner/name",
            json!({ "kind": "other", "host": "gitlab.com" }),
        ),
    ] {
        let opened = Opened::with_origin("github-elsewhere", origin);
        let place = opened.place();
        assert_eq!(place["origin"], told);
        assert!(!place.to_string().contains("secret"));
        assert_eq!(opened.runs(), why("not-github"));
        assert_eq!(opened.deployments(), why("not-github"));
        assert_eq!(opened.asked(), Vec::<String>::new());
    }
}

#[test]
fn a_refusal_without_a_time_holds_for_a_minute() {
    let (opened, _) = Opened::with_line("github-hold", 0);
    opened.answers_with(Ok(Answer {
        status: 429,
        headers: reqwest::header::HeaderMap::new(),
        body: Vec::new(),
    }));
    let before = rfc3339_time::now_unix_seconds();
    let refused = opened.runs();
    let until = refused["why"]["resetsAt"].as_str().unwrap();
    let until = atlas_contract::Moment::parse(until).unwrap().epoch_ms() / 1_000;
    assert!((before + 60..=before + 70).contains(&until), "{refused}");
    assert_eq!(opened.runs(), refused);
    assert_eq!(opened.asked().len(), 1);
}

#[test]
fn an_answer_stays_though_git_could_not_be_read_after_it() {
    let (opened, line) = Opened::with_line("github-kept-first", 0);
    let git = opened.scratch.work.join(".git");
    let lose = || *opened.github.lost_on_the_way.lock().unwrap() = Some(git.clone());
    let restore = || std::fs::rename(git.with_extension("away"), &git).unwrap();
    lose();
    opened.answers(&page(&[run(1, 1, "main", &line[0], "queued", None)]));
    assert_eq!(opened.runs(), why("unreadable"));
    restore();
    lose();
    opened.answers(&json!([sent(7, "production", &line[0])]));
    assert_eq!(opened.deployments(), why("unreadable"));
    restore();
    let place = opened.place();
    assert_eq!(place["answer"]["commits"][&line[0]]["state"], "queued");
    assert_eq!(
        place["deployments"]["environments"][0]["name"],
        "production"
    );
}

#[test]
fn the_default_branch_is_named_without_marks_that_turn_its_letters() {
    let (opened, _) = Opened::with_line("github-named", 0);
    let name = "refs/remotes/origin/ma\u{202e}in";
    opened.scratch.git(&["update-ref", name, "HEAD"]);
    opened
        .scratch
        .git(&["symbolic-ref", "refs/remotes/origin/HEAD", name]);
    assert_eq!(opened.place()["line"]["branch"], "main");
}
