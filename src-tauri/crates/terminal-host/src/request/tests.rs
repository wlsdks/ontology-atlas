use super::*;

fn reported(tool: &str, input: &Value) -> Value {
    json!({
        "session_id": "a", "cwd": "/work", "permission_mode": "default",
        "hook_event_name": "PermissionRequest", "tool_name": tool, "tool_input": input,
        "permission_suggestions": [{ "type": "addRules", "behavior": "allow" }]
    })
}

fn choice() -> Value {
    json!({ "questions": [
        { "question": "Which colour?", "header": "Colour", "multiSelect": false,
          "options": [{ "label": "Red", "description": "warm" }, { "label": "Blue" }] },
        { "question": "Which sizes?", "header": "Sizes", "multiSelect": true,
          "options": [{ "label": "S" }, { "label": "L" }] },
    ], "metadata": { "kept": true } })
}

fn decision(request: &Request, answer: &Answer) -> Option<Value> {
    let line = request.line_for(answer)?;
    assert_eq!(line.matches('\n').count(), 1, "the hook reads one line");
    let told: Value = serde_json::from_str(&line).unwrap();
    assert_eq!(
        told["hookSpecificOutput"]["hookEventName"],
        "PermissionRequest"
    );
    Some(told["hookSpecificOutput"]["decision"].clone())
}

fn picked(picked: &[&[&str]]) -> Answer {
    let picked = picked
        .iter()
        .map(|one| one.iter().map(ToString::to_string).collect());
    Answer::Choose {
        picked: picked.collect(),
    }
}

#[test]
fn leave_is_given_as_asked_and_a_refusal_carries_the_reason_whole() {
    let command = "echo 'a\nb' && rm -rf \"한글\"";
    let request =
        Request::read(reported("Bash", &json!({ "command": command, "new": 1 }))).unwrap();
    let Asked::Leave { tool, input } = &request.what else {
        panic!("leave")
    };
    assert_eq!(
        (tool.as_str(), &input["command"], &input["new"]),
        ("Bash", &json!(command), &json!(1))
    );
    assert_eq!(request.folder.as_deref(), Some("/work"));
    assert_eq!(
        decision(&request, &Answer::AllowOnce).unwrap(),
        json!({ "behavior": "allow" })
    );
    let refused = |reason: &str| {
        decision(
            &request,
            &Answer::Refuse {
                reason: reason.into(),
            },
        )
        .unwrap()
    };
    assert_eq!(
        refused(" use \"파일\"\nnot this "),
        json!({ "behavior": "deny", "message": "use \"파일\"\nnot this" })
    );
    assert_eq!(refused(" \n")["message"], NO_REASON);
    assert!(request.line_for(&picked(&[&["Red"]])).is_none());
}

#[test]
fn a_choice_is_answered_with_all_it_came_with() {
    let request = Request::read(reported("AskUserQuestion", &choice())).unwrap();
    let told = decision(&request, &picked(&[&["내 답, own"], &["S", "L"]])).unwrap();
    assert_eq!(told["behavior"], "allow");
    let mut input = choice();
    input["answers"] = json!({ "Which colour?": "내 답, own", "Which sizes?": "S, L" });
    assert_eq!(told["updatedInput"], input);
    let not_fitting: [&[&[&str]]; 5] = [
        &[&["Red"]],
        &[&["Red", "Blue"], &["S"]],
        &[&["Red"], &[]],
        &[&[" "], &["S"]],
        &[&["Red"], &["S"], &["S"]],
    ];
    for one in not_fitting {
        assert!(request.line_for(&picked(one)).is_none(), "{one:?}");
    }
    assert!(request.line_for(&Answer::AllowOnce).is_none());
    assert_eq!(
        decision(
            &request,
            &Answer::Refuse {
                reason: String::new()
            }
        )
        .unwrap()["behavior"],
        "deny"
    );
}

#[test]
fn a_plan_is_allowed_with_its_input_and_each_step_of_it_still_asks() {
    let input = json!({ "plan": "## Do\n1. it", "planFilePath": "/plans/a.md" });
    let request = Request::read(reported("ExitPlanMode", &input)).unwrap();
    assert!(matches!(&request.what, Asked::Plan { plan } if plan == "## Do\n1. it"));
    let told = decision(&request, &Answer::AllowOnce).unwrap();
    let asks_for_each = json!([{ "type": "setMode", "mode": "default", "destination": "session" }]);
    assert_eq!(
        told,
        json!({ "behavior": "allow", "updatedInput": input, "updatedPermissions": asks_for_each })
    );
}

#[test]
fn what_is_not_known_is_left_to_the_terminal() {
    let with = |change: fn(&mut Value)| {
        let mut one = reported("Bash", &json!({ "command": "ls" }));
        change(&mut one);
        Request::read(one).is_none()
    };
    assert!(!with(|_| {}));
    assert!(with(|one| one["agent_id"] = json!("a1")));
    assert!(with(|one| one["hook_event_name"] = json!("PreToolUse")));
    assert!(with(|one| one["tool_input"] = json!("ls")));
    assert!(with(|one| one["tool_name"] = json!(null)));
    assert!(Request::read(json!([1])).is_none());
    let mut same = choice();
    same["questions"][1]["question"] = json!("Which colour?");
    for input in [
        same,
        json!({ "questions": [] }),
        json!({}),
        json!({ "questions": [{ "question": "a" }] }),
    ] {
        assert!(Request::read(reported("AskUserQuestion", &input)).is_none());
    }
    assert!(Request::read(reported("ExitPlanMode", &json!({}))).is_none());
}
