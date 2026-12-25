#![cfg_attr(
    unix,
    expect(clippy::disallowed_methods, reason = "a test plants a link")
)]

use std::time::SystemTime;

use serde_json::json;

use super::*;

const TASK: &str = "/work/shop-coupon";

fn told(tool: &str, input: &Value, works_in: Option<&str>) -> Value {
    let ask = Ask {
        id: Uuid::nil(),
        asked_at: SystemTime::UNIX_EPOCH,
        folder: works_in.map(ToOwned::to_owned),
        what: Asked::Leave {
            tool: tool.into(),
            input: input.as_object().unwrap().clone(),
        },
    };
    let shown = shown(ask, Uuid::nil(), "t".into(), Path::new(TASK));
    serde_json::to_value(shown).unwrap()
}

fn wanted(tool: &str, input: &Value) -> Value {
    told(tool, input, Some(TASK))["what"].clone()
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

#[test]
fn only_a_folder_outside_the_task_s_is_named() {
    let elsewhere = |works_in: Option<&str>| {
        told("Bash", &json!({ "command": "a" }), works_in)["elsewhere"].clone()
    };
    assert_eq!(elsewhere(Some(TASK)), Value::Null);
    assert_eq!(elsewhere(Some("/work/shop-coupon/src")), Value::Null);
    assert_eq!(elsewhere(None), Value::Null);
    assert_eq!(elsewhere(Some("/work/shop")), "/work/shop");
}

#[cfg(unix)]
#[test]
fn a_folder_reached_by_a_link_is_the_same_folder() {
    let place = tempfile::tempdir().unwrap();
    let real = place.path().canonicalize().unwrap().join("real");
    let link = place.path().join("link");
    std::fs::create_dir(&real).unwrap();
    std::os::unix::fs::symlink(&real, &link).unwrap();
    let folder = Folder::of(&link);
    assert!(folder.inside(real.to_str().unwrap()).is_some());
    assert_eq!(folder.name(real.join("a").to_str().unwrap()), "a");
}

#[test]
fn a_korean_name_is_one_name_however_it_is_spelled() {
    let folder = Folder::of(Path::new("/work/\u{ac00}\u{ac8c}"));
    assert_eq!(
        folder.name("/work/\u{1100}\u{1161}\u{1100}\u{1166}/a.ts"),
        "a.ts"
    );
}
