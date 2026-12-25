//! What the program tells while it works.

use super::programs::{claude_opens_in, tasks_told};
use super::*;
use agent_programs::LimitUse;
use atlas_contract::{Count, Fraction, Moment};

fn working() -> Chat {
    let mut chat = resting(Asking::ByTheRule);
    chat.asks("Go.");
    chat
}

fn plan(entries: &[(&str, &str)]) -> Value {
    let entries: Vec<Value> = entries
        .iter()
        .map(|(content, status)| json!({ "content": content, "priority": "medium", "status": status }))
        .collect();
    json!({ "sessionUpdate": "plan", "entries": entries })
}

#[test]
fn words_join_the_row_they_go_on_with() {
    let mut chat = working();
    chat.updates(chunk("agent_thought_chunk", "Hm"));
    chat.updates(chunk("agent_thought_chunk", "."));
    chat.says("Li");
    chat.updates(chunk("user_message_chunk", "Go."));
    chat.says("t.");
    chat.updates(json!({ "sessionUpdate": "tool_call", "toolCallId": "a", "title": "Read" }));
    chat.says("Done.");
    let rows = [
        "person: Go.",
        "thought: Hm.",
        "agent: Lit.",
        "call: Read Pending",
        "agent: Done.",
    ];
    assert_eq!(words(&chat), rows);
}

#[test]
fn a_call_changes_its_newest_row_and_only_what_changed_is_published() {
    let mut chat = working();
    let call = json!({
        "sessionUpdate": "tool_call", "toolCallId": "a", "title": "Read", "kind": "read",
        "rawInput": { "file_path": "/work/lamps/one.txt" },
        "locations": [{ "path": "/work/lamps/one.txt" }, { "path": "/work/\u{202e}txt" }],
    });
    chat.updates(call.clone());
    chat.updates(call.clone());
    let mut update = call;
    update["sessionUpdate"] = json!("tool_call_update");
    update["status"] = json!("completed");
    chat.updates(update);
    let states: Vec<_> = chat
        .calls_shown()
        .iter()
        .map(|call| call.state.clone())
        .collect();
    assert_eq!(states, [CallState::Pending, CallState::Completed]);
    assert_eq!(chat.calls_shown()[1].files.len(), 1);
    let last = chat.published.last();
    let Some(Change::Row {
        change: RowChange::Call { patch, .. },
    }) = last
    else {
        panic!("{last:?}");
    };
    let only_state = CallPatch {
        state: Some(CallState::Completed),
        ..CallPatch::default()
    };
    assert_eq!(**patch, only_state);

    let published = chat.published.len();
    chat.updates(
        json!({ "sessionUpdate": "tool_call_update", "toolCallId": "z", "status": "failed" }),
    );
    assert_eq!(chat.published.len(), published);
}

#[test]
fn a_tool_of_a_server_keeps_its_machine_name() {
    let mut chat = working();
    chat.updates(json!({
        "sessionUpdate": "tool_call", "toolCallId": "a", "title": "Add a concept",
        "_meta": { "claudeCode": { "toolName": "mcp__atlas-vault__add_concept" } },
    }));
    assert_eq!(chat.calls_shown()[0].title, "mcp__atlas-vault__add_concept");
}

#[test]
fn a_long_answer_is_kept_as_its_count() {
    let mut chat = working();
    let long = "a.txt\n".repeat(20_000);
    chat.updates(json!({
        "sessionUpdate": "tool_call", "toolCallId": "a", "title": "Find", "status": "completed",
        "rawOutput": { "total": 20_000, "files": long },
    }));
    let Some(CallOutput::Preview { letters, found, .. }) = &chat.calls_shown()[0].output else {
        panic!("a preview");
    };
    assert!(letters.get() > 100_000);
    assert_eq!(
        *found,
        Some(Found::Total {
            count: Count::of(20_000)
        })
    );
}

#[test]
fn a_turn_that_wants_large_answers_gets_each_whole_and_once() {
    let mut chat = resting(Asking::ByTheRule);
    let answers = |id: &str, files: String| {
        json!({
            "sessionUpdate": "tool_call_update", "toolCallId": id, "title": "Find", "status": "completed",
            "rawOutput": { "files": files },
        })
    };
    let whole = |chat: &Chat| -> Vec<String> {
        let told = chat.published.iter().filter_map(|change| match change {
            Change::LargeAnswer { call, output } => Some(format!(
                "{} {}",
                call.as_str(),
                output.text().len() > 100_000
            )),
            _ => None,
        });
        told.collect()
    };
    let long = "a.txt\n".repeat(20_000);
    chat.asks("Go.");
    for id in ["a", "b", "c"] {
        chat.updates(json!({ "sessionUpdate": "tool_call", "toolCallId": id, "title": "Find" }));
    }
    chat.updates(answers("a", long.clone()));
    assert!(whole(&chat).is_empty());
    chat.conversation.want_large_answers(true);
    chat.updates(answers("b", long.clone()));
    chat.updates(answers("b", long));
    chat.updates(answers("c", "a.txt".to_string()));
    assert_eq!(whole(&chat), ["b true"]);
}

#[test]
fn a_plan_counts_and_says_when_it_was_made_anew() {
    let mut chat = working();
    chat.updates(plan(&[("Read", "completed"), ("Light", "pending")]));
    let progress = PlanProgress {
        total: Count::of(2),
        done: Count::of(1),
        steps: PlanSteps::AsFirstTold,
    };
    assert_eq!(chat.view().plan, Some(progress));
    chat.updates(plan(&[("Read", "completed")]));
    let steps = PlanSteps::Replanned;
    let progress = PlanProgress {
        total: Count::of(1),
        done: Count::of(1),
        steps,
    };
    assert_eq!(chat.view().plan, Some(progress));
    chat.updates(plan(&[("Read", "someday")]));
    assert_eq!(chat.view().plan, None);
    chat.updates(plan(&[("Read", "pending")]));
    chat.ends_turn("end_turn");
    chat.asks("More.");
    assert_eq!(chat.view().plan, None);
}

#[test]
fn a_figure_that_is_none_leaves_the_one_before_it() {
    let mut chat = working();
    chat.updates(json!({
        "sessionUpdate": "usage_update", "used": 10, "size": 200,
        "cost": { "amount": 0.5, "currency": "USD" },
    }));
    chat.updates(json!({
        "sessionUpdate": "usage_update", "used": 12, "size": 0,
        "cost": { "amount": 1, "currency": "dollars" },
        "_meta": { "_claude/rateLimit": { "unifiedWindows": {
            "five_hour": { "utilization": 0.25, "resetsAt": 1_788_000_000 },
            "seven_day": { "utilization": 90, "resetsAt": 1_788_000_000 },
        } } },
    }));
    let usage = &chat.view().usage;
    let context = usage.context.as_ref().expect("figures");
    assert_eq!(context.used_tokens, Count::of(10));
    assert_eq!(usage.cost.as_ref().expect("a cost").currency, "USD");
    let five_hours = LimitUse {
        used_fraction: Fraction::of(0.25).expect("a number"),
        resets_at: Moment::at_epoch_ms(1_788_000_000_000).expect("a moment"),
    };
    assert_eq!(usage.limits.five_hours, Some(five_hours));
    assert_eq!(usage.limits.week, None);
}

#[test]
fn commands_are_shown_once_each_also_the_ones_told_before_the_load_answers() {
    let mut chat = Chat::new(programs::claude());
    let session = SessionId::new(SESSION);
    chat.begin(beginning(Resume::Session(session), Asking::ByTheRule));
    chat.updates(
        json!({ "sessionUpdate": "available_commands_update", "availableCommands": [
        { "name": " review ", "description": "  " }, { "name": "review" }, { "name": "" },
    ] }),
    );
    let commands = &chat.view().commands;
    assert_eq!(commands.len(), 1);
    assert_eq!(commands[0].name, "review");
    assert_eq!(commands[0].description, None);
}

#[test]
fn a_command_waited_for_is_named_as_its_call_wrote_it() {
    let mut chat = working();
    for (call, input) in [
        (
            "a",
            json!({ "command": "sleep  8;\n echo lamp", "description": "Wait for the lamp" }),
        ),
        ("b", json!({ "command": "ls", "description": "List" })),
        (
            "c",
            json!({ "server": "s", "tool": "t", "arguments": { "command": "make" } }),
        ),
    ] {
        chat.updates(json!({
            "sessionUpdate": "tool_call", "toolCallId": call, "title": call, "rawInput": input,
        }));
    }
    chat.hear(tasks_told(&["Wait for the lamp", "make", "unheard of"]));
    let waits_for = &chat.view().waits_for;
    assert_eq!(waits_for.count, Count::of(3));
    assert_eq!(waits_for.commands, ["sleep 8; echo lamp", "make"]);
    chat.hear(tasks_told(&[]));
    assert_eq!(chat.view().waits_for, WaitsFor::default());
}

#[test]
fn an_undescribed_change_is_told_once_after_a_request() {
    let mut chat = Chat::new(programs::scripted());
    chat.begin(beginning(Resume::New, Asking::ByTheRule));
    chat.opens();
    chat.asks("Go.");
    let change = |id: u64| {
        json!({
            "jsonrpc": "2.0", "id": id, "method": "session/request_permission",
            "params": {
                "sessionId": SESSION,
                "toolCall": { "toolCallId": "none", "kind": "execute", "title": "Approve MCP tool call" },
                "options": [{ "optionId": "decline", "kind": "reject_once", "name": "No" }],
                "_meta": { "is_mcp_tool_approval": true },
            },
        })
    };
    chat.hear(change(1));
    chat.hear(change(2));
    assert_eq!(chat.remarks(), [&Remark::UnstatedChange]);
    assert!(chat.view().cards.is_empty() && chat.asked().is_none());
}

#[test]
fn a_new_program_has_told_nothing_of_the_one_before() {
    let mut chat = working();
    chat.updates(plan(&[("Read", "pending")]));
    chat.hear(tasks_told(&["Wait"]));
    chat.ends(ProgramEnd::ByItself);
    assert_eq!(chat.view().plan, None);
    assert_eq!(chat.view().waits_for, WaitsFor::default());
    chat.opens_as = claude_opens_in("plan");
    chat.begin(beginning(Resume::New, Asking::ByTheRule));
    chat.opens();
    assert_eq!(chat.view().mode, Some(mode("plan")));
}

#[test]
fn what_only_the_holder_knows_is_a_row_too() {
    let mut chat = resting(Asking::ByTheRule);
    chat.conversation.remark(HolderRemark::UndoNotReady);
    chat.take();
    assert_eq!(
        chat.remarks(),
        [&Remark::Holder {
            says: HolderRemark::UndoNotReady
        }]
    );
}

#[test]
fn a_line_about_the_account_goes_nowhere() {
    let mut chat = working();
    let effects = chat.effects.len();
    for method in [
        "auth/status_update",
        "_auth/status_update",
        "quota/status_update",
    ] {
        let params = json!({ "sessionId": SESSION, "account": "someone" });
        chat.hear(json!({ "jsonrpc": "2.0", "method": method, "params": params }));
    }
    assert_eq!(chat.effects.len(), effects);
}
