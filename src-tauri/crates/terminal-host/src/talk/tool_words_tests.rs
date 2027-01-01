use std::path::Path;

use agent_programs::ClaudeCode;
use serde_json::json;

use super::*;

const TASK: &str = "/work/shop-coupon";

fn wanted(tool: &str, input: &Value) -> Value {
    let place = WorkFolder::of(Path::new(TASK));
    let wanted = super::wanted(&ClaudeCode, tool, input.as_object().unwrap(), &place);
    serde_json::to_value(wanted.unwrap()).unwrap()
}

#[test]
fn a_command_is_told_whole_with_all_it_was_given() {
    let input = json!({
        "command": "a &&\n  b \u{202e}", "description": "Do it", "timeout": 600_000,
        "run_in_background": true, "dangerouslyDisableSandbox": true,
    });
    let told = wanted("Bash", &input);
    assert_eq!(
        told,
        json!({
            "kind": "command", "command": "a &&\n  b \u{202e}", "description": "Do it",
            "inBackground": true, "limitMs": 600_000,
            "others": [{ "name": "dangerouslyDisableSandbox", "value": "true" }],
        })
    );
}

#[test]
fn a_value_of_another_form_stays_among_the_fields() {
    let told = wanted(
        "Bash",
        &json!({ "command": "a", "timeout": "soon", "description": ["b"] }),
    );
    assert_eq!(
        (&told["limitMs"], &told["description"]),
        (&Value::Null, &Value::Null)
    );
    let others = told["others"].as_array().unwrap();
    assert!(
        others.contains(&json!({ "name": "timeout", "value": "soon" })),
        "{others:?}"
    );
    assert!(
        others.contains(&json!({ "name": "description", "value": "[\n  \"b\"\n]" })),
        "{others:?}"
    );
    for (tool, input) in [
        ("Bash", json!({ "command": ["a"] })),
        ("Bash", json!({})),
        ("Edit", json!({ "file_path": "/a", "old_string": "b" })),
        ("Write", json!({ "file_path": 1, "content": "b" })),
        ("mcp__shop__order", json!({ "command": "a" })),
    ] {
        let told = wanted(tool, &input);
        assert_eq!(
            (&told["kind"], &told["name"]),
            (&json!("tool"), &json!(tool))
        );
        assert_eq!(
            told["fields"].as_array().unwrap().len(),
            input.as_object().unwrap().len()
        );
    }
}

#[test]
fn a_file_is_named_from_the_task_s_folder_and_whole_outside_it() {
    let file = |path: &str| {
        let edit =
            json!({ "file_path": path, "old_string": "b", "new_string": "", "replace_all": true });
        let told = wanted("Edit", &edit);
        assert_eq!(
            (&told["before"], &told["everywhere"]),
            (&json!("b"), &json!(true))
        );
        let write = wanted("Write", &json!({ "file_path": path, "content": "한글" }));
        assert_eq!(
            (&write["file"], &write["text"]),
            (&told["file"], &json!("한글"))
        );
        told["file"].as_str().unwrap().to_owned()
    };
    assert_eq!(file("/work/shop-coupon/src/a.ts"), "src/a.ts");
    for outside in [
        "/work/shop-coupon-2/a.ts",
        "/work/shop-coupon/../shop/a.ts",
        "/etc/hosts",
        "a.ts",
        "/work/shop-coupon",
    ] {
        assert_eq!(file(outside), outside);
    }
}

#[cfg(unix)]
#[test]
fn a_notebook_is_named_by_where_it_is_written() {
    let outside = tempfile::tempdir().unwrap();
    let outside = confined_files::real_path(outside.path()).unwrap();
    let work = outside.join("work");
    std::fs::create_dir(&work).unwrap();
    std::os::unix::fs::symlink(outside.join("theirs.ipynb"), work.join("a.ipynb")).unwrap();
    let place = WorkFolder::of(&work);
    let named = |file: &str| {
        let input = json!({ "notebook_path": work.join(file), "new_source": "x" });
        let told = super::wanted(
            &ClaudeCode,
            "NotebookEdit",
            input.as_object().unwrap(),
            &place,
        );
        let told = serde_json::to_value(told.unwrap()).unwrap();
        let mut fields = told["fields"].as_array().unwrap().iter();
        let path = fields.find(|field| field["name"] == "notebook_path");
        path.unwrap()["value"].as_str().unwrap().to_owned()
    };
    assert_eq!(
        named("a.ipynb"),
        outside.join("theirs.ipynb").to_str().unwrap()
    );
    assert_eq!(named("b.ipynb"), "b.ipynb");
}

#[test]
fn a_question_in_an_unknown_form_is_not_taken() {
    let question = |text: &str| json!({ "question": text, "options": [{ "label": "Red" }] });
    let place = WorkFolder::of(Path::new(TASK));
    let is_taken = |tool: &str, input: Value| {
        super::wanted(&ClaudeCode, tool, input.as_object().unwrap(), &place).is_some()
    };
    assert!(is_taken(
        "AskUserQuestion",
        json!({ "questions": [question("a"), question("b")] })
    ));
    for input in [
        json!({ "questions": [question("a"), question("a")] }),
        json!({ "questions": [] }),
        json!({}),
        json!({ "questions": [{ "question": "a" }] }),
    ] {
        assert!(!is_taken("AskUserQuestion", input));
    }
    assert!(!is_taken("ExitPlanMode", json!({})));
}

/// The person reads what will be typed, and a secret in it stays one.
#[test]
fn what_the_hand_is_to_type_is_told_without_its_secret() {
    let input = json!({ "app": "Notes", "part": "API token", "text": "swordfish" });
    let fields = |tool: &str| wanted(tool, &input)["fields"].clone();
    let told = fields("mcp__atlas-hand__write");
    let value = |of: &str| {
        let mut told = told.as_array().unwrap().iter();
        told.find(|field| field["name"] == of).unwrap()["value"].clone()
    };
    assert_eq!(
        (value("app"), value("part"), value("text")),
        (json!("Notes"), json!("API token"), json!("••••"))
    );
    assert!(fields("mcp__shop__order").to_string().contains("swordfish"));
    let phrase =
        json!({ "app": "Notes", "part": "Recovery phrase", "text": "abandon ability able" });
    let told = wanted("mcp__atlas-hand__write", &phrase);
    assert!(!told.to_string().contains("ability"), "{told}");
}
