//! One made-up task, as the hooks of Claude Code 2.1.358 would report it (their public reference), with
//! what the person does. No word of it is from a real conversation.

use serde_json::{Value, json};

#[derive(Debug, Clone)]
pub enum Step {
    Hook(Value),
    Sends(&'static str),
    Allows,
    TouchesTheTerminal,
    Passes(u64),
}

use Step::*;

fn hook(name: &str, more: Value) -> Step {
    let mut report = json!({ "session_id": "s", "cwd": "/work/lamps", "permission_mode": "default", "hook_event_name": name });
    let fields = report.as_object_mut().expect("an object");
    fields.extend(more.as_object().expect("an object").clone());
    Hook(report)
}

fn prompt(text: &str) -> Step {
    hook("UserPromptSubmit", json!({ "prompt": text }))
}

fn says(turn: &str, message: &str, index: u32, is_final: bool, delta: &str) -> Step {
    hook(
        "MessageDisplay",
        json!({ "turn_id": turn, "message_id": message, "index": index, "final": is_final, "delta": delta }),
    )
}

fn tool(name: &str, id: &str, tool: &str, input: &Value) -> Step {
    let mut more = json!({ "tool_name": tool, "tool_use_id": id, "tool_input": input });
    if name == "PostToolUse" {
        more["tool_response"] = json!({ "stdout": "three" });
    }
    hook(name, more)
}

fn asks(tool: &str, input: &Value) -> Step {
    hook(
        "PermissionRequest",
        json!({ "tool_name": tool, "tool_input": input }),
    )
}

fn stop(last: &str) -> Step {
    hook(
        "Stop",
        json!({ "last_assistant_message": last, "stop_hook_active": false, "background_tasks": [] }),
    )
}

pub fn the_task() -> Vec<Step> {
    let count = json!({ "command": "ls lamps | wc -l" });
    let write = json!({ "file_path": "/work/lamps/count.txt", "content": "3" });
    vec![
        hook("SessionStart", json!({ "source": "startup" })),
        Sends("How many lamps are there?"),
        prompt("How many lamps are there?"),
        says("t1", "m1", 0, false, "I will count them.\n"),
        says("t1", "m1", 1, true, "One moment."),
        tool("PreToolUse", "u1", "Bash", &count),
        asks("Bash", &count),
        Allows,
        tool("PostToolUse", "u1", "Bash", &count),
        tool("PreToolUse", "u2", "Write", &write),
        asks("Write", &write),
        TouchesTheTerminal,
        tool("PostToolUse", "u2", "Write", &write),
        // A second message waits, and no tool ends after it.
        Sends("And which are lit?"),
        prompt("And which are lit?"),
        says("t1", "m2", 0, false, "There are three lamps.\n"),
        // The end is told before its last line.
        stop("There are three lamps.\nI wrote it down."),
        says("t1", "m2", 1, true, "I wrote it down."),
        says("t2", "m3", 0, true, "Two are lit."),
        // The end of this one is lost: the person goes on in the terminal.
        prompt("Turn them off"),
        says("t3", "m4", 0, true, "They are off."),
        stop("They are off."),
        Passes(90),
    ]
}

/// What was said and done, in the words both ways are compared in.
pub fn the_rows() -> Vec<&'static str> {
    vec![
        "person: How many lamps are there?",
        "agent: I will count them.\nOne moment.",
        "call: Bash Completed",
        "call: Write Completed",
        "person: And which are lit?",
        "agent: There are three lamps.\nI wrote it down.",
        "agent: Two are lit.",
        "person: Turn them off",
        "agent: They are off.",
    ]
}
