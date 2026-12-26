use serde_json::json;

use super::*;

const TASK: &str = "/work/shop-coupon";

fn wanted(tool: &str, input: &Value) -> Value {
    let place = WorkFolder::of(Path::new(TASK));
    let wanted = super::wanted(tool, input.as_object().unwrap(), &place);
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
fn a_folder_reached_by_a_link_is_the_same_folder() {
    let place = tempfile::tempdir().unwrap();
    let real = place.path().canonicalize().unwrap().join("real");
    let link = place.path().join("link");
    std::fs::create_dir(&real).unwrap();
    std::os::unix::fs::symlink(&real, &link).unwrap();
    let folder = WorkFolder::of(&link);
    assert!(folder.holds(real.to_str().unwrap()));
    assert_eq!(folder.name(real.join("a").to_str().unwrap()), "a");
}

#[test]
fn a_korean_name_is_one_name_however_it_is_spelled() {
    let folder = WorkFolder::of(Path::new("/work/\u{ac00}\u{ac8c}"));
    let decomposed = "/work/\u{1100}\u{1161}\u{1100}\u{1166}/a.ts";
    assert_eq!(folder.name(decomposed), "a.ts");
}

#[test]
fn a_question_in_an_unknown_form_is_not_taken() {
    let question = |text: &str| json!({ "question": text, "options": [{ "label": "Red" }] });
    let place = WorkFolder::of(Path::new(TASK));
    let is_taken = |tool: &str, input: Value| {
        super::wanted(tool, input.as_object().unwrap(), &place).is_some()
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

#[cfg(unix)]
#[test]
fn a_link_that_leads_out_is_shown_by_the_whole_path_it_leads_to() {
    use std::os::unix::fs::symlink;
    let (folder, away) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let (work, away) = (folder.path(), away.path().canonicalize().unwrap());
    std::fs::create_dir(work.join("src")).unwrap();
    std::fs::write(away.join("passwd"), "").unwrap();
    symlink(&away, work.join("docs")).unwrap();
    symlink(away.join("not yet"), work.join("new")).unwrap();
    symlink("src", work.join("inside")).unwrap();
    symlink("round", work.join("round")).unwrap();
    let place = WorkFolder::of(work);
    let name = |path: &str| place.name(&work.join(path).to_string_lossy());
    let leads = |path: &str| away.join(path).to_string_lossy().into_owned();
    assert_eq!(name("docs/passwd"), leads("passwd"));
    assert_eq!(name("docs/a/b"), leads("a/b"));
    assert_eq!(name("new"), leads("not yet"));
    assert_eq!(place.name("docs/passwd"), leads("passwd"));
    assert_eq!(name("src/a"), "src/a");
    assert_eq!(name("inside/a"), "inside/a");
    assert_eq!(place.name("src/a"), "src/a");
    assert_eq!(name("round/a"), work.join("round/a").to_string_lossy());
    assert!(!place.holds(&work.join("docs").to_string_lossy()));
    assert!(place.holds(&work.join("src").to_string_lossy()));
}
