mod heard;

use std::fs;
use std::io::Write as _;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use serde_json::{Value, json};

use super::super::homes::folder_name;
use super::super::parse::{ListedSession, parse_sessions};
use super::super::{SessionRow, joined, rows, targets};
use super::records::read_record;
use super::steps::{STEP_COUNT_CAP, STEP_MS, ToolUseSteps};
use super::tail::{Cursor, READ_CAP_BYTES, opened, read_appended, read_back, read_within};
use super::trail::STEPS_KEPT;
use super::{Follower, Target};
use agents_at_work::plain_text::{MODEL_MAX_CHARS, PlainText};

const PLANTED: &str = "ATLAS_PLANTED_7f3c";
const SESSION_ID: &str = "5e551d0f-0b7a-4c1e-9e6d-sessionid";
const PID: u32 = 41;
const MINUTE_MS: i64 = 60_000;

fn now_ms() -> i64 {
    ::confined_files::epoch_milliseconds(SystemTime::now())
}

fn stamp(ms: i64) -> String {
    rfc3339_time::Timestamp::from_unix_seconds(ms.div_euclid(1000))
        .expect("a time")
        .to_text()
}

fn line(value: Value) -> String {
    format!("{value}\n")
}

/// A tool use's id, one per name and input: `toolu_` and a hash, as Claude Code's are shaped.
fn tool_use_id(name: &str, input: &Value) -> String {
    use std::hash::{DefaultHasher, Hash, Hasher};
    let mut hasher = DefaultHasher::new();
    (name, input.to_string()).hash(&mut hasher);
    format!("toolu_{:016x}", hasher.finish())
}

/// A tool-use block with its keys in Claude Code's order (`serde_json` here sorts an object's
/// keys, and `name` must come before `input`).
fn tool_use_block(name: &str, input: &Value) -> String {
    format!(
        r#"{{"type":"tool_use","id":{},"name":{},"input":{input},"caller":{{"type":"direct"}}}}"#,
        json!(tool_use_id(name, input)),
        json!(name)
    )
}

/// A record whose `content` is the raw `blocks` array.
fn with_blocks(record: Value, blocks: &str) -> String {
    record
        .to_string()
        .replace(r#""content":"BLOCKS""#, &format!(r#""content":[{blocks}]"#))
}

/// An assistant record with one tool use, written as Claude Code writes it.
fn tool_use(cwd: &Path, at_ms: i64, name: &str, input: Value) -> String {
    let record = json!({
        "parentUuid": PLANTED, "isSidechain": false, "cwd": cwd, "sessionId": SESSION_ID,
        "type": "assistant", "timestamp": stamp(at_ms), "uuid": PLANTED,
        "message": {
            "model": "claude-opus-5-5", "role": "assistant", "id": PLANTED,
            "content": "BLOCKS",
            "usage": {"input_tokens": 3}
        }
    });
    let text_block = json!({"type": "text", "text": PLANTED});
    format!(
        "{}\n",
        with_blocks(
            record,
            &format!("{text_block},{}", tool_use_block(name, &input))
        )
    )
}

/// A tool result for the planted tool-use id, its content and `toolUseResult` planted.
fn tool_result(cwd: &Path, at_ms: i64, id: &str, is_error: bool) -> String {
    line(json!({
        "type": "user", "cwd": cwd, "timestamp": stamp(at_ms),
        "message": {"role": "user", "content": [{
            "type": "tool_result", "tool_use_id": id, "is_error": is_error,
            "content": PLANTED
        }]},
        "toolUseResult": {"stdout": PLANTED, "stderr": PLANTED}
    }))
}

fn user_text(cwd: &Path, at_ms: i64, text: &str) -> String {
    line(json!({
        "type": "user", "cwd": cwd, "timestamp": stamp(at_ms), "sessionId": SESSION_ID,
        "message": {"role": "user", "content": text}
    }))
}

/// A tool result that quotes a notification: never an end.
fn quoted_end(cwd: &Path, at_ms: i64, id: &str) -> String {
    line(json!({
        "type": "user", "cwd": cwd, "timestamp": stamp(at_ms),
        "message": {"role": "user", "content": [{
            "type": "tool_result", "tool_use_id": PLANTED,
            "content": format!("<task-notification><task-id>{id}</task-id><status>completed</status></task-notification> {PLANTED}")
        }]},
        "toolUseResult": {"stdout": PLANTED}
    }))
}

fn notification(id: &str, status: &str) -> String {
    format!(
        "<task-notification>\n<task-id>{id}</task-id>\n<status>{status}</status>\n<summary>{PLANTED}</summary>\n</task-notification>"
    )
}

struct Scratch(crate::test_folder::TestFolder);

impl Scratch {
    fn new(name: &str) -> Self {
        Self(crate::test_folder::TestFolder::canonical(&format!(
            "session-files-{name}"
        )))
    }

    #[expect(
        clippy::unused_self,
        reason = "a step of the fixture, called on it like the others"
    )]
    fn write(&self, path: &Path, text: &str) {
        fs::create_dir_all(path.parent().expect("a parent")).expect("folder");
        fs::write(path, text).expect("file");
    }

    #[expect(
        clippy::unused_self,
        reason = "a step of the fixture, called on it like the others"
    )]
    fn append(&self, path: &Path, text: &str) {
        let mut file = fs::OpenOptions::new()
            .append(true)
            .open(path)
            .expect("file to append to");
        file.write_all(text.as_bytes()).expect("appended");
    }
}

fn reading_steps() -> Follower {
    let mut follower = Follower::default();
    follower.set_steps(true);
    follower
}

fn set_modified(path: &Path, at_ms: i64) {
    let file = fs::OpenOptions::new()
        .append(true)
        .open(path)
        .expect("file");
    file.set_modified(
        SystemTime::UNIX_EPOCH + Duration::from_millis(u64::try_from(at_ms).expect("after 1970")),
    )
    .expect("modified time set");
}

/// The 2026-11-27 plants: two config homes, one shaped as a terminal profile's, each with a
/// folder of the same name and session id. The first records this repository's worktree with
/// subagents A to F; the other records `x_y` beside `x-y`, with a running subagent G.
struct Plants {
    scratch: Scratch,
    repo: PathBuf,
    homes: Vec<PathBuf>,
    session_file: PathBuf,
    other_subagents: PathBuf,
    now_ms: i64,
}

fn meta(agent_type: &str, extra: Value) -> String {
    let mut meta = json!({
        "agentType": agent_type, "description": "Find the cause", "isBuiltIn": false,
        "pickedEffortModel": PLANTED, "requestNonInteractive": false, "requestShape": PLANTED,
        "spawnDepth": 1, "toolUseId": PLANTED, "model": "claude-fable-5-2", "finished": false
    });
    if let (Some(meta), Some(extra)) = (meta.as_object_mut(), extra.as_object()) {
        for (key, value) in extra {
            meta.insert(key.clone(), value.clone());
        }
    }
    meta.to_string()
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
fn plant(name: &str) -> Plants {
    let scratch = Scratch::new(name);
    let now_ms = now_ms();
    let repo = scratch.0.join("x-y");
    let other_repo = scratch.0.join("x_y");
    fs::create_dir_all(&repo).expect("repository");
    fs::create_dir_all(&other_repo).expect("other repository");
    let own_home = scratch.0.join("dot-claude");
    let profile_home = scratch
        .0
        .join("Library/Application Support/orca/claude-profiles/p1/home");
    let folder = folder_name(&repo.to_string_lossy());
    assert_eq!(folder, folder_name(&other_repo.to_string_lossy()));

    let own = own_home.join("projects").join(&folder);
    let session_file = own.join(format!("{SESSION_ID}.jsonl"));
    let mut transcript = String::new();
    transcript += &user_text(&repo, now_ms - 50 * MINUTE_MS, PLANTED);
    transcript += &tool_use(
        &repo,
        now_ms - 45 * MINUTE_MS,
        "Agent",
        json!({"description": "Survey the map", "prompt": PLANTED, "subagent_type": "type-a"}),
    );
    transcript += &quoted_end(&repo, now_ms - 3 * MINUTE_MS, "d04");
    transcript += &user_text(
        &repo,
        now_ms - 2 * MINUTE_MS,
        &notification("b02", "completed"),
    );
    transcript += &tool_use(
        &repo,
        now_ms - MINUTE_MS,
        "Write",
        json!({"file_path": "src/lib.rs", "content": PLANTED}),
    );
    let status =
        json!({"command": format!("API_TOKEN={PLANTED} git status"), "description": "Show status"});
    transcript += &tool_use(&repo, now_ms - 1000, "Bash", status.clone());
    transcript += &tool_result(&repo, now_ms - 500, &tool_use_id("Bash", &status), true);
    scratch.write(&session_file, &transcript);

    let subagents = own.join(SESSION_ID).join("subagents");
    let agent = |id: &str, agent_type: &str, extra: Value, last_ms: i64| {
        scratch.write(
            &subagents.join(format!("agent-{id}.meta.json")),
            &meta(agent_type, extra),
        );
        let file = subagents.join(format!("agent-{id}.jsonl"));
        let records = tool_use(
            &repo,
            last_ms - MINUTE_MS,
            "Read",
            json!({"file_path": repo.join("src/a.rs")}),
        ) + &tool_use(&repo, last_ms, "Grep", json!({"pattern": "fn main"}));
        scratch.write(&file, &records);
        set_modified(&file, last_ms);
    };
    agent("a01", "type-a", json!({}), now_ms - 5000);
    agent("b02", "type-b", json!({}), now_ms - 3 * MINUTE_MS);
    agent("c03", "type-c", json!({}), now_ms - 40 * MINUTE_MS);
    agent(
        "d04",
        "type-d",
        json!({"worktreePath": repo, "model": null}),
        now_ms - 5000,
    );
    agent(
        "e05",
        "type-e",
        json!({"description": "Second task"}),
        now_ms - 5000,
    );
    agent("f06", "type-f", json!({"mood": PLANTED}), now_ms - 5000);

    let other = profile_home.join("projects").join(&folder);
    scratch.write(
        &other.join(format!("{SESSION_ID}.jsonl")),
        &tool_use(
            &other_repo,
            now_ms - 1000,
            "Bash",
            json!({"command": PLANTED}),
        ),
    );
    let other_subagents = other.join(SESSION_ID).join("subagents");
    scratch.write(
        &other_subagents.join("agent-g07.meta.json"),
        &meta("type-g", json!({})),
    );
    scratch.write(
        &other_subagents.join("agent-g07.jsonl"),
        &tool_use(
            &other_repo,
            now_ms - 1000,
            "Bash",
            json!({"command": PLANTED}),
        ),
    );

    Plants {
        homes: vec![profile_home, own_home],
        repo,
        session_file,
        other_subagents,
        now_ms,
        scratch,
    }
}

fn listed(repo: &Path, session_id: &str) -> Vec<ListedSession> {
    let entry = json!([{
        "pid": PID, "cwd": repo, "kind": "interactive", "startedAt": 1_700_000_005_000_i64,
        "status": "busy", "sessionId": session_id
    }]);
    parse_sessions(&entry.to_string(), false).expect("a list")
}

fn rows_of(joined: &[(&ListedSession, String)], follower: &Follower) -> Vec<SessionRow> {
    rows(joined, follower, |session| Some(session.state))
}

fn read_rows(plants: &Plants, follower: &mut Follower) -> Vec<SessionRow> {
    read_at(plants, follower, plants.now_ms);
    let listed = listed(&plants.repo, SESSION_ID);
    let worktrees = [(plants.repo.clone(), "main".to_string())];
    rows_of(&joined(&listed, &SESSIONS, &worktrees), follower)
}

const SESSIONS: [(u32, Option<i64>); 1] = [(PID, Some(1_700_000_000))];

/// One read of the planted session's files at `now_ms`; whether its facts changed.
fn read_at(plants: &Plants, follower: &mut Follower, now_ms: i64) -> bool {
    let listed = listed(&plants.repo, SESSION_ID);
    let worktrees = [(plants.repo.clone(), "main".to_string())];
    let joined = joined(&listed, &SESSIONS, &worktrees);
    follower.read(&targets(&joined), &plants.homes, &worktrees, now_ms)
}

/// In a project's terminal it stands in no folder that is asked about: its files are read by its own, and
/// another folder's file under its name is not.
#[test]
fn a_session_in_a_projects_terminal_is_read_by_its_own_folder() {
    let plants = plant("in-terminal");
    let listed = listed(&plants.repo, SESSION_ID);
    let worktrees = [(plants.repo.with_file_name("front"), "main".to_string())];
    let joined: Vec<_> = listed
        .iter()
        .map(|one| (one, "tab-1".to_string()))
        .collect();
    let mut follower = Follower::default();
    follower.read(&targets(&joined), &plants.homes, &worktrees, plants.now_ms);
    let row = &payload(&rows_of(&joined, &follower))[0];
    assert_eq!(row["worktreeId"], "tab-1");
    assert!(row["model"].is_string(), "its own file is read: {row}");

    let target = Target {
        cwd: &plants.repo,
        ..targets(&joined)[0]
    };
    assert!(target.is_of(&plants.repo.join("src"), &worktrees));
    assert!(!target.is_of(&plants.repo.with_file_name("other"), &worktrees));
    assert!(!target.is_of(&worktrees[0].0, &worktrees));
}

/// A read in which the planted session is no target.
fn read_without(plants: &Plants, follower: &mut Follower, now_ms: i64) {
    let worktrees = [(plants.repo.clone(), "main".to_string())];
    follower.read(&[], &plants.homes, &worktrees, now_ms);
}

fn payload(rows: &[SessionRow]) -> Value {
    serde_json::to_value(rows).expect("rows serialize")
}

fn running_types(row: &Value) -> Vec<String> {
    row["subagents"]["running"]
        .as_array()
        .expect("running subagents")
        .iter()
        .map(|run| run["type"].as_str().expect("a type").to_string())
        .collect()
}

#[test]
fn the_planted_cases_read_as_measured() {
    let plants = plant("cases");
    opened::take();
    let rows = read_rows(&plants, &mut reading_steps());
    let row = &payload(&rows)[0];

    let mut running = running_types(row);
    running.sort();
    assert_eq!(running, ["type-a", "type-c", "type-d", "type-e"]);
    assert_eq!(row["subagents"]["status"], "read");
    assert_eq!(row["subagents"]["unknown"], 1, "F's thirteenth key");

    let run = |kind: &str| {
        row["subagents"]["running"]
            .as_array()
            .and_then(|runs| runs.iter().find(|run| run["type"] == kind))
            .cloned()
            .expect("that subagent")
    };
    let quiet_ms = plants.now_ms - run("type-c")["lastRecordAtMs"].as_i64().expect("a time");
    assert!(
        (40 * MINUTE_MS - 1000..=40 * MINUTE_MS + 1000).contains(&quiet_ms),
        "C quiet for 40 minutes, not {quiet_ms} ms"
    );
    assert_eq!(run("type-d")["worktreeId"], "main");
    assert_eq!(run("type-d")["model"], Value::Null);
    assert_eq!(run("type-a")["worktreeId"], Value::Null);
    assert_eq!(run("type-a")["model"], "claude-fable-5-2");
    assert!(run("type-a")["startedAtMs"].as_i64().is_some());
    assert_eq!(run("type-a")["toolUses"].as_array().map(Vec::len), Some(2));

    assert_eq!(row["model"], "claude-opus-5-5");
    let tool_uses: i64 = row["toolUses"]
        .as_array()
        .expect("tool-use steps")
        .iter()
        .filter_map(|step| step["count"].as_i64())
        .sum();
    assert_eq!(tool_uses, 3, "the Agent, Write and Bash records");

    // G's home holds a session file of the same name: it is read for its `cwd` and refused, and
    // nothing of its subagents is opened.
    let (paths, _) = opened::take();
    assert!(
        paths
            .iter()
            .all(|path| !path.starts_with(&plants.other_subagents))
    );
}

#[test]
fn no_planted_string_session_id_or_path_reaches_a_payload_or_its_debug_form() {
    let plants = plant("leak");
    let mut follower = reading_steps();
    let mut rows = read_rows(&plants, &mut follower);
    let stepless: Vec<_> = rows
        .iter()
        .cloned()
        .map(SessionRow::without_steps)
        .collect();
    let stepless = format!("{} {stepless:?}", payload(&stepless));
    assert!(!stepless.contains("a01"), "an id without steps: {stepless}");
    // With steps, a subagent's id is told, in its own field and nowhere else.
    let mut ids = Vec::new();
    for subagents in rows
        .iter_mut()
        .filter_map(|row| row.files.subagents.as_mut())
    {
        ids.extend(subagents.running.iter_mut().filter_map(|run| run.id.take()));
    }
    assert!(ids.iter().any(|id| id == "a01"), "{ids:?}");
    let text = format!("{} {rows:?}", payload(&rows));
    for secret in [
        PLANTED,
        SESSION_ID,
        &plants.scratch.0.to_string_lossy(),
        "x_y",
        "x-y",
        "dot-claude",
        "a01",
        "toolu_",
    ] {
        assert!(!text.contains(secret), "{secret} reached {text}");
    }
}

#[test]
fn a_second_read_takes_only_the_bytes_appended_since() {
    let plants = plant("onward");
    let mut follower = reading_steps();
    read_rows(&plants, &mut follower);
    opened::take();

    let added = tool_use(
        &plants.repo,
        plants.now_ms,
        "Grep",
        json!({"pattern": "fn main"}),
    );
    plants.scratch.append(&plants.session_file, &added);
    assert!(
        read_at(&plants, &mut follower, plants.now_ms),
        "a new tool use"
    );
    let (_, bytes) = opened::take();
    assert_eq!(bytes, added.len());

    assert!(
        !read_at(&plants, &mut follower, plants.now_ms),
        "nothing new"
    );
    assert_eq!(opened::take().1, 0);
}

/// A session or subagent that leaves and returns within the hour reads only what was appended;
/// one gone longer is read again as new.
#[test]
fn a_cursor_outlives_leaving_the_targets_for_an_hour() {
    let plants = plant("return");
    let mut follower = reading_steps();
    read_rows(&plants, &mut follower);
    read_without(&plants, &mut follower, plants.now_ms + MINUTE_MS);

    let subagents = plants.session_file.with_extension("").join("subagents");
    let meta = subagents.join("agent-a01.meta.json");
    let aside = plants.scratch.0.join("a01.meta.json");
    fs::rename(&meta, &aside).expect("meta moved aside");
    read_rows(&plants, &mut follower);
    fs::rename(&aside, &meta).expect("meta back");

    let added = tool_use(
        &plants.repo,
        plants.now_ms,
        "Grep",
        json!({"pattern": PLANTED}),
    );
    plants.scratch.append(&plants.session_file, &added);
    plants
        .scratch
        .append(&subagents.join("agent-a01.jsonl"), &added);
    opened::take();
    read_at(&plants, &mut follower, plants.now_ms + 60 * MINUTE_MS);
    assert_eq!(opened::take().1, 2 * added.len());

    read_without(&plants, &mut follower, plants.now_ms + 60 * MINUTE_MS);
    read_without(&plants, &mut follower, plants.now_ms + 120 * MINUTE_MS);
    read_at(&plants, &mut follower, plants.now_ms + 120 * MINUTE_MS);
    let transcript = fs::metadata(&plants.session_file)
        .expect("a transcript")
        .len();
    assert!(
        opened::take().1 as u64 > transcript,
        "read again from the start"
    );
}

/// Background subagents end by a notification in the session's file. One quiet since before the
/// first read's tail may have ended in the bytes that were not read, so it is unknown. With the
/// steps read off nothing goes back for them.
#[test]
fn a_quiet_subagent_before_a_first_read_tail_is_unknown_never_absent() {
    let plants = plant("tail");
    let records = fs::read_to_string(&plants.session_file).expect("a transcript");
    let pad = user_text(
        &plants.repo,
        plants.now_ms - 30 * MINUTE_MS,
        &"p".repeat(1000),
    );
    let padded = pad.repeat(300) + &records;
    assert!(padded.len() as u64 > READ_CAP_BYTES);
    plants.scratch.write(&plants.session_file, &padded);

    let mut follower = Follower::default();
    let rows = read_rows(&plants, &mut follower);
    let row = &payload(&rows)[0];
    let mut running = running_types(row);
    running.sort();
    assert_eq!(running, ["type-a", "type-d", "type-e"]);
    assert_eq!(row["subagents"]["unknown"], 2, "C, quiet 40 minutes, and F");
}

/// Without steps, a later read that skips part of the session's file moves the first time it read forward; a
/// followed subagent that keeps writing is still running, never stuck as unknown.
#[test]
fn a_followed_subagent_survives_an_onward_skipped_read() {
    let plants = plant("onward-skip");
    let mut follower = Follower::default();
    read_rows(&plants, &mut follower);

    let later = plants.now_ms + 10 * MINUTE_MS;
    let pad = user_text(&plants.repo, later - MINUTE_MS, &"p".repeat(1000));
    plants
        .scratch
        .append(&plants.session_file, &pad.repeat(300));
    let a01 = plants
        .session_file
        .with_extension("")
        .join("subagents/agent-a01.jsonl");
    for step in 0..=3_i64 {
        let at = later + step * 20_000;
        plants.scratch.append(
            &a01,
            &tool_use(&plants.repo, at - 1000, "Grep", json!({"pattern": "x"})),
        );
        set_modified(&a01, at - 1000);
        read_at(&plants, &mut follower, at);
    }
    let listed = listed(&plants.repo, SESSION_ID);
    let worktrees = [(plants.repo.clone(), "main".to_string())];
    let row = &payload(&rows_of(&joined(&listed, &SESSIONS, &worktrees), &follower))[0];
    assert_eq!(running_types(row), ["type-a"], "A is at work: {row}");
}

/// A budget nearly spent takes what it can from the cursor on and leaves the rest whole for the
/// next read; it never jumps ahead past bytes it could not take.
#[test]
fn a_spent_budget_leaves_the_rest_for_the_next_read() {
    let scratch = Scratch::new("spent-budget");
    let file = scratch.0.join("agent.jsonl");
    let record = line(json!({"type": "user", "pad": "x".repeat(1000)}));
    scratch.write(&file, &record.repeat(10));
    let mut cursor = Cursor::default();
    let mut unlimited = u64::MAX;
    read_within(&file, &mut cursor, &mut unlimited).expect("a read");
    scratch.append(&file, &record.repeat(100));

    let mut budget = 10 * 1024;
    let part = read_within(&file, &mut cursor, &mut budget).expect("a read");
    assert!(part.skipped.is_none());
    let taken = part.lines.len() / record.len();
    assert!(taken > 0 && budget < record.len() as u64);

    let rest = read_within(&file, &mut cursor, &mut (1024 * 1024)).expect("a read");
    assert!(rest.skipped.is_none());
    assert_eq!(rest.lines.len() / record.len(), 100 - taken);
}

/// Without steps, one session's read takes at most about 1 MiB of transcripts, its subagents' most recently
/// active first, and leaves the rest for the next read.
#[test]
fn one_session_read_takes_at_most_one_mebibyte_newest_subagents_first() {
    let plants = plant("budget");
    let subagents = plants.session_file.with_extension("").join("subagents");
    let big = line(json!({"type": "user", "pad": "x".repeat(1000)})).repeat(300);
    for index in 1..=5_i64 {
        plants.scratch.write(
            &subagents.join(format!("agent-k0{index}.meta.json")),
            &meta(&format!("type-k{index}"), json!({})),
        );
        let file = subagents.join(format!("agent-k0{index}.jsonl"));
        plants.scratch.write(&file, &big);
        set_modified(&file, plants.now_ms - 500 * index);
    }
    opened::take();
    let mut follower = Follower::default();
    read_rows(&plants, &mut follower);
    let (paths, bytes) = opened::take();
    assert!(bytes as u64 <= super::SESSION_READ_CAP_BYTES);
    assert!(bytes as u64 > super::SESSION_READ_CAP_BYTES - READ_CAP_BYTES);
    assert!(paths.contains(&subagents.join("agent-k01.jsonl")));
    for unread in ["agent-k05.jsonl", "agent-a01.jsonl"] {
        assert!(!paths.contains(&subagents.join(unread)), "{unread}");
    }
}

#[test]
fn one_read_takes_at_most_256_kib_and_drops_the_line_it_begins_inside() {
    let scratch = Scratch::new("cap");
    let file = scratch.0.join("long.jsonl");
    let record =
        line(json!({"type": "user", "timestamp": stamp(now_ms()), "pad": "x".repeat(1000)}));
    scratch.write(&file, &record.repeat(600));
    let mut cursor = Cursor::default();
    opened::take();

    let first = read_appended(&file, &mut cursor, READ_CAP_BYTES).expect("a read");
    assert!(opened::take().1 as u64 <= READ_CAP_BYTES);
    assert!(first.first && first.skipped.is_some());
    assert!(first.lines.starts_with(b"{"));
    assert!(first.lines.ends_with(b"\n"));

    scratch.append(&file, &record.repeat(300));
    let second = read_appended(&file, &mut cursor, READ_CAP_BYTES).expect("a read");
    assert!(opened::take().1 as u64 <= READ_CAP_BYTES);
    assert!(!second.first && second.skipped.is_some());

    scratch.append(&file, &record.repeat(2));
    let third = read_appended(&file, &mut cursor, READ_CAP_BYTES).expect("a read");
    assert_eq!(opened::take().1, record.len() * 2);
    assert!(third.skipped.is_none());
    assert_eq!(third.lines, record.repeat(2).as_bytes());
}

#[test]
fn a_line_still_being_written_is_left_and_read_whole_the_next_time() {
    let scratch = Scratch::new("unfinished");
    let file = scratch.0.join("session.jsonl");
    let whole = line(json!({"type": "user"}));
    scratch.write(&file, &format!("{whole}{{\"type\":\"us"));
    let mut cursor = Cursor::default();
    let first = read_appended(&file, &mut cursor, READ_CAP_BYTES).expect("a read");
    assert_eq!(first.lines, whole.as_bytes());
    opened::take();

    scratch.append(&file, &format!("er\"}}\n{whole}"));
    let second = read_appended(&file, &mut cursor, READ_CAP_BYTES).expect("a read");
    assert_eq!(opened::take().1, whole.len() * 2);
    assert_eq!(second.lines, whole.repeat(2).as_bytes());
    assert_eq!(
        read_appended(&file, &mut cursor, READ_CAP_BYTES)
            .expect("a read")
            .bytes_read,
        0
    );
}

#[test]
fn missing_files_read_as_unknown_or_none_never_an_error() {
    let plants = plant("missing");
    let mut follower = reading_steps();
    let listed = listed(&plants.repo, "0000-no-such-session");
    let sessions = [(PID, Some(1_700_000_000))];
    let worktrees = [(plants.repo.clone(), "main".to_string())];
    let joined = joined(&listed, &sessions, &worktrees);
    follower.read(&targets(&joined), &plants.homes, &worktrees, plants.now_ms);
    let row = &payload(&rows_of(&joined, &follower))[0];
    assert_eq!(row["subagents"]["status"], "unknown");
    assert_eq!(row.get("model"), None);

    // A session file with no `subagents/` folder: no subagent ran.
    let subagents = plants.session_file.with_extension("").join("subagents");
    fs::remove_dir_all(&subagents).expect("subagents removed");
    let row = &payload(&read_rows(&plants, &mut reading_steps()))[0];
    assert_eq!(
        row["subagents"],
        json!({"status": "read", "running": [], "unknown": 0})
    );

    // No home at all.
    let mut empty = reading_steps();
    empty.read(&targets(&joined), &[], &worktrees, plants.now_ms);
    assert_eq!(
        payload(&rows_of(&joined, &empty))[0]["subagents"]["status"],
        "unknown"
    );
}

/// A foreground subagent gets no task notification: its meta's `finished` ends it, and only a
/// boolean is read there.
#[test]
fn a_meta_that_says_finished_ends_its_subagent_without_a_notification() {
    let plants = plant("finished");
    let subagents = plants.session_file.with_extension("").join("subagents");
    let add = |id: &str, agent_type: &str, finished: Value| {
        plants.scratch.write(
            &subagents.join(format!("agent-{id}.meta.json")),
            &meta(agent_type, json!({ "finished": finished })),
        );
        plants.scratch.write(
            &subagents.join(format!("agent-{id}.jsonl")),
            &tool_use(
                &plants.repo,
                plants.now_ms - 5000,
                "Read",
                json!({"file_path": "a"}),
            ),
        );
    };
    add("h08", "type-h", json!(true));
    add("i09", "type-i", json!(PLANTED));
    add("j10", "type-j", json!(true));
    // A status Atlas does not know would make j10 unknown; its meta says it finished.
    plants.scratch.append(
        &plants.session_file,
        &user_text(&plants.repo, plants.now_ms, &notification("j10", "paused")),
    );
    opened::take();
    let rows = read_rows(&plants, &mut reading_steps());
    let row = &payload(&rows)[0];
    let mut running = running_types(row);
    running.sort();
    assert_eq!(running, ["type-a", "type-c", "type-d", "type-e"]);
    assert_eq!(
        row["subagents"]["unknown"], 2,
        "F, and i09's finished that is no boolean"
    );
    let (paths, _) = opened::take();
    assert!(
        !paths.contains(&subagents.join("agent-h08.jsonl")),
        "a finished subagent's records are not read"
    );
}

#[cfg(unix)]
#[test]
fn a_meta_that_is_a_link_is_not_followed() {
    let plants = plant("link");
    let subagents = plants.session_file.with_extension("").join("subagents");
    let target = plants.scratch.0.join("elsewhere.meta.json");
    plants.scratch.write(&target, &meta("type-h", json!({})));
    std::os::unix::fs::symlink(&target, subagents.join("agent-h08.meta.json")).expect("a link");
    let rows = read_rows(&plants, &mut reading_steps());
    let row = &payload(&rows)[0];
    assert!(!running_types(row).contains(&"type-h".to_string()));
    assert_eq!(row["subagents"]["unknown"], 2);
}

#[test]
fn only_tool_use_blocks_are_counted_and_no_input_is_read() {
    let record = with_blocks(
        json!({"type": "assistant", "message": {"model": "m", "content": "BLOCKS"}}),
        &format!(
            r#"{},{},{{"type":"text","text":{}}},{{"type":"tool_result","content":{}}}"#,
            tool_use_block("Bash", &json!({"command": PLANTED})),
            tool_use_block("mcp__server__run", &json!({"query": PLANTED})),
            json!(PLANTED),
            json!(PLANTED)
        ),
    );
    assert_eq!(
        read_record(record.as_bytes(), false).map(|record| record.tool_uses),
        Some(2)
    );
}

/// Claude Code cuts a text at a UTF-16 unit, which leaves `\ud83d` of an emoji.
#[test]
fn a_record_holding_half_an_emoji_still_tells_its_steps() {
    let block = tool_use_block("Bash", &json!({"command": "echo CUT"})).replace("CUT", r"\ud83d");
    let record = with_blocks(
        json!({"type": "assistant", "message": {"model": "m", "content": "BLOCKS"}}),
        &block,
    );
    let read = read_record(record.as_bytes(), true).expect("a record");
    assert_eq!((read.tool_uses, read.uses.len()), (1, 1));
}

#[test]
fn a_model_of_41_characters_or_none_left_is_no_model() {
    let forty = "m".repeat(MODEL_MAX_CHARS);
    assert_eq!(
        PlainText::model(&forty).map(|model| model.text().len()),
        Some(40)
    );
    assert!(PlainText::model(&format!("{forty}x")).is_none());
    assert!(PlainText::model("\u{7}\u{202E}").is_none());
    assert_eq!(
        PlainText::model("claude-\u{1b}[31mopus\u{202E}")
            .expect("a model")
            .text(),
        "claude-[31mopus"
    );

    let record = |model: &str| {
        json!({"type": "assistant", "message": {"model": model, "content": []}}).to_string()
    };
    let mut file = super::SessionFile::new(PathBuf::from("/nowhere"), &key());
    for model in ["claude-opus-5-5", "<synthetic>"] {
        let read = read_record(record(model).as_bytes(), false).expect("a record");
        file.take(read, now_ms());
    }
    assert_eq!(
        file.model.as_ref().map(PlainText::text),
        Some("claude-opus-5-5")
    );
    let read = read_record(record(&format!("{forty}x")).as_bytes(), false).expect("a record");
    file.take(read, now_ms());
    assert_eq!(file.model, None);
}

fn key() -> super::SessionKey {
    super::SessionKey::from_listed(SESSION_ID).expect("a key")
}

#[test]
fn only_a_notification_of_the_users_own_text_ends_a_subagent() {
    let end = |content: Value, kind: &str| {
        let text = json!({"type": kind, "message": {"content": content}}).to_string();
        read_record(text.as_bytes(), false)
            .and_then(|record| record.task_end)
            .map(|end| (end.id, end.end.is_some()))
    };
    assert_eq!(
        end(json!(notification("a01", "killed")), "user"),
        Some(("a01".to_string(), true))
    );
    assert_eq!(
        end(json!(notification("a01", "paused")), "user"),
        Some(("a01".to_string(), false))
    );
    assert_eq!(
        end(json!(notification("a01", "completed")), "assistant"),
        None
    );
    assert_eq!(
        end(
            json!(format!("see {}", notification("a01", "completed"))),
            "user"
        ),
        None
    );
    assert_eq!(
        end(json!(notification("../../x", "completed")), "user"),
        None
    );
    assert_eq!(
        end(
            json!([{"type": "text", "text": notification("a01", "completed")}]),
            "user"
        ),
        None
    );
}

#[test]
fn a_session_key_names_no_other_folder() {
    for bad in ["", "../x", "a/b", "a b", ".", &"a".repeat(65)] {
        assert!(super::SessionKey::from_listed(bad).is_none(), "{bad:?}");
    }
    assert!(!format!("{:?}", key()).contains(SESSION_ID));
}

#[test]
fn the_folder_name_is_claude_codes_own() {
    assert_eq!(folder_name("/Users/a/dev/x_y.z"), "-Users-a-dev-x-y-z");
    assert_eq!(folder_name("/tmp/작업"), "-tmp---");
    assert_eq!(folder_name("/tmp/🚀"), "-tmp---");
}

#[test]
fn tool_uses_count_per_20_seconds_for_the_last_hour() {
    let now = 10_000 * STEP_MS + 5_000;
    let mut steps = ToolUseSteps::default();
    steps.add(now, now);
    steps.add(now - 1, now);
    steps.add(now - 61 * MINUTE_MS, now);
    steps.add(now + STEP_MS, now);
    for _ in 0..2000 {
        steps.add(now - 30 * MINUTE_MS, now);
    }
    let read = serde_json::to_value(steps.read(now)).expect("steps serialize");
    assert_eq!(
        read,
        json!([
            {"atMs": (now - 30 * MINUTE_MS).div_euclid(STEP_MS) * STEP_MS, "count": STEP_COUNT_CAP},
            {"atMs": now.div_euclid(STEP_MS) * STEP_MS, "count": 2}
        ])
    );
    assert_eq!(steps.read(now + 61 * MINUTE_MS), vec![]);
}

fn subagent_run<'a>(row: &'a Value, kind: &str) -> &'a Value {
    row["subagents"]["running"]
        .as_array()
        .and_then(|runs| runs.iter().find(|run| run["type"] == kind))
        .expect("that subagent")
}

fn step_words(step: &Value) -> Vec<String> {
    step["line"]["words"]
        .as_array()
        .expect("words")
        .iter()
        .map(|word| word.as_str().expect("a word").to_string())
        .collect()
}

/// Acceptance criterion 1 and question 1 of the spec: each step's tool, line, times and failed
/// mark; a subagent's number, task and steps.
#[test]
fn the_planted_steps_read_with_their_times_and_failed_mark() {
    let plants = plant("steps");
    let rows = read_rows(&plants, &mut reading_steps());
    let row = &payload(&rows)[0];
    let recent = row["steps"]["recent"].as_array().expect("recent steps");
    let tools: Vec<&str> = recent
        .iter()
        .filter_map(|step| step["tool"].as_str())
        .collect();
    assert_eq!(tools, ["Agent", "Write", "Bash"]);
    assert_eq!(step_words(&recent[0]), ["type-a"]);
    assert_eq!(recent[0]["line"]["description"], "Survey the map");
    assert_eq!(
        step_words(&recent[1]),
        ["src/lib.rs"],
        "a file by its path in the folder"
    );
    assert_eq!(recent[1]["line"]["full"], Value::Null);
    let bash = &recent[2];
    assert_eq!(
        step_words(bash),
        ["git", "status"],
        "the lead-in assignment is dropped"
    );
    assert_eq!(bash["line"]["description"], "Show status");
    assert_eq!(bash["line"]["full"], "API_TOKEN=•••• git status");
    assert_eq!(bash["failed"], true);
    let started = bash["startedAtMs"].as_i64().expect("a start");
    let ended = bash["endedAtMs"].as_i64().expect("an end");
    assert!(
        ended >= started && ended - started <= 1000,
        "{started} {ended}"
    );
    assert_eq!(
        recent[0]["endedAtMs"],
        Value::Null,
        "no result: still running"
    );
    assert_eq!(row["steps"]["question"], Value::Null);
    assert_eq!(row["steps"]["background"], json!([]));

    let a = subagent_run(row, "type-a");
    assert_eq!(a["task"], "Find the cause");
    let sub_steps = a["steps"]["recent"].as_array().expect("its steps");
    assert_eq!(step_words(&sub_steps[0]), ["src/a.rs"]);
    assert_eq!(
        step_words(&sub_steps[1]),
        ["fn main"],
        "a pattern is one word"
    );
    assert_eq!(
        a["steps"]["question"],
        Value::Null,
        "a subagent asks no question"
    );
    assert_eq!(subagent_run(row, "type-e")["task"], "Second task");

    let mut numbers: Vec<i64> = row["subagents"]["running"]
        .as_array()
        .expect("runs")
        .iter()
        .filter_map(|run| run["number"].as_i64())
        .collect();
    numbers.sort_unstable();
    numbers.dedup();
    assert_eq!(numbers.len(), 4, "each running subagent its own number");
    assert!(
        numbers.iter().all(|number| (1..=6).contains(number)),
        "{numbers:?}"
    );
}

#[test]
fn a_subagents_number_is_its_start_order_and_never_changes() {
    let plants = plant("numbers");
    let mut follower = reading_steps();
    let first = payload(&read_rows(&plants, &mut follower));
    let number_of = |rows: &Value, kind: &str| subagent_run(&rows[0], kind)["number"].clone();
    let subagents = plants.session_file.with_extension("").join("subagents");
    std::thread::sleep(Duration::from_millis(20));
    plants.scratch.write(
        &subagents.join("agent-h08.meta.json"),
        &meta("type-h", json!({})),
    );
    plants.scratch.write(
        &subagents.join("agent-h08.jsonl"),
        &tool_use(
            &plants.repo,
            plants.now_ms,
            "Read",
            json!({"file_path": "x"}),
        ),
    );
    let second = payload(&read_rows(&plants, &mut follower));
    for kind in ["type-a", "type-c", "type-d", "type-e"] {
        assert_eq!(number_of(&first, kind), number_of(&second, kind), "{kind}");
    }
    assert_eq!(
        number_of(&second, "type-h"),
        7,
        "the seventh subagent of the session"
    );
}

/// Acceptance criterion 7: with the switch off no step is read, and switching it off forgets
/// every step held.
#[test]
fn with_the_steps_read_off_no_step_is_read() {
    let plants = plant("steps-off");
    let mut follower = reading_steps();
    let on = payload(&read_rows(&plants, &mut follower));
    assert!(on[0].get("steps").is_some());

    assert!(follower.set_steps(false));
    assert!(
        !follower.set_steps(false),
        "the same choice again changes nothing"
    );
    let off = payload(&read_rows(&plants, &mut follower));
    let text = off.to_string();
    let row = &off[0];
    assert!(row.get("steps").is_none());
    for run in row["subagents"]["running"].as_array().expect("runs") {
        assert!(
            run.get("steps").is_none() && run.get("task").is_none(),
            "{run}"
        );
        assert!(run["number"].as_i64().is_some(), "a number needs no step");
    }
    for word in [
        "Survey the map",
        "git status",
        "src/lib.rs",
        "Show status",
        "Find the cause",
        "fn main",
        "Bash",
    ] {
        assert!(
            !text.contains(word),
            "{word} read with the switch off: {text}"
        );
    }

    let line = tool_use(
        &plants.repo,
        plants.now_ms,
        "Bash",
        json!({"command": "ls", "description": "x"}),
    );
    let record = read_record(line.as_bytes(), false).expect("a record");
    assert_eq!(record.tool_uses, 1, "still counted");
    assert!(record.uses.is_empty(), "no tool name or input read");
    let result = tool_result(&plants.repo, plants.now_ms, "toolu_x", true);
    assert!(
        read_record(result.as_bytes(), false)
            .expect("a record")
            .results
            .is_empty()
    );
}

/// Acceptance criterion 7, and "no string says a test passed": only Atlas's own words and the
/// fields of the closed list reach a payload.
#[test]
fn no_result_message_or_written_content_reaches_the_steps() {
    let plants = plant("steps-leak");
    let id = tool_use_id("Bash", &json!({"command": "cargo test"}));
    let result = line(json!({
        "type": "user", "cwd": plants.repo, "timestamp": stamp(plants.now_ms),
        "message": {"role": "user", "content": [{
            "type": "tool_result", "tool_use_id": id,
            "content": [{"type": "text", "text": "test result: ok. 13 passed"}]
        }]},
        "toolUseResult": {"stdout": "13 passed"}
    }));
    plants.scratch.append(
        &plants.session_file,
        &(tool_use(
            &plants.repo,
            plants.now_ms - 900,
            "Bash",
            json!({"command": "cargo test"}),
        ) + &result),
    );
    let rows = read_rows(&plants, &mut reading_steps());
    let text = format!("{} {rows:?}", payload(&rows));
    assert!(!text.contains("passed"), "{text}");
    assert!(!text.contains(PLANTED), "{text}");
}

/// Review: a subagent's task, written by the agent that started it, is masked like a command.
#[test]
fn a_secret_in_a_subagents_task_is_masked() {
    let plants = plant("task-secret");
    let meta_file = plants
        .session_file
        .with_extension("")
        .join("subagents")
        .join("agent-e05.meta.json");
    std::fs::write(
        &meta_file,
        meta("type-e", json!({"description": "Rotate API_TOKEN=marker"})),
    )
    .expect("the meta");
    let rows = read_rows(&plants, &mut reading_steps());
    let row = &payload(&rows)[0];
    assert_eq!(subagent_run(row, "type-e")["task"], "Rotate API_TOKEN=••••");
    assert!(!row.to_string().contains("marker"));
}

mod steps_lease {
    use serde_json::Value;

    use super::super::super::{Reader, SessionRow};
    use super::{Plants, SESSION_ID};
    use super::{SESSIONS, joined, listed, payload, plant, read_at, rows_of};

    /// The rows an ask gets: with steps only for a steps ask.
    fn answer(plants: &Plants, reader: &Reader, steps_ask: bool) -> Value {
        let listed = listed(&plants.repo, SESSION_ID);
        let worktrees = [(plants.repo.clone(), "main".to_string())];
        let rows = rows_of(&joined(&listed, &SESSIONS, &worktrees), &reader.follower);
        let rows: Vec<SessionRow> = if steps_ask {
            rows
        } else {
            rows.into_iter().map(SessionRow::without_steps).collect()
        };
        payload(&rows)[0].clone()
    }

    fn has_steps(row: &Value) -> bool {
        row.get("steps").is_some()
            || row["subagents"]["running"]
                .as_array()
                .is_some_and(|runs| runs.iter().any(|run| run.get("steps").is_some()))
    }

    /// Running and the rail's Needs you count asking in turn every 2 s: the lease holds, the
    /// cursors and counts stay, and no file is read again from its tail.
    #[test]
    fn alternating_asks_keep_the_cursors_and_only_a_steps_ask_gets_steps() {
        let plants = plant("lease-alternate");
        let mut reader = Reader::switched_on();
        assert_eq!(reader.steps_for_ask(Some(&plants.repo)), (true, true));
        assert!(read_at(&plants, &mut reader.follower, plants.now_ms));
        let counts = answer(&plants, &reader, true)["toolUses"].clone();
        for ask in 1..60u64 {
            let steps_ask = ask % 2 == 0;
            assert_eq!(
                reader.steps_for_ask(steps_ask.then_some(plants.repo.as_path())),
                (true, false),
                "ask {ask}"
            );
            assert!(
                !read_at(&plants, &mut reader.follower, plants.now_ms),
                "ask {ask}: the cursors held, nothing read again"
            );
            let row = answer(&plants, &reader, steps_ask);
            assert_eq!(has_steps(&row), steps_ask, "ask {ask}");
            assert_eq!(row["toolUses"], counts, "ask {ask}");
            assert!(row["subagents"]["running"].as_array().is_some_and(|runs| {
                runs.iter()
                    .all(|run| run.get("task").is_some() == steps_ask)
            }));
        }
    }

    /// What the lease does 10 s after the last steps ask, whether another ask came or none.
    #[test]
    fn the_lease_ending_drops_the_steps_with_no_ask_at_all() {
        let plants = plant("lease-ends");
        let mut reader = Reader::switched_on();
        reader.steps_for_ask(Some(&plants.repo));
        read_at(&plants, &mut reader.follower, plants.now_ms);
        assert!(has_steps(&answer(&plants, &reader, true)));
        let serial = reader.serial;
        assert_eq!(reader.steps_for_ask(None), (true, false));
        reader.end_steps();
        assert_eq!(reader.serial, serial + 1);
        assert!(!has_steps(&answer(&plants, &reader, true)), "nothing held");
        assert_eq!(
            reader.steps_for_ask(None),
            (false, true),
            "the counts are read again at once"
        );
        read_at(&plants, &mut reader.follower, plants.now_ms);
        assert!(
            !has_steps(&answer(&plants, &reader, true)),
            "read without steps"
        );
        assert_eq!(
            reader.steps_for_ask(Some(&plants.repo)),
            (true, true),
            "a steps ask renews it"
        );
    }

    /// The switch going off drops every step held at once, lease or not.
    #[test]
    fn the_switch_going_off_drops_the_steps_at_once() {
        let plants = plant("lease-switch");
        let mut reader = Reader::switched_on();
        reader.steps_for_ask(Some(&plants.repo));
        read_at(&plants, &mut reader.follower, plants.now_ms);
        assert!(has_steps(&answer(&plants, &reader, true)));
        reader.switch_steps(false);
        assert!(
            !has_steps(&answer(&plants, &reader, true)),
            "dropped at once"
        );
        assert_eq!(
            reader.steps_for_ask(Some(&plants.repo)),
            (false, true),
            "a steps ask cannot turn it back on"
        );
        reader.switch_steps(true);
        assert_eq!(reader.steps_for_ask(Some(&plants.repo)), (true, true));
    }

    /// Your turn asks without steps on its own clock and may be the one that reads the files each
    /// time; the steps ask after it, with no file due, still answers what was read.
    #[test]
    fn a_steps_ask_answers_the_trail_when_another_ask_read_the_files() {
        use crate::agent_sessions::{READER, held_list::ListRead, sessions_read};
        use crate::step_trail;
        use agents_at_work::agent_processes::AgentProcess;
        use machine_facts::AgentTool;
        let plants = plant("trail-starved");
        plants
            .scratch
            .write(&plants.repo.join(".git/HEAD"), "ref: refs/heads/main\n");
        for folder in ["objects", "refs"] {
            std::fs::create_dir_all(plants.repo.join(".git").join(folder)).expect("folder");
        }
        let process = AgentProcess {
            pid: super::PID,
            tool: AgentTool::ClaudeCode,
            started_at: SESSIONS[0].1,
            folder: plants.repo.clone(),
            stands_here: true,
            terminal: None,
        };
        let mut guard = READER.lock().expect("the reader");
        let reader = guard.insert(Reader::switched_on());
        let now = std::time::Instant::now();
        reader.take(ListRead::of_one_home(listed(&plants.repo, SESSION_ID)));
        assert!(reader.pace.take_turn(now, &SESSIONS));
        reader.pace.read_ended(now);
        reader.steps_for_ask(Some(&plants.repo));
        read_at(&plants, &mut reader.follower, plants.now_ms);
        reader.records_pace.read_at(now);
        drop(guard);
        let ask = |steps| {
            sessions_read(
                &crate::agent_sessions::Folders {
                    root: Some(plants.repo.clone()),
                    ..crate::agent_sessions::Folders::default()
                },
                Some(std::slice::from_ref(&process)),
                &plants.repo,
                None,
                steps,
            )
        };
        assert!(ask(false).is_some());
        assert!(step_trail::read(&plants.repo, None).is_none());
        assert!(ask(true).is_some());
        let read = step_trail::read(&plants.repo, None).expect("a trail");
        assert_eq!(read.hands.len(), 5);
    }

    /// Review: the lease never ends while another repository's Monitor keeps asking.
    #[test]
    fn a_steps_ask_for_another_repository_drops_what_was_held_of_the_first() {
        let plants = plant("other-root");
        let other = plants.repo.with_file_name("other");
        let mut reader = Reader::switched_on();
        reader.steps_for_ask(Some(&plants.repo));
        read_at(&plants, &mut reader.follower, plants.now_ms);
        assert!(
            !reader
                .follower
                .known_hands(&super::key(), super::PID)
                .is_empty()
        );
        assert!(reader.reads_steps_elsewhere(&other));
        assert!(!reader.reads_steps_elsewhere(&plants.repo));
        assert_eq!(reader.steps_for_ask(Some(&other)), (true, true));
        assert!(
            reader
                .follower
                .known_hands(&super::key(), super::PID)
                .is_empty()
        );
        assert!(!has_steps(&answer(&plants, &reader, true)));
    }

    /// What the person and the agent said comes out only for an ask that names the session, of the
    /// repository it stands in, while the list's switch is on; and it goes with that ask.
    #[test]
    fn the_last_words_are_of_the_named_session_alone_and_go_with_its_ask() {
        use super::line;
        use crate::agent_sessions::held_list::ListRead;
        use crate::last_words::LastWords;
        use serde_json::json;
        let plants = plant("words");
        let talk = [
            json!({"type": "user", "origin": {"kind": "human"}, "message": {"content": "my request"}}),
            json!({"type": "assistant", "message": {"stop_reason": "end_turn",
                "content": [{"type": "text", "text": "its answer"}]}}),
        ];
        for record in talk {
            plants.scratch.append(&plants.session_file, &line(record));
        }
        let mut reader = Reader::switched_on();
        reader.take(ListRead::of_one_home(listed(&plants.repo, SESSION_ID)));
        let here = [(plants.repo.clone(), "main".to_string())];
        assert_eq!(
            reader.last_words(super::PID, &here),
            LastWords::NotRead,
            "its file is not known to be its own yet"
        );
        read_at(&plants, &mut reader.follower, plants.now_ms);
        let LastWords::Read {
            request,
            answer: said,
        } = reader.last_words(super::PID, &here)
        else {
            panic!("not read");
        };
        assert_eq!(request.expect("a request").text, "my request");
        assert_eq!(said.expect("an answer").text, "its answer");
        let rows = serde_json::to_string(&answer(&plants, &reader, true)).expect("JSON");
        assert!(!rows.contains("my request") && !rows.contains("its answer"));

        let elsewhere = [(plants.repo.join("none"), "main".to_string())];
        for (pid, folders) in [(super::PID + 1, &here), (super::PID, &elsewhere)] {
            assert_eq!(reader.last_words(pid, folders), LastWords::NotRead);
            assert!(reader.words.is_none(), "what was held of the other went");
            assert!(matches!(
                reader.last_words(super::PID, &here),
                LastWords::Read { .. }
            ));
        }
        reader.list_switch = crate::agent_sessions::Switch::Off;
        assert_eq!(reader.last_words(super::PID, &here), LastWords::NotRead);
        assert!(reader.words.is_none());
    }

    /// With a page that asks nothing more, the lease's own end empties the reader and the trail.
    #[test]
    fn the_lease_ending_with_no_ask_empties_the_trail() {
        use crate::agent_sessions::{READER, end_steps, end_words, known_hands};
        use crate::step_trail;
        let plants = plant("lease-trail");
        let listed = listed(&plants.repo, SESSION_ID);
        let worktrees = [(plants.repo.clone(), "main".to_string())];
        let hold = || {
            let mut guard = READER.lock().expect("the reader");
            let reader = guard.insert(Reader::switched_on());
            assert_eq!(reader.steps_for_ask(Some(&plants.repo)), (true, true));
            read_at(&plants, &mut reader.follower, plants.now_ms);
            reader.words = Some(super::super::words::WordsFile::of(&plants.session_file));
            let joined = joined(&listed, &SESSIONS, &worktrees);
            step_trail::publish(
                &plants.repo,
                known_hands(&joined, &reader.follower),
                plants.now_ms,
            );
            drop(guard);
            let read = step_trail::read(&plants.repo, None).expect("a trail");
            assert!(!read.hands.is_empty());
        };
        let holds_none = || {
            let guard = READER.lock().expect("the reader");
            let reader = guard.as_ref().expect("a reader");
            let hands = reader.follower.known_hands(&super::key(), super::PID);
            hands.is_empty() && step_trail::read(&plants.repo, None).is_none()
        };
        hold();
        let reading = READER.lock().expect("the reader");
        assert!(!end_steps(), "it waits on no read");
        drop(reading);
        let holds_words = || {
            READER
                .lock()
                .expect("the reader")
                .as_ref()
                .is_some_and(|reader| reader.words.is_some())
        };
        assert!(end_steps());
        assert!(holds_none());
        hold();
        let reading = READER.lock().expect("the reader");
        assert!(!end_words(), "it waits on no read");
        drop(reading);
        assert!(end_words());
        assert!(!holds_words(), "gone while the steps are still asked for");
        assert!(!holds_none(), "the steps stay");
        hold();
        crate::agent_sessions::forget_last_words();
        assert!(
            !holds_words(),
            "closing the session lets go of its words at once"
        );
        crate::agent_sessions::set_steps_read(false);
        assert!(holds_none(), "the switch going off does the same");
    }
}

/// The session's own file as the follower holds it.
fn lead(follower: &Follower) -> &super::SessionFile {
    follower
        .sessions
        .values()
        .flat_map(|followed| &followed.files)
        .find(|file| file.verdict == super::Verdict::Accepted)
        .expect("the session's file")
}

fn read_until_covered(plants: &Plants, follower: &mut Follower) -> Vec<usize> {
    let mut reads = vec![];
    opened::take();
    loop {
        read_at(plants, follower, plants.now_ms);
        let bytes = opened::take().1;
        if bytes == 0 {
            return reads;
        }
        reads.push(bytes);
        assert!(reads.len() < 20, "it ends: {reads:?}");
    }
}

/// Acceptance criterion 4: a first read goes back, 2 MiB at a time and 8 MiB in all, and what is
/// known starts at the oldest step it reached.
#[test]
fn the_first_reads_of_a_60_mb_file_take_8_mib_at_most_and_2_mib_each() {
    let plants = plant("sixty");
    let steps = 100;
    let filler = line(json!({"type": "user", "message": {"content": PLANTED.repeat(6_000)}}));
    let mut tail = String::from("\n");
    for index in 0..steps {
        let at_ms = plants.now_ms - (steps - index) * 5000;
        tail += &tool_use(
            &plants.repo,
            at_ms,
            "Read",
            json!({"file_path": format!("f{index}")}),
        );
        tail += &filler;
    }
    let file = fs::File::create(&plants.session_file).expect("file");
    file.set_len(60_000_000 - tail.len() as u64)
        .expect("a long start");
    plants.scratch.append(&plants.session_file, &tail);

    let mut follower = reading_steps();
    let reads = read_until_covered(&plants, &mut follower);
    let mib = 1024 * 1024;
    assert!(reads.iter().all(|bytes| *bytes <= 2 * mib), "{reads:?}");
    let all: usize = reads.iter().sum();
    assert!(all <= 8 * mib && all > 7 * mib, "{reads:?}");

    let lead = lead(&follower);
    let starts = lead.file.trail.starts();
    assert_eq!(lead.file.known_from_ms(), starts.first().copied());
    assert_eq!(starts.last(), Some(&((plants.now_ms - 5000) / 1000 * 1000)));
    assert!(starts.len() > 60 && starts.len() < usize::try_from(steps).expect("a count"));
    assert!(
        starts.is_sorted(),
        "steps found later stand before the ones read first"
    );
}

/// Once all of a session's last 15 minutes are covered, a later stretch gets its own 8 MiB.
#[test]
fn a_session_covered_again_has_the_whole_allowance_again() {
    let plants = plant("allowance");
    let mut follower = reading_steps();
    let taken = |follower: &Follower| {
        let session = follower.sessions.values().next().expect("the session");
        session.first_reads_bytes
    };
    let filler = line(json!({"type": "user", "message": {"content": "p".repeat(10_000)}}));
    let stretch = |at_ms: i64, lines: usize| {
        let step = tool_use(&plants.repo, at_ms, "Read", json!({"file_path": "x"}));
        step.clone() + &filler.repeat(lines) + &step
    };
    read_at(&plants, &mut follower, plants.now_ms);
    for round in 1..=6 {
        let at_ms = plants.now_ms + round * 1000;
        plants
            .scratch
            .append(&plants.session_file, &stretch(at_ms, 180));
        read_at(&plants, &mut follower, at_ms);
        assert_eq!(lead(&follower).file.known_from_ms(), None, "round {round}");
        assert_eq!(taken(&follower), 0);
    }

    let at_ms = plants.now_ms + 10_000;
    plants
        .scratch
        .append(&plants.session_file, &stretch(at_ms, 1000));
    for _ in 0..8 {
        read_at(&plants, &mut follower, at_ms);
    }
    assert!(
        taken(&follower) > 7 * 1024 * 1024,
        "given up: none is added"
    );
    read_at(&plants, &mut follower, at_ms + 16 * MINUTE_MS);
    assert_eq!(taken(&follower), 0, "what is missing is too old to matter");
}

/// What the deeper stretch holds is reduced like the rest: an end found there ends its subagent,
/// a result found first ends the step found after it, and no planted text comes along.
#[test]
fn a_deeper_stretch_gives_steps_and_ends_and_no_planted_text() {
    let plants = plant("deeper");
    let filler = line(
        json!({"type": "user", "cwd": plants.repo, "message": {"content": PLANTED.repeat(1000)}}),
    );
    let command =
        json!({"command": format!("API_TOKEN={PLANTED} cat src/a.rs"), "description": "Show it"});
    let started_ms = plants.now_ms - 10 * MINUTE_MS;
    let records = tool_use(
        &plants.repo,
        started_ms - MINUTE_MS,
        "Write",
        json!({"file_path": "b.rs", "content": PLANTED}),
    ) + &user_text(&plants.repo, started_ms, &notification("a01", "completed"))
        + &tool_use(&plants.repo, started_ms, "Bash", command.clone())
        + &filler.repeat(40)
        + &tool_result(
            &plants.repo,
            started_ms + 3000,
            &tool_use_id("Bash", &command),
            false,
        )
        + &filler.repeat(40);
    plants.scratch.write(&plants.session_file, &records);
    let mut follower = reading_steps();
    read_until_covered(&plants, &mut follower);
    let rows = read_rows(&plants, &mut follower);

    let row = &payload(&rows)[0];
    let recent = row["steps"]["recent"].as_array().expect("steps");
    assert_eq!(step_words(&recent[1]), ["cat", "src/a.rs"]);
    assert_eq!(
        recent[1]["endedAtMs"].as_i64().map(|ms| ms / 1000),
        Some((started_ms + 3000) / 1000)
    );
    assert!(!running_types(row).contains(&"type-a".to_string()), "{row}");
    assert_eq!(
        row["subagents"]["unknown"], 1,
        "F alone: the file was read to its start"
    );
    let text = format!("{row} {rows:?}");
    assert!(!text.contains(PLANTED), "{text}");
    assert_eq!(step_words(&recent[0]), ["b.rs"]);

    opened::take();
    read_at(&plants, &mut follower, plants.now_ms);
    assert_eq!(opened::take().1, 0, "nothing is read twice");
}

/// More than one read's worth appended between two reads is read back too, between what was known
/// and what is new.
#[test]
fn a_stretch_an_onward_read_passed_over_is_read_back_into_its_place() {
    let plants = plant("passed-over");
    let mut follower = reading_steps();
    read_at(&plants, &mut follower, plants.now_ms);
    let before = lead(&follower).file.trail.starts();
    let filler = line(json!({"type": "user", "message": {"content": "p".repeat(10_000)}}));
    let later = |offset: i64, name: &str| {
        tool_use(
            &plants.repo,
            plants.now_ms + offset,
            "Read",
            json!({"file_path": name}),
        )
    };
    let added = later(1000, "x") + &filler.repeat(40) + &later(2000, "y");
    plants.scratch.append(&plants.session_file, &added);
    read_at(&plants, &mut follower, plants.now_ms + 3000);
    let lead = lead(&follower);
    let after = lead.file.trail.starts();
    assert_eq!(after.len(), before.len() + 2);
    assert!(after.starts_with(&before) && after.is_sorted());
    assert_eq!(
        lead.file.known_from_ms(),
        None,
        "known from the file's start again"
    );
}

/// Two hands of one session share its reads, and a line longer than a read is taken whole.
#[test]
fn a_subagent_reads_back_beside_its_session_and_past_a_long_line() {
    let plants = plant("beside");
    let long = line(json!({"type": "user", "message": {"content": "p".repeat(700_000)}}))
        + &user_text(&plants.repo, plants.now_ms - MINUTE_MS, "p");
    let first = |name: &str| {
        tool_use(
            &plants.repo,
            plants.now_ms - 5 * MINUTE_MS,
            "Read",
            json!({"file_path": name}),
        )
    };
    let subagent = plants
        .session_file
        .with_extension("")
        .join("subagents/agent-a01.jsonl");
    plants
        .scratch
        .write(&plants.session_file, &(first("lead.rs") + &long));
    plants.scratch.write(&subagent, &(first("sub.rs") + &long));
    set_modified(&subagent, plants.now_ms);
    let mut follower = reading_steps();
    read_until_covered(&plants, &mut follower);
    let row = &payload(&read_rows(&plants, &mut follower))[0];
    assert_eq!(step_words(&row["steps"]["recent"][0]), ["lead.rs"]);
    let steps = &subagent_run(row, "type-a")["steps"]["recent"];
    assert_eq!(step_words(&steps[0]), ["sub.rs"]);
}

#[test]
fn a_read_back_takes_each_whole_line_once_newest_first() {
    let scratch = Scratch::new("back");
    let file = scratch.0.join("long.jsonl");
    let records: Vec<String> = (0..900)
        .map(|index| line(json!({"n": index, "pad": "x".repeat(1000)})))
        .collect();
    scratch.write(&file, &records.concat());
    let mut cursor = Cursor::default();
    let first = read_appended(&file, &mut cursor, READ_CAP_BYTES).expect("a read");
    let mut skipped = first.skipped.expect("a stretch passed over");
    let mut read = first.lines;
    while !skipped.is_empty() {
        let back = read_back(&file, &cursor, &mut skipped, u64::MAX).expect("a read");
        assert!(back.bytes_read <= READ_CAP_BYTES);
        read = [back.lines, read].concat();
    }
    assert!(
        read == records.concat().as_bytes(),
        "each line once, in order"
    );

    let mut skipped = 0..records.concat().len() as u64;
    let none = read_back(&file, &cursor, &mut skipped, 500).expect("a read");
    assert!(none.lines.is_empty() && skipped.end == records.concat().len() as u64);
    fs::remove_file(&file).expect("removed");
    scratch.write(&file, &records.concat());
    assert!(
        read_back(&file, &cursor, &mut skipped, u64::MAX).is_none(),
        "another file in its place"
    );
}

/// 5,000 steps in all: the oldest leave wherever they are, and what is known moves with them.
#[test]
fn all_sessions_together_hold_at_most_5000_steps() {
    let plants = plant("all-steps");
    let subagents = plants.session_file.with_extension("").join("subagents");
    for agent in 0..30 {
        let id = format!("s{agent:02}");
        plants.scratch.write(
            &subagents.join(format!("agent-{id}.meta.json")),
            &meta("type-s", json!({})),
        );
        let records: String = (0_i64..)
            .take(STEPS_KEPT)
            .map(|step| {
                let at_ms = plants.now_ms - (800 - step * 4) * 1000 + agent;
                let input = json!({"file_path": format!("f{step}")});
                line(
                    json!({"type": "assistant", "cwd": plants.repo, "timestamp": stamp(at_ms),
                    "message": {"content": [{"type": "tool_use", "id": format!("toolu_{step}"),
                        "name": "Read", "input": input}]}}),
                )
            })
            .collect();
        plants
            .scratch
            .write(&subagents.join(format!("agent-{id}.jsonl")), &records);
    }
    let mut follower = reading_steps();
    read_until_covered(&plants, &mut follower);
    let trails: Vec<Vec<i64>> = follower
        .sessions
        .values()
        .flat_map(super::Followed::file_reads_held)
        .map(|file| file.trail.starts())
        .collect();
    let held: usize = trails.iter().map(Vec::len).sum();
    assert!(
        held <= super::ALL_STEPS_KEPT && held > super::ALL_STEPS_KEPT - 100,
        "{held}"
    );
    let cut = follower
        .sessions
        .values()
        .flat_map(super::Followed::file_reads_held)
        .filter_map(|file| file.trail.cut_ms())
        .max();
    assert!(
        cut.is_some_and(|cut| cut < plants.now_ms - 600_000),
        "the oldest left"
    );

    follower.set_steps(false);
    assert!(
        follower.sessions.is_empty(),
        "nothing held with the switch off"
    );
}

/// Acceptance criterion 4, from the files to the page's answer: a session and its subagents, and
/// nothing planted, no whole command and no tool-use id.
#[test]
fn a_trail_answers_each_hand_and_carries_nothing_planted() {
    use crate::step_trail::Held;
    let plants = plant("trail");
    let input = json!({"command": "cat src/lib.rs notes.txt", "description": "Show it"});
    plants.scratch.append(
        &plants.session_file,
        &(tool_use(&plants.repo, plants.now_ms - 400, "Bash", input.clone())
            + &tool_result(
                &plants.repo,
                plants.now_ms,
                &tool_use_id("Bash", &input),
                false,
            )),
    );
    let mut follower = reading_steps();
    read_at(&plants, &mut follower, plants.now_ms);
    let hands = follower.known_hands(&key(), PID);
    assert_eq!(hands.len(), 5, "the lead and the four running");
    let mut held = Held::new();
    held.publish(&plants.repo, hands, plants.now_ms);
    let read = held.read(&plants.repo, None).expect("a trail");
    let text = format!(
        "{} {read:?}",
        serde_json::to_string(&read).expect("serializes")
    );
    for secret in [PLANTED, SESSION_ID, "toolu_", "full"] {
        assert!(!text.contains(secret), "{secret} reached {text}");
    }
    assert!(
        !text.contains(&*plants.scratch.0.to_string_lossy()),
        "{text}"
    );
    let lead = serde_json::to_value(&read.hands[0]).expect("serializes");
    assert_eq!(lead["subagent"], Value::Null);
    let last = lead["steps"]
        .as_array()
        .and_then(|steps| steps.last())
        .expect("a step");
    assert_eq!(
        last["line"]["words"],
        json!(["cat", "src/lib.rs", "notes.txt"])
    );
    let printed = format!("{:?}", follower.known_hands(&key(), PID));
    assert!(
        !printed.contains("lib.rs") && !printed.contains("git"),
        "{printed}"
    );
}
