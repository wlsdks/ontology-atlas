//! A write that replaces text proves it saw that text (docs/specs/2026-12-16-mcp-write-revision.md):
//! the revision a full read answered, compared with the file's bytes. A person's edit made after the
//! read survives whatever time the file shows, a missing guard is refused before anyone is asked, and
//! a revision is handed out only beside the text it names.

#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    clippy::indexing_slicing,
    reason = "these tests start the program, plant and read the files a write leaves, and read answers by key"
)]

mod support;

use std::time::{Duration, SystemTime};

use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use support::{INITIALIZED, Live, call, request};

const WAIT: Duration = Duration::from_secs(10);
const SILENCE: Duration = Duration::from_millis(300);

const PLANTED: &str = "A line a person added.";

fn node(uid: char, slug: &str, extra: &str) -> String {
    let eight = uid.to_string().repeat(8);
    let four = uid.to_string().repeat(3);
    let twelve = uid.to_string().repeat(12);
    format!(
        "---\nuid: {eight}-{uid}{four}-4{four}-8{four}-{twelve}\nslug: {slug}\nkind: document\ntitle: {slug}\nstatus: draft\n{extra}---\n\nBody of {slug}.\n"
    )
}

struct Vault {
    live: Live,
    folder: tempfile::TempDir,
    /// The edits planted for a moment inside a write (`planted_edits`).
    orders: tempfile::TempDir,
    next_id: u32,
}

/// What one call did: the questions put to the person, then the answer.
struct Outcome {
    questions: usize,
    result: Value,
}

impl Outcome {
    fn structured(&self) -> &Value {
        &self.result["structuredContent"]
    }

    fn text(&self) -> &str {
        self.result["content"][0]["text"]
            .as_str()
            .unwrap_or_default()
    }
}

impl Vault {
    fn start_with(variables: &[(&str, &str)], capabilities: &str) -> Self {
        let folder = tempfile::tempdir().expect("vault");
        let files = [
            ("notes", node('1', "notes", "")),
            ("other", node('2', "other", "")),
            ("third", node('3', "third", "relates: [other]\n")),
        ];
        for (slug, text) in files {
            std::fs::write(folder.path().join(format!("{slug}.md")), text).expect("plant");
        }
        Self::over(folder, variables, capabilities)
    }

    fn over(folder: tempfile::TempDir, variables: &[(&str, &str)], capabilities: &str) -> Self {
        let path = folder.path().to_string_lossy().into_owned();
        let orders = tempfile::tempdir().expect("orders");
        let orders_path = orders.path().to_string_lossy().into_owned();
        let mut environment = vec![
            ("OATLAS_VAULT", path.as_str()),
            ("ATLAS_TEST_PLANTED_EDITS", orders_path.as_str()),
        ];
        environment.extend_from_slice(variables);
        let mut live = Live::start(&environment);
        live.send(&request(
            1,
            "initialize",
            &format!(
                r#"{{"protocolVersion":"2025-06-18","capabilities":{capabilities},"clientInfo":{{"name":"revision-test","version":"1"}}}}"#
            ),
        ));
        live.send(INITIALIZED);
        live.next_line(WAIT).expect("initialize is answered");
        Self {
            live,
            folder,
            orders,
            next_id: 2,
        }
    }

    fn start() -> Self {
        Self::start_with(&[], "{}")
    }

    /// A vault that asks a person before every write, and a client that can ask.
    fn asking() -> Self {
        Self::start_with(&[("OATLAS_WRITE_CONSENT", "1")], r#"{"elicitation":{}}"#)
    }

    /// The same vault in a new process, which remembers nothing this one served.
    fn restarted(self) -> Self {
        let Self { live, folder, .. } = self;
        drop(live);
        Self::over(folder, &[], "{}")
    }

    /// Calls `tool`; `while_asked` runs before each question is answered yes.
    fn run(&mut self, tool: &str, arguments: &Value, while_asked: impl Fn(&Self)) -> Outcome {
        let id = self.next_id;
        self.next_id += 1;
        self.live.send(&call(id, tool, &arguments.to_string()));
        let mut questions = 0;
        loop {
            let line = self.live.next_line(WAIT).expect("a line from the server");
            let message: Value = serde_json::from_str(&line).expect("json");
            if message["method"] == "elicitation/create" {
                questions += 1;
                while_asked(self);
                self.live.send(&format!(
                    "{{\"jsonrpc\":\"2.0\",\"id\":{},\"result\":{{\"action\":\"accept\"}}}}\n",
                    message["id"]
                ));
                continue;
            }
            return Outcome {
                questions,
                result: message["result"].clone(),
            };
        }
    }

    /// The structured answer of one call.
    fn call(&mut self, tool: &str, arguments: &Value) -> Value {
        self.run(tool, arguments, |_| {}).structured().clone()
    }

    fn full_read(&mut self, slug: &str) -> Value {
        self.call("get_concepts", &json!({"slugs": [slug], "body": "full"}))["concepts"][0].clone()
    }

    fn revision(&mut self, slug: &str) -> Value {
        let read = self.full_read(slug);
        assert!(read["revision"].is_string(), "{read}");
        read["revision"].clone()
    }

    fn path(&self, slug: &str) -> std::path::PathBuf {
        self.folder.path().join(format!("{slug}.md"))
    }

    fn file(&self, slug: &str) -> Option<String> {
        std::fs::read_to_string(self.path(slug)).ok()
    }

    /// The revision of the bytes on disk, worked out without the server.
    fn hash_on_disk(&self, slug: &str) -> Value {
        let bytes = std::fs::read(self.path(slug)).expect("the file");
        json!(first_sixteen_hex(&bytes))
    }

    /// A person's edit of `slug` whose file time is the old one plus `later`.
    fn edit(&self, slug: &str, later: Duration) {
        let path = self.path(slug);
        let time = std::fs::metadata(&path)
            .and_then(|metadata| metadata.modified())
            .expect("the file's time");
        let text = std::fs::read_to_string(&path).expect("the file");
        std::fs::write(&path, format!("{text}\n{PLANTED}\n")).expect("the edit");
        set_time(&path, time + later);
    }

    /// Has another program write `text` to the file of `slug` at `moment` of the next write.
    fn plant(&self, slug: &str, moment: &str, text: &str) {
        let order = format!("{}\n{text}", self.path(slug).display());
        std::fs::write(self.orders.path().join(moment), order).expect("the order");
    }

    /// Whether every planted edit was made, so a test cannot pass because none was.
    fn plants_made(&self) -> bool {
        std::fs::read_dir(self.orders.path()).is_ok_and(|mut waiting| waiting.next().is_none())
    }

    fn silent(&mut self) -> bool {
        self.live.next_line(SILENCE).is_none()
    }
}

fn set_time(path: &std::path::Path, time: SystemTime) {
    std::fs::File::options()
        .write(true)
        .open(path)
        .and_then(|file| file.set_modified(time))
        .expect("the file's time set back");
}

fn first_sixteen_hex(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .take(8)
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

/// A write of this release that needs a guard: what it calls, the file it replaces text of, and the
/// arguments it sends with `guard` merged in where that file's guard goes.
struct GuardedWrite {
    name: &'static str,
    tool: &'static str,
    arguments: fn(Value) -> Value,
    /// Whether the refusal speaks for one file, and so carries its text.
    one_file: bool,
}

/// Every one of them replaces text of `other`.
const GUARDED: [GuardedWrite; 7] = [
    GuardedWrite {
        name: "a body",
        tool: "patch_concept",
        arguments: |guard| with(json!({"slug": "other", "body": "The agent's body."}), guard),
        one_file: true,
    },
    GuardedWrite {
        name: "an existing key",
        tool: "patch_concept",
        arguments: |guard| {
            with(
                json!({"slug": "other", "frontmatter": {"title": "Renamed"}}),
                guard,
            )
        },
        one_file: true,
    },
    GuardedWrite {
        name: "a removed key",
        tool: "patch_concept",
        arguments: |guard| {
            with(
                json!({"slug": "other", "frontmatter": {"status": null}}),
                guard,
            )
        },
        one_file: true,
    },
    GuardedWrite {
        name: "a body in patches",
        tool: "patch_concept",
        arguments: |guard| {
            json!({"patches": [
                {"slug": "notes", "frontmatter": {"added": "v"}},
                with(json!({"slug": "other", "body": "The agent's body."}), guard),
            ]})
        },
        one_file: false,
    },
    GuardedWrite {
        name: "an existing key in patches",
        tool: "patch_concept",
        arguments: |guard| json!({"patches": [with(json!({"slug": "other", "frontmatter": {"status": "final"}}), guard)]}),
        one_file: false,
    },
    GuardedWrite {
        name: "a delete",
        tool: "delete_concept",
        arguments: |guard| {
            with(
                json!({"slug": "other", "confirm": true, "force": true}),
                guard,
            )
        },
        one_file: true,
    },
    GuardedWrite {
        name: "a merge",
        tool: "merge_concepts",
        arguments: |guard| {
            with(
                json!({"fromSlug": "other", "intoSlug": "notes", "confirm": true}),
                guard,
            )
        },
        one_file: true,
    },
];

fn with(mut arguments: Value, guard: Value) -> Value {
    if let (Some(arguments), Value::Object(guard)) = (arguments.as_object_mut(), guard) {
        arguments.extend(guard);
    }
    arguments
}

/// Every file of the vault with its bytes, so a refusal can be shown to have written nothing.
fn bytes_of(vault: &Vault) -> Vec<Option<String>> {
    ["notes", "other", "third"]
        .map(|slug| vault.file(slug))
        .to_vec()
}

#[test]
fn an_edit_in_the_same_instant_as_the_read_survives_every_write_that_replaces_text() {
    for write in &GUARDED {
        for later in [Duration::ZERO, Duration::from_micros(400)] {
            let name = format!("{} with an edit {later:?} later", write.name);
            let mut vault = Vault::start();
            let revision = vault.revision("other");
            vault.edit("other", later);
            let before = bytes_of(&vault);
            let outcome = vault.run(
                write.tool,
                &(write.arguments)(json!({"expected_revision": revision})),
                |_| {},
            );
            let answer = outcome.structured();
            assert_eq!(outcome.result["isError"], true, "{name}: {answer}");
            assert_eq!(answer["errorCode"], "vault_conflict", "{name}: {answer}");
            assert_eq!(bytes_of(&vault), before, "{name}");
            let error = answer["error"].as_str().unwrap_or_default();
            if write.one_file {
                let sent = revision.as_str().unwrap_or_default();
                let now = first_sixteen_hex(before[1].as_deref().unwrap_or_default().as_bytes());
                assert_eq!(answer["currentRevision"], now.as_str(), "{name}");
                assert_eq!(
                    error,
                    format!(
                        "other changed after revision {sent}; it is at {now} now. Nothing was changed. Its whole text is in current: merge your change into it, then send the call again with expected_revision: \"{now}\"."
                    ),
                    "{name}"
                );
                let body = answer["current"]["body"].as_str().unwrap_or_default();
                assert!(body.contains(PLANTED), "{name}: {answer}");
            } else {
                assert_eq!(answer.get("current"), None, "{name}");
                assert_eq!(answer.get("currentRevision"), None, "{name}");
                assert!(!outcome.text().contains(PLANTED), "{name}");
                assert!(
                    error.contains("(other) changed after the revision it sent"),
                    "{name}: {error}"
                );
                assert!(
                    error.contains(r#"get_concepts({slugs:["other"], body:"full"})"#),
                    "{name}: {error}"
                );
            }
        }
    }
}

/// The hole the revision closes: a time says nothing after a restart, and a later list read at the
/// same time makes the edited bytes the ones this session served. The same two steps with the
/// revision of the read keep the edit.
#[test]
fn the_revision_holds_where_the_time_is_forgotten() {
    for restart in [true, false] {
        let mut vault = Vault::start();
        let revision = vault.revision("other");
        vault.edit("other", Duration::ZERO);
        if restart {
            vault = vault.restarted();
        } else {
            vault.call("list_concepts", &json!({}));
        }
        let answer = vault.call(
            "patch_concept",
            &json!({"slug": "other", "body": "x", "expected_revision": revision}),
        );
        assert_eq!(answer["errorCode"], "vault_conflict", "{answer}");
        assert!(
            vault
                .file("other")
                .is_some_and(|text| text.contains(PLANTED))
        );
    }
}

#[test]
fn a_write_that_sends_no_guard_is_refused_before_anyone_is_asked_and_one_retry_succeeds() {
    for write in &GUARDED {
        let name = write.name;
        let mut vault = Vault::asking();
        let before = bytes_of(&vault);
        let refused = vault.run(write.tool, &(write.arguments)(json!({})), |_| {});
        let answer = refused.structured();
        assert_eq!(answer["errorCode"], "guard_required", "{name}: {answer}");
        assert_eq!(refused.result["isError"], true, "{name}");
        assert_eq!(refused.questions, 0, "{name}: no card was shown");
        assert_eq!(bytes_of(&vault), before, "{name}");
        let revision = if write.one_file {
            assert_eq!(
                answer["current"]["body"], "\nBody of other.\n",
                "{name}: {answer}"
            );
            assert_eq!(answer["current"]["frontmatter"]["title"], "other", "{name}");
            // A host that shows an agent only the text of a failure shows it the file too.
            assert!(refused.text().contains("Body of other."), "{name}");
            answer["currentRevision"].clone()
        } else {
            assert_eq!(answer.get("current"), None, "{name}");
            assert_eq!(answer.get("currentRevision"), None, "{name}");
            let error = answer["error"].as_str().unwrap_or_default();
            assert!(
                error.contains(r#"Read it with get_concepts({slugs:["other"], body:"full"})"#),
                "{name}: {error}"
            );
            vault.revision("other")
        };
        assert_eq!(revision, vault.hash_on_disk("other"), "{name}");
        let written = vault.run(
            write.tool,
            &(write.arguments)(json!({"expected_revision": revision})),
            |_| {},
        );
        let answer = written.structured();
        assert_eq!(answer["ok"], true, "{name}: {answer}");
        assert_eq!(written.questions, 1, "{name}: the retry is asked about");
        let row = match write.tool {
            "patch_concept" if write.one_file => Some(answer),
            "patch_concept" => answer["patches"].as_array().and_then(|rows| rows.last()),
            _ => None,
        };
        match row {
            Some(row) => assert_eq!(row["revision"], vault.hash_on_disk("other"), "{name}"),
            None => assert_eq!(vault.file("other"), None, "{name}: the file is gone"),
        }
        assert!(vault.silent(), "{name}: nothing else was asked or said");
    }
}

/// The revision a write answers names the text the write left, not what the file holds by the time
/// the answer is made: handing out the later one would let the edit be erased unread.
#[test]
fn an_edit_between_the_commit_and_the_answer_does_not_change_the_revision_answered() {
    let body = json!({"slug": "other", "body": "The agent's body."});
    let mut quiet = Vault::start();
    let revision = quiet.revision("other");
    let undisturbed = quiet.call(
        "patch_concept",
        &with(body.clone(), json!({"expected_revision": revision})),
    );
    assert_eq!(undisturbed["revision"], quiet.hash_on_disk("other"));

    let mut vault = Vault::start();
    let edited = format!("{}{PLANTED}\n", node('2', "other", ""));
    vault.plant("other", "after-commit", &edited);
    let answer = vault.call(
        "patch_concept",
        &with(body.clone(), json!({"expected_revision": revision})),
    );
    assert_eq!(answer["ok"], true, "{answer}");
    assert!(vault.plants_made());
    assert_eq!(answer["revision"], undisturbed["revision"], "{answer}");
    assert_eq!(vault.file("other").as_deref(), Some(edited.as_str()));
    let next = vault.call(
        "patch_concept",
        &with(body, json!({"expected_revision": answer["revision"]})),
    );
    assert_eq!(next["errorCode"], "vault_conflict", "{next}");
    assert_eq!(vault.file("other").as_deref(), Some(edited.as_str()));
}

/// The commit compares the file with the text the write was planned from, at the last moment before
/// the file is replaced, so an edit that lands inside the call is kept too.
#[test]
fn an_edit_inside_the_call_is_kept() {
    let edited = format!("{}{PLANTED}\n", node('2', "other", ""));
    for moment in ["before-entry-0", "after-check-0"] {
        for write in &GUARDED {
            let name = format!("{} with an edit at {moment}", write.name);
            let mut vault = Vault::start();
            let revision = vault.revision("other");
            vault.plant("other", moment, &edited);
            let answer = vault.call(
                write.tool,
                &(write.arguments)(json!({"expected_revision": revision})),
            );
            assert!(vault.plants_made(), "{name}");
            assert_eq!(answer["errorCode"], "vault_conflict", "{name}: {answer}");
            assert_eq!(
                vault.file("other").as_deref(),
                Some(edited.as_str()),
                "{name}"
            );
        }
    }
}

#[test]
fn an_edit_made_while_the_card_is_open_is_kept() {
    let mut vault = Vault::asking();
    let revision = vault.revision("other");
    let outcome = vault.run(
        "patch_concept",
        &json!({"slug": "other", "body": "x", "expected_revision": revision}),
        |vault| vault.edit("other", Duration::ZERO),
    );
    assert_eq!(outcome.questions, 1);
    let answer = outcome.structured();
    assert_eq!(answer["errorCode"], "vault_conflict", "{answer}");
    assert!(
        vault
            .file("other")
            .is_some_and(|text| text.contains(PLANTED))
    );
}

#[test]
fn a_revision_is_handed_out_only_beside_the_text_it_names() {
    let mut vault = Vault::start();
    let read = vault.full_read("other");
    assert_eq!(read["revision"], vault.hash_on_disk("other"));
    let stale = read["revision"].clone();
    vault.edit("other", Duration::ZERO);

    let unguarded = [
        ("get_concepts", json!({"slugs": ["other"]})),
        (
            "get_concepts",
            json!({"slugs": ["other"], "body": "excerpt"}),
        ),
        ("list_concepts", json!({})),
        ("find_backlinks", json!({"slug": "other"})),
        (
            "merge_concepts",
            json!({"fromSlug": "other", "intoSlug": "notes"}),
        ),
        ("delete_concept", json!({"slug": "other"})),
        (
            "patch_concept",
            json!({"slug": "other", "frontmatter": {"added": "v"}}),
        ),
        // The same key again: the patch that changes nothing.
        (
            "patch_concept",
            json!({"slug": "other", "frontmatter": {"added": "v"}}),
        ),
        (
            "patch_concept",
            json!({"patches": [{"slug": "other", "frontmatter": {"more": "v"}}]}),
        ),
        (
            "add_relations",
            json!({"relations": [{"from": "other", "to": "notes", "type": "relates"}]}),
        ),
        (
            "remove_relation",
            json!({"from": "other", "to": "notes", "type": "relates", "confirm": true}),
        ),
    ];
    let reads = [
        "get_concepts",
        "list_concepts",
        "find_backlinks",
        "merge_concepts",
        "delete_concept",
    ];
    for (tool, arguments) in &unguarded {
        let outcome = vault.run(tool, arguments, |_| {});
        assert!(
            outcome.result.get("isError").is_none(),
            "{tool}: {}",
            outcome.text()
        );
        assert_eq!(
            member_named(outcome.structured(), "revision"),
            None,
            "{tool}"
        );
        if !reads.contains(tool) {
            assert_eq!(member_named(outcome.structured(), "mtime"), None, "{tool}");
        }
    }
    // None of them gave a newer token, so what the agent holds is the read before the edit.
    let answer = vault.call(
        "patch_concept",
        &json!({"slug": "other", "body": "x", "expected_revision": stale}),
    );
    assert_eq!(answer["errorCode"], "vault_conflict", "{answer}");
    assert!(
        vault
            .file("other")
            .is_some_and(|text| text.contains(PLANTED))
    );
}

/// The first member called `name` anywhere in `value`.
fn member_named<'a>(value: &'a Value, name: &str) -> Option<&'a Value> {
    match value {
        Value::Object(members) => members
            .get(name)
            .or_else(|| members.values().find_map(|item| member_named(item, name))),
        Value::Array(items) => items.iter().find_map(|item| member_named(item, name)),
        _ => None,
    }
}

#[test]
fn one_full_read_is_enough_for_two_patches_and_a_delete() {
    let mut vault = Vault::start();
    let mut revision = vault.revision("other");
    for patch in [
        json!({"slug": "other", "body": "First."}),
        json!({"slug": "other", "frontmatter": {"title": "Second"}}),
    ] {
        let answer = vault.call(
            "patch_concept",
            &with(patch, json!({"expected_revision": revision})),
        );
        assert_eq!(answer["ok"], true, "{answer}");
        assert!(answer["mtime"].is_number(), "{answer}");
        revision = answer["revision"].clone();
    }
    let deleted = vault.call(
        "delete_concept",
        &json!({"slug": "other", "confirm": true, "force": true, "expected_revision": revision}),
    );
    assert_eq!(deleted["ok"], true, "{deleted}");
    assert_eq!(deleted["captured"]["body"], "\nFirst.");
}

/// A create wrote every byte of the file, so it answers the file's revision.
#[test]
fn a_created_node_is_patched_on_the_revision_its_create_answered() {
    let mut vault = Vault::start();
    let created = vault.call(
        "add_concepts",
        &json!({"concepts": [{"slug": "elements/queue", "kind": "element", "title": "Queue", "domain": "domains/x"}]}),
    );
    let row = &created["concepts"][0];
    assert_eq!(row["revision"], vault.hash_on_disk("elements/queue"));
    let patched = vault.call(
        "patch_concept",
        &json!({"slug": "elements/queue", "body": "Holds jobs.", "expected_revision": row["revision"]}),
    );
    assert_eq!(patched["ok"], true, "{patched}");
}

#[test]
fn only_a_changed_or_removed_key_needs_the_guard() {
    let mut vault = Vault::start();
    for (frontmatter, replaced) in [
        (json!({"title": "Renamed"}), "title on disk"),
        (json!({"status": "final"}), "status on disk"),
        (
            json!({"added": "v", "title": "Renamed", "status": null}),
            "status, title on disk",
        ),
    ] {
        let before = vault.file("notes");
        let answer = vault.call(
            "patch_concept",
            &json!({"slug": "notes", "frontmatter": frontmatter}),
        );
        assert_eq!(answer["errorCode"], "guard_required", "{answer}");
        let now = &answer["currentRevision"];
        assert_eq!(
            answer["error"].as_str(),
            Some(format!(
                "notes needs expected_revision: this call replaces {replaced}. It is at revision {} now, and its whole text is in current. If your change still fits that text, send the same call with expected_revision: {now}.",
                now.as_str().unwrap_or_default()
            ).as_str())
        );
        assert_eq!(vault.file("notes"), before);
    }
    for (slug, frontmatter, changed) in [
        ("notes", json!({"added": "v"}), true),
        ("notes", json!({"title": "notes", "status": "draft"}), false),
        ("notes", json!({"absent": null}), false),
        ("third", json!({"relates": ["other"]}), false),
    ] {
        let answer = vault.call(
            "patch_concept",
            &json!({"slug": slug, "frontmatter": frontmatter}),
        );
        assert_eq!(answer["ok"], true, "{answer}");
        assert_eq!(answer["changed"], changed, "{answer}");
    }
}

/// No guard makes a change of identity possible, so the refusal says that and asks for no second call.
#[test]
fn a_patch_that_changes_the_identity_is_refused_for_that() {
    let mut vault = Vault::start();
    let uid = json!({"uid": "99999999-9999-4999-8999-999999999999"});
    for arguments in [
        json!({"slug": "notes", "frontmatter": uid}),
        json!({"slug": "notes", "frontmatter": uid, "body": "x"}),
        json!({"patches": [{"slug": "notes", "frontmatter": uid}]}),
    ] {
        let answer = vault.call("patch_concept", &arguments);
        let error = answer["error"].as_str().unwrap_or_default();
        assert!(error.contains("`uid:` is immutable"), "{answer}");
    }
}

#[test]
fn a_time_still_guards_a_write_and_the_revision_decides_when_both_are_sent() {
    let mut vault = Vault::start();
    let read = vault.full_read("other");
    let patch = json!({"slug": "other", "body": "By time."});
    let by_time = vault.call(
        "patch_concept",
        &with(patch, json!({"expected_mtime": read["mtime"]})),
    );
    assert_eq!(by_time["ok"], true, "{by_time}");
    assert_eq!(
        by_time["notice"],
        "expected_mtime compares times and can miss an edit that keeps the time. Read the node with get_concepts(body:\"full\") and send its revision as expected_revision."
    );
    assert!(by_time["mtime"].is_number(), "{by_time}");
    assert_eq!(by_time.get("revision"), None, "{by_time}");

    let read = vault.full_read("other");
    let both = |revision: &Value, time: &Value| json!({"slug": "other", "body": "By both.", "expected_revision": revision, "expected_mtime": time});
    let refused = vault.call(
        "patch_concept",
        &both(&json!("0123456789abcdef"), &read["mtime"]),
    );
    assert_eq!(refused["errorCode"], "vault_conflict", "{refused}");
    let written = vault.call("patch_concept", &both(&read["revision"], &json!(5)));
    assert_eq!(written["ok"], true, "{written}");
    assert_eq!(
        written["notice"],
        "expected_mtime was not compared: expected_revision decides when both are sent."
    );
    assert_eq!(written["revision"], vault.hash_on_disk("other"));

    let stale = vault.call(
        "delete_concept",
        &json!({"slug": "other", "confirm": true, "force": true, "expected_mtime": 5}),
    );
    assert_eq!(stale["errorCode"], "vault_conflict", "{stale}");
    assert_eq!(stale["currentRevision"], vault.hash_on_disk("other"));
    let error = stale["error"].as_str().unwrap_or_default();
    assert!(
        error.starts_with("other changed after the time expected_mtime names (5); it is at "),
        "{error}"
    );
}

#[test]
fn a_merge_compares_the_survivor_only_when_asked_and_answers_its_revision_then() {
    let mut vault = Vault::start();
    let from = vault.revision("other");
    let into = vault.revision("notes");
    vault.edit("notes", Duration::ZERO);
    let merge = json!({"fromSlug": "other", "intoSlug": "notes", "confirm": true, "expected_revision": from});
    let before = bytes_of(&vault);
    let refused = vault.call(
        "merge_concepts",
        &with(merge.clone(), json!({"expected_into_revision": into})),
    );
    assert_eq!(refused["errorCode"], "vault_conflict", "{refused}");
    assert_eq!(refused["currentRevision"], vault.hash_on_disk("notes"));
    let error = refused["error"].as_str().unwrap_or_default();
    assert!(
        error.starts_with("notes changed after") && error.contains("with expected_into_revision: "),
        "{error}"
    );
    assert_eq!(bytes_of(&vault), before);
    let merged = vault.call(
        "merge_concepts",
        &with(
            merge,
            json!({"expected_into_revision": refused["currentRevision"]}),
        ),
    );
    assert_eq!(merged["ok"], true, "{merged}");
    assert_eq!(merged["intoRevision"], vault.hash_on_disk("notes"));
    assert!(
        vault
            .file("notes")
            .is_some_and(|text| text.contains(PLANTED))
    );

    let mut vault = Vault::start();
    let from = vault.revision("other");
    let merged = vault.call(
        "merge_concepts",
        &json!({"fromSlug": "other", "intoSlug": "notes", "confirm": true, "expected_revision": from}),
    );
    assert_eq!(merged["ok"], true, "{merged}");
    assert_eq!(merged.get("intoRevision"), None, "{merged}");
}

#[test]
fn a_batch_refusal_names_every_row_it_concerns_and_one_read_that_answers_them() {
    let mut vault = Vault::start();
    let before = bytes_of(&vault);
    let unguarded = vault.call(
        "patch_concept",
        &json!({"patches": [
            {"slug": "notes", "body": "x"},
            {"slug": "other", "frontmatter": {"added": "v"}},
            {"slug": "third", "frontmatter": {"status": "final"}},
        ]}),
    );
    assert_eq!(unguarded["errorCode"], "guard_required", "{unguarded}");
    assert_eq!(
        unguarded["error"],
        "2 patches replace text on disk and need expected_revision: patches[0] (notes), patches[2] (third). Nothing was changed. Read them with get_concepts({slugs:[\"notes\", \"third\"], body:\"full\"}) and send each revision it returns."
    );
    let stale = vault.call(
        "patch_concept",
        &json!({"patches": [
            {"slug": "notes", "body": "x", "expected_revision": "0123456789abcdef"},
            {"slug": "other", "body": "x", "expected_revision": vault.hash_on_disk("other")},
            {"slug": "third", "body": "x", "expected_mtime": 5},
        ]}),
    );
    assert_eq!(stale["errorCode"], "vault_conflict", "{stale}");
    assert_eq!(
        stale["error"],
        "patches[0] (notes), patches[2] (third) changed after the version each sent. Nothing was changed. Read the changed nodes with get_concepts({slugs:[\"notes\", \"third\"], body:\"full\"}), merge your changes into them, and send the patches again with the revisions it returns."
    );
    assert_eq!(bytes_of(&vault), before);
}

/// The bytes decide, so a byte order mark, CRLF lines and an empty body each have a revision that the
/// next write matches.
#[test]
fn a_file_of_any_shape_is_written_on_the_revision_its_read_answered() {
    for (name, text) in [
        (
            "a byte order mark",
            format!("\u{feff}{}", node('4', "shape", "")),
        ),
        ("CRLF lines", node('4', "shape", "").replace('\n', "\r\n")),
        (
            "an empty body",
            node('4', "shape", "").replace("\nBody of shape.\n", ""),
        ),
        ("no frontmatter", "Only words.\n".to_string()),
    ] {
        let mut vault = Vault::start();
        std::fs::write(vault.path("shape"), &text).expect("plant");
        let revision = vault.revision("shape");
        assert_eq!(revision, first_sixteen_hex(text.as_bytes()), "{name}");
        let body = json!({"slug": "shape", "body": "New."});
        let refused = vault.call("patch_concept", &body);
        assert_eq!(refused["currentRevision"], revision, "{name}: {refused}");
        let written = vault.call(
            "patch_concept",
            &with(body, json!({"expected_revision": revision})),
        );
        assert_eq!(written["ok"], true, "{name}: {written}");
        assert_eq!(written["revision"], vault.hash_on_disk("shape"), "{name}");
    }
}

/// A name that leads out of the folder is refused as that, and the file it leads to stays unshown.
#[cfg(unix)]
#[test]
fn a_file_outside_the_vault_is_never_shown_by_a_refusal() {
    let outside = tempfile::tempdir().expect("outside");
    std::fs::write(outside.path().join("secret.md"), node('7', "secret", "")).expect("plant");
    let mut vault = Vault::start();
    std::os::unix::fs::symlink(outside.path().join("secret.md"), vault.path("escape"))
        .expect("link");
    let up = format!(
        "../{}/secret",
        outside
            .path()
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
    );
    for write in &GUARDED {
        for slug in ["escape", &up] {
            let arguments = (write.arguments)(json!({}))
                .to_string()
                .replace("\"other\"", &format!("\"{slug}\""));
            let arguments = serde_json::from_str(&arguments).expect("arguments");
            let outcome = vault.run(write.tool, &arguments, |_| {});
            assert_eq!(outcome.result["isError"], true, "{}", outcome.result);
            assert!(
                !outcome.result.to_string().contains("Body of secret"),
                "{}",
                outcome.result
            );
        }
    }
}

#[test]
fn text_that_is_no_revision_is_an_argument_mistake() {
    let mut vault = Vault::start();
    for sent in [
        json!(5),
        json!(null),
        json!(""),
        json!("ABCDEF0123456789"),
        json!("0123"),
    ] {
        for arguments in [
            json!({"slug": "other", "body": "x", "expected_revision": sent}),
            json!({"patches": [{"slug": "other", "body": "x", "expected_revision": sent}]}),
        ] {
            let answer = vault.call("patch_concept", &arguments);
            assert_eq!(
                answer["errorCode"], "invalid_arguments",
                "{arguments}: {answer}"
            );
        }
    }
}

/// What a person keeps from agents is not shown to one by asking without a guard: a file no write
/// tool may change and a node reserved for a person are refused for that, before and after consent.
#[test]
fn a_refused_file_is_refused_for_its_own_reason_and_its_text_stays_unshown() {
    for mut vault in [Vault::start(), Vault::asking()] {
        std::fs::create_dir(vault.folder.path().join("organization")).expect("folder");
        std::fs::write(
            vault.path("organization/role"),
            node('5', "organization/role", "claims: [x]\n"),
        )
        .expect("plant");
        std::fs::write(
            vault.path("reserved"),
            node('6', "reserved", "review_state: human_decides\n"),
        )
        .expect("plant");
        for slug in ["organization/role", "reserved"] {
            let outcome = vault.run("patch_concept", &json!({"slug": slug, "body": "x"}), |_| {});
            let answer = outcome.structured();
            assert_eq!(answer["ok"], false, "{answer}");
            assert_ne!(answer["errorCode"], "guard_required", "{answer}");
            assert!(!outcome.text().contains("Body of"), "{}", outcome.text());
        }
    }
}
