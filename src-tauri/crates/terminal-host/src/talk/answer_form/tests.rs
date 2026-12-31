use std::path::Path;

use agent_programs::ClaudeCode;
use agent_talk::{ItemKey, Leave, RightToAnswer};
use serde_json::json;

use super::*;
use crate::talk::steps::wanted;
use crate::work_folder::WorkFolder;

/// What Claude is told where the person gave no reason.
const NO_REASON: &str = "The person refused this.";

fn request(tool: &str, input: &Value) -> AnswerForm {
    let input = input.as_object().unwrap().clone();
    let place = WorkFolder::of(Path::new("/work"));
    AnswerForm {
        what: Arc::new(wanted(&ClaudeCode, tool, &input, &place).unwrap()),
        input,
        offered: Vec::new(),
        call: None,
        asked: None,
    }
}

fn choice() -> Value {
    json!({ "questions": [
        { "question": "Which colour?", "header": "Colour", "multiSelect": false,
          "options": [{ "label": "Red", "description": "warm" }, { "label": "Blue" }] },
        { "question": "Which sizes?", "header": "Sizes", "multiSelect": true,
          "options": [{ "label": "S" }, { "label": "L" }] },
    ], "metadata": { "kept": true } })
}

fn right() -> RightToAnswer {
    RightToAnswer::of(ItemKey::new("a"))
}

fn let_go(leave: Leave) -> Order<()> {
    Order::LetGo {
        right: right(),
        leave,
        noted: (),
    }
}

fn refuse(reason: &str) -> Order<()> {
    Order::Refuse {
        right: right(),
        reason: reason.into(),
    }
}

fn decision(request: &AnswerForm, order: &Order<()>) -> Option<Value> {
    let line = request.line(&ClaudeCode, order)?;
    assert_eq!(line.matches('\n').count(), 1, "the hook reads one line");
    let told: Value = serde_json::from_str(&line).unwrap();
    assert_eq!(
        told["hookSpecificOutput"]["hookEventName"],
        "PermissionRequest"
    );
    Some(told["hookSpecificOutput"]["decision"].clone())
}

fn picked(picked: &[&[&str]]) -> Order<()> {
    let picked = picked
        .iter()
        .map(|one| one.iter().map(ToString::to_string).collect());
    let_go(Leave::Choice {
        picked: picked.collect(),
    })
}

#[test]
fn leave_is_given_as_asked_and_a_refusal_carries_the_reason_whole() {
    let request = request("Bash", &json!({ "command": "echo 'a\nb'" }));
    assert_eq!(
        decision(&request, &let_go(Leave::Once)).unwrap(),
        json!({ "behavior": "allow" })
    );
    let refused = |reason: &str| decision(&request, &refuse(reason)).unwrap();
    assert_eq!(
        refused(" use \"파일\"\nnot this "),
        json!({ "behavior": "deny", "message": "The person refused this: use \"파일\"\nnot this" })
    );
    assert_eq!(refused(" \n")["message"], NO_REASON);
    assert!(request.line(&ClaudeCode, &picked(&[&["Red"]])).is_none());
}

#[test]
fn what_claude_code_offered_goes_back_to_it_as_it_came() {
    let mut request = request(
        "Edit",
        &json!({ "file_path": "/work/a", "new_string": "b" }),
    );
    let accepts = json!({ "type": "setMode", "mode": "acceptEdits", "destination": "session" });
    request.offered = vec![json!({ "type": "addRules" }), accepts.clone()];
    let with = |offer| request.line(&ClaudeCode, &let_go(Leave::AsOffered { offer }));
    let told: Value = serde_json::from_str(&with(1).unwrap()).unwrap();
    assert_eq!(
        told["hookSpecificOutput"]["decision"],
        json!({ "behavior": "allow", "updatedPermissions": [accepts] })
    );
    assert!(with(2).is_none());
}

#[test]
fn a_choice_is_answered_with_all_it_came_with() {
    let request = request("AskUserQuestion", &choice());
    let told = decision(&request, &picked(&[&["내 답, own"], &["S", "L"]])).unwrap();
    assert_eq!(told["behavior"], "allow");
    let mut input = choice();
    input["answers"] = json!({ "Which colour?": "내 답, own", "Which sizes?": "S, L" });
    assert_eq!(told["updatedInput"], input);
    assert!(request.line(&ClaudeCode, &picked(&[&["Red"]])).is_none());
    assert!(request.line(&ClaudeCode, &let_go(Leave::Once)).is_none());
    assert_eq!(decision(&request, &refuse("")).unwrap()["behavior"], "deny");
}

#[test]
fn a_plan_is_allowed_with_its_input_and_each_step_of_it_still_asks() {
    let input = json!({ "plan": "## Do\n1. it", "planFilePath": "/plans/a.md" });
    let request = request("ExitPlanMode", &input);
    let told = decision(&request, &let_go(Leave::Once)).unwrap();
    let asks_for_each = json!([{ "type": "setMode", "mode": "default", "destination": "session" }]);
    assert_eq!(
        told,
        json!({ "behavior": "allow", "updatedInput": input, "updatedPermissions": asks_for_each })
    );
}
