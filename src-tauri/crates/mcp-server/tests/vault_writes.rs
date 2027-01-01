//! The vault writers seen from outside: a server process, a vault of three small files, and the
//! bytes and answers a write leaves. The oracle comparison against the script server is the
//! differential corpus; these tests hold what no corpus case can state without the other server.

#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "these tests start the program and plant and read the files a write leaves"
)]

mod support;

use std::time::Duration;

use serde_json::Value;
use support::{INITIALIZED, Live, call, request};

const WAIT: Duration = Duration::from_secs(10);

const NOTES: &str = "---\r\n# kept as written\r\nuid: 11111111-1111-4111-8111-111111111111\r\nslug: notes\r\nkind: document\r\ntitle:   'Notes'\r\nrelates: [other]\r\n---\r\n\r\nBody of the notes.\r\n";
const OTHER: &str = "---\nuid: 22222222-2222-4222-8222-222222222222\nslug: other\nkind: document\ntitle: Other\nrelates: [notes]\n---\n\nLinks to [[notes]].\n";

struct Vault {
    live: Live,
    folder: tempfile::TempDir,
    next_id: u32,
}

impl Vault {
    fn start() -> Self {
        let folder = tempfile::tempdir().expect("vault");
        std::fs::write(folder.path().join("notes.md"), NOTES).expect("plant");
        std::fs::write(folder.path().join("other.md"), OTHER).expect("plant");
        let path = folder.path().to_string_lossy().into_owned();
        let mut live = Live::start(&[("OATLAS_VAULT", path.as_str())]);
        live.send(&request(
            1,
            "initialize",
            r#"{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"writes-test","version":"1"}}"#,
        ));
        live.send(INITIALIZED);
        live.next_line(WAIT).expect("initialize is answered");
        Self {
            live,
            folder,
            next_id: 2,
        }
    }

    /// The structured answer of one tool call.
    fn call(&mut self, tool: &str, arguments: &str) -> Value {
        let id = self.next_id;
        self.next_id += 1;
        self.live.send(&call(id, tool, arguments));
        let line = self.live.next_line(WAIT).expect("an answer");
        let answer: Value = serde_json::from_str(&line).expect("json");
        answer
            .pointer("/result/structuredContent")
            .cloned()
            .expect("a structured answer")
    }

    /// The revision a full read of `slug` answers: what a write that replaces text sends back.
    fn revision(&mut self, slug: &str) -> String {
        let read = self.call(
            "get_concepts",
            &format!(r#"{{"slugs":["{slug}"],"body":"full"}}"#),
        );
        read.pointer("/concepts/0/revision")
            .and_then(Value::as_str)
            .expect("a full read answers a revision")
            .to_string()
    }

    /// Calls `tool` with `arguments` (an object's members) and the revision of `slug`.
    fn call_guarded(&mut self, tool: &str, slug: &str, arguments: &str) -> Value {
        let revision = self.revision(slug);
        self.call(
            tool,
            &format!(r#"{{{arguments},"expected_revision":"{revision}"}}"#),
        )
    }

    /// Where `relative` lies. On Windows the path is spelled `\\?\`, as the server spells a name
    /// Win32 would open as a device, so `aux.md` is planted and read as a file, not as AUX.
    fn on_disk(&self, relative: &str) -> std::path::PathBuf {
        let root = if cfg!(windows) {
            std::fs::canonicalize(self.folder.path()).expect("the vault folder")
        } else {
            self.folder.path().to_path_buf()
        };
        relative.split('/').fold(root, |path, part| path.join(part))
    }

    fn plant(&self, relative: &str, text: &str) {
        let path = self.on_disk(relative);
        std::fs::create_dir_all(path.parent().expect("a folder")).expect("folder");
        std::fs::write(path, text).expect("plant");
    }

    fn file(&self, relative: &str) -> Option<String> {
        std::fs::read_to_string(self.on_disk(relative)).ok()
    }

    /// Writes `text` and sets the file's time back: an edit inside the grain of the clock that
    /// stamps files (about 16 ms on Windows, one tick elsewhere), which keeps the time a reader saw.
    fn rewrite_keeping_its_time(&self, relative: &str, text: &str) {
        let path = self.on_disk(relative);
        let modified = std::fs::metadata(&path)
            .and_then(|metadata| metadata.modified())
            .expect("the file's time");
        std::fs::write(&path, text).expect("the rewrite");
        std::fs::File::options()
            .write(true)
            .open(&path)
            .and_then(|file| file.set_modified(modified))
            .expect("the file's time set back");
        let now = std::fs::metadata(&path).and_then(|metadata| metadata.modified());
        assert_eq!(now.ok(), Some(modified), "the time did not stay");
    }

    /// The `mtime` an answer gave for `slug` at `pointer`, as the number to send back.
    fn served_mtime(answer: &Value, pointer: &str) -> f64 {
        answer
            .pointer(pointer)
            .and_then(Value::as_f64)
            .expect("an mtime")
    }
}

#[test]
fn a_patch_changes_the_lines_it_names_and_keeps_every_other_byte() {
    let mut vault = Vault::start();
    let answer = vault.call(
        "patch_concept",
        r#"{"slug":"notes","frontmatter":{"description":"What these notes hold."}}"#,
    );
    assert_eq!(answer["ok"], true);
    let expected = NOTES.replace(
        "relates: [other]\r\n",
        "relates: [other]\r\ndescription: What these notes hold.\r\n",
    );
    assert_eq!(vault.file("notes.md").as_deref(), Some(expected.as_str()));
}

/// The server starts in the repository that holds this crate, and the vault is a temporary folder
/// outside any repository: that repository is not the vault's code, so a write neither surveys it
/// nor reads its `HEAD`, and the line it adds to the vault records none of its facts.
#[test]
fn a_write_in_a_vault_outside_any_repository_records_nothing_of_the_one_the_server_started_in() {
    let mut vault = Vault::start();
    let connection = vault.call("connection_info", "{}");
    assert_eq!(
        connection["repoResolution"], "git.rev-parse",
        "the server is started inside a repository: {connection}"
    );
    let answer = vault.call_guarded(
        "patch_concept",
        "notes",
        r#""slug":"notes","body":"Changed.""#,
    );
    assert_eq!(answer["ok"], true);
    let record = vault
        .file(".ontology-atlas/map-analysis.jsonl")
        .expect("the write's line");
    let line: Value = serde_json::from_str(record.lines().last().expect("a line")).expect("json");
    for key in ["sourceCommit", "sourceDirty", "abilities", "areas"] {
        assert_eq!(line[key], Value::Null, "{key}: {line}");
    }
}

#[test]
fn a_dangling_reference_on_a_written_node_is_one_findings_line_the_call_that_resolves_it() {
    let mut vault = Vault::start();
    let answer = vault.call(
        "add_concepts",
        r#"{"concepts":[{"slug":"domains/ghost","kind":"domain","title":"Ghost","capabilities":["capabilities/missing"]}]}"#,
    );
    let findings = answer["findings"].as_array().expect("findings");
    let about_it: Vec<&str> = findings
        .iter()
        .filter_map(Value::as_str)
        .filter(|line| line.contains("capabilities/missing"))
        .collect();
    assert_eq!(about_it.len(), 1, "{about_it:?}");
    assert!(
        about_it[0].contains(" Next: add_concepts("),
        "{}",
        about_it[0]
    );
}

#[test]
fn a_rename_moves_the_file_and_every_reference_to_it_and_answers_with_the_keys_that_moved() {
    let mut vault = Vault::start();
    let answer = vault.call(
        "rename_concept",
        r#"{"oldSlug":"notes","newSlug":"minutes","confirm":true}"#,
    );
    assert_eq!(answer["ok"], true);
    assert_eq!(
        answer["backlinkUpdates"],
        serde_json::json!({
            "updates": [{ "slug": "other", "keys": ["relates"], "bodyChanged": true }],
            "totalUpdated": 1
        })
    );
    assert_eq!(vault.file("notes.md"), None);
    let moved = vault.file("minutes.md").expect("the new file");
    assert!(moved.contains("slug: minutes\r\n"), "{moved}");
    let other = vault.file("other.md").expect("the referrer");
    assert!(other.contains("relates: [minutes]\n"), "{other}");
    assert!(other.contains("[[minutes]]"), "{other}");
}

/// Links written from the note's own folder still lead to a note that moved to another folder, also
/// while a third note has the same last name.
#[test]
fn a_rename_to_another_folder_moves_the_links_written_from_each_notes_own_folder() {
    let mut vault = Vault::start();
    let note = |kind: &str, slug: &str, body: &str| {
        format!("---\nkind: {kind}\nslug: {slug}\ntitle: {slug}\n---\n\n{body}\n")
    };
    for (kind, slug, body) in [
        ("capability", "capabilities/cart", "Then [Pay](pay.md)."),
        ("element", "elements/cart", "The stored rows."),
        (
            "domain",
            "domains/shop",
            "[Cart](../capabilities/cart.md#pay) [rows](../elements/cart.md)",
        ),
        (
            "capability",
            "capabilities/pay",
            "[Cart](./cart.md) and [again](cart.md)",
        ),
    ] {
        vault.plant(&format!("{slug}.md"), &note(kind, slug, body));
    }
    let answer = vault.call(
        "rename_concept",
        r#"{"oldSlug":"capabilities/cart","newSlug":"elements/basket","confirm":true}"#,
    );
    assert_eq!(answer["ok"], true, "{answer}");
    let basket = vault.file("elements/basket.md").expect("the moved note");
    assert!(basket.contains("[Pay](../capabilities/pay.md)"), "{basket}");
    let shop = vault.file("domains/shop.md").expect("the domain");
    assert!(
        shop.contains("[Cart](../elements/basket.md#pay) [rows](../elements/cart.md)"),
        "{shop}"
    );
    let pay = vault.file("capabilities/pay.md").expect("the capability");
    assert!(
        pay.contains("[Cart](../elements/basket.md) and [again](../elements/basket.md)"),
        "{pay}"
    );
    let answer = vault.call(
        "rename_concept",
        r#"{"oldSlug":"elements/basket","newSlug":"domains/basket","newKind":"domain","confirm":true}"#,
    );
    assert_eq!(answer["ok"], true, "{answer}");
    let basket = vault.file("domains/basket.md").expect("the moved note");
    assert!(basket.contains("[Pay](../capabilities/pay.md)"), "{basket}");
    let answer = vault.call(
        "rename_concept",
        r#"{"oldSlug":"domains/basket","newSlug":"basket","newKind":"element","domain":"domains/shop","confirm":true}"#,
    );
    assert_eq!(answer["ok"], true, "{answer}");
    let basket = vault.file("basket.md").expect("the moved note");
    assert!(basket.contains("[Pay](capabilities/pay.md)"), "{basket}");
}

#[test]
fn a_new_kind_keeps_the_domain_it_was_given_and_the_links_of_the_note_to_itself() {
    let mut vault = Vault::start();
    for (at, kind, slug, rest) in [
        (1, "domain", "domains/login", ""),
        (2, "capability", "capabilities/auth", "domain: login\n"),
    ] {
        let body = "See [[capabilities/auth#how]] and [[login]].";
        vault.plant(
            &format!("{slug}.md"),
            &format!("---\nuid: 44444444-4444-4444-8444-44444444444{at}\nkind: {kind}\nslug: {slug}\ntitle: {slug}\n{rest}---\n\n{body}\n"),
        );
    }
    let answer = vault.call_guarded(
        "rename_concept",
        "capabilities/auth",
        r#""oldSlug":"capabilities/auth","newSlug":"elements/login","newKind":"element","domain":"login","confirm":true"#,
    );
    assert_eq!(answer["ok"], true, "{answer}");
    let moved = std::fs::read_to_string(vault.on_disk("elements/login.md")).expect("moved");
    for line in ["domain: domains/login\n", "[[elements/login#how]]"] {
        assert!(moved.contains(line), "{line} in {moved}");
    }
}

/// Each short name still means the note it meant once a rename or a merge took that name or freed it,
/// and a folder of code that ends like the note is no name of it.
#[test]
fn a_rename_and_a_merge_leave_every_other_name_meaning_what_it_meant() {
    let mut vault = Vault::start();
    let note = |at: usize, kind: &str, slug: &str, relations: &str| {
        format!(
            "---\nuid: 44444444-4444-4444-8444-44444444444{at}\nkind: {kind}\nslug: {slug}\ntitle: {slug}\n{relations}---\n\nText.\n"
        )
    };
    let notes = [
        ("domain", "domains/login", ""),
        ("capability", "capabilities/auth", "domain: login\n"),
        ("element", "elements/session", ""),
        ("element", "elements/token", ""),
        (
            "capability",
            "capabilities/pay",
            "domain: login\ndependencies: [auth]\nelements: [src/auth, src/token, token]\n",
        ),
    ];
    for (at, (kind, slug, relations)) in notes.into_iter().enumerate() {
        vault.plant(&format!("{slug}.md"), &note(at, kind, slug, relations));
    }
    let answer = vault.call(
        "rename_concept",
        r#"{"oldSlug":"capabilities/auth","newSlug":"capabilities/login","confirm":true}"#,
    );
    assert_eq!(answer["ok"], true, "{answer}");
    let moved = vault.file("capabilities/login.md").expect("the moved note");
    assert!(moved.contains("domain: domains/login\n"), "{moved}");
    let answer = vault.call_guarded(
        "merge_concepts",
        "elements/token",
        r#""fromSlug":"elements/token","intoSlug":"elements/session","confirm":true"#,
    );
    assert_eq!(answer["ok"], true, "{answer}");
    let pay = vault.file("capabilities/pay.md").expect("the referrer");
    for line in [
        "domain: domains/login\n",
        "dependencies: [capabilities/login]\n",
        "elements: [session, src/auth, src/token]\n",
    ] {
        assert!(pay.contains(line), "{line} in {pay}");
    }
}

/// A file already named like a Windows device is a file to look after, not one to refuse: a rename
/// reaches it as a referrer, and it can be renamed and deleted. Only a new file takes the name
/// `nul` or `aux` from nobody.
#[test]
fn a_file_that_already_has_a_device_name_is_still_a_referrer_and_can_be_renamed_and_deleted() {
    let mut vault = Vault::start();
    let referrer = |slug: &str| {
        format!(
            "---\nuid: 33333333-3333-4333-8333-33333333333{}\nslug: {slug}\nkind: document\ntitle: T\nrelates: [notes]\n---\n\nBody.\n",
            slug.len()
        )
    };
    vault.plant("aux.md", &referrer("aux"));
    vault.plant("con.md", &referrer("con"));
    let renamed = vault.call(
        "rename_concept",
        r#"{"oldSlug":"notes","newSlug":"minutes","confirm":true}"#,
    );
    assert_eq!(renamed["ok"], true);
    let updated: Vec<&str> = renamed["backlinkUpdates"]["updates"]
        .as_array()
        .expect("updates")
        .iter()
        .filter_map(|update| update["slug"].as_str())
        .collect();
    assert!(updated.contains(&"aux"), "{renamed}");
    assert!(
        vault
            .file("aux.md")
            .is_some_and(|text| text.contains("relates: [minutes]"))
    );
    assert_eq!(
        vault.call(
            "rename_concept",
            r#"{"oldSlug":"aux","newSlug":"port","confirm":true}"#
        )["ok"],
        true
    );
    assert!(vault.file("port.md").is_some() && vault.file("aux.md").is_none());
    assert_eq!(
        vault.call_guarded(
            "delete_concept",
            "con",
            r#""slug":"con","confirm":true,"force":true"#
        )["ok"],
        true
    );
    assert!(vault.file("con.md").is_none());
}

/// An activity line says which node changed, so a node has one spelling in it: the slug the typed
/// name means. What was typed is in the call, which the agent has.
#[test]
fn an_activity_line_names_the_slug_a_loose_name_means_for_every_writer() {
    let mut vault = Vault::start();
    vault.plant(
        "third.md",
        "---\nuid: 44444444-4444-4444-8444-444444444444\nslug: third\nkind: document\ntitle: Third\n---\n\nT.\n",
    );
    let calls = [
        (
            "add_relation",
            r#"{"from":"Other","to":"THIRD","type":"relates"}"#,
        ),
        (
            "remove_relation",
            r#"{"from":"Other","to":"Notes","type":"relates","replaceWith":{"to":"Third","type":"relates"},"confirm":true}"#,
        ),
        (
            "rename_concept",
            r#"{"oldSlug":"Third","newSlug":"fourth","confirm":true}"#,
        ),
        (
            "rename_concept",
            r#"{"oldSlug":"Notes","newKind":"domain","newSlug":"domains/notes","confirm":true}"#,
        ),
    ];
    for (tool, arguments) in calls {
        let answer = vault.call(tool, arguments);
        assert_eq!(answer["ok"], true, "{tool}: {answer}");
    }
    let log = vault
        .file(".ontology-atlas/activity.jsonl")
        .expect("the activity log");
    let lines: Vec<(String, String)> = log
        .lines()
        .map(|line| serde_json::from_str::<Value>(line).expect("a whole line"))
        .map(|line| {
            (
                line["target"].as_str().unwrap_or_default().to_string(),
                line["summary"].as_str().unwrap_or_default().to_string(),
            )
        })
        .collect();
    let expected = [
        ("other", "other --relates--> third"),
        (
            "other",
            "replace other --relates--> notes with --relates--> third",
        ),
        ("fourth", "rename third \u{2192} fourth"),
        ("domains/notes", "reclassify notes \u{2192} domain"),
    ];
    assert_eq!(
        lines,
        expected.map(|(target, summary)| (target.to_string(), summary.to_string())),
        "{log}"
    );
}

#[test]
fn a_batch_that_names_one_node_twice_in_different_spellings_is_refused_as_a_repeat() {
    let mut vault = Vault::start();
    let id = vault.next_id;
    vault.next_id += 1;
    vault.live.send(&call(
        id,
        "patch_concept",
        r#"{"patches":[{"slug":"notes","body":"\nFirst.\n"},{"slug":"Notes","body":"\nSecond.\n"}]}"#,
    ));
    let line = vault.live.next_line(WAIT).expect("an answer");
    let answer: Value = serde_json::from_str(&line).expect("json");
    let text = answer["result"]["content"][0]["text"]
        .as_str()
        .expect("text");
    assert!(
        text.contains("patches[1].slug repeats \"notes\": send one patch per node."),
        "{text}"
    );
    assert_eq!(
        vault.file("notes.md").as_deref(),
        Some(NOTES),
        "nothing was written"
    );
}

/// A node kept private on disk (`chmod 600`) is still private after a rename moves it.
#[cfg(unix)]
#[test]
fn a_renamed_private_file_is_as_private_as_it_was() {
    use std::os::unix::fs::PermissionsExt;
    let mut vault = Vault::start();
    let path = vault.folder.path().join("notes.md");
    std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600)).expect("chmod");
    let answer = vault.call(
        "rename_concept",
        r#"{"oldSlug":"notes","newSlug":"minutes","confirm":true}"#,
    );
    assert_eq!(answer["ok"], true);
    let moved = std::fs::metadata(vault.folder.path().join("minutes.md")).expect("the new file");
    assert_eq!(moved.permissions().mode() & 0o777, 0o600);
}

#[test]
fn a_stale_expected_mtime_refuses_the_write_and_says_how_to_recover() {
    let mut vault = Vault::start();
    let answer = vault.call(
        "patch_concept",
        r#"{"slug":"notes","body":"new","expected_mtime":5}"#,
    );
    assert_eq!(answer["errorCode"], "vault_conflict");
    let now = answer["currentRevision"].as_str().expect("a revision");
    assert!(
        answer["error"].as_str().is_some_and(|text| {
            text.ends_with(&format!(
        "merge your change into it, then send the call again with expected_revision: \"{now}\"."
    ))
        }),
        "{answer}"
    );
    assert_eq!(vault.file("notes.md").as_deref(), Some(NOTES));
}

/// The time a read gave cannot tell an edit made inside the same tick: the bytes it gave them with
/// can, so a body replacement made from that read never erases the edit.
#[test]
fn a_patch_from_a_read_is_refused_when_the_file_was_rewritten_keeping_its_time() {
    let mut vault = Vault::start();
    let read = vault.call("get_concepts", r#"{"slugs":["notes"]}"#);
    let mtime = Vault::served_mtime(&read, "/concepts/0/mtime");
    let edited = NOTES.replace("Body of the notes.", "A person's edit.");
    vault.rewrite_keeping_its_time("notes.md", &edited);

    let answer = vault.call(
        "patch_concept",
        &format!(r#"{{"slug":"notes","body":"The agent's body.","expected_mtime":{mtime}}}"#),
    );
    assert_eq!(answer["errorCode"], "vault_conflict");
    assert_eq!(vault.file("notes.md").as_deref(), Some(edited.as_str()));

    let listed = vault.call("list_concepts", r"{}");
    let row = listed["nodes"]
        .as_array()
        .and_then(|rows| rows.iter().find(|row| row["slug"] == "other"))
        .expect("the other node listed");
    let mtime = Vault::served_mtime(row, "/mtime");
    let edited_other = OTHER.replace("Links to", "A person links to");
    vault.rewrite_keeping_its_time("other.md", &edited_other);
    let answer = vault.call(
        "delete_concept",
        &format!(r#"{{"slug":"other","confirm":true,"force":true,"expected_mtime":{mtime}}}"#),
    );
    assert_eq!(answer["errorCode"], "vault_conflict");
    assert_eq!(
        vault.file("other.md").as_deref(),
        Some(edited_other.as_str())
    );
}

/// A write's answer gives a time too, so the bytes it wrote are what a later write is checked against.
#[test]
fn a_patch_after_a_write_is_refused_when_the_file_was_rewritten_keeping_its_time() {
    let mut vault = Vault::start();
    let first = vault.call_guarded(
        "patch_concept",
        "notes",
        r#""slug":"notes","body":"The agent's first body.""#,
    );
    assert_eq!(first["ok"], true, "{first}");
    let mtime = Vault::served_mtime(&first, "/mtime");
    let edited = vault
        .file("notes.md")
        .expect("the written file")
        .replace("The agent's first body.", "A person's edit.");
    vault.rewrite_keeping_its_time("notes.md", &edited);

    let answer = vault.call(
        "patch_concept",
        &format!(
            r#"{{"slug":"notes","body":"The agent's second body.","expected_mtime":{mtime}}}"#
        ),
    );
    assert_eq!(answer["errorCode"], "vault_conflict");
    assert_eq!(vault.file("notes.md").as_deref(), Some(edited.as_str()));
}

/// The rule refuses only another version: the bytes a read gave, written again at the same time,
/// and a write's own answer both let the next write through.
#[test]
fn a_patch_from_the_version_it_was_given_goes_through() {
    let mut vault = Vault::start();
    let read = vault.call("get_concepts", r#"{"slugs":["notes"]}"#);
    let mtime = Vault::served_mtime(&read, "/concepts/0/mtime");
    vault.rewrite_keeping_its_time("notes.md", NOTES);

    let first = vault.call(
        "patch_concept",
        &format!(r#"{{"slug":"notes","body":"First.","expected_mtime":{mtime}}}"#),
    );
    assert_eq!(first["ok"], true, "{first}");
    let mtime = Vault::served_mtime(&first, "/mtime");
    let second = vault.call(
        "patch_concept",
        &format!(
            r#"{{"slug":"notes","frontmatter":{{"description":"Kept."}},"expected_mtime":{mtime}}}"#
        ),
    );
    assert_eq!(second["ok"], true, "{second}");
    assert!(
        vault
            .file("notes.md")
            .is_some_and(|text| text.contains("First.") && text.contains("description: Kept."))
    );
}

#[test]
fn a_delete_is_refused_while_a_reference_could_mean_the_node() {
    let mut vault = Vault::start();
    let node = |kind: &str, uid: &str, slug: &str| {
        format!(
            "---\nuid: {uid}\nslug: {slug}\nkind: {kind}\ntitle: X\ndomain: domains/d\n---\n\nx\n"
        )
    };
    vault.plant(
        "capabilities/x.md",
        &node(
            "capability",
            "33333333-3333-4333-8333-333333333333",
            "capabilities/x",
        ),
    );
    vault.plant(
        "elements/x.md",
        &node(
            "element",
            "44444444-4444-4444-8444-444444444444",
            "elements/x",
        ),
    );
    vault.plant(
        "other.md",
        "---\nuid: 55555555-5555-4555-8555-555555555555\nslug: other\nkind: document\ntitle: Other\nrelates: [x]\n---\n\nx\n",
    );
    let answer = vault.call_guarded(
        "delete_concept",
        "capabilities/x",
        r#""slug":"capabilities/x","confirm":true"#,
    );
    assert_eq!(answer["ok"], false);
    assert!(
        answer["error"].as_str().is_some_and(
            |text| text.starts_with("Refusing to delete: 1 backlinks point here: other")
        )
    );
    assert!(vault.file("capabilities/x.md").is_some());
}

/// Microsoft's naming rules make a backslash a path separator on Windows, so a slug that holds one
/// names a folder, which a slug may not (a slug is written with `/`).
#[cfg(windows)]
#[test]
fn a_slug_with_a_backslash_is_refused_on_windows() {
    let mut vault = Vault::start();
    let answer = vault.call(
        "add_concepts",
        r#"{"concepts":[{"slug":"a\\b","kind":"document","title":"A"}]}"#,
    );
    assert_eq!(answer.pointer("/concepts/0/ok"), Some(&Value::Bool(false)));
    assert_eq!(vault.file("a\\b.md"), None);
}

/// An organization folder's documents are not concepts: the app writes them as files and judges
/// each write, so no write tool reaches one, whatever letter case names the folder. A source file
/// that tells an agent to clear a document's claims meets this refusal.
#[test]
fn no_write_tool_creates_changes_renames_or_deletes_an_organization_document_or_deliverable() {
    let mut vault = Vault::start();
    let role = "---\ntype: role\ntitle: X\nsummary: A seat.\nclaims:\n  - says: held_by\n    value: Dana\n    basis: seen\n    when: 2026-11-20\n    source: sources/notes.md\n    quote: \"Dana holds it\"\n---\n\n## Summary\n\n## Open questions\n\n## My reading\n";
    let log = "# Read log\n\n- [2026-11-20T10:00:00Z] read | 1 source | agent:x\n";
    vault.plant("organization/roles/x.md", role);
    vault.plant("organization/_log.md", log);
    let weekly = "---\ntype: weekly\ntitle: Week\nwritten: 2026-11-25\n---\n\n## Where things stand\n\n- Dana holds it. [[organization/roles/x#held_by]]\n";
    vault.plant("deliverables/2026-11-25-weekly.md", weekly);
    let mut not_refused = Vec::new();
    for slug in [
        "organization/roles/x",
        "Organization/roles/x",
        "organization/_log",
        "deliverables/2026-11-25-weekly",
        "Deliverables/2026-11-25-weekly",
    ] {
        let calls = [
            (
                "patch_concept",
                format!(r#"{{"slug":"{slug}","frontmatter":{{"claims":null}}}}"#),
            ),
            (
                "patch_concept",
                format!(r#"{{"patches":[{{"slug":"{slug}","body":"x"}}]}}"#),
            ),
            (
                "add_concepts",
                format!(r#"{{"concepts":[{{"slug":"{slug}","kind":"document","title":"X"}}]}}"#),
            ),
            (
                "add_relations",
                format!(r#"{{"relations":[{{"from":"{slug}","to":"notes","type":"relates"}}]}}"#),
            ),
            (
                "remove_relation",
                format!(r#"{{"from":"{slug}","to":"notes","type":"relates","confirm":true}}"#),
            ),
            (
                "rename_concept",
                format!(r#"{{"oldSlug":"{slug}","newSlug":"minutes","confirm":true}}"#),
            ),
            (
                "rename_concept",
                format!(r#"{{"oldSlug":"other","newSlug":"{slug}","confirm":true}}"#),
            ),
            (
                "rename_concept",
                format!(
                    r#"{{"oldSlug":"{slug}","newKind":"domain","newSlug":"domains/x","confirm":true}}"#
                ),
            ),
            (
                "rename_concept",
                format!(
                    r#"{{"oldSlug":"other","newKind":"domain","newSlug":"{slug}","confirm":true}}"#
                ),
            ),
            (
                "merge_concepts",
                format!(r#"{{"fromSlug":"{slug}","intoSlug":"notes","confirm":true}}"#),
            ),
            (
                "merge_concepts",
                format!(r#"{{"fromSlug":"other","intoSlug":"{slug}","confirm":true}}"#),
            ),
            (
                "delete_concept",
                format!(r#"{{"slug":"{slug}","confirm":true,"force":true}}"#),
            ),
        ];
        for (tool, arguments) in calls {
            let answer = vault.call(tool, &arguments);
            if !answer
                .to_string()
                .contains("names a file under organization/")
            {
                not_refused.push(format!("{tool} {arguments}: {answer}"));
            }
            assert_eq!(vault.file("organization/roles/x.md").as_deref(), Some(role));
            assert_eq!(vault.file("organization/_log.md").as_deref(), Some(log));
            assert_eq!(
                vault.file("deliverables/2026-11-25-weekly.md").as_deref(),
                Some(weekly)
            );
            assert_eq!(vault.file("other.md").as_deref(), Some(OTHER));
        }
    }
    assert_eq!(not_refused, Vec::<String>::new());
    let concept = vault.call_guarded(
        "patch_concept",
        "notes",
        r#""slug":"notes","body":"Still written.""#,
    );
    assert_eq!(concept["ok"], true, "{concept}");
}

/// The vault format holds a list of texts and a map of scalars, nothing deeper, and a `null` is the
/// absence of a key: a value it cannot read back as sent is refused before any byte is written.
#[test]
fn a_frontmatter_value_the_vault_format_cannot_read_back_is_refused_and_nothing_is_written() {
    let mut vault = Vault::start();
    for frontmatter in [
        r#"{"weird":{"a":{"b":[1,{"c":null}]}}}"#,
        r#"{"weird":[1,{"c":2}]}"#,
        r#"{"weird":[["a"]]}"#,
        r#"{"weird":{"a":["b"]}}"#,
        r#"{"weird":{"a":null}}"#,
        r#"{"weird":["a",null]}"#,
    ] {
        for arguments in [
            format!(r#"{{"slug":"notes","frontmatter":{frontmatter}}}"#),
            format!(r#"{{"patches":[{{"slug":"notes","frontmatter":{frontmatter}}}]}}"#),
        ] {
            let answer = vault.call("patch_concept", &arguments);
            assert_eq!(
                answer["errorCode"], "invalid_arguments",
                "{arguments}: {answer}"
            );
            assert!(
                answer["error"]
                    .as_str()
                    .is_some_and(|text| text.starts_with("frontmatter.weird")),
                "{arguments}: {answer}"
            );
        }
    }
    assert_eq!(vault.file("notes.md").as_deref(), Some(NOTES));
    let flat = vault.call(
        "patch_concept",
        r#"{"slug":"notes","frontmatter":{"weird":{"a":"b","n":2},"tags":["x","y"]}}"#,
    );
    assert_eq!(flat["ok"], true, "{flat}");
}

/// A line indented under a key belongs to that key's value, so a patch of a top-level key lands
/// on the line a read answers with, even in a file whose block lists repeat the key's name or
/// whose keys are all indented: the read shows the new value and every other key as it was.
#[test]
fn a_patch_reads_back_as_made_when_nested_lines_repeat_its_key() {
    const FOLLOW_UP: &str =
        include_str!("../../../../templates/organization/ko/automations/promise-follow-up.md");
    let follow_up = FOLLOW_UP.replacen(
        "---\n",
        "---\nuid: 66666666-6666-4666-8666-666666666666\n",
        1,
    );
    let nested_domain = "---\nuid: 77777777-7777-4777-8777-777777777777\nslug: capabilities/a\nkind: capability\ntitle: A\ndomain: domains/d\nsteps:\n  - id: x\n    domain: domains/zzz\n---\n\nbody\n";
    let all_indented = "---\n  uid: 88888888-8888-4888-8888-888888888888\n  slug: capabilities/b\n  kind: capability\n  title: Indented\n  description: Old\n---\n\nbody\n";
    let nested_first = "---\nuid: 99999999-9999-4999-8999-999999999999\nslug: capabilities/c\nkind: capability\ntitle: C\nsteps:\n  - id: x\n    description: Nested\ndescription: Top\n---\n\nbody\n";
    let mut vault = Vault::start();
    vault.plant("automations/promise-follow-up.md", &follow_up);
    vault.plant("capabilities/a.md", nested_domain);
    vault.plant("capabilities/b.md", all_indented);
    vault.plant("capabilities/c.md", nested_first);
    for (slug, frontmatter, key, expected) in [
        (
            "automations/promise-follow-up",
            r#"{"title":"Renamed"}"#,
            "title",
            Some("Renamed"),
        ),
        (
            "automations/promise-follow-up",
            r#"{"when":"weekly"}"#,
            "when",
            Some("weekly"),
        ),
        (
            "automations/promise-follow-up",
            r#"{"days":null}"#,
            "days",
            None,
        ),
        ("capabilities/a", r#"{"domain":null}"#, "domain", None),
        (
            "capabilities/b",
            r#"{"description":null}"#,
            "description",
            None,
        ),
        (
            "capabilities/b",
            r#"{"description":"New"}"#,
            "description",
            Some("New"),
        ),
        (
            "capabilities/c",
            r#"{"description":null}"#,
            "description",
            None,
        ),
        (
            "capabilities/c",
            r#"{"description":"Renamed"}"#,
            "description",
            Some("Renamed"),
        ),
    ] {
        let read = |vault: &mut Vault| {
            let answer = vault.call("get_concepts", &format!(r#"{{"slugs":["{slug}"]}}"#));
            answer
                .pointer("/concepts/0/frontmatter")
                .cloned()
                .unwrap_or_else(|| panic!("{slug} reads: {answer}"))
        };
        let mut before = read(&mut vault);
        let answer = vault.call_guarded(
            "patch_concept",
            slug,
            &format!(r#""slug":"{slug}","frontmatter":{frontmatter}"#),
        );
        assert_eq!(answer["ok"], true, "{frontmatter}: {answer}");
        let mut after = read(&mut vault);
        assert_eq!(
            after.get(key),
            expected.map(Value::from).as_ref(),
            "{slug} {frontmatter}: {after}"
        );
        for side in [&mut before, &mut after] {
            if let Some(fields) = side.as_object_mut() {
                fields.remove(key);
            }
        }
        assert_eq!(after, before, "{slug} {frontmatter} changed another key");
    }
    let follow_up = vault
        .file("automations/promise-follow-up.md")
        .unwrap_or_default();
    assert!(
        follow_up.contains("    title: 짧은 알림 쓰기\n    result: text\n")
            && follow_up.contains("    when: promise-nears-due\n    days: 2\n"),
        "the nested lines stay: {follow_up}"
    );
}

fn capability(uid: &str, slug: &str, body: &str) -> String {
    format!(
        "---\nuid: {uid}\nslug: {slug}\nkind: capability\ntitle: X\ndomain: domains/d\n---\n\n{body}"
    )
}

/// A delete and a merge answer with the whole body they removed, so `add_concepts` can put the node
/// back; past the single-call body cap the answer says what it left out.
#[test]
fn a_delete_and_a_merge_give_back_the_whole_body_they_removed() {
    let body = format!(
        "First paragraph.\n\n## Includes\n\n- {}\n\n## Uncertainty\n\n- last line\n",
        "long ".repeat(80)
    );
    let mut vault = Vault::start();
    vault.plant(
        "capabilities/a.md",
        &capability(
            "77777777-7777-4777-8777-777777777777",
            "capabilities/a",
            &body,
        ),
    );
    vault.plant(
        "capabilities/b.md",
        &capability(
            "88888888-8888-4888-8888-888888888888",
            "capabilities/b",
            &body,
        ),
    );
    vault.plant(
        "capabilities/c.md",
        &capability(
            "99999999-9999-4999-8999-999999999999",
            "capabilities/c",
            "c\n",
        ),
    );
    let deleted = vault.call_guarded(
        "delete_concept",
        "capabilities/a",
        r#""slug":"capabilities/a","confirm":true"#,
    );
    assert_eq!(deleted["ok"], true, "{deleted}");
    // The body as `get_concepts` gives it: the text after the closing fence.
    let read_body = format!("\n{body}");
    assert_eq!(deleted["captured"]["body"], read_body.as_str());
    assert_eq!(deleted["captured"]["bodyExcerpt"], "First paragraph.");
    assert_eq!(deleted["captured"]["bodyInfo"]["truncated"], false);
    for confirm in [false, true] {
        let merged = vault.call_guarded(
            "merge_concepts",
            "capabilities/b",
            &format!(
                r#""fromSlug":"capabilities/b","intoSlug":"capabilities/c","confirm":{confirm}"#
            ),
        );
        assert_eq!(
            merged["capturedFrom"]["body"],
            read_body.as_str(),
            "{merged}"
        );
        assert_eq!(merged["capturedFrom"]["bodyExcerpt"], "First paragraph.");
    }

    let huge = "x".repeat(40_010);
    vault.plant(
        "capabilities/huge.md",
        &capability(
            "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
            "capabilities/huge",
            &huge,
        ),
    );
    let deleted = vault.call_guarded(
        "delete_concept",
        "capabilities/huge",
        r#""slug":"capabilities/huge","confirm":true"#,
    );
    let captured = &deleted["captured"];
    assert_eq!(captured["body"].as_str().map(str::len), Some(40_000));
    assert_eq!(captured["bodyInfo"]["truncated"], true);
    assert_eq!(captured["bodyInfo"]["omittedChars"], 11);
    assert!(captured["bodyInfo"]["hint"].is_string(), "{captured}");
}

/// Merges `capabilities/old` into `capabilities/kept`, whose files hold `old` and `kept` between the
/// title and the closing fence, and gives the warnings of the preview and the survivor's text.
fn merged_with_paths(old: &str, kept: (&str, &str)) -> (Value, String) {
    let mut vault = Vault::start();
    let (keys, body) = kept;
    for (uid, slug, keys, body) in [
        (
            "88888888-8888-4888-8888-888888888888",
            "capabilities/old",
            old,
            "The old one.\n",
        ),
        (
            "99999999-9999-4999-8999-999999999999",
            "capabilities/kept",
            keys,
            body,
        ),
    ] {
        vault.plant(
            &format!("{slug}.md"),
            &format!(
                "---\nuid: {uid}\nslug: {slug}\nkind: capability\ntitle: X\n{keys}---\n\n{body}"
            ),
        );
    }
    let arguments = r#""fromSlug":"capabilities/old","intoSlug":"capabilities/kept""#;
    let preview = vault.call("merge_concepts", &format!("{{{arguments}}}"));
    let done = vault.call_guarded(
        "merge_concepts",
        "capabilities/old",
        &format!(r#"{arguments},"confirm":true"#),
    );
    assert_eq!(done.get("ok"), Some(&Value::Bool(true)), "{done}");
    let told = done.get("warnings").cloned().unwrap_or_default();
    assert_eq!(
        preview.get("warnings").cloned().unwrap_or_default(),
        told,
        "the preview says what the merge does"
    );
    let text = vault.file("capabilities/kept.md").expect("the survivor");
    (told, text)
}

/// The code the absorbed node starts in is still told after its file is gone: as the survivor's own
/// `path:` where it has none, else as a line under its first paragraph, outside `## Uncertainty`.
#[test]
fn a_merge_keeps_the_path_of_the_node_it_removes() {
    let body = "What it does.\n\n## Uncertainty\n\n- Not read.\n";
    let (told, text) = merged_with_paths("path: src/old.rs\n", ("", body));
    assert!(text.contains("\npath: src/old.rs\n"), "{text}");
    assert!(text.ends_with(body), "{text}");
    assert!(told.to_string().contains("src/old.rs"), "{told}");

    let (told, text) = merged_with_paths("path: src/old.rs\n", ("path: src/kept.rs\n", body));
    assert!(text.contains("\npath: src/kept.rs\n"), "{text}");
    assert!(
        text.ends_with(
            "What it does.\n\n- Also in `src/old.rs`, the path of a concept merged into this one.\n\n## Uncertainty\n\n- Not read.\n"
        ),
        "{text}"
    );
    assert!(told.to_string().contains("src/old.rs"), "{told}");

    for old in ["path: src/kept.rs\n", ""] {
        let (told, text) = merged_with_paths(old, ("path: src/kept.rs\n", body));
        assert!(text.ends_with(body), "{text}");
        assert_eq!(told, Value::Null);
    }
}

/// Every file under the vault with its bytes and time, in path order.
fn snapshot(root: &std::path::Path) -> Vec<(String, Vec<u8>, std::time::SystemTime)> {
    let mut files = Vec::new();
    let mut folders = vec![root.to_path_buf()];
    while let Some(folder) = folders.pop() {
        for entry in std::fs::read_dir(&folder).expect("a folder").flatten() {
            let path = entry.path();
            if path.is_dir() {
                folders.push(path);
            } else {
                let metadata = std::fs::metadata(&path).expect("metadata");
                files.push((
                    path.to_string_lossy().into_owned(),
                    std::fs::read(&path).expect("bytes"),
                    metadata.modified().expect("a time"),
                ));
            }
        }
    }
    files.sort_by(|left, right| left.0.cmp(&right.0));
    files
}

/// A patch that leaves every byte as it is writes nothing: no new file time, no activity line, and
/// `changed: false`, so another agent's `expected_mtime` stays good.
#[test]
fn a_patch_that_changes_nothing_writes_nothing_and_says_so() {
    let mut vault = Vault::start();
    let first = vault.call(
        "patch_concept",
        r#"{"slug":"notes","frontmatter":{"description":"Held."}}"#,
    );
    assert_eq!(first["changed"], true, "{first}");
    let before = snapshot(vault.folder.path());
    std::thread::sleep(Duration::from_millis(20));
    for arguments in [
        r#""slug":"notes","frontmatter":{"description":"Held."}"#,
        r#""slug":"notes","frontmatter":{"relates":["other"]},"body":"Body of the notes.\r\n""#,
    ] {
        let revision = vault.revision("notes");
        let again = vault.call_guarded("patch_concept", "notes", arguments);
        assert_eq!(again["ok"], true, "{again}");
        assert_eq!(again["changed"], false, "{arguments}: {again}");
        assert_eq!(again["revision"], revision.as_str(), "{again}");
        assert_eq!(snapshot(vault.folder.path()), before, "{arguments}");
    }
}

/// In a `patches` batch a patch that leaves every byte is not written: its row says
/// `changed: false` with no version, as no guard was sent, and only the nodes that changed leave a line.
#[test]
fn a_batch_writes_and_records_only_the_patches_that_change_something() {
    let mut vault = Vault::start();
    let first = vault.call(
        "patch_concept",
        r#"{"slug":"notes","frontmatter":{"description":"Held."}}"#,
    );
    assert_eq!(first["changed"], true, "{first}");
    let lines_before = vault_activity(&vault).len();
    let before = snapshot(vault.folder.path());
    std::thread::sleep(Duration::from_millis(20));
    let unchanged = r#"{"patches":[{"slug":"notes","frontmatter":{"description":"Held."}}]}"#;
    let answer = vault.call("patch_concept", unchanged);
    assert_eq!(answer["patches"][0]["changed"], false, "{answer}");
    assert_eq!(answer["patches"][0].get("mtime"), None, "{answer}");
    assert_eq!(snapshot(vault.folder.path()), before);
    let mixed = r#"{"patches":[{"slug":"notes","frontmatter":{"description":"Held."}},{"slug":"other","frontmatter":{"description":"New."}}]}"#;
    let answer = vault.call("patch_concept", mixed);
    assert_eq!(answer["patches"][0]["changed"], false, "{answer}");
    assert_eq!(answer["patches"][0].get("mtime"), None, "{answer}");
    assert_eq!(answer["patches"][1]["changed"], true, "{answer}");
    let added: Vec<String> = vault_activity(&vault)
        .into_iter()
        .skip(lines_before)
        .collect();
    assert_eq!(added.len(), 1, "{added:?}");
    assert!(added[0].contains(r#""target":"other""#), "{added:?}");
}

/// The lines of the vault's activity log.
fn vault_activity(vault: &Vault) -> Vec<String> {
    vault
        .file(".ontology-atlas/activity.jsonl")
        .unwrap_or_default()
        .lines()
        .map(str::to_string)
        .collect()
}

/// `why` is one sentence: the schema caps it at 300 characters, and a longer one is refused on its
/// row before the source file is touched.
#[test]
fn a_why_longer_than_three_hundred_characters_is_refused() {
    let mut vault = Vault::start();
    vault.plant(
        "capabilities/a.md",
        &capability(
            "77777777-7777-4777-8777-777777777777",
            "capabilities/a",
            "a\n",
        ),
    );
    vault.plant(
        "capabilities/b.md",
        &capability(
            "88888888-8888-4888-8888-888888888888",
            "capabilities/b",
            "b\n",
        ),
    );
    let planted = vault.file("capabilities/a.md");
    let row = |why: &str| {
        format!(
            r#"{{"relations":[{{"from":"capabilities/a","to":"capabilities/b","type":"relates","why":"{why}"}}]}}"#
        )
    };
    let refused = vault.call("add_relations", &row(&"é".repeat(301)));
    assert_eq!(
        refused.pointer("/relations/0/errorCode"),
        Some(&Value::from("too_large")),
        "{refused}"
    );
    assert_eq!(vault.file("capabilities/a.md"), planted);
    let kept = vault.call("add_relations", &row(&"é".repeat(300)));
    assert_eq!(
        kept.pointer("/relations/0/changed"),
        Some(&Value::Bool(true)),
        "{kept}"
    );
    vault.plant(
        "capabilities/c.md",
        &capability(
            "99999999-9999-4999-8999-999999999999",
            "capabilities/c",
            "c\n",
        ),
    );
    let related = vault.file("capabilities/a.md");
    let replacement = |why: &str| {
        format!(
            r#"{{"from":"capabilities/a","to":"capabilities/b","type":"relates","confirm":true,"replaceWith":{{"to":"capabilities/c","type":"relates","why":"{why}"}}}}"#
        )
    };
    let refused = vault.call("remove_relation", &replacement(&"é".repeat(301)));
    assert_eq!(refused["errorCode"], "too_large", "{refused}");
    assert_eq!(vault.file("capabilities/a.md"), related);
    let replaced = vault.call("remove_relation", &replacement(&"é".repeat(300)));
    assert_eq!(replaced["changed"], true, "{replaced}");
}
