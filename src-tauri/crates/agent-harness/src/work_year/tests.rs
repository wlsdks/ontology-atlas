use std::cell::RefCell;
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
        let date = format!("@{at} +0000");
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

    /// By the person and an agent.
    fn merge(&self, at: i64, branch: &str) {
        let message = format!("merged\n\n{CLAUDE}");
        self.git_as(
            MINE,
            at,
            &["merge", "-q", "--no-ff", "-m", &message, branch],
        );
    }
}

fn year_of(folder: &Path, map: &str, sessions: &[PastSession]) -> Value {
    year_at(NOW, &folder.join(map), &[], sessions)
}

/// `code` are the folders the person picked beside the map's own repository.
fn year_at(now: i64, map: &Path, code: &[&Path], sessions: &[PastSession]) -> Value {
    std::fs::create_dir_all(map).expect("the map's folder");
    let _scope = EnforcedScope::as_the_app(map, code);
    let now = OffsetDateTime::from_unix_timestamp(now).expect("a moment");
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
    let told = RefCell::new(Vec::new());
    let tell = |days| told.borrow_mut().push(days);
    let year = work_year(&GrantedVault::at(map), past_of, &calendar, &budget, &tell);
    let year = year.expect("in time");
    for days in told.into_inner() {
        assert!(
            !days.are_all_known || days.days == year.days,
            "every day was told before it was known"
        );
        assert_eq!(days.last_date, year.last_date);
    }
    serde_json::to_value(year).expect("a value")
}

/// Records each project of the map at `map` as connected to its folder.
fn connect(map: &Path, projects: &[(&str, &Path)]) {
    let bindings = projects.iter().map(|(project, folder)| {
        let root = confined_files::verbatim::as_recorded(folder).to_string_lossy();
        let id = project_source::source_digest(&[b"git", root.as_bytes()]);
        let receipt = json!({ "projectSlug": project, "sourceId": id, "sourceKind": "git" });
        json!({
            "projectSlug": project, "sourceId": id, "rootPath": root, "kind": "git",
            "boundAt": "2026-01-01", "receipt": receipt,
        })
    });
    let bindings: Vec<Value> = bindings.collect();
    let record = json!({ "contractVersion": 1, "bindings": bindings });
    let folder = map.join(".ontology-atlas");
    std::fs::create_dir_all(&folder).expect("made");
    std::fs::write(folder.join("project-sources.json"), record.to_string()).expect("written");
}

/// A main session `ago` days before [`NOW`].
fn session(session8: &str, ago: i64, turn_ms: u64) -> PastSession {
    PastSession {
        session8: session8.into(),
        began_at_ms: u64::try_from((NOW - ago * DAY) * 1000).expect("since 1970"),
        has_main: true,
        typed_messages: 2,
        turn_ms,
        ..PastSession::default()
    }
}

fn claude(commits: u64) -> Value {
    json!([{ "agent": "claude", "commits": commits }])
}

/// `part` of the last weeks, the one that holds today first.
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
    assert_eq!(year["firstDate"], "2025-12-29");
    assert_eq!(year["lastDate"], "2026-12-28");
    assert_eq!(
        year["days"],
        json!([
            { "date": "2026-04-30", "commits": 1, "agents": claude(1), "sessions": 0 },
            { "date": "2026-12-27", "commits": 1, "agents": claude(1), "sessions": 0 },
            { "date": "2026-12-28", "commits": 2, "agents": claude(2), "sessions": 0 },
        ])
    );
    // The 28th is a Monday.
    let week = |commits, days, parts| json!({ "commits": commits, "days": days, "parts": parts });
    assert_eq!(
        last_weeks(&year, "commits", 3),
        [week(2, 1, 1), week(1, 1, 1), week(0, 0, 0)]
    );
    assert_eq!(year["commitGaps"], json!([]));
    let told = year.to_string();
    assert!(
        !told.contains(MINE) && !told.contains("work-year-own"),
        "{told}"
    );
}

#[test]
fn a_commit_that_names_two_agents_counts_for_each_and_once_in_the_day() {
    let project = Project::new("work-year-agents");
    let codex = "Co-Authored-By: Codex <codex@openai.com>";
    let twice = "Co-Authored-By: Claude <noreply@anthropic.com>";
    let person = "Co-Authored-By: Jean Claude <jean@example.invalid>";
    let both = format!("both\n\n{CLAUDE}\n{twice}\n{codex}\n{person}");
    project.commit(MINE, NOW, &both, &["one.ts"]);
    project.commit(MINE, NOW, &format!("one\n\n{codex}"), &["two.ts"]);

    let year = project.year("atlas");
    let agents = json!([
        { "agent": "claude", "commits": 1 },
        { "agent": "codex", "commits": 2 },
    ]);
    let day = json!([{ "date": "2026-12-28", "commits": 2, "agents": agents, "sessions": 0 }]);
    assert_eq!(year["days"], day);
    assert_eq!(last_weeks(&year, "commits", 1)[0]["commits"], 2);
    let told = year.to_string();
    assert!(!told.contains("Jean") && !told.contains('@'), "{told}");
}

#[test]
fn a_week_tells_what_the_project_held_at_its_end_through_a_merge_and_a_delete() {
    let project = Project::new("work-year-standing");
    // It would leave the first commit without the names of what it added.
    test_git_settings::set(&project.0, &[("log.showRoot", "false")]);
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
        last_weeks(&project.year("atlas"), "project", 6),
        [
            held(1, 2),
            held(1, 2),
            held(2, 2),
            held(1, 1),
            held(1, 1),
            held(0, 0)
        ]
    );
}

#[test]
fn a_week_stays_as_it_was_while_the_person_rests() {
    let project = Project::new("work-year-rest");
    let by_agent = format!("work\n\n{CLAUDE}");
    for (at, name) in [30, 29, 27, 20, 13, 12, 11, 10, 3, 1].iter().zip('a'..) {
        let code = format!("src/{name}/{name}/one.ts");
        let concept = format!("atlas/domains/{name}.md");
        project.commit(MINE, NOW - at * DAY, &by_agent, &[&code, &concept]);
    }
    let sessions = [session("a", 27, 3), session("b", 26, 5), session("c", 4, 1)];
    let weeks_after = |rest: i64| {
        let year = year_at(NOW + rest * DAY, &project.0.join("atlas"), &[], &sessions);
        let weeks = year["weeks"].as_array().expect("weeks");
        assert_eq!(weeks.len(), WEEKS);
        // The weeks both the first and the last of these readers see.
        let is_seen = |week: &&Value| {
            let monday = week["firstDate"].as_str().expect("a date");
            ("2026-01-05"..="2026-12-28").contains(&monday)
        };
        weeks.iter().filter(is_seen).cloned().collect::<Vec<_>>()
    };
    let at_first = weeks_after(0);
    assert_eq!(at_first.len(), 52);
    assert_eq!(at_first[51]["lastDate"], "2027-01-03");
    assert_eq!(at_first[46]["commits"]["days"], 2);
    for rest in 1..=8 {
        assert_eq!(weeks_after(rest), at_first, "{rest} days later");
    }
}

#[test]
fn a_commit_made_under_a_wrong_clock_hides_no_other() {
    let project = Project::new("work-year-clock");
    let by_agent = format!("work\n\n{CLAUDE}");
    let commit = |at, name: &str| {
        let concept = format!("atlas/domains/{name}.md");
        project.commit(MINE, at, &by_agent, &[&concept]);
    };
    commit(NOW - 300 * DAY, "a");
    commit(NOW - 100 * DAY, "b");
    project.git_as(MINE, NOW, &["switch", "-qc", "side"]);
    commit(1_000_000, "side");
    project.git_as(MINE, NOW, &["switch", "-q", "main"]);
    commit(NOW - 50 * DAY, "c");
    project.merge(NOW, "side");
    let told = || {
        let year = project.year("atlas");
        let days = year["days"].as_array().expect("days").len();
        let project = last_weeks(&year, "project", WEEKS);
        let concepts = [0, 1, 9, 20, 50].map(|week| project[week]["conceptDocuments"].clone());
        (days, concepts.map(|count| count.as_u64().expect("a count")))
    };
    assert_eq!(told(), (3, [4, 3, 2, 1, 0]));
    // On the main line itself it stood before the year, as its date says.
    commit(1_000_000, "old");
    commit(NOW - HOUR, "d");
    assert_eq!(told(), (4, [6, 4, 3, 2, 1]));
}

#[test]
fn a_project_connected_to_the_maps_own_repository_counts_beside_another() {
    let by_agent = format!("work\n\n{CLAUDE}");
    let (own, other) = (
        Project::new("work-year-around"),
        Project::new("work-year-beside"),
    );
    own.commit(MINE, NOW, &by_agent, &["src/a/b/one.ts"]);
    other.commit(MINE, NOW, &by_agent, &["src/c/d/two.ts"]);
    let map = own.0.join("atlas");
    let commits = |projects: &[(&str, &Path)]| {
        std::fs::create_dir_all(&map).expect("the map's folder");
        connect(&map, projects);
        let year = year_at(NOW, &map, &[&own.0, &other.0], &[session("a", 0, 1)]);
        assert_eq!(year["commitGaps"], json!([]));
        assert_eq!(year["days"][0]["sessions"], 1);
        year["days"][0]["commits"].clone()
    };
    assert_eq!(commits(&[("server", &other.0)]), 1);
    assert_eq!(commits(&[("app", &own.0), ("server", &other.0)]), 2);
    // One folder named twice, which no page writes.
    assert_eq!(commits(&[("server", &other.0), ("server", &other.0)]), 1);
}

#[test]
fn two_worktrees_of_one_repository_tell_each_commit_and_session_once() {
    let project = Project::new("work-year-worktrees");
    let by_agent = format!("work\n\n{CLAUDE}");
    project.commit(MINE, NOW, &by_agent, &["src/a/b/one.ts"]);
    // As Git for Windows takes it, and then as the other folders here are spelled.
    let given = test_folder::TestFolder::plain("work-year-second");
    let place = given.join("second").to_string_lossy().into_owned();
    project.git_as(MINE, NOW, &["worktree", "add", "-q", "-b", "two", &place]);
    let places = confined_files::verbatim::canonicalize(&*given).expect("a folder");
    let second = places.join("second");
    let map = places.join("map");
    std::fs::create_dir_all(&map).expect("made");
    connect(&map, &[("app", &project.0), ("server", &second)]);
    let year = year_at(NOW, &map, &[&project.0, &second], &[session("a", 0, 1)]);
    let day = json!([{ "date": "2026-12-28", "commits": 1, "agents": claude(1), "sessions": 1 }]);
    assert_eq!(year["days"], day);
    assert_eq!(last_weeks(&year, "sessions", 1)[0]["typedMessages"], 2);
}

#[test]
fn of_two_readings_of_one_session_the_fuller_counts() {
    let now = OffsetDateTime::from_unix_timestamp(NOW).expect("a moment");
    let calendar = Calendar::at(now, &[]);
    let runs = PastSession {
        has_main: false,
        run_tool_calls: 90,
        ..session("a", 0, 0)
    };
    let readings = [runs, session("a", 1, 5), session("a", 1, 9)];
    for order in [[0, 1, 2], [2, 1, 0], [1, 2, 0]] {
        let mut tally = Tally::default();
        for at in order {
            tally.add_past(Past {
                sessions: vec![readings[at].clone()],
                ..Past::default()
            });
        }
        let year = serde_json::to_value(tally.told(&calendar)).expect("a value");
        let week = last_weeks(&year, "sessions", 2)[1].clone();
        assert_eq!((&week["sessions"], &week["turnMs"]), (&json!(1), &json!(9)));
        assert_eq!(year["days"].as_array().map(Vec::len), Some(1), "{order:?}");
    }
}

#[test]
fn another_branch_checked_out_changes_nothing_the_project_holds() {
    let project = Project::new("work-year-switch");
    let commit = |ago, file| project.commit(MINE, NOW - ago * DAY, "work", &[file]);
    commit(60, "atlas/domains/one.md");
    project.git_as(MINE, NOW, &["branch", "old"]);
    commit(20, "atlas/domains/two.md");
    commit(1, ".claude/rules/git.md");
    let held = || last_weeks(&project.year("atlas"), "project", WEEKS);
    let from_main = held();
    assert_eq!(from_main[0]["conceptDocuments"], 2);
    project.git_as(MINE, NOW, &["switch", "-q", "old"]);
    assert_eq!(held(), from_main);
}

#[test]
fn a_map_whose_folder_the_disk_spells_decomposed_tells_its_concepts() {
    let project = Project::new("work-year-spelling");
    let map = "\u{1112}\u{1161}\u{11ab}";
    let concept = format!("{map}/domains/one.md");
    project.commit(MINE, NOW, "first", &[&concept]);
    let year = project.year(map);
    assert_eq!(last_weeks(&year, "project", 1)[0]["conceptDocuments"], 1);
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
fn a_mailmap_git_could_not_end_reading_is_left_out() {
    let project = Project::new("work-year-mailmap");
    let message = format!("work\n\n{CLAUDE}");
    let empty = ["commit", "--allow-empty", "-qm", &message];
    project.git_as("old@example.invalid", NOW, &empty);
    project.git_as(MINE, NOW, &empty);
    let mailmap = project.0.join(".mailmap");
    let own = || {
        let year = project.year("atlas");
        assert_eq!(year["commitGaps"], json!([]));
        year["days"][0]["commits"].clone()
    };
    std::fs::write(&mailmap, format!("<{MINE}> <old@example.invalid>\n")).expect("written");
    assert_eq!(own(), 2);
    let file = std::fs::OpenOptions::new().write(true).open(&mailmap);
    let file = file.expect("opened");
    file.set_len(1024 * 1024 + 1).expect("a length");
    assert_eq!(own(), 1);
    #[cfg(unix)]
    {
        std::fs::remove_file(&mailmap).expect("removed");
        let made = Command::new("mkfifo").arg(&mailmap).status();
        assert!(made.expect("mkfifo runs").success());
        assert_eq!(own(), 1);
    }
}

#[test]
fn a_shallow_clone_tells_nothing_of_the_weeks_it_left_out() {
    let project = Project::new("work-year-whole");
    let by_agent = format!("work\n\n{CLAUDE}");
    project.commit(MINE, NOW - 30 * DAY, &by_agent, &["src/a/b/one.ts"]);
    project.commit(MINE, NOW - 8 * DAY, &by_agent, &["src/a/c/two.ts"]);
    let shallow = ["clone", "-q", "--no-local", "--depth=1", ".", "cut"];
    project.git_as(MINE, NOW, &shallow);
    let cut = project.0.join("cut");
    test_git_settings::set(&cut, &[("user.email", MINE)]);
    let year = year_of(&cut, "atlas", &[]);
    assert_eq!(year["commitGaps"], json!(["history-cut"]));
    let weeks = last_weeks(&year, "commits", 4);
    assert_eq!(weeks[2], json!({ "commits": 1, "days": 1, "parts": 0 }));
    assert_eq!(weeks[3], Value::Null);
    assert_eq!(last_weeks(&year, "project", 4)[3], Value::Null);
}

#[test]
fn a_folder_without_git_still_tells_its_sessions() {
    let folder = test_folder::TestFolder::canonical("work-year-no-git");
    let untimed = session("d", 0, 0);
    let sessions = [
        session("a", 0, 5),
        session("b", 0, 9),
        session("c", 7, 1),
        untimed,
    ];
    let year = year_of(&folder, "atlas", &sessions);
    assert_eq!(year["commitGaps"], json!(["no-repository"]));
    assert_eq!(year["sessionsFromDate"], "2026-12-21");
    let weeks = last_weeks(&year, "sessions", 3);
    let of_last = |name: &str| weeks[0][name].clone();
    assert_eq!(of_last("sessions"), 3);
    assert_eq!(of_last("timedSessions"), 2);
    assert_eq!(of_last("days"), 1);
    assert_eq!(of_last("typedMessages"), 6);
    assert_eq!(of_last("turnMs"), 14);
    assert_eq!(of_last("longestSessionTurnMs"), 9);
    assert_eq!(of_last("sessionsWithoutHabit"), 3);
    assert_eq!(weeks[1]["sessions"], 1);
    assert_eq!(weeks[2], Value::Null);
}

#[test]
fn the_days_are_told_as_they_are_met_and_all_before_the_year_ends() {
    let project = Project::new("work-year-so-far");
    let by_agent = format!("work\n\n{CLAUDE}");
    project.commit(MINE, NOW - 2 * DAY, &by_agent, &["src/a/b/one.ts"]);
    let map = project.0.join("atlas");
    std::fs::create_dir_all(&map).expect("the map's folder");
    let _scope = EnforcedScope::as_the_app(&map, &[]);
    let calendar = Calendar::at(
        OffsetDateTime::from_unix_timestamp(NOW).expect("a moment"),
        &[ZoneOffset {
            from_minute: 0,
            minutes_east: 0,
        }],
    );
    let past_of = |_: &Path| Past {
        sessions: vec![session("00000001", 1, 0)],
        ..Past::default()
    };
    let years = so_far::YearsUnderWay::default();
    let seen = RefCell::new(Vec::new());
    {
        let under_way = years.begin(&map);
        let tell = |days| {
            under_way.tell(days);
            seen.borrow_mut().push(years.of(&map).expect("told"));
        };
        let budget = Budget::of(Duration::from_mins(1));
        work_year(&GrantedVault::at(&map), past_of, &calendar, &budget, &tell).expect("in time");
    }
    let last = seen.into_inner().pop().expect("a day was told");
    assert!(last.are_all_known);
    let dates: Vec<&str> = last.days.iter().map(|day| day.date.as_str()).collect();
    assert_eq!(dates, ["2026-12-26", "2026-12-27"]);
    assert_eq!(years.of(&map), None, "nothing is held past the read");
}
