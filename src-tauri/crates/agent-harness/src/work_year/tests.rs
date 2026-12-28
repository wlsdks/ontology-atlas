use std::process::Command;

use granted_vault::EnforcedScope;
use serde_json::{Value, json};
use time::OffsetDateTime;

use super::calendar::ZoneOffset;
use super::*;
use crate::harness_improve::analysis::past_sessions::PastSession;

const MINE: &str = "me@example.invalid";
const CLAUDE: &str = "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>";
/// 2026-12-28T00:00Z, nine in the morning of the reader.
const NOW: i64 = 1_798_416_000;
const HOUR: i64 = 3_600;
const DAY: i64 = 24 * HOUR;

struct Project(test_folder::TestFolder);

impl Project {
    fn new(name: &str) -> Self {
        let folder = test_folder::TestFolder::canonical(name);
        let person = [("user.name", "me"), ("user.email", MINE)];
        test_git_settings::repository(&folder, &person);
        Self(folder)
    }

    fn git_as(&self, email: &str, at: i64, args: &[&str]) {
        self.git_by(("someone", email), at, args);
    }

    fn git_by(&self, (name, email): (&str, &str), at: i64, args: &[&str]) {
        let date = format!("{at} +0000");
        let out = Command::new("git")
            .args(args)
            .current_dir(&*self.0)
            .env("GIT_AUTHOR_DATE", &date)
            .env("GIT_COMMITTER_DATE", &date)
            .env("GIT_AUTHOR_NAME", name)
            .env("GIT_AUTHOR_EMAIL", email)
            .env("GIT_COMMITTER_NAME", name)
            .env("GIT_COMMITTER_EMAIL", email)
            .output()
            .expect("git runs");
        let said = String::from_utf8_lossy(&out.stderr);
        assert!(out.status.success(), "git {args:?}: {said}");
    }

    fn write(&self, file: &str) {
        let path = self.0.join(file);
        std::fs::create_dir_all(path.parent().expect("a folder")).expect("made");
        std::fs::write(path, file).expect("written");
    }

    fn commit(&self, email: &str, at: i64, message: &str, files: &[&str]) {
        for file in files {
            self.write(file);
        }
        self.git_as(email, at, &["add", "-A"]);
        self.git_as(email, at, &["commit", "-qm", message]);
    }

    /// As the page gets it, for a reader nine hours ahead of UTC since summer.
    fn year(&self, map: &str) -> Value {
        year_of(&self.0, map, &[])
    }
}

fn year_of(folder: &Path, map: &str, sessions: &[PastSession]) -> Value {
    let map = folder.join(map);
    std::fs::create_dir_all(&map).expect("the map's folder");
    let _scope = EnforcedScope::as_the_app(&map, &[]);
    let now = OffsetDateTime::from_unix_timestamp(NOW).expect("a moment");
    let zone = [(0, 0), (NOW - 200 * DAY, 540)].map(|(from, minutes_east)| ZoneOffset {
        from_minute: u32::try_from(from / 60).expect("since 1970"),
        minutes_east,
    });
    let calendar = Calendar::at(now, &zone);
    let past_of = |_: &Path| Past {
        sessions: sessions.to_vec(),
        ..Past::default()
    };
    let budget = Budget::of(Duration::from_mins(1));
    let year = work_year(&GrantedVault::at(&map), past_of, &calendar, &budget);
    serde_json::to_value(year.expect("in time")).expect("a value")
}

/// `part` of the last weeks, the one that ends today first.
fn last_weeks(year: &Value, part: &str, count: usize) -> Vec<Value> {
    let weeks = year["weeks"].as_array().expect("weeks");
    assert_eq!(weeks.len(), WEEKS);
    let last = weeks.iter().rev().take(count);
    last.map(|week| week[part].clone()).collect()
}

#[test]
fn only_the_persons_commits_that_name_an_agent_count_on_the_day_the_reader_had() {
    let project = Project::new("work-year-own");
    let by_agent = format!("work\n\n{CLAUDE}");
    // 23:30 of the 27th where the reader is, then 00:30 of the 28th.
    let midnight = NOW - 9 * HOUR;
    // The clock stood at UTC then, so this was still the 30th.
    let spring = NOW - 241 * DAY - HOUR;
    project.commit(MINE, spring, &by_agent, &["src/a/b/first.ts"]);
    project.commit(MINE, midnight - HOUR / 2, &by_agent, &["src/a/b/one.ts"]);
    project.commit(MINE, midnight + HOUR / 2, &by_agent, &["src/a/c/two.ts"]);
    project.commit(MINE, midnight + HOUR, "by hand", &["src/a/d/plain.ts"]);
    project.commit(
        MINE,
        NOW,
        "say Claude <noreply@anthropic.com>\n\nmore",
        &["src/e/f/x.ts"],
    );
    project.commit(
        "other@example.invalid",
        NOW,
        &by_agent,
        &["src/g/h/other.ts"],
    );
    // A branch and its merge, both of the agent: the change counts once.
    project.git_as(MINE, NOW, &["switch", "-qc", "side"]);
    project.commit(MINE, NOW, &by_agent, &["src/a/c/three.ts"]);
    project.git_as(MINE, NOW, &["switch", "-q", "main"]);
    project.git_as(
        MINE,
        NOW,
        &["merge", "-q", "--no-ff", "-m", &by_agent, "side"],
    );

    let year = project.year("atlas");
    assert_eq!(year["firstDate"], "2025-12-23");
    assert_eq!(year["lastDate"], "2026-12-28");
    assert_eq!(
        year["days"],
        json!([
            { "date": "2026-04-30", "commits": 1, "sessions": 0 },
            { "date": "2026-12-27", "commits": 1, "sessions": 0 },
            { "date": "2026-12-28", "commits": 2, "sessions": 0 },
        ])
    );
    let quiet = json!({ "commits": 0, "days": 0, "parts": 0 });
    assert_eq!(
        last_weeks(&year, "commits", 2),
        [json!({ "commits": 3, "days": 2, "parts": 2 }), quiet]
    );
    assert_eq!(year["commitGaps"], json!([]));
    let told = year.to_string();
    assert!(
        !told.contains(MINE) && !told.contains("work-year-own"),
        "{told}"
    );
}

#[test]
fn a_week_tells_what_the_project_held_at_its_end_through_a_merge_and_a_delete() {
    let project = Project::new("work-year-standing");
    let other = "other@example.invalid";
    let skill = ".agents/skills/look/SKILL.md";
    let first = ["atlas/domains/one.md", "atlas/README.md", skill];
    project.commit(other, NOW - 22 * DAY, "first", &first);
    let mirrored = ".claude/skills/look/SKILL.md";
    project.git_as(other, NOW - 20 * DAY, &["switch", "-qc", "side"]);
    let added = [
        mirrored,
        ".claude/rules/git.md",
        "atlas/capabilities/two.md",
    ];
    project.commit(other, NOW - 20 * DAY, "side", &added);
    // It stood on the main line only once it was merged.
    project.git_as(other, NOW - 8 * DAY, &["switch", "-q", "main"]);
    let merge = ["merge", "-q", "--no-ff", "-m", "merged", "side"];
    project.git_as(other, NOW - 8 * DAY, &merge);
    project.git_as(other, NOW - DAY, &["rm", "-q", "atlas/domains/one.md"]);
    project.commit(other, NOW - DAY, "gone", &[]);

    let held =
        |concepts: u32, guides: u32| json!({ "conceptDocuments": concepts, "agentGuides": guides });
    assert_eq!(
        last_weeks(&project.year("atlas"), "project", 5),
        [held(1, 2), held(2, 2), held(1, 1), held(1, 1), held(0, 0)]
    );
}

#[test]
fn without_an_address_the_project_is_still_told_and_no_commit_is_taken_for_the_persons() {
    let project = Project::new("work-year-nobody");
    project.commit(
        MINE,
        NOW,
        &format!("work\n\n{CLAUDE}"),
        &["atlas/domains/one.md"],
    );
    test_git_settings::set(&project.0, &[("user.email", ""), ("user.name", "")]);
    let year = project.year("atlas");
    assert_eq!(year["commitGaps"], json!(["no-person"]));
    assert_eq!(year["days"], json!([]));
    assert_eq!(last_weeks(&year, "commits", 1), [Value::Null]);
    assert_eq!(last_weeks(&year, "project", 1)[0]["conceptDocuments"], 1);
}

#[test]
fn the_person_is_known_by_name_by_address_and_through_the_mailmap() {
    let project = Project::new("work-year-person");
    // Set composed, and written decomposed in capitals from another computer.
    test_git_settings::set(&project.0, &[("user.name", "Zo\u{eb}")]);
    let message = format!("work\n\n{CLAUDE}");
    let commit = |author| {
        let args = ["commit", "--allow-empty", "-qm", &message];
        project.git_by(author, NOW, &args);
    };
    let own = || project.year("atlas")["days"][0]["commits"].clone();
    commit(("ZOE\u{308}", "second@example.invalid"));
    assert_eq!(own(), 1);
    commit(("another", "another@example.invalid"));
    commit(("old name", "old@example.invalid"));
    assert_eq!(own(), 1);
    let mailmap = project.0.join(".mailmap");
    let old = format!("<{MINE}> <old@example.invalid>\n");
    std::fs::write(&mailmap, &old).expect("written");
    assert_eq!(own(), 2);
    // The set address is itself one the mailmap replaces.
    commit(("someone", MINE));
    std::fs::write(&mailmap, format!("<new@example.invalid> <{MINE}>\n")).expect("written");
    assert_eq!(own(), 2);
    test_git_settings::set(&project.0, &[("user.email", "")]);
    assert_eq!(own(), 1);
}

#[test]
fn a_shallow_clone_tells_nothing_of_the_weeks_it_left_out() {
    let project = Project::new("work-year-whole");
    let by_agent = format!("work\n\n{CLAUDE}");
    project.commit(MINE, NOW - 30 * DAY, &by_agent, &["src/a/b/one.ts"]);
    project.commit(MINE, NOW - 8 * DAY, &by_agent, &["src/a/c/two.ts"]);
    let whole = format!("file://{}", project.0.display());
    project.git_as(MINE, NOW, &["clone", "-q", "--depth=1", &whole, "cut"]);
    let cut = project.0.join("cut");
    test_git_settings::set(&cut, &[("user.email", MINE)]);
    let year = year_of(&cut, "atlas", &[]);
    assert_eq!(year["commitGaps"], json!(["history-cut"]));
    let weeks = last_weeks(&year, "commits", 3);
    assert_eq!(weeks[1], json!({ "commits": 1, "days": 1, "parts": 0 }));
    assert_eq!(weeks[2], Value::Null);
    assert_eq!(last_weeks(&year, "project", 3)[2], Value::Null);
}

#[test]
fn a_folder_without_git_still_tells_its_sessions() {
    let folder = test_folder::TestFolder::canonical("work-year-no-git");
    let session = |ago: i64, turn_ms: u64| PastSession {
        began_at_ms: u64::try_from((NOW - ago * DAY) * 1000).expect("since 1970"),
        has_main: true,
        typed_messages: 2,
        turn_ms,
        ..PastSession::default()
    };
    let sessions = [session(0, 5), session(0, 9), session(7, 1)];
    let year = year_of(&folder, "atlas", &sessions);
    assert_eq!(year["commitGaps"], json!(["no-repository"]));
    assert_eq!(year["sessionsFromDate"], "2026-12-21");
    let weeks = last_weeks(&year, "sessions", 3);
    let of_last = |name: &str| weeks[0][name].clone();
    assert_eq!(of_last("sessions"), 2);
    assert_eq!(of_last("days"), 1);
    assert_eq!(of_last("typedMessages"), 4);
    assert_eq!(of_last("turnMs"), 14);
    assert_eq!(of_last("longestSessionTurnMs"), 9);
    assert_eq!(of_last("sessionsWithoutHabit"), 2);
    assert_eq!(weeks[1]["sessions"], 1);
    assert_eq!(weeks[2], Value::Null);
}
