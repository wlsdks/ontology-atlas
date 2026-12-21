use serde_json::{Value, json};

use super::super::records::read_record;
use super::{BACKGROUND_KEPT, RECENT_KEPT, Trail};

const AT: i64 = 1_800_000_000_000;

fn stamp(ms: i64) -> String {
    crate::rfc3339::Timestamp::from_unix_seconds(ms.div_euclid(1000))
        .expect("a time")
        .to_text()
}

fn take(trail: &mut Trail, record: Value) {
    let record = read_record(record.to_string().as_bytes(), true).expect("a record");
    trail.take(&record);
}

fn uses(at_ms: i64, blocks: Value) -> Value {
    json!({"type": "assistant", "cwd": "/w", "timestamp": stamp(at_ms),
        "message": {"model": "m", "content": blocks,
            "usage": {"input_tokens": 5, "cache_read_input_tokens": 1000, "cache_creation_input_tokens": 200, "output_tokens": 9}}})
}

fn tool(id: &str, name: &str, input: Value) -> Value {
    json!({"type": "tool_use", "id": id, "name": name, "input": input})
}

fn result(at_ms: i64, id: &str, is_error: bool) -> Value {
    json!({"type": "user", "timestamp": stamp(at_ms), "message": {"content": [
        {"type": "tool_result", "tool_use_id": id, "is_error": is_error, "content": "out"}]}})
}

fn notification(at_ms: i64, task: &str, tool_use: &str) -> Value {
    json!({"type": "user", "timestamp": stamp(at_ms), "message": {"content": format!(
        "<task-notification>\n<task-id>{task}</task-id>\n<tool-use-id>{tool_use}</tool-use-id>\n<status>completed</status>\n</task-notification>")}})
}

#[test]
fn a_background_command_runs_until_its_notification() {
    let mut trail = Trail::default();
    take(
        &mut trail,
        uses(
            AT,
            json!([tool(
                "toolu_bg",
                "Bash",
                json!({"command": "pnpm dev", "run_in_background": true})
            )]),
        ),
    );
    take(&mut trail, result(AT + 1000, "toolu_bg", false));
    let steps = trail.steps(true);
    assert_eq!(
        steps.recent[0].ended_at_ms,
        Some(AT + 1000),
        "the launch ends"
    );
    assert_eq!(steps.background.len(), 1);
    assert_eq!(
        steps.background[0].ended_at_ms, None,
        "the command still runs"
    );
    assert_eq!(steps.background[0].line.words, ["pnpm", "dev"]);

    take(
        &mut trail,
        notification(AT + 60_000, "bbxzfnpg3", "toolu_bg"),
    );
    assert!(trail.steps(true).background.is_empty());

    for index in 0..BACKGROUND_KEPT + 2 {
        take(
            &mut trail,
            uses(
                AT + index as i64,
                json!([tool(
                    &format!("toolu_b{index}"),
                    "Bash",
                    json!({"command": format!("sleep {index}"), "run_in_background": true})
                )]),
            ),
        );
    }
    let background = trail.steps(true).background;
    assert_eq!(background.len(), BACKGROUND_KEPT);
    assert_eq!(
        background[0].line.words,
        ["sleep", "2"],
        "the newest kept, oldest first"
    );

    take(
        &mut trail,
        uses(
            AT,
            json!([tool(
                "toolu_fail",
                "Bash",
                json!({"command": "x", "run_in_background": true})
            )]),
        ),
    );
    take(&mut trail, result(AT, "toolu_fail", true));
    assert!(
        trail
            .steps(true)
            .background
            .iter()
            .all(|step| step.line.words != ["x"]),
        "a failed start is not running"
    );
}

#[test]
fn an_open_question_is_the_leads_until_answered() {
    let mut trail = Trail::default();
    take(
        &mut trail,
        uses(
            AT,
            json!([tool(
                "toolu_q",
                "AskUserQuestion",
                json!({"questions": [
        {"question": "Ship\u{202E} it?\nsecond line", "header": "h", "options": [{"label": "MARKER"}]},
        {"question": "Second?"}]})
            )]),
        ),
    );
    let steps = trail.steps(true);
    assert_eq!(
        steps
            .question
            .as_ref()
            .map(crate::work_status::agent_sessions::plain_text::PlainText::text),
        Some("Ship it?")
    );
    assert_eq!(trail.steps(false).question, None, "never a subagent's");
    take(&mut trail, result(AT + 5000, "toolu_q", false));
    assert_eq!(trail.steps(true).question, None);
}

#[test]
fn the_last_eight_steps_are_kept_with_the_newest_context_size() {
    let mut trail = Trail::default();
    for index in 0..RECENT_KEPT + 3 {
        take(
            &mut trail,
            uses(
                AT + index as i64 * 1000,
                json!([tool(
                    &format!("toolu_{index}"),
                    "Read",
                    json!({"file_path": format!("/w/f{index}.rs")})
                )]),
            ),
        );
    }
    let steps = trail.steps(true);
    assert_eq!(steps.recent.len(), RECENT_KEPT);
    assert_eq!(steps.recent[0].line.words, ["f3.rs"]);
    assert_eq!(steps.recent[RECENT_KEPT - 1].line.words, ["f10.rs"]);
    assert_eq!(steps.context_tokens, Some(1205));
    take(&mut trail, result(AT, "toolu_0", true));
    assert!(
        trail.steps(true).recent.iter().all(|step| !step.failed),
        "a result of a step no longer kept changes nothing"
    );
}

#[test]
fn a_tool_another_program_serves_shows_by_its_own_name_alone() {
    let mut trail = Trail::default();
    take(
        &mut trail,
        uses(
            AT,
            json!([
                tool(
                    "toolu_m",
                    "mcp__ontology-atlas__list_concepts",
                    json!({"query": "MARKER"})
                ),
                tool(
                    "toolu_t",
                    "TodoWrite",
                    json!({"todos": [{"content": "MARKER"}]})
                ),
                tool(
                    "toolu_w",
                    "Write",
                    json!({"file_path": "/elsewhere/a.md", "content": "MARKER"})
                ),
            ]),
        ),
    );
    let steps = trail.steps(true);
    assert_eq!(steps.recent[0].tool.text(), "list_concepts");
    assert!(steps.recent[0].line.words.is_empty());
    assert!(steps.recent[1].line.words.is_empty());
    assert_eq!(
        steps.recent[2].line.words,
        ["/elsewhere/a.md"],
        "outside the folder: as given"
    );
    assert!(
        !serde_json::to_string(&steps)
            .expect("serializes")
            .contains("MARKER")
    );
}

/// Review: a question or a task description an agent writes is masked like a command.
#[test]
fn a_secret_in_a_question_or_a_task_description_is_masked() {
    let mut trail = Trail::default();
    take(
        &mut trail,
        uses(
            AT,
            json!([
                tool(
                    "toolu_task",
                    "Task",
                    json!({"description": "Rotate API_TOKEN=marker"})
                ),
                tool(
                    "toolu_bash",
                    "Bash",
                    json!({"command": "ls", "description": "List API_TOKEN=marker"})
                ),
                tool(
                    "toolu_ask",
                    "AskUserQuestion",
                    json!({"questions": [
                    {"question": "Keep API_TOKEN=marker?", "options": []}]})
                ),
            ]),
        ),
    );
    let steps = trail.steps(true);
    let sent = serde_json::to_string(&steps).expect("serializes");
    assert!(!sent.contains("marker"), "{sent}");
    assert_eq!(
        steps
            .question
            .as_ref()
            .map(crate::work_status::agent_sessions::plain_text::PlainText::text),
        Some("Keep API_TOKEN=••••"),
        "the value runs to the next space"
    );
    assert_eq!(sent.matches("API_TOKEN=••••").count(), 3, "{sent}");
}
