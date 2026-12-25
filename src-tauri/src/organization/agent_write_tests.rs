use serde_json::{Value, json};
use turn_judge::{Arguments, HostedCall, Review, ToolName, first_path};

use super::*;
use crate::organization::tests::{Folder, RULED_DOCUMENT, SLUG};

const DOCUMENT: &str = "organization/roles/lead.md";

fn arguments(of: Value) -> Arguments {
    serde_json::from_value(of).unwrap()
}

fn check_of(vault: &str, kind: &str, asked: Value) -> AgentWrite {
    let arguments = arguments(asked);
    let call = HostedCall {
        tool: Some("Write"),
        name_is: ToolName::Stated,
        kind: Some(kind),
        review: Review::Permission,
        path: first_path(&arguments),
        listed: &[],
        arguments: &arguments,
        atlas_server: None,
    };
    check(vault, &call)
}

#[test]
fn a_document_is_known_however_its_path_is_written() {
    let known = [
        ("/me/acme", "/me/acme/organization/roles/lead.md", DOCUMENT),
        (
            "/me/acme/",
            "/me/acme/Organization/a.md",
            "Organization/a.md",
        ),
        (
            "C:\\acme",
            "C:\\acme\\organization\\roles\\lead.md",
            DOCUMENT,
        ),
        (
            "C:\\acme\\",
            "C:\\acme/organization/roles/lead.md",
            DOCUMENT,
        ),
        (
            "/me/acme",
            "/me/acme/wiki/../organization/x.md",
            "organization/x.md",
        ),
        ("/me/acme", "organization/x.md", "organization/x.md"),
        ("/me/acme", "/me/acme/organization", "organization"),
        (
            "/me/acme",
            "/me/acme/Deliverables/week.md",
            "deliverables/week.md",
        ),
    ];
    for (vault, path, expected) in known {
        assert_eq!(
            document_at(vault, path).as_deref(),
            Some(expected),
            "{path}"
        );
    }
    let others = [
        "/me/acme/wiki/organization.md",
        "/me/acme/organizations/x.md",
        "/me/acme-2/organization/x.md",
        "/elsewhere/organization/x.md",
        "/me/acme/organization/../wiki/x.md",
        "../organization/x.md",
        "/me/acme/deliverables/_template.md",
        "/me/acme/deliverables/2026/week.md",
        "/me/acme/deliverables/notes.txt",
        "/me/acme/deliverables/.md",
    ];
    for path in others {
        assert_eq!(document_at("/me/acme", path), None, "{path}");
    }
}

#[test]
fn the_text_an_edit_leaves_is_known_or_nobody_is_told_it_is() {
    let left = |asked: Value, current: Option<&str>| text_left(&arguments(asked), current);
    let edit = |old: &str, new: &str| json!({ "old_string": old, "new_string": new });
    assert_eq!(left(json!({ "content": "x" }), None).as_deref(), Some("x"));
    assert_eq!(
        left(edit("Lead", "Head"), Some("a Lead\n")).as_deref(),
        Some("a Head\n")
    );
    assert_eq!(
        left(edit("one", ""), Some("one\ntwo\n")).as_deref(),
        Some("two\n")
    );
    assert_eq!(left(edit("", "x"), Some("")).as_deref(), Some("x"));
    assert_eq!(left(edit("", "x"), Some("there")), None);
    assert_eq!(left(edit("absent", "x"), Some("there")), None);
    assert_eq!(left(edit("a", "b"), Some("a a")), None);
    assert_eq!(left(edit("a", "b"), None), None);
    let every = json!({ "old_string": "a", "new_string": "b", "replace_all": true });
    assert_eq!(left(every, Some("a a")).as_deref(), Some("b b"));
}

#[test]
fn a_document_of_no_type_is_refused_and_what_nobody_can_read_is_asked_about() {
    let folder = Folder::plant("agent-write");
    let vault = folder.root();
    let document = format!("{SLUG}.md");
    let written = |text: &str| json!({ "file_path": document, "content": text });
    let same = written(RULED_DOCUMENT);
    assert_eq!(
        check_of(&vault, "edit", same.clone()),
        AgentWrite::Fits(document.clone())
    );
    assert_eq!(
        check_of(&vault, "read", same.clone()),
        AgentWrite::OfNoDocument
    );
    assert_eq!(check_of(&vault, "delete", same.clone()), AgentWrite::Unread);
    assert_eq!(check_of("/not/a/vault", "edit", same), AgentWrite::Unread);
    let nowhere = json!({ "file_path": "organization/nowhere/x.md", "content": "x" });
    assert!(matches!(
        check_of(&vault, "edit", nowhere),
        AgentWrite::Refused(problems) if !problems.is_empty()
    ));
    let two = json!({ "file_path": document, "path": DOCUMENT, "content": "x" });
    assert_eq!(check_of(&vault, "edit", two), AgentWrite::Unread);
    let absent = json!({ "file_path": document, "old_string": "absent", "new_string": "x" });
    assert_eq!(check_of(&vault, "edit", absent), AgentWrite::Unread);
}
