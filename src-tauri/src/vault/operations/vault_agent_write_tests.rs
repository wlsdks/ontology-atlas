use std::path::Path;

use serde_json::{Value, json};

use super::super::asked_page_tests::Page;
use crate::test_folder::TestFolder;
use crate::vault::grants::EnforcedScope;
use crate::vault::initialize_undo_store;

const ASKED: &str = "vault_agent_write";

fn vault(label: &str) -> TestFolder {
    initialize_undo_store(
        std::env::temp_dir().join(format!("atlas-agent-write-undo-{}", std::process::id())),
    );
    TestFolder::canonical(&format!("agent-write-{label}"))
}

/// The request to change `file` of `vault` by the agent's own tool, with `changed` laid over it.
fn edit(vault: &Path, file: &str, changed: &Value) -> Value {
    let mut asked = json!({
        "vaultPath": vault,
        "tool": "Edit",
        "nameIs": "stated",
        "toolKind": "edit",
        "review": "permission",
        "path": vault.join(file),
        "placed": "in-vault",
        "arguments": "{}",
        "atlasServer": "atlas-vault",
        "organizationFits": null,
        "removals": { "kind": "counted", "soFar": 0 },
    });
    let fields = asked.as_object_mut().unwrap();
    fields.extend(changed.as_object().unwrap().clone());
    asked
}

fn removal(vault: &Path, removals: &Value) -> Value {
    let named = json!({
        "tool": "mcp__atlas-vault__delete_concept",
        "toolKind": "other",
        "review": "ontology-write",
        "path": null,
        "placed": "elsewhere",
        "arguments": r#"{"slug":"capabilities/old","confirm":true}"#,
        "removals": removals,
    });
    edit(vault, "a.md", &named)
}

fn answer(vault: &Path, asked: &Value) -> Value {
    Page::granting(vault).reply_to(ASKED, asked).unwrap()
}

#[cfg(unix)]
#[test]
fn an_edit_of_a_note_applies_and_what_no_undo_copies_asks() {
    let vault = vault("edit");
    std::fs::write(vault.join("a.md"), "# A\n").unwrap();
    assert_eq!(
        answer(&vault, &edit(&vault, "a.md", &json!({}))),
        json!({ "kind": "applies", "target": "a.md", "removes": null })
    );
    for file in ["Makefile", ".git/a.md", "node_modules/a.md", "../a.md"] {
        assert_eq!(
            answer(&vault, &edit(&vault, file, &json!({}))),
            json!({ "kind": "asks" }),
            "{file}"
        );
    }
}

#[test]
fn the_sixth_removal_says_which_one_it_is() {
    let vault = vault("removal");
    let counted = |so_far: u32| json!({ "kind": "counted", "soFar": so_far });
    let kind = |removals| answer(&vault, &removal(&vault, &removals))["kind"].clone();
    assert_eq!(kind(counted(4)), "applies");
    assert_eq!(kind(json!({ "kind": "rest-allowed" })), "applies");
    assert_eq!(
        answer(&vault, &removal(&vault, &counted(5))),
        json!({
            "kind": "asks-over-budget",
            "target": "delete_concept",
            "removes": "capabilities/old",
        })
    );
}

#[test]
fn arguments_that_are_no_object_ask() {
    let vault = vault("arguments");
    for arguments in ["", "[]", "null", "{\"slug\":"] {
        let mut asked = removal(&vault, &json!({ "kind": "counted", "soFar": 0 }));
        asked["arguments"] = json!(arguments);
        assert_eq!(
            answer(&vault, &asked),
            json!({ "kind": "asks" }),
            "{arguments}"
        );
    }
}

#[test]
fn a_field_that_is_missing_or_unknown_is_refused() {
    let vault = vault("shape");
    let page = Page::granting(&vault);
    let whole = edit(&vault, "a.md", &json!({}));
    for field in ["nameIs", "review", "placed", "arguments", "removals"] {
        let mut asked = whole.clone();
        asked.as_object_mut().unwrap().remove(field);
        assert!(page.reply_to(ASKED, &asked).is_err(), "without {field}");
        let unknown = edit(&vault, "a.md", &json!({ field: "future" }));
        if field != "arguments" {
            assert!(page.reply_to(ASKED, &unknown).is_err(), "unknown {field}");
        }
    }
}

#[test]
fn a_folder_no_longer_listed_gets_no_verdict() {
    let vault = vault("off-the-list");
    let page = Page::with(|| EnforcedScope::granting(&[]));
    let refused = page
        .reply_to(ASKED, &edit(&vault, "a.md", &json!({})))
        .expect_err("a folder nobody lists");
    let told = serde_json::to_value(refused.told()).unwrap();
    assert_eq!(told["code"], "vault-root-not-granted");
}
