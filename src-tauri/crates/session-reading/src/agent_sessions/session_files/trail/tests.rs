use serde_json::{Value, json};

use super::super::records::read_record;
use super::{BACKGROUND_KEPT, RECENT_KEPT, STEPS_KEPT, Trail};
use crate::step_trail::{Behind, BehindEnd, WINDOW_MS};

const AT: i64 = 1_800_000_000_000;

fn stamp(ms: i64) -> String {
    rfc3339_time::Timestamp::from_unix_seconds(ms.div_euclid(1000))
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
    ends_as("completed", at_ms, task, tool_use)
}

fn ends_as(status: &str, at_ms: i64, task: &str, tool_use: &str) -> Value {
    json!({"type": "user", "timestamp": stamp(at_ms), "message": {"content": format!(
        "<task-notification>\n<task-id>{task}</task-id>\n<tool-use-id>{tool_use}</tool-use-id>\n<status>{status}</status>\n</task-notification>")}})
}

fn says(at_ms: i64, text: &str) -> Value {
    uses(at_ms, json!([{"type": "text", "text": text}]))
}

/// The time of the last command is not the time of the answer: an agent may answer and run nothing.
#[test]
fn an_answer_that_ran_nothing_has_its_own_time() {
    let mut trail = Trail::default();
    assert_eq!(trail.steps(true).answered_at_ms, None);
    take(
        &mut trail,
        uses(
            AT,
            json!([tool("toolu_a", "Bash", json!({"command": "ls"}))]),
        ),
    );
    take(&mut trail, result(AT + 1000, "toolu_a", false));
    assert_eq!(
        trail.steps(true).answered_at_ms,
        None,
        "a command is no answer"
    );
    take(&mut trail, says(AT + 60_000, "Done."));
    assert_eq!(trail.steps(true).answered_at_ms, Some(AT + 60_000));
    trail.take_earlier(
        &[
            read_record(says(AT - 60_000, "Before.").to_string().as_bytes(), true)
                .expect("a record"),
        ],
        &mut 0,
    );
    assert_eq!(
        trail.steps(true).answered_at_ms,
        Some(AT + 60_000),
        "the newest one's"
    );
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

    for index in (0_i64..).take(BACKGROUND_KEPT + 2) {
        take(
            &mut trail,
            uses(
                AT + index,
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
fn a_check_sent_behind_is_held_past_the_window_until_its_end_is_told() {
    let mut trail = Trail::default();
    let test = json!({"command": "pnpm test:run", "run_in_background": true});
    take(&mut trail, uses(AT, json!([tool("toolu_t", "Bash", test)])));
    take(&mut trail, result(AT + 1000, "toolu_t", false));
    for index in (0_i64..).take(RECENT_KEPT) {
        take(&mut trail, read_step(&format!("toolu_r{index}"), AT + 2000));
    }
    let late = AT + 2 * WINDOW_MS;
    trail.settle(late);
    let held = |trail: &Trail| {
        let steps = trail.known_steps();
        let step = steps.values().find(|step| step.behind.is_some());
        step.map(|step| (step.behind.expect("behind"), step.end_is_proof))
    };
    assert_eq!(held(&trail), Some((Behind::default(), true)));

    take(&mut trail, ends_as("failed", late, "bbx", "toolu_t"));
    let over = Behind {
        ended_at_ms: Some(late),
        end: Some(BehindEnd::Failed),
    };
    assert_eq!(held(&trail), Some((over, true)));
    trail.settle(late + WINDOW_MS + 1);
    assert_eq!(held(&trail), None);
}

#[test]
fn an_end_proves_a_check_only_where_nothing_can_hide_its_failure() {
    let proves = |command: &str| {
        let mut trail = Trail::default();
        let input = json!({"command": command});
        take(
            &mut trail,
            uses(AT, json!([tool("toolu_a", "Bash", input)])),
        );
        trail.known_steps()[&0].end_is_proof
    };
    assert!(proves("pnpm test:run"));
    assert!(!proves("pnpm test:run | tail -5"));
    assert!(!proves("pnpm test:run || true"));
    assert!(!proves("ls"));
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
            .map(agents_at_work::plain_text::PlainText::text),
        Some("Ship it?")
    );
    assert_eq!(trail.steps(false).question, None, "never a subagent's");
    take(&mut trail, result(AT + 5000, "toolu_q", false));
    assert_eq!(trail.steps(true).question, None);
}

#[test]
fn the_last_eight_steps_are_kept_with_the_newest_context_size() {
    let mut trail = Trail::default();
    for index in (0_i64..).take(RECENT_KEPT + 3) {
        take(
            &mut trail,
            uses(
                AT + index * 1000,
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
            .map(agents_at_work::plain_text::PlainText::text),
        Some("Keep API_TOKEN=••••"),
        "the value runs to the next space"
    );
    assert_eq!(sent.matches("API_TOKEN=••••").count(), 3, "{sent}");
}

fn read_step(id: &str, at_ms: i64) -> Value {
    uses(
        at_ms,
        json!([tool(id, "Read", json!({"file_path": format!("{id}.rs")}))]),
    )
}

fn records(values: &[Value]) -> Vec<super::Record> {
    values
        .iter()
        .map(|value| read_record(value.to_string().as_bytes(), true).expect("a record"))
        .collect()
}

#[test]
fn step_201_pushes_out_the_oldest_and_what_is_known_moves_on() {
    let mut trail = Trail::default();
    for index in (0_i64..).take(STEPS_KEPT) {
        take(
            &mut trail,
            read_step(&format!("toolu_{index}"), AT + index * 1000),
        );
    }
    trail.settle(AT + 200_000);
    assert_eq!((trail.len(), trail.cut_ms()), (STEPS_KEPT, None));
    take(&mut trail, read_step("toolu_200", AT + 200_000));
    trail.settle(AT + 200_000);
    assert_eq!(trail.len(), STEPS_KEPT);
    assert_eq!(trail.starts().first(), Some(&(AT + 1000)));
    assert_eq!(trail.cut_ms(), Some(AT + 1000));
}

#[test]
fn a_step_leaves_15_minutes_after_it_ended_and_one_still_running_stays() {
    let mut trail = Trail::default();
    take(&mut trail, read_step("toolu_done", AT));
    take(&mut trail, result(AT + 1000, "toolu_done", false));
    take(&mut trail, read_step("toolu_running", AT + 2000));
    for index in (0_i64..).take(RECENT_KEPT) {
        take(
            &mut trail,
            read_step(&format!("toolu_{index}"), AT + 3000 + index * 1000),
        );
    }
    trail.settle(AT + 1000 + WINDOW_MS);
    assert_eq!(trail.len(), RECENT_KEPT + 2);
    trail.settle(AT + 2000 + WINDOW_MS);
    assert_eq!(trail.len(), RECENT_KEPT + 1);
    assert_eq!(trail.starts().first(), Some(&(AT + 2000)));
    assert_eq!(trail.cut_ms(), None, "time passing cuts nothing");
}

/// A stretch read back after newer records: its steps stand before them, an end already read ends
/// its step, and a background command that ended is not running.
#[test]
fn records_read_back_take_their_place_before_the_newer_ones() {
    let mut trail = Trail::default();
    let mut before = trail.leave_room();
    take(&mut trail, result(AT + 60_000, "toolu_old", true));
    take(&mut trail, notification(AT + 61_000, "bbx", "toolu_bg"));
    take(&mut trail, read_step("toolu_new", AT + 62_000));
    let background = |id: &str| {
        uses(
            AT,
            json!([tool(
                id,
                "Bash",
                json!({"command": "pnpm dev", "run_in_background": true})
            )]),
        )
    };
    let mut quiet = background("toolu_live");
    quiet["message"]["usage"] = json!({"input_tokens": 1});
    trail.take_earlier(
        &records(&[
            background("toolu_bg"),
            quiet,
            read_step("toolu_old", AT + 1000),
        ]),
        &mut before,
    );
    trail.end_earlier(None);
    let steps = trail.steps(true);
    let tools: Vec<&str> = steps.recent.iter().map(|step| step.tool.text()).collect();
    assert_eq!(tools, ["Bash", "Bash", "Read", "Read"]);
    assert_eq!(steps.recent[2].ended_at_ms, Some(AT + 60_000));
    assert!(steps.recent[2].failed);
    assert_eq!(steps.background.len(), 1, "the one no notification ended");
    assert_eq!(steps.context_tokens, Some(1205), "the newest record's");
    assert_eq!(before, -3);
}

/// An end that lies in a stretch never read back is not a step still running.
#[test]
fn a_step_whose_end_may_lie_unread_is_not_called_running() {
    let mut trail = Trail::default();
    take(&mut trail, read_step("toolu_done", AT));
    take(&mut trail, result(AT + 1000, "toolu_done", false));
    take(&mut trail, read_step("toolu_lost", AT + 2000));
    let before = trail.leave_room();
    take(&mut trail, read_step("toolu_new", AT + 90_000));
    trail.end_earlier(Some(before));
    assert_eq!(trail.starts(), [AT, AT + 90_000]);
}

/// Review: two stretches passed over with no step read between them have numbers of their own.
#[test]
fn two_stretches_with_no_step_between_them_share_no_number() {
    let mut trail = Trail::default();
    let mut first = trail.leave_room();
    let mut second = trail.leave_room();
    trail.take_earlier(&records(&[read_step("toolu_b", AT + 1000)]), &mut second);
    trail.take_earlier(&records(&[read_step("toolu_a", AT)]), &mut first);
    assert_eq!(trail.starts(), [AT, AT + 1000]);
}

/// Review: the same holds for a background command, whose notification may lie there.
#[test]
fn a_background_command_whose_end_may_lie_unread_is_not_called_running() {
    let mut trail = Trail::default();
    let background = |id: &str| {
        let input = json!({"command": "pnpm dev", "run_in_background": true});
        uses(AT, json!([tool(id, "Bash", input)]))
    };
    take(&mut trail, background("toolu_before"));
    take(&mut trail, result(AT, "toolu_before", false));
    let before = trail.leave_room();
    take(&mut trail, background("toolu_after"));
    trail.end_earlier(Some(before));
    assert_eq!(trail.steps(true).background.len(), 1);
    assert!(
        trail
            .background
            .values()
            .all(|held| held.id == "toolu_after")
    );
}

#[test]
fn only_the_steps_a_row_shows_hold_their_whole_command() {
    let mut trail = Trail::default();
    for index in 0..RECENT_KEPT + 3 {
        let id = format!("toolu_{index}");
        take(
            &mut trail,
            uses(AT, json!([tool(&id, "Bash", json!({"command": "ls"}))])),
        );
    }
    trail.settle(AT);
    let whole = trail.steps.values().filter(|held| held.full.is_some());
    assert_eq!(whole.count(), RECENT_KEPT);
}
