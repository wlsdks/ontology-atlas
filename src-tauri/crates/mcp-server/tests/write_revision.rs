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

/// The node the guarded writes replace text of. Its body is still a starter, so a change of kind that
/// sends no body writes another over it.
fn other() -> String {
    node('2', "other", "").replace(
        "Body of other.",
        "Body of other: state what this narrative or reference artifact explains.",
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
            ("other", other()),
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

    /// A person's line at the end of `slug`, with the file's old time plus `later`.
    fn edit(&self, slug: &str, later: Duration) {
        self.edit_as(slug, later, |text| format!("{text}\n{PLANTED}\n"));
    }

    /// A person's edit of `slug` whose file time is the old one plus `later`.
    fn edit_as(&self, slug: &str, later: Duration, edited: impl Fn(&str) -> String) {
        let path = self.path(slug);
        let time = std::fs::metadata(&path)
            .and_then(|metadata| metadata.modified())
            .expect("the file's time");
        let text = std::fs::read_to_string(&path).expect("the file");
        std::fs::write(&path, edited(&text)).expect("the edit");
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
    /// The argument that names the revision of `other`.
    guard: &'static str,
    /// Whether the refusal speaks for one file, and so carries its text.
    one_file: bool,
    left: Left,
}

impl GuardedWrite {
    fn arguments_with(&self, revision: &Value) -> Value {
        (self.arguments)(json!({self.guard: revision}))
    }
}

/// What a write that went through leaves of `other`.
enum Left {
    /// The file, and its revision in this place of the answer.
    Revision(&'static str),
    /// The text of another node, which the guard on `other` says nothing of: no revision is answered.
    AnotherNodesText,
    Nothing,
}

/// Every one of them replaces text of `other`.
const GUARDED: [GuardedWrite; 10] = [
    GuardedWrite {
        name: "a body",
        tool: "patch_concept",
        arguments: |guard| with(json!({"slug": "other", "body": "The agent's body."}), guard),
        guard: "expected_revision",
        one_file: true,
        left: Left::Revision("/revision"),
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
        guard: "expected_revision",
        one_file: true,
        left: Left::Revision("/revision"),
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
        guard: "expected_revision",
        one_file: true,
        left: Left::Revision("/revision"),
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
        guard: "expected_revision",
        one_file: false,
        left: Left::Revision("/patches/1/revision"),
    },
    GuardedWrite {
        name: "an existing key in patches",
        tool: "patch_concept",
        arguments: |guard| json!({"patches": [with(json!({"slug": "other", "frontmatter": {"status": "final"}}), guard)]}),
        guard: "expected_revision",
        one_file: false,
        left: Left::Revision("/patches/0/revision"),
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
        guard: "expected_revision",
        one_file: true,
        left: Left::Nothing,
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
        guard: "expected_revision",
        one_file: true,
        left: Left::Nothing,
    },
    GuardedWrite {
        name: "a rename over a file",
        tool: "rename_concept",
        arguments: |guard| {
            with(
                json!({"oldSlug": "notes", "newSlug": "other", "overwrite": true, "confirm": true}),
                guard,
            )
        },
        guard: "expected_target_revision",
        one_file: true,
        left: Left::AnotherNodesText,
    },
    GuardedWrite {
        name: "a change of kind with a body",
        tool: "rename_concept",
        arguments: |guard| {
            with(
                json!({"oldSlug": "other", "newKind": "project", "body": "The agent's body.", "confirm": true}),
                guard,
            )
        },
        guard: "expected_revision",
        one_file: true,
        left: Left::Revision("/targetRevision"),
    },
    GuardedWrite {
        name: "a change of kind that regenerates a starter",
        tool: "rename_concept",
        arguments: |guard| {
            with(
                json!({"oldSlug": "other", "newKind": "project", "confirm": true}),
                guard,
            )
        },
        guard: "expected_revision",
        one_file: true,
        left: Left::Revision("/targetRevision"),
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
            let outcome = vault.run(write.tool, &write.arguments_with(&revision), |_| {});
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
                        "other changed after revision {sent}; it is at {now} now. Nothing was changed. Its whole text is in current: merge your change into it, then send the call again with {}: \"{now}\".",
                        write.guard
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
            let body = answer["current"]["body"].as_str().unwrap_or_default();
            assert!(body.contains("Body of other"), "{name}: {answer}");
            assert_eq!(answer["current"]["frontmatter"]["title"], "other", "{name}");
            // A host that shows an agent only the text of a failure shows it the file too.
            assert!(refused.text().contains("Body of other"), "{name}");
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
        let written = vault.run(write.tool, &write.arguments_with(&revision), |_| {});
        let answer = written.structured();
        assert_eq!(answer["ok"], true, "{name}: {answer}");
        assert_eq!(written.questions, 1, "{name}: the retry is asked about");
        match write.left {
            Left::Revision(place) => {
                let answered = answer.pointer(place);
                assert_eq!(answered, Some(&vault.hash_on_disk("other")), "{name}");
            }
            Left::AnotherNodesText => {
                assert_eq!(member_named(answer, "targetRevision"), None, "{name}");
                assert_eq!(member_named(answer, "revision"), None, "{name}");
            }
            Left::Nothing => assert_eq!(vault.file("other"), None, "{name}: the file is gone"),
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
    let edited = format!("{}{PLANTED}\n", other());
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
    let edited = format!("{}{PLANTED}\n", other());
    for moment in ["before-entry-0", "after-check-0"] {
        for write in &GUARDED {
            let name = format!("{} with an edit at {moment}", write.name);
            let mut vault = Vault::start();
            let revision = vault.revision("other");
            vault.plant("other", moment, &edited);
            let answer = vault.call(write.tool, &write.arguments_with(&revision));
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
        // A preview that shows no body.
        (
            "rename_concept",
            json!({"oldSlug": "other", "newSlug": "elsewhere"}),
        ),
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
        (
            "rename_concept",
            json!({"oldSlug": "other", "newSlug": "elsewhere", "confirm": true}),
        ),
        (
            "rename_concept",
            json!({"oldSlug": "elsewhere", "newSlug": "other", "confirm": true}),
        ),
    ];
    let reads = ["get_concepts", "list_concepts", "find_backlinks"];
    for (tool, arguments) in &unguarded {
        let outcome = vault.run(tool, arguments, |_| {});
        assert!(
            outcome.result.get("isError").is_none(),
            "{tool}: {}",
            outcome.text()
        );
        for name in ["revision", "revisions", "targetRevision"] {
            assert_eq!(member_named(outcome.structured(), name), None, "{tool}");
        }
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

const QUESTION_IDS: [&str; 5] = ["scope", "domains", "abilities", "evidence", "impact"];

/// A vault whose project `shop` is bound to a code folder and has its answers section, so that
/// `finalize_project_meaning` can judge the body as it stands. The folder goes with the vault.
fn finalizable(asking: bool) -> (Vault, tempfile::TempDir) {
    let folder = tempfile::tempdir().expect("vault");
    let code = tempfile::tempdir().expect("code");
    std::fs::write(code.path().join("README.md"), "# Shop\n").expect("plant");
    let shop = node('1', "shop", "domains: [domains/sales]\n").replace("document", "project");
    let sales = node('2', "domains/sales", "").replace("document", "domain");
    std::fs::create_dir(folder.path().join("domains")).expect("folder");
    std::fs::write(folder.path().join("shop.md"), shop).expect("plant");
    std::fs::write(folder.path().join("domains/sales.md"), sales).expect("plant");
    let mut vault = if asking {
        Vault::over(
            folder,
            &[("OATLAS_WRITE_CONSENT", "1")],
            r#"{"elicitation":{}}"#,
        )
    } else {
        Vault::over(folder, &[], "{}")
    };
    let bound = vault.call(
        "connect_project_source",
        &json!({"projectSlug": "shop", "rootPath": code.path().to_string_lossy(), "confirm": true}),
    );
    assert_eq!(bound["ok"], true, "{bound}");
    let written = vault.call(
        "finalize_project_meaning",
        &json!({"projectSlug": "shop", "expected_mtime": 5, "answers": open_answers("not read")}),
    );
    assert_eq!(written["ok"], true, "{written}");
    (vault, code)
}

/// A person's line in the project's definition, above the answers section a finalize reads.
fn edit_the_definition(vault: &Vault, later: Duration) {
    vault.edit_as("shop", later, |text| {
        text.replace("Body of shop.", &format!("Body of shop. {PLANTED}"))
    });
}

fn open_answers(gap: &str) -> Value {
    QUESTION_IDS
        .map(|id| json!({"id": id, "status": "visible-gap", "answer": "Not answered yet.", "gap": gap}))
        .into()
}

/// A finalize without `answers` certifies the body as it stands, so it must be the body the caller
/// judged.
#[test]
fn a_finalize_without_answers_certifies_only_the_body_its_caller_read() {
    for later in [Duration::ZERO, Duration::from_micros(400)] {
        let (mut vault, _code) = finalizable(false);
        let revision = vault.revision("shop");
        edit_the_definition(&vault, later);
        let receipt = vault
            .folder
            .path()
            .join(".ontology-atlas/project-meaning.json");
        let receipt_before = std::fs::read(&receipt).expect("the receipt of the answers");
        let answer = vault.call(
            "finalize_project_meaning",
            &json!({"projectSlug": "shop", "expected_revision": revision}),
        );
        assert_eq!(answer["errorCode"], "vault_conflict", "{answer}");
        assert_eq!(answer["currentRevision"], vault.hash_on_disk("shop"));
        let body = answer["current"]["body"].as_str().unwrap_or_default();
        assert!(body.contains(PLANTED), "{answer}");
        let receipt_now = std::fs::read(&receipt).expect("the receipt");
        assert_eq!(receipt_now, receipt_before, "no new receipt was written");
    }
}

#[test]
fn a_finalize_without_a_guard_is_refused_before_anyone_is_asked_and_one_retry_succeeds() {
    let (mut vault, _code) = finalizable(true);
    let refused = vault.run(
        "finalize_project_meaning",
        &json!({"projectSlug": "shop"}),
        |_| {},
    );
    let answer = refused.structured();
    assert_eq!(answer["errorCode"], "guard_required", "{answer}");
    assert_eq!(refused.questions, 0, "no card was shown");
    let revision = &answer["currentRevision"];
    assert_eq!(revision, &vault.hash_on_disk("shop"));
    let now = revision.as_str().unwrap_or_default();
    assert_eq!(
        answer["error"],
        format!(
            "shop needs expected_revision: this call certifies its body. It is at revision {now} now, and its whole text is in current. If your change still fits that text, send the same call with expected_revision: \"{now}\"."
        )
    );
    let written = vault.run(
        "finalize_project_meaning",
        &json!({"projectSlug": "shop", "expected_revision": revision}),
        |_| {},
    );
    let answer = written.structured();
    assert_eq!(answer["ok"], true, "{answer}");
    assert_eq!(written.questions, 1, "the retry is asked about");
    assert_eq!(answer["revision"], vault.hash_on_disk("shop"), "{answer}");
    assert_eq!(answer.get("notice"), None, "{answer}");
}

/// A person corrects an answer, or the definition, after the agent read the file: the next answers
/// are refused, and go through on the revision the refusal gives.
#[test]
fn a_finalize_over_answers_already_there_needs_the_revision_of_the_text_it_read() {
    let (mut vault, _code) = finalizable(true);
    let read = vault.revision("shop");
    vault.edit_as("shop", Duration::ZERO, |text| {
        text.replace("- Gap: not read", "- Gap: a person's words")
    });
    let corrected = vault.file("shop");
    let again = json!({"projectSlug": "shop", "answers": open_answers("still not read")});

    let missing = vault.run("finalize_project_meaning", &again, |_| {});
    let answer = missing.structured();
    assert_eq!(answer["errorCode"], "guard_required", "{answer}");
    assert_eq!(missing.questions, 0, "no card was shown");
    let error = answer["error"].as_str().unwrap_or_default();
    assert!(
        error.contains("this call replaces its ## Competency answers section"),
        "{error}"
    );
    let stale = vault.call(
        "finalize_project_meaning",
        &with(again.clone(), json!({"expected_revision": read})),
    );
    assert_eq!(stale["errorCode"], "vault_conflict", "{stale}");
    let by_time = vault.call(
        "finalize_project_meaning",
        &with(again.clone(), json!({"expected_mtime": 5})),
    );
    assert_eq!(by_time["errorCode"], "vault_conflict", "{by_time}");
    let body = stale["current"]["body"].as_str().unwrap_or_default();
    assert!(body.contains("a person's words"), "{stale}");
    assert_eq!(vault.file("shop"), corrected);

    let written = vault.call(
        "finalize_project_meaning",
        &with(
            again,
            json!({"expected_revision": stale["currentRevision"]}),
        ),
    );
    assert_eq!(written["ok"], true, "{written}");
    assert_eq!(written.get("notice"), None, "{written}");
    assert_eq!(written["revision"], vault.hash_on_disk("shop"), "{written}");
    let text = vault.file("shop").expect("the project");
    assert!(text.contains("still not read"), "{text}");
}

/// The first answers of a project replace no text, so they need no guard, and an old one refuses
/// nothing: the answer says it was not compared.
#[test]
fn the_first_answers_of_a_project_need_no_guard() {
    for guard in [None, Some("expected_revision"), Some("expected_mtime")] {
        let (mut vault, _code) = finalizable(false);
        vault.edit_as("shop", Duration::from_secs(2), |text| {
            let end = text.find("\n## Competency answers").unwrap_or(text.len());
            format!("{}{PLANTED}\n", text.get(..end).unwrap_or_default())
        });
        let mut first = json!({"projectSlug": "shop", "answers": open_answers("not read yet")});
        if let Some(guard) = guard {
            let old = match guard {
                "expected_revision" => json!("0123456789abcdef"),
                _ => json!(5),
            };
            first = with(first, json!({guard: old}));
        }
        let answer = vault.call("finalize_project_meaning", &first);
        assert_eq!(answer["ok"], true, "{answer}");
        let notice = guard.map(|guard| {
            json!(format!(
                "{guard} was not compared: the body had no ## Competency answers section, so the answers replaced no text."
            ))
        });
        assert_eq!(answer.get("notice"), notice.as_ref(), "{answer}");
        assert_eq!(answer.get("revision"), None, "{answer}");
        let text = vault.file("shop").expect("the project");
        assert!(
            text.contains(PLANTED) && text.contains("not read yet"),
            "{text}"
        );
    }
}

/// A full read cuts a body past 40,000 characters, so its text sent back would erase the rest. No
/// guard makes that right; a key still changes.
#[test]
fn a_body_longer_than_a_read_shows_is_never_replaced() {
    let lines: Vec<String> = (0..2200)
        .map(|number| format!("person line {number} with words"))
        .collect();
    let long = other().replace(
        "Body of other",
        &format!("{}\nBody of other", lines.join("\n")),
    );
    type Call = fn(Value) -> Value;
    let calls: [(&str, Call); 3] = [
        ("patch_concept", |guard| {
            with(json!({"slug": "other", "body": "The agent's body."}), guard)
        }),
        (
            "patch_concept",
            |guard| json!({"patches": [with(json!({"slug": "other", "body": "The agent's body."}), guard)]}),
        ),
        ("rename_concept", |guard| {
            with(
                json!({"oldSlug": "other", "newKind": "project", "body": "The agent's body.", "confirm": true}),
                guard,
            )
        }),
    ];
    for (tool, arguments) in calls {
        let mut vault = Vault::asking();
        std::fs::write(vault.path("other"), &long).expect("plant");
        let read = vault.full_read("other");
        assert_eq!(read["bodyInfo"]["truncated"], true);
        for guard in [
            json!({}),
            json!({"expected_revision": read["revision"]}),
            json!({"expected_mtime": read["mtime"]}),
        ] {
            let outcome = vault.run(tool, &arguments(guard), |_| {});
            let answer = outcome.structured();
            assert_eq!(answer["errorCode"], "too_large", "{tool}: {answer}");
            assert_eq!(outcome.questions, 0, "{tool}: no card was shown");
            let error = answer["error"].as_str().unwrap_or_default();
            assert!(
                error.contains("40,000") && error.contains("patch_concept with frontmatter alone"),
                "{error}"
            );
            assert_eq!(vault.file("other").as_deref(), Some(long.as_str()));
        }
    }

    let mut vault = Vault::start();
    std::fs::write(vault.path("other"), &long).expect("plant");
    let key = json!({"slug": "other", "frontmatter": {"status": "final"}});
    let refused = vault.call("patch_concept", &key);
    assert_eq!(refused["errorCode"], "guard_required", "{refused}");
    let error = refused["error"].as_str().unwrap_or_default();
    assert!(
        error.contains("and its text, the body cut at 40,000 characters, is in current"),
        "{error}"
    );
    let written = vault.call(
        "patch_concept",
        &with(
            key,
            json!({"expected_revision": refused["currentRevision"]}),
        ),
    );
    assert_eq!(written["ok"], true, "{written}");
    assert!(
        vault
            .file("other")
            .is_some_and(|text| text.contains("person line 2199 "))
    );
}

/// A finalize stands for the body too: it certifies it, or replaces answers a read may have cut.
#[test]
fn a_finalize_stands_for_no_body_a_read_cuts() {
    let (mut vault, _code) = finalizable(false);
    vault.edit_as("shop", Duration::ZERO, |text| {
        text.replace("Body of shop.", &"Person's words. ".repeat(3000))
    });
    let before = vault.file("shop");
    let revision = vault.revision("shop");
    for answers in [json!({}), json!({"answers": open_answers("not read")})] {
        let call = with(
            json!({"projectSlug": "shop", "expected_revision": revision}),
            answers,
        );
        let answer = vault.call("finalize_project_meaning", &call);
        assert_eq!(answer["errorCode"], "too_large", "{answer}");
        assert_eq!(vault.file("shop"), before);
    }
}

/// `domain` is the one key a change of kind takes away or replaces beside the kind it names.
#[test]
fn a_change_of_kind_that_loses_the_domain_needs_the_guard_and_its_preview_says_so() {
    let held = node(
        '4',
        "capabilities/x",
        "domain: domains/a\n  # moved here in May\n",
    )
    .replace("kind: document", "kind: capability");
    for (arguments, says) in [
        (
            json!({"oldSlug": "capabilities/x", "newKind": "document"}),
            "domain: \"domains/a\" goes: a document keeps no domain.",
        ),
        (
            json!({"oldSlug": "capabilities/x", "newKind": "capability", "domain": "domains/b"}),
            "domain: \"domains/a\" is replaced by \"domains/b\".",
        ),
    ] {
        let mut vault = Vault::asking();
        std::fs::create_dir(vault.folder.path().join("capabilities")).expect("folder");
        std::fs::write(vault.path("capabilities/x"), &held).expect("plant");
        let preview = vault.call(
            "rename_concept",
            &with(arguments.clone(), json!({"confirm": false})),
        );
        assert_eq!(preview["warnings"], json!([says]), "{preview}");
        let confirmed = with(arguments, json!({"confirm": true}));
        let refused = vault.run("rename_concept", &confirmed, |_| {});
        let answer = refused.structured();
        assert_eq!(answer["errorCode"], "guard_required", "{answer}");
        assert_eq!(refused.questions, 0, "no card was shown");
        assert_eq!(answer["current"]["frontmatter"]["domain"], "domains/a");
        assert_eq!(vault.file("capabilities/x").as_deref(), Some(held.as_str()));
        let written = vault.call(
            "rename_concept",
            &with(
                confirmed,
                json!({"expected_revision": answer["currentRevision"]}),
            ),
        );
        assert_eq!(written["ok"], true, "{written}");
        assert_eq!(written["warnings"], json!([says]), "{written}");
        assert!(
            vault
                .file("capabilities/x")
                .is_some_and(|text| text.contains("  # moved here in May\n"))
        );
    }
    // The domain it has already is no change of it.
    let mut vault = Vault::start();
    std::fs::create_dir(vault.folder.path().join("capabilities")).expect("folder");
    std::fs::write(vault.path("capabilities/x"), &held).expect("plant");
    let kept = vault.call(
        "rename_concept",
        &json!({"oldSlug": "capabilities/x", "newKind": "element", "domain": "domains/a", "confirm": true}),
    );
    assert_eq!(kept["ok"], true, "{kept}");
}

/// A note says why a person drew an edge, so a `why` in its place is a replacement like any other.
#[test]
fn a_why_over_another_note_needs_the_guard_and_the_answer_gives_the_old_note_back() {
    let said = "ana decided this on Monday";
    let held = format!("relates: [other]\nrelation_notes: {{ other: {said}, third: {said} }}\n");
    let replacing = |to: &str, why: Value| {
        with(
            json!({"from": "notes", "to": "other", "type": "relates", "confirm": true}),
            json!({"replaceWith": with(json!({"to": to, "type": "relates"}), why)}),
        )
    };
    let why = json!({"why": "the agent's why"});
    for (name, arguments, gone) in [
        (
            "another why for the edge",
            replacing("other", why.clone()),
            said.to_string(),
        ),
        (
            "a why for a node that has a note",
            replacing("third", why.clone()),
            format!("{said}\n{said}"),
        ),
    ] {
        let mut vault = Vault::asking();
        std::fs::write(vault.path("notes"), node('1', "notes", &held)).expect("plant");
        let before = vault.file("notes");
        let refused = vault.run("remove_relation", &arguments, |_| {});
        let answer = refused.structured();
        assert_eq!(answer["errorCode"], "guard_required", "{name}: {answer}");
        assert_eq!(refused.questions, 0, "{name}: no card was shown");
        assert_eq!(vault.file("notes"), before, "{name}");
        let preview = vault.call(
            "remove_relation",
            &with(arguments.clone(), json!({"confirm": false})),
        );
        assert_eq!(preview["removedRationale"], gone, "{name}: {preview}");
        let written = vault.call(
            "remove_relation",
            &with(
                arguments,
                json!({"expected_revision": answer["currentRevision"]}),
            ),
        );
        assert_eq!(written["ok"], true, "{name}: {written}");
        assert_eq!(written["removedRationale"], gone, "{name}: {written}");
    }

    let mut vault = Vault::start();
    std::fs::write(vault.path("notes"), node('1', "notes", &held)).expect("plant");
    let before = vault.file("notes");
    let row = json!({"from": "notes", "to": "third", "type": "relates", "why": "the agent's why"});
    let beside = json!({"from": "third", "to": "notes", "type": "relates", "why": "new"});
    let answer = vault.call("add_relations", &json!({"relations": [row, beside]}));
    let refused = &answer["relations"][0];
    assert_eq!(refused["errorCode"], "guard_required", "{answer}");
    assert_eq!(
        refused["error"],
        "relations[0] (notes) needs expected_revision: this row replaces its note about third. This row changed nothing. Read the node with get_concepts({slugs:[\"notes\"], body:\"full\"}) and send the row again with the revision it returns."
    );
    assert_eq!(answer["relations"][1]["ok"], true, "{answer}");
    assert_eq!(vault.file("notes"), before);
    let revision = vault.revision("notes");
    let row = with(row, json!({"expected_revision": revision}));
    let written = vault.call("add_relations", &json!({"relations": [row]}));
    assert_eq!(written["relations"][0]["ok"], true, "{written}");
    assert_eq!(written["relations"][0]["removedRationale"], said);
}

/// The note an earlier row of the same call wrote is the caller's own; one another program wrote
/// between the rows is not, whatever guard the row sends.
#[test]
fn a_later_row_replaces_the_note_of_an_earlier_one_and_no_other() {
    let rows = |guard: Value| {
        let row = |to: &str, relation: &str, why: &str| {
            with(
                json!({"from": "notes", "to": to, "type": relation, "why": why}),
                guard.clone(),
            )
        };
        json!({"relations": [row("other", "relates", "first"), row("other", "depends_on", "second")]})
    };
    let mut vault = Vault::start();
    let answer = vault.call("add_relations", &rows(json!({})));
    assert_eq!(answer["relations"][1]["ok"], true, "{answer}");

    for guarded in [false, true] {
        let mut vault = Vault::start();
        let guard = if guarded {
            json!({"expected_revision": vault.revision("notes")})
        } else {
            json!({})
        };
        let edited = node('1', "notes", "relation_notes: { other: a person's why }\n");
        vault.plant("notes", "after-commit", &edited);
        let answer = vault.call("add_relations", &rows(guard));
        assert!(vault.plants_made());
        let code = if guarded {
            "vault_conflict"
        } else {
            "guard_required"
        };
        assert_eq!(answer["relations"][1]["errorCode"], code, "{answer}");
        assert_eq!(vault.file("notes").as_deref(), Some(edited.as_str()));
    }
}

/// One node has one domain, so a relation turned into `domain` replaces the one it holds.
#[test]
fn a_relation_turned_into_another_domain_needs_the_guard() {
    let mut vault = Vault::start();
    let held = node('1', "notes", "domain: third\nrelates: [other]\n");
    std::fs::write(vault.path("notes"), &held).expect("plant");
    let answer = vault.call(
        "remove_relation",
        &json!({"from": "notes", "to": "other", "type": "relates", "confirm": true,
            "replaceWith": {"to": "other", "type": "domain"}}),
    );
    assert_eq!(answer["errorCode"], "guard_required", "{answer}");
    assert_eq!(vault.file("notes").as_deref(), Some(held.as_str()));
}

/// Writing the value a key has again would lose the comments in its lines, so it writes nothing. A
/// list in another order is another value: the order is what a person wrote.
#[test]
fn a_key_set_to_the_value_it_has_keeps_its_lines() {
    let held = node(
        '1',
        "notes",
        "relates:\n  # the deck depends on this order\n  - other\n  - third\n",
    );
    let mut vault = Vault::start();
    std::fs::write(vault.path("notes"), &held).expect("plant");
    for frontmatter in [
        json!({"relates": ["other", "third"]}),
        json!({"relates": ["third", "other"], "title": "notes"}),
    ] {
        let answer = vault.call(
            "patch_concept",
            &json!({"slug": "notes", "frontmatter": frontmatter}),
        );
        assert_eq!(answer["ok"], true, "{answer}");
        assert_eq!(answer["changed"], false, "{answer}");
        assert_eq!(vault.file("notes").as_deref(), Some(held.as_str()));
    }
    let beside = vault.call(
        "patch_concept",
        &json!({"patches": [{"slug": "notes", "frontmatter": {"relates": ["other", "third"], "added": "v"}}]}),
    );
    assert_eq!(beside["ok"], true, "{beside}");
    assert_eq!(
        vault.file("notes"),
        Some(held.replace("  - third\n", "  - third\nadded: v\n"))
    );

    let unsorted = held.replace("  - other\n  - third\n", "  - third\n  - other\n");
    std::fs::write(vault.path("notes"), &unsorted).expect("plant");
    let answer = vault.call(
        "patch_concept",
        &json!({"slug": "notes", "frontmatter": {"relates": ["other", "third"]}}),
    );
    assert_eq!(answer["errorCode"], "guard_required", "{answer}");
    assert_eq!(vault.file("notes").as_deref(), Some(unsorted.as_str()));
}

/// What a guarded rename leaves is text its caller read: the moved file, and the file that replaced
/// another once the caller names the version of both.
#[test]
fn a_rename_answers_the_revision_of_text_its_caller_read() {
    let mut vault = Vault::start();
    let revision = vault.revision("other");
    let moved = vault.call(
        "rename_concept",
        &json!({"oldSlug": "other", "newSlug": "moved", "confirm": true, "expected_revision": revision}),
    );
    assert_eq!(
        moved["targetRevision"],
        vault.hash_on_disk("moved"),
        "{moved}"
    );
    let replaced = vault.revision("notes");
    let over = vault.call(
        "rename_concept",
        &json!({"oldSlug": "moved", "newSlug": "notes", "overwrite": true, "confirm": true,
            "expected_revision": moved["targetRevision"], "expected_target_revision": replaced}),
    );
    assert_eq!(over["ok"], true, "{over}");
    assert_eq!(
        over["targetRevision"],
        vault.hash_on_disk("notes"),
        "{over}"
    );
}

#[test]
fn a_rename_compares_the_moved_file_when_asked_and_its_time_never_guards_the_replaced_one() {
    let mut vault = Vault::start();
    let notes = vault.full_read("notes");
    let other = vault.revision("other");
    let before = bytes_of(&vault);
    let by_time = vault.call(
        "rename_concept",
        &json!({"oldSlug": "notes", "newSlug": "other", "overwrite": true, "confirm": true, "expected_mtime": notes["mtime"]}),
    );
    assert_eq!(by_time["errorCode"], "guard_required", "{by_time}");
    let unused = vault.call(
        "rename_concept",
        &json!({"oldSlug": "notes", "newSlug": "free", "confirm": true, "expected_target_revision": other}),
    );
    assert_eq!(unused["errorCode"], "invalid_arguments", "{unused}");
    let gone = vault.call(
        "rename_concept",
        &json!({"oldSlug": "notes", "newSlug": "free", "overwrite": true, "confirm": true, "expected_target_revision": other}),
    );
    assert_eq!(gone["errorCode"], "vault_conflict", "{gone}");
    assert_eq!(bytes_of(&vault), before);

    vault.edit("notes", Duration::ZERO);
    let stale = vault.call(
        "rename_concept",
        &json!({"oldSlug": "notes", "newSlug": "free", "confirm": true, "expected_revision": notes["revision"]}),
    );
    assert_eq!(stale["errorCode"], "vault_conflict", "{stale}");
    assert_eq!(stale["currentRevision"], vault.hash_on_disk("notes"));
    let preview = vault.call(
        "rename_concept",
        &json!({"oldSlug": "notes", "newSlug": "other", "overwrite": true}),
    );
    assert_eq!(
        preview["dryRun"], true,
        "a preview needs no guard: {preview}"
    );
}

/// A preview that shows the whole text it would remove gives the revision of that text, and the same
/// call with it goes through with no read between.
#[test]
fn a_preview_answers_the_revision_of_the_text_it_shows() {
    let previews = [
        (
            "delete_concept",
            json!({"slug": "other", "force": true}),
            "captured",
            "revision",
        ),
        (
            "merge_concepts",
            json!({"fromSlug": "other", "intoSlug": "notes"}),
            "capturedFrom",
            "fromRevision",
        ),
    ];
    for (tool, arguments, text, token) in previews {
        for edited in [false, true] {
            let mut vault = Vault::start();
            let preview = vault.call(tool, &arguments);
            assert_eq!(preview["dryRun"], true, "{preview}");
            let body = preview[text]["body"].as_str().unwrap_or_default();
            assert!(body.contains("Body of other"), "{tool}: {preview}");
            assert_eq!(preview[token], vault.hash_on_disk("other"), "{tool}");
            if edited {
                vault.edit("other", Duration::ZERO);
            }
            let confirmed = vault.call(
                tool,
                &with(
                    arguments.clone(),
                    json!({"confirm": true, "expected_revision": preview[token]}),
                ),
            );
            let survived = vault
                .file("other")
                .is_some_and(|kept| kept.contains(PLANTED));
            assert_eq!(confirmed["ok"] == true, !edited, "{tool}: {confirmed}");
            assert_eq!(survived, edited, "{tool}");
        }
    }
}

/// The rows of one call are compared with each source as the call found it, so the first row's own
/// write refuses no later one, and one guarded read serves the whole batch.
#[test]
fn a_relation_row_is_compared_with_its_source_as_the_call_found_it() {
    let mut vault = Vault::start();
    let other = vault.revision("other");
    let third = vault.revision("third");
    vault.edit("third", Duration::ZERO);
    let third_before = vault.file("third");
    let answer = vault.call(
        "add_relations",
        &json!({"relations": [
            {"from": "other", "to": "notes", "type": "relates", "expected_revision": other},
            {"from": "third", "to": "notes", "type": "relates", "expected_revision": third},
            {"from": "other", "to": "third", "type": "relates", "expected_revision": other},
            {"from": "notes", "to": "third", "type": "relates"}
        ]}),
    );
    let rows = &answer["relations"];
    assert_eq!(rows[0]["ok"], true, "{answer}");
    assert_eq!(rows[2]["ok"], true, "{answer}");
    assert_eq!(rows[2]["revision"], vault.hash_on_disk("other"));
    assert_eq!(rows[1]["errorCode"], "vault_conflict", "{answer}");
    let error = rows[1]["error"].as_str().unwrap_or_default();
    assert!(
        error.contains(r#"relations[1] (third) changed after the revision it sent"#)
            && error.contains(r#"get_concepts({slugs:["third"], body:"full"})"#),
        "{error}"
    );
    assert_eq!(member_named(&answer, "current"), None);
    assert_eq!(member_named(&answer, "currentRevision"), None);
    assert_eq!(vault.file("third"), third_before);
    assert_eq!(
        rows[3]["revision"],
        Value::Null,
        "an unguarded row: {answer}"
    );
    assert_eq!(
        answer["revisions"],
        json!({"other": vault.hash_on_disk("other")})
    );
}

/// Another program's edit between two rows is kept, and the batch then answers no token that would
/// let the caller write over text nobody has read.
#[test]
fn an_edit_between_two_relation_rows_takes_the_batchs_revision_away() {
    let mut vault = Vault::start();
    let other = vault.revision("other");
    let edited = format!("{}{PLANTED}\n", self::other());
    vault.plant("other", "after-commit", &edited);
    let answer = vault.call(
        "add_relations",
        &json!({"relations": [
            {"from": "other", "to": "notes", "type": "relates", "expected_revision": other},
            {"from": "other", "to": "third", "type": "relates", "expected_revision": other}
        ]}),
    );
    assert!(vault.plants_made());
    assert_eq!(answer["relations"][1]["ok"], true, "{answer}");
    assert!(
        vault
            .file("other")
            .is_some_and(|text| text.contains(PLANTED))
    );
    assert_eq!(answer["relations"][1].get("revision"), None, "{answer}");
    assert_eq!(answer.get("revisions"), None, "{answer}");
    assert_eq!(answer.get("mtimes"), None, "{answer}");
}

#[test]
fn a_removed_relation_is_compared_when_asked_and_answers_the_next_revision() {
    let mut vault = Vault::start();
    let arguments = json!({"from": "third", "to": "other", "type": "relates", "confirm": true});
    let replacing = with(
        arguments.clone(),
        json!({"replaceWith": {"to": "notes", "type": "relates"}}),
    );
    let stale = vault.revision("third");
    vault.edit("third", Duration::ZERO);
    let before = vault.file("third");
    for call in [&arguments, &replacing] {
        let refused = vault.call(
            "remove_relation",
            &with(call.clone(), json!({"expected_revision": stale})),
        );
        assert_eq!(refused["errorCode"], "vault_conflict", "{refused}");
        assert_eq!(refused["currentRevision"], vault.hash_on_disk("third"));
    }
    assert_eq!(vault.file("third"), before);
    let revision = vault.revision("third");
    let replaced = vault.call(
        "remove_relation",
        &with(replacing, json!({"expected_revision": revision})),
    );
    assert_eq!(replaced["revision"], vault.hash_on_disk("third"));
    let removed = vault.call(
        "remove_relation",
        &json!({"from": "third", "to": "notes", "type": "relates", "confirm": true,
            "expected_revision": replaced["revision"]}),
    );
    assert_eq!(removed["ok"], true, "{removed}");
    assert_eq!(removed["revision"], vault.hash_on_disk("third"));
}

/// `maintenance_plan` and `compile_ontology` show no text, so the patch they propose names the file's
/// time and not a revision. The patch still goes through as proposed.
#[test]
fn a_proposed_patch_carries_no_revision_and_is_taken_as_proposed() {
    let mut vault = Vault::start();
    let third = node('3', "third", "relates: [other, notes]\n");
    std::fs::write(vault.path("third"), third).expect("plant");
    let plan = vault.call("query_ontology", &json!({"operation": "maintenance_plan"}));
    assert_eq!(member_named(&plan, "expected_revision"), None, "{plan}");
    let compiled = vault.call("compile_ontology", &json!({"full": true}));
    assert!(
        compiled.to_string().contains(r#""expected_mtime":"#),
        "{compiled}"
    );
    assert_eq!(member_named(&compiled, "expected_revision"), None);
    let proposed = member_named(&plan, "proposedAction").expect("a proposed action");
    assert_eq!(proposed["tool"], "patch_concept", "{plan}");
    let answer = vault.call("patch_concept", &proposed["args"]);
    assert_eq!(answer["ok"], true, "{answer}");
}
