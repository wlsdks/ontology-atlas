use std::fs;
use std::io::Write as _;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use serde_json::{json, Value};

use super::super::parse::{parse_sessions, ListedSession};
use super::super::plain_text::{PlainText, MODEL_MAX_CHARS};
use super::super::{joined, rows, targets, SessionRow};
use super::homes::folder_name;
use super::records::{read_record, WithDetail, WithoutDetail};
use super::steps::{ToolUseSteps, STEP_COUNT_CAP, STEP_MS};
use super::tail::{opened, read_appended, Cursor, READ_CAP_BYTES};
use super::Follower;

const PLANTED: &str = "ATLAS_PLANTED_7f3c";
const SESSION_ID: &str = "5e551d0f-0b7a-4c1e-9e6d-sessionid";
const PID: u32 = 41;
const MINUTE_MS: i64 = 60_000;

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(SystemTime::UNIX_EPOCH)
        .expect("a clock after 1970")
        .as_millis() as i64
}

fn stamp(ms: i64) -> String {
    crate::rfc3339::Timestamp::from_unix_seconds(ms.div_euclid(1000))
        .expect("a time")
        .to_text()
}

fn line(value: Value) -> String {
    format!("{value}\n")
}

/// A tool-use block with its keys in Claude Code's order (`serde_json` here sorts an object's
/// keys, and `name` must come before `input`).
fn tool_use_block(name: &str, input: &Value) -> String {
    format!(
        r#"{{"type":"tool_use","id":{},"name":{},"input":{input},"caller":{{"type":"direct"}}}}"#,
        json!(PLANTED),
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
    format!("<task-notification>\n<task-id>{id}</task-id>\n<status>{status}</status>\n<summary>{PLANTED}</summary>\n</task-notification>")
}

struct Scratch(PathBuf);

impl Scratch {
    fn new(name: &str) -> Self {
        let dir =
            std::env::temp_dir().join(format!("atlas-session-files-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("scratch folder");
        Self(fs::canonicalize(&dir).expect("scratch path"))
    }

    fn write(&self, path: &Path, text: &str) {
        fs::create_dir_all(path.parent().expect("a parent")).expect("folder");
        fs::write(path, text).expect("file");
    }

    fn append(&self, path: &Path, text: &str) {
        let mut file = fs::OpenOptions::new()
            .append(true)
            .open(path)
            .expect("file to append to");
        file.write_all(text.as_bytes()).expect("appended");
    }
}

impl Drop for Scratch {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn set_modified(path: &Path, at_ms: i64) {
    let file = fs::OpenOptions::new()
        .append(true)
        .open(path)
        .expect("file");
    file.set_modified(SystemTime::UNIX_EPOCH + Duration::from_millis(at_ms as u64))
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
        "agentType": agent_type, "description": PLANTED, "isBuiltIn": false,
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
        json!({"description": PLANTED, "prompt": PLANTED, "subagent_type": "type-a"}),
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
    transcript += &tool_use(
        &repo,
        now_ms - 1000,
        "Bash",
        json!({"command": "git status", "description": PLANTED}),
    );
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
            json!({"file_path": PLANTED}),
        ) + &tool_use(&repo, last_ms, "Grep", json!({"pattern": PLANTED}));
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
        json!({"description": PLANTED}),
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

fn read_rows(plants: &Plants, follower: &mut Follower, keep_live: bool) -> Vec<SessionRow> {
    let listed = listed(&plants.repo, SESSION_ID);
    let sessions = [(PID, Some(1_700_000_000))];
    let worktrees = [(plants.repo.clone(), "main".to_string())];
    let joined = joined(&listed, &sessions, &worktrees);
    follower.read(
        &targets(&joined),
        &plants.homes,
        &worktrees,
        keep_live,
        plants.now_ms,
    );
    rows(&joined, follower)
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
    let rows = read_rows(&plants, &mut Follower::default(), true);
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
    assert_eq!(row["live"], json!({"tool": "Bash", "detail": "git status"}));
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
    assert!(paths
        .iter()
        .all(|path| !path.starts_with(&plants.other_subagents)));
}

#[test]
fn no_planted_string_session_id_or_path_reaches_a_payload_or_its_debug_form() {
    let plants = plant("leak");
    let mut follower = Follower::default();
    let rows = read_rows(&plants, &mut follower, true);
    let text = format!("{} {rows:?}", payload(&rows));
    for secret in [
        PLANTED,
        SESSION_ID,
        &plants.scratch.0.to_string_lossy(),
        "x_y",
        "x-y",
        "dot-claude",
        "a01",
    ] {
        assert!(!text.contains(secret), "{secret} reached {text}");
    }
}

#[test]
fn a_second_read_takes_only_the_bytes_appended_since() {
    let plants = plant("onward");
    let mut follower = Follower::default();
    read_rows(&plants, &mut follower, true);
    opened::take();

    let added = tool_use(
        &plants.repo,
        plants.now_ms,
        "Grep",
        json!({"pattern": "fn main"}),
    );
    plants.scratch.append(&plants.session_file, &added);
    let rows = read_rows(&plants, &mut follower, true);
    let (_, bytes) = opened::take();
    assert_eq!(bytes, added.len());
    assert_eq!(
        payload(&rows)[0]["live"],
        json!({"tool": "Grep", "detail": "fn main"})
    );

    read_rows(&plants, &mut follower, true);
    assert_eq!(opened::take().1, 0);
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

    let first = read_appended(&file, &mut cursor).expect("a read");
    assert!(opened::take().1 as u64 <= READ_CAP_BYTES);
    assert!(first.skipped && !first.from_start);
    assert!(first.lines.starts_with(b"{"));
    assert!(first.lines.ends_with(b"\n"));

    scratch.append(&file, &record.repeat(300));
    let second = read_appended(&file, &mut cursor).expect("a read");
    assert!(opened::take().1 as u64 <= READ_CAP_BYTES);
    assert!(second.skipped);

    scratch.append(&file, &record.repeat(2));
    let third = read_appended(&file, &mut cursor).expect("a read");
    assert_eq!(opened::take().1, record.len() * 2);
    assert!(!third.skipped);
    assert_eq!(third.lines, record.repeat(2).as_bytes());
}

#[test]
fn an_unfinished_line_is_skipped_never_read_twice() {
    let scratch = Scratch::new("unfinished");
    let file = scratch.0.join("session.jsonl");
    let whole = line(json!({"type": "user"}));
    scratch.write(&file, &format!("{whole}{{\"type\":\"us"));
    let mut cursor = Cursor::default();
    let first = read_appended(&file, &mut cursor).expect("a read");
    assert_eq!(first.lines, whole.as_bytes());
    opened::take();

    scratch.append(&file, &format!("er\"}}\n{whole}"));
    let second = read_appended(&file, &mut cursor).expect("a read");
    assert_eq!(opened::take().1, "er\"}\n".len() + whole.len());
    assert_eq!(second.lines, whole.as_bytes());
}

#[test]
fn missing_files_read_as_unknown_or_none_never_an_error() {
    let plants = plant("missing");
    let mut follower = Follower::default();
    let listed = listed(&plants.repo, "0000-no-such-session");
    let sessions = [(PID, Some(1_700_000_000))];
    let worktrees = [(plants.repo.clone(), "main".to_string())];
    let joined = joined(&listed, &sessions, &worktrees);
    follower.read(
        &targets(&joined),
        &plants.homes,
        &worktrees,
        true,
        plants.now_ms,
    );
    let row = &payload(&rows(&joined, &follower))[0];
    assert_eq!(row["subagents"]["status"], "unknown");
    assert_eq!(row.get("model"), None);

    // A session file with no `subagents/` folder: no subagent ran.
    let subagents = plants.session_file.with_extension("").join("subagents");
    fs::remove_dir_all(&subagents).expect("subagents removed");
    let row = &payload(&read_rows(&plants, &mut Follower::default(), true))[0];
    assert_eq!(
        row["subagents"],
        json!({"status": "read", "running": [], "unknown": 0})
    );

    // No home at all.
    let mut empty = Follower::default();
    empty.read(&targets(&joined), &[], &worktrees, true, plants.now_ms);
    assert_eq!(
        payload(&rows(&joined, &empty))[0]["subagents"]["status"],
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
    let rows = read_rows(&plants, &mut Follower::default(), true);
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
    let rows = read_rows(&plants, &mut Follower::default(), true);
    let row = &payload(&rows)[0];
    assert!(!running_types(row).contains(&"type-h".to_string()));
    assert_eq!(row["subagents"]["unknown"], 2);
}

/// A Claude Code program under Atlas's own agent is credited to no worktree, so its session joins
/// no row and none of its files is opened.
#[test]
fn a_hosted_session_has_no_file_opened() {
    use crate::work_status::agent_processes::{credit_to_agents, AgentTool, ProcessFacts};
    let plants = plant("hosted");
    let fact = |pid, parent, tool| ProcessFacts {
        pid,
        parent,
        started_at: Some(1_700_000_000),
        tool,
        folder: Some(plants.repo.clone()),
        name: "claude".into(),
    };
    let atlas_agent = 900;
    let processes = credit_to_agents(
        &[
            fact(atlas_agent, 1, None),
            fact(PID, atlas_agent, Some(AgentTool::ClaudeCode)),
        ],
        &[atlas_agent],
    );
    let sessions = super::super::claude_sessions(&processes);
    let listed = listed(&plants.repo, SESSION_ID);
    let worktrees = [(plants.repo.clone(), "main".to_string())];
    let joined = joined(&listed, &sessions, &worktrees);
    opened::take();
    let mut follower = Follower::default();
    follower.read(
        &targets(&joined),
        &plants.homes,
        &worktrees,
        true,
        plants.now_ms,
    );
    assert!(rows(&joined, &follower).is_empty());
    assert_eq!(opened::take(), (vec![], 0));
}

#[test]
fn switched_off_the_live_line_is_neither_read_nor_held() {
    let plants = plant("live-off");
    let mut follower = Follower::default();
    let on = read_rows(&plants, &mut follower, true);
    assert!(payload(&on)[0].get("live").is_some());

    follower.forget_live();
    let dropped = rows(
        &joined(
            &listed(&plants.repo, SESSION_ID),
            &[(PID, Some(1_700_000_000))],
            &[(plants.repo.clone(), "main".to_string())],
        ),
        &follower,
    );
    assert_eq!(payload(&dropped)[0].get("live"), None);

    let mut fresh = Follower::default();
    let off = read_rows(&plants, &mut fresh, false);
    assert_eq!(payload(&off)[0].get("live"), None);
    plants.scratch.append(
        &plants.session_file,
        &tool_use(
            &plants.repo,
            plants.now_ms,
            "Bash",
            json!({"command": "ls"}),
        ),
    );
    let still_off = read_rows(&plants, &mut fresh, false);
    assert_eq!(payload(&still_off)[0].get("live"), None);
    assert_eq!(payload(&still_off)[0]["model"], "claude-opus-5-5");
}

fn only_tool_use(input: Value, name: &str) -> (String, Option<String>) {
    let record = json!({
        "type": "assistant", "timestamp": stamp(now_ms()),
        "message": {"model": "m", "content": "BLOCKS"}
    });
    let text = with_blocks(record, &tool_use_block(name, &input));
    let record = read_record::<WithDetail>(text.as_bytes()).expect("a record");
    let tool_use = record.tool_uses.into_iter().next().expect("a tool use");
    (tool_use.tool, tool_use.detail)
}

#[test]
fn each_tool_shows_its_one_listed_field_and_nothing_else() {
    let cases = [
        (
            "Bash",
            json!({"command": "ls", "description": PLANTED}),
            Some("ls"),
        ),
        (
            "Read",
            json!({"file_path": "a.rs", "limit": 4}),
            Some("a.rs"),
        ),
        (
            "Edit",
            json!({"file_path": "a.rs", "old_string": PLANTED, "new_string": PLANTED}),
            Some("a.rs"),
        ),
        (
            "Write",
            json!({"content": PLANTED, "file_path": "a.rs"}),
            Some("a.rs"),
        ),
        (
            "MultiEdit",
            json!({"file_path": "a.rs", "edits": [PLANTED]}),
            Some("a.rs"),
        ),
        (
            "NotebookEdit",
            json!({"notebook_path": "n.ipynb", "new_source": PLANTED}),
            Some("n.ipynb"),
        ),
        (
            "Grep",
            json!({"pattern": "fn", "path": PLANTED}),
            Some("fn"),
        ),
        (
            "Glob",
            json!({"pattern": "*.rs", "path": PLANTED}),
            Some("*.rs"),
        ),
        (
            "WebFetch",
            json!({"url": "https://example.com", "prompt": PLANTED}),
            Some("https://example.com"),
        ),
        (
            "WebSearch",
            json!({"query": "rust", "allowed_domains": [PLANTED]}),
            Some("rust"),
        ),
        (
            "Task",
            json!({"subagent_type": "reviewer", "prompt": PLANTED, "description": PLANTED}),
            Some("reviewer"),
        ),
        (
            "Agent",
            json!({"description": PLANTED, "subagent_type": "reviewer", "prompt": PLANTED}),
            Some("reviewer"),
        ),
        (
            "mcp__server__run",
            json!({"command": PLANTED, "query": PLANTED}),
            None,
        ),
        (
            "SendMessage",
            json!({"message": PLANTED, "to": PLANTED}),
            None,
        ),
        ("Bash", json!({"command": {"nested": PLANTED}}), None),
    ];
    for (name, input, expected) in cases {
        let (tool, detail) = only_tool_use(input, name);
        assert_eq!(tool, name);
        assert_eq!(detail.as_deref(), expected, "{name}");
    }

    let without = with_blocks(
        json!({"type": "assistant", "message": {"content": "BLOCKS"}}),
        &tool_use_block("Bash", &json!({"command": PLANTED})),
    );
    let record = read_record::<WithoutDetail>(without.as_bytes()).expect("a record");
    assert_eq!(record.tool_uses.len(), 1);
    assert_eq!(record.tool_uses[0].detail, None);

    // An input written before its tool's name is skipped, so no field is read for an unknown tool.
    let input_first = with_blocks(
        json!({"type": "assistant", "message": {"content": "BLOCKS"}}),
        &format!(
            r#"{{"input":{{"command":{}}},"type":"tool_use","name":"Bash"}}"#,
            json!(PLANTED)
        ),
    );
    let record = read_record::<WithDetail>(input_first.as_bytes()).expect("a record");
    assert!(record
        .tool_uses
        .iter()
        .all(|tool_use| tool_use.detail.is_none()));
}

#[test]
fn the_live_line_is_one_clean_line_of_at_most_160_characters() {
    let command = format!("\u{202E}echo {}\nrm -rf {PLANTED}", "가".repeat(400));
    let line = super::live_line("Bash", Some(&command)).expect("a line");
    let value = serde_json::to_value(&line).expect("a line serializes");
    let detail = value["detail"].as_str().expect("a detail");
    assert!(!detail.contains('\n') && !detail.contains('\u{202E}') && !detail.contains(PLANTED));
    assert_eq!(
        unicode_segmentation::UnicodeSegmentation::graphemes(detail, true).count()
            + "Bash".len()
            + 2,
        160
    );
    assert!(!format!("{line:?}").contains("echo"));
    let mcp = super::live_line("mcp__vault__search", None).expect("a line");
    assert_eq!(
        serde_json::to_value(&mcp).expect("a line serializes"),
        json!({"tool": "mcp__vault__search"})
    );
}

#[test]
fn a_model_of_41_characters_or_none_left_is_no_model() {
    let forty = "m".repeat(MODEL_MAX_CHARS);
    assert_eq!(
        PlainText::model(&forty).map(|model| model.chars()),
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
        let read = read_record::<WithoutDetail>(record(model).as_bytes()).expect("a record");
        file.take(read, false, now_ms());
    }
    assert_eq!(
        file.model.as_ref().map(PlainText::text),
        Some("claude-opus-5-5")
    );
    let read =
        read_record::<WithoutDetail>(record(&format!("{forty}x")).as_bytes()).expect("a record");
    file.take(read, false, now_ms());
    assert_eq!(file.model, None);
}

fn key() -> super::SessionKey {
    super::SessionKey::from_listed(SESSION_ID).expect("a key")
}

#[test]
fn only_a_notification_of_the_users_own_text_ends_a_subagent() {
    let end = |content: Value, kind: &str| {
        let text = json!({"type": kind, "message": {"content": content}}).to_string();
        read_record::<WithoutDetail>(text.as_bytes())
            .and_then(|record| record.task_end)
            .map(|end| (end.id, end.known_status))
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

/// A hand probe of this Mac's own session files for the checkout this test is built in, or the one
/// `ATLAS_PROBE_CHECKOUT` names, printing counts only:
/// `cargo test real_session_files -- --ignored --nocapture`.
#[test]
#[ignore = "reads the person's own Claude Code session files"]
fn real_session_files_are_read_and_understood() {
    let checkout = std::env::var_os("ATLAS_PROBE_CHECKOUT").map_or_else(
        || Path::new(env!("CARGO_MANIFEST_DIR")).join(".."),
        PathBuf::from,
    );
    let repo = fs::canonicalize(checkout).expect("checkout");
    let homes = super::config_homes();
    let worktrees = [(repo.clone(), "main".to_string())];
    let mut keys = vec![];
    for folder in super::homes::project_folders(&homes, &repo.to_string_lossy()) {
        for entry in fs::read_dir(folder).expect("project folder").flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            if let Some(key) = name
                .strip_suffix(".jsonl")
                .and_then(super::SessionKey::from_listed)
            {
                keys.push(key);
            }
        }
    }
    let targets: Vec<super::Target> = keys
        .iter()
        .map(|key| super::Target {
            key,
            cwd: &repo,
            worktree_id: "main",
        })
        .collect();
    let mut follower = Follower::default();
    let started = std::time::Instant::now();
    follower.read(&targets, &homes, &worktrees, true, now_ms());
    let facts: Vec<_> = keys.iter().filter_map(|key| follower.facts(key)).collect();
    let count = |kind: super::SubagentsStatus| {
        facts
            .iter()
            .filter(|each| each.subagents.status == kind)
            .count()
    };
    println!(
        "{} sessions in {:?}: {} read, {} unknown; {} with a model, {} with tool uses, {} live; {} subagents running, {} unknown",
        facts.len(),
        started.elapsed(),
        count(super::SubagentsStatus::Read),
        count(super::SubagentsStatus::Unknown),
        facts.iter().filter(|each| each.model.is_some()).count(),
        facts.iter().filter(|each| !each.tool_uses.is_empty()).count(),
        facts.iter().filter(|each| each.live.is_some()).count(),
        facts.iter().map(|each| each.subagents.running.len()).sum::<usize>(),
        facts.iter().map(|each| each.subagents.unknown).sum::<usize>(),
    );
}
