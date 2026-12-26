#![expect(
    clippy::indexing_slicing,
    clippy::unwrap_used,
    reason = "a test fails by panicking"
)]

use std::fs;

use serde_json::{Value, json};
use uuid::Uuid;

use crate::compositions::task_asks::tests::panel::PanelDesk;

const PAGE: &str = "---\ntitle: Plan\ncreated_by: human\ncompiled_at: 2026-01-01T00:00:00Z\nsources:\n  - sources/plan.pdf\nsource_hash:\n  sources/plan.pdf: abc\nstatus: draft\nsummary: A plan.\n---\n\n## Summary\n\nx\n\n## Facts\n\n- A claim. [[src:sources/plan.pdf#p1]]\n\n## Decisions\n\n## Open questions\n\n## Not in sources\n";

struct Round {
    desk: PanelDesk,
    atlas_server: String,
}

impl Round {
    fn that_may_change(what: &str) -> Self {
        Self::in_the(PanelDesk::new(), what)
    }

    fn in_the(desk: PanelDesk, what: &str) -> Self {
        for folder in ["sources", "wiki/answers", "notes"] {
            fs::create_dir_all(desk.vault().join(folder)).unwrap();
        }
        fs::write(desk.vault().join("sources/plan.pdf"), "pdf").unwrap();
        fs::write(desk.vault().join("wiki/plan.md"), PAGE).unwrap();
        let mut asked = desk.new_talk();
        asked["run"] = json!({ "kind": "of-a-round", "mayChange": what });
        asked["atlasServer"] = json!({ "kind": "the-folder", "sourceRoot": null });
        asked["connectors"] = json!([{ "name": "Issue Tracker",
            "reached": { "kind": "by-command", "command": "tracker", "args": [], "env": [] } }]);
        let told = desk.opens(&asked).unwrap();
        let atlas_server = told["atlasServer"].as_str().unwrap().to_owned();
        Self { desk, atlas_server }
    }

    /// No call of a round is a question, so each one is let go or refused.
    fn goes(&self, call: Value) -> bool {
        self.told(call).0
    }

    /// Whether it goes, and what the agent is told where it does not.
    fn told(&self, call: Value) -> (bool, String) {
        let answer = self.desk.answered(0, call).unwrap();
        let decided = &answer["hookSpecificOutput"]["permissionDecision"];
        assert!(decided == "allow" || decided == "deny", "{decided}");
        let why = &answer["hookSpecificOutput"]["permissionDecisionReason"];
        (
            decided == "allow",
            why.as_str().unwrap_or_default().to_owned(),
        )
    }

    fn writes(&self, file: &str, text: &str) -> bool {
        let file = self.desk.vault().join(file);
        self.goes(calls(
            "Write",
            &json!({ "file_path": file, "content": text }),
        ))
    }
}

fn of_server(server: &str, tool: &str, from: &str) -> Value {
    let mut call = calls(&format!("mcp__{server}__{tool}"), &json!({}));
    call["mcp_server"] = json!({ "name": server, "source": from });
    call
}

fn calls(tool: &str, input: &Value) -> Value {
    json!({
        "hook_event_name": "PreToolUse", "tool_name": tool, "tool_input": input,
        "tool_use_id": Uuid::new_v4().to_string(), "permission_mode": "default",
    })
}

#[test]
fn a_round_writes_drafts_that_fit_the_wiki_and_no_other_page() {
    let round = Round::that_may_change("pages");
    assert!(round.writes(
        "wiki/plan.md",
        &PAGE.replace("A claim.", "A sharper claim.")
    ));
    assert!(round.writes("wiki/new.md", PAGE));
    let file = round.desk.vault().join("wiki/plan.md");
    let edit = json!({ "file_path": file, "old_string": "A claim.", "new_string": "Another." });
    assert!(round.goes(calls("Edit", &edit)));

    for (page, text) in [
        (
            "wiki/plan.md",
            PAGE.replace("status: draft", "status: reviewed"),
        ),
        (
            "wiki/plan.md",
            PAGE.replace("[[src:sources/plan.pdf#p1]]", ""),
        ),
        (
            "wiki/plan.md",
            PAGE.replace("sources/plan.pdf", "sources/gone.pdf"),
        ),
        (
            "wiki/plan.md",
            PAGE.replace("title: Plan", "kind: capability\ntitle: Plan"),
        ),
        ("wiki/answers/kept.md", PAGE.to_owned()),
        ("wiki/_log.md", PAGE.to_owned()),
        ("notes/a.md", PAGE.to_owned()),
        ("sources/new.md", "From a connector".to_owned()),
    ] {
        assert!(!round.writes(page, &text), "{page}: {text}");
    }
}

#[test]
fn a_concept_is_no_page_of_a_round_wherever_it_stands() {
    let round = Round::that_may_change("pages");
    let concept = "---\nkind: capability\ntitle: Plan\n---\n";
    fs::write(round.desk.vault().join("wiki/concept.md"), concept).unwrap();
    assert!(!round.writes("wiki/concept.md", PAGE));
}

#[test]
fn a_link_carries_no_write_to_a_place_it_was_not_judged_for() {
    let round = Round::that_may_change("pages-and-sources");
    let vault = round.desk.vault();
    std::os::unix::fs::symlink(vault.join("notes"), vault.join("sources/linked")).unwrap();
    std::os::unix::fs::symlink(vault.join("wiki/plan.md"), vault.join("notes/link.md")).unwrap();
    assert!(!round.writes("sources/linked/a.md", "text"));
    assert!(!round.writes("notes/link.md", PAGE));
}

const COPY: &str = "---\nsource_url: https://service.example/1\n---\n\n# One\n";

#[test]
fn a_round_of_a_service_writes_over_what_a_service_wrote_and_nothing_else() {
    let round = Round::that_may_change("pages-and-sources");
    let sources = round.desk.vault().join("sources");
    fs::create_dir_all(sources.join("team")).unwrap();
    fs::write(sources.join("copy.md"), COPY).unwrap();
    fs::write(sources.join("own.md"), "Mine. source_url: none\n").unwrap();
    assert!(round.writes("sources/new.md", COPY));
    assert!(round.writes("sources/team/new.md", COPY));
    assert!(round.writes("sources/copy.md", "Another version"));
    assert!(round.writes("wiki/new.md", PAGE));
    for place in [
        "notes/a.md",
        "sources/own.md",
        "sources/plan.pdf",
        "sources/new.txt",
        "sources/run.sh",
        "sources/.hidden.md",
        "sources/.claude/a.md",
        "sources/CLAUDE.md",
        "sources/team/agents.md",
        "sources/team/Claude.local.md",
        "sources/GEMINI.md",
    ] {
        assert!(!round.writes(place, COPY), "{place}");
    }
}

#[test]
fn a_round_that_changes_nothing_writes_nothing() {
    let round = Round::that_may_change("nothing");
    assert!(!round.writes("wiki/new.md", PAGE));
    assert!(!round.writes("sources/new.md", "text"));
}

#[test]
fn a_round_reads_its_own_folder_and_runs_nothing() {
    let round = Round::that_may_change("pages");
    let vault = round.desk.vault();
    std::os::unix::fs::symlink("/etc", vault.join("notes/etc")).unwrap();
    for (tool, input) in [
        ("Read", json!({ "file_path": vault.join("wiki/plan.md") })),
        ("Grep", json!({ "pattern": "/a|b/" })),
        ("Glob", json!({ "pattern": "wiki/**/*.md" })),
        ("TodoWrite", json!({ "todos": [] })),
        (
            "NotebookRead",
            json!({ "notebook_path": vault.join("notes/a.ipynb") }),
        ),
        ("Agent", json!({ "description": "a", "prompt": "b" })),
    ] {
        assert!(round.goes(calls(tool, &input)), "{tool}");
    }
    for (tool, input) in [
        ("Read", json!({ "file_path": "/etc/hosts" })),
        ("Read", json!({ "file_path": "~/notes.md" })),
        (
            "Read",
            json!({ "file_path": vault.join("notes/etc/hosts") }),
        ),
        ("Grep", json!({ "pattern": "a", "path": vault.join("..") })),
        ("Glob", json!({ "pattern": "/etc/*" })),
        ("Glob", json!({ "pattern": "../**" })),
        ("NotebookRead", json!({ "notebook_path": "/etc/a.ipynb" })),
        (
            "Read",
            json!({ "file_path": vault.join("notes/.git/config") }),
        ),
        (
            "Grep",
            json!({ "pattern": "a", "path": vault.join(".Git") }),
        ),
        ("Grep", json!({ "pattern": "a", "glob": ".git/**" })),
        ("Glob", json!({ "pattern": "{.git,wiki}/config" })),
        ("Agent", json!({ "prompt": "b", "isolation": "worktree" })),
        ("Task", json!({ "prompt": "b", "subagent_type": "mine" })),
        ("WebFetch", json!({ "url": "http://localhost" })),
        ("AskUserQuestion", json!({ "questions": [] })),
        ("Bash", json!({ "command": "ls" })),
        ("Skill", json!({ "skill": "a" })),
        ("SomethingNew", json!({})),
    ] {
        assert!(!round.goes(calls(tool, &input)), "{tool} {input}");
    }
}

#[test]
fn a_round_reads_the_code_its_map_is_bound_to_wherever_it_stands() {
    let desk = PanelDesk::new();
    let vault = desk.vault();
    let code = vault.with_file_name("other");
    let id = project_source::source_digest(&[b"folder", code.to_str().unwrap().as_bytes()]);
    let bound = json!({ "projectSlug": "project", "sourceId": id, "rootPath": code, "kind": "folder",
        "boundAt": "2026-12-26",
        "receipt": { "projectSlug": "project", "sourceId": id, "sourceKind": "folder" } });
    fs::create_dir_all(vault.join(".ontology-atlas")).unwrap();
    fs::write(
        vault.join(".ontology-atlas/project-sources.json"),
        json!({ "contractVersion": 1, "bindings": [bound] }).to_string(),
    )
    .unwrap();
    let round = Round::in_the(desk, "nothing");
    let reads = |file| round.goes(calls("Read", &json!({ "file_path": file })));
    assert!(reads(code.join("src/a.rs")));
    assert!(!reads(code.join(".git/config")));
    assert!(!reads(code.with_file_name("home").join("a")));
    let seen = round.desk.seen(0);
    let atlas = &seen["servers"]["mcpServers"][&round.atlas_server];
    assert_eq!(atlas["env"]["OATLAS_REPO_ROOT"], json!(code));
    assert_eq!(seen["env"]["CLAUDE_CODE_DISABLE_ATTACHMENTS"], "1");
}

#[test]
fn a_round_reads_the_map_and_only_reads_from_the_connectors_it_was_handed() {
    let round = Round::that_may_change("pages-and-sources");
    let atlas = round.atlas_server.clone();
    assert!(round.goes(of_server(&atlas, "list_concepts", "dynamic")));
    assert!(!round.goes(of_server(&atlas, "add_concept", "dynamic")));
    assert!(!round.goes(of_server(&atlas, "list_concepts", "user")));
    assert!(round.goes(of_server("Issue_Tracker", "search", "dynamic")));
    assert!(!round.goes(of_server("Issue_Tracker", "search", "user")));
    assert!(!round.goes(of_server("another", "search", "dynamic")));
    for changes in ["delete_issue", "send_message", "get_or_create", "issue"] {
        let (goes, why) = round.told(of_server("Issue_Tracker", changes, "dynamic"));
        assert!(!goes && why.contains("only reads"), "{changes}: {why}");
    }
}
