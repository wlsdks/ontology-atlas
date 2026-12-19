//! Vaults that look valid one file at a time and so escape a per-file check: a link that leads
//! out, a private file, a forged frontmatter key, an NFD file name, a memo without a kind and a
//! file nobody may read. Each is asked of the server over stdio, the way an agent meets it, so the
//! answer holds for what an agent can write, read or count, whatever modules sit underneath.

#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "these tests start the program and plant and read the files a vault holds"
)]

mod support;

use std::path::Path;
use std::time::Duration;

use serde_json::Value;
use support::{INITIALIZED, Live, call, request};

const WAIT: Duration = Duration::from_secs(10);

/// One tool call's answer: whether it was an error, and its structured or parsed value.
struct Answer {
    is_error: bool,
    value: Value,
}

/// A server session over one vault folder, with the vault as its code folder too.
struct Session {
    live: Live,
    next_id: u32,
}

impl Session {
    fn over(vault: &Path) -> Self {
        let path = vault.to_string_lossy().into_owned();
        let mut live = Live::start(&[
            ("OATLAS_VAULT", path.as_str()),
            ("OATLAS_REPO_ROOT", path.as_str()),
        ]);
        live.send(&request(
            1,
            "initialize",
            r#"{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"integrity-test","version":"1"}}"#,
        ));
        live.send(INITIALIZED);
        live.next_line(WAIT).expect("initialize is answered");
        Self { live, next_id: 2 }
    }

    fn call(&mut self, tool: &str, arguments: &str) -> Answer {
        let id = self.next_id;
        self.next_id += 1;
        self.live.send(&call(id, tool, arguments));
        let line = self.live.next_line(WAIT).expect("an answer");
        let answer: Value = serde_json::from_str(&line).expect("json");
        if let Some(error) = answer.get("error") {
            return Answer {
                is_error: true,
                value: error.clone(),
            };
        }
        let is_error = answer
            .pointer("/result/isError")
            .and_then(Value::as_bool)
            .unwrap_or(false);
        let value = match answer.pointer("/result/structuredContent") {
            Some(structured) => structured.clone(),
            None => {
                let text = answer
                    .pointer("/result/content/0/text")
                    .and_then(Value::as_str)
                    .unwrap_or_default();
                serde_json::from_str(text).unwrap_or_else(|_| Value::String(text.to_string()))
            }
        };
        Answer { is_error, value }
    }

    /// Compiles the vault through the server's own reader; the test does not pre-filter.
    fn compile_summary(&mut self) -> Value {
        let answer = self.call("compile_ontology", r#"{"summary":true}"#);
        assert!(!answer.is_error, "{}", answer.value);
        answer.value
    }

    /// The slugs `list_concepts` names, sorted, and the whole answer as text.
    fn listed_slugs(&mut self) -> (Vec<String>, String) {
        let answer = self.call("list_concepts", r#"{"limit":500}"#);
        assert!(!answer.is_error, "{}", answer.value);
        let mut slugs: Vec<String> = answer
            .value
            .get("nodes")
            .and_then(Value::as_array)
            .expect("nodes")
            .iter()
            .map(|node| {
                node.get("slug")
                    .and_then(Value::as_str)
                    .expect("a slug")
                    .to_string()
            })
            .collect();
        slugs.sort();
        (slugs, answer.value.to_string())
    }
}

fn plant(path: &Path, text: &str) {
    std::fs::write(path, text).expect("plant");
}

fn read(path: &Path) -> String {
    std::fs::read_to_string(path).expect("read")
}

/// A vault folder `root` inside a temporary folder that also holds files outside the vault.
/// Only the symlink tests use it, and those run on Unix alone.
#[cfg(unix)]
fn vault_with_outside() -> (tempfile::TempDir, std::path::PathBuf) {
    let base = tempfile::tempdir().expect("temp dir");
    let root = base.path().join("root");
    std::fs::create_dir_all(&root).expect("vault");
    (base, root)
}

/// A guard that checked only whether the path string lay inside the root would follow a link
/// inside the vault to a file outside it, and report a path the person cannot find their edit at.
#[cfg(unix)]
#[test]
fn a_write_through_a_linked_slug_is_refused_and_the_link_target_is_untouched() {
    let (base, root) = vault_with_outside();
    let outside = base.path().join("outside.md");
    plant(&outside, "---\nkind: domain\ntitle: Outside\n---\nx\n");
    std::os::unix::fs::symlink(&outside, root.join("escape.md")).expect("link");
    let before = read(&outside);
    let answer = Session::over(&root).call(
        "patch_concept",
        r#"{"slug":"escape","frontmatter":{"relates":["a"]}}"#,
    );
    assert!(answer.is_error, "{}", answer.value);
    assert_eq!(read(&outside), before);
}

#[test]
fn a_normal_slug_is_still_written_beside_the_link_guard() {
    let vault = tempfile::tempdir().expect("vault");
    let file = vault.path().join("a.md");
    plant(&file, "---\nkind: domain\ntitle: A\n---\nx\n");
    let answer = Session::over(vault.path()).call(
        "patch_concept",
        r#"{"slug":"a","frontmatter":{"relates":["b"]}}"#,
    );
    assert!(!answer.is_error, "{}", answer.value);
    assert!(read(&file).contains("relates"));
}

/// The full listing walks the folder apart from the single-slug guard, so a link named `.md` must
/// not be collected like a file and its target read.
#[cfg(unix)]
#[test]
fn a_linked_document_is_never_listed_or_read() {
    let (base, root) = vault_with_outside();
    plant(
        &base.path().join("outside.md"),
        "---\nkind: domain\ntitle: Outside secret\n---\nOUTSIDE_SECRET\n",
    );
    plant(
        &root.join("safe.md"),
        "---\nkind: domain\ntitle: Safe\n---\nsafe-body\n",
    );
    std::os::unix::fs::symlink(base.path().join("outside.md"), root.join("escape.md"))
        .expect("link");
    let mut session = Session::over(&root);
    let (slugs, listed) = session.listed_slugs();
    assert_eq!(slugs, ["safe"]);
    let read = session.call(
        "get_concepts",
        r#"{"slugs":["safe","escape"],"body":"full"}"#,
    );
    for text in [listed, read.value.to_string()] {
        assert!(!text.contains("OUTSIDE_SECRET"), "{text}");
        assert!(!text.contains("Outside secret"), "{text}");
    }
}

/// An atomic replace must not relax a private document to a temporary file's default 0644.
#[cfg(unix)]
#[test]
fn a_patched_private_document_stays_private() {
    use std::os::unix::fs::PermissionsExt;
    let vault = tempfile::tempdir().expect("vault");
    let target = vault.path().join("private.md");
    plant(&target, "---\nkind: domain\ntitle: Private\n---\nbefore\n");
    std::fs::set_permissions(&target, std::fs::Permissions::from_mode(0o600)).expect("chmod");
    let mut session = Session::over(vault.path());
    let read_first = session.call("get_concepts", r#"{"slugs":["private"],"body":"full"}"#);
    let revision = &read_first.value["concepts"][0]["revision"];
    let answer = session.call(
        "patch_concept",
        &format!(r#"{{"slug":"private","body":"after\n","expected_revision":{revision}}}"#),
    );
    assert!(!answer.is_error, "{}", answer.value);
    assert!(read(&target).contains("after"));
    let mode = std::fs::metadata(&target)
        .expect("stat")
        .permissions()
        .mode();
    assert_eq!(mode & 0o777, 0o600);
}

/// A kind inherited through an object meta key does not make a graph node.
#[test]
fn a_kind_under_a_prototype_key_makes_no_node() {
    let vault = tempfile::tempdir().expect("vault");
    plant(
        &vault.path().join("safe.md"),
        "---\nuid: 51890f3e-7b5d-4c0a-8f14-123456789abc\nkind: domain\ntitle: Safe\n---\n",
    );
    plant(
        &vault.path().join("forged.md"),
        "---\n__proto__:\n  uid: 61890f3e-7b5d-4c0a-8f14-123456789abc\n  kind: domain\n  title: Forged\nsafe: value\n---\n",
    );
    let mut session = Session::over(vault.path());
    assert_eq!(session.compile_summary()["nodeCount"], 1);
    assert_eq!(session.listed_slugs().0, ["safe"]);
}

/// One Korean name as macOS often spells a file name (decomposed jamo) and as a person types it.
const DECOMPOSED: &str = "\u{1112}\u{1161}\u{11ab}\u{1100}\u{1173}\u{11af}";
const COMPOSED: &str = "\u{d55c}\u{ae00}";

/// Same characters, different bytes: unnormalized, a listed node would not resolve and the
/// compiler would drop its edges as unresolved, which no one can see to fix by hand.
#[test]
fn the_two_spellings_of_one_name_differ_in_bytes() {
    assert_ne!(DECOMPOSED.as_bytes(), COMPOSED.as_bytes());
    assert_eq!(DECOMPOSED.chars().count(), 6);
    assert_eq!(COMPOSED.chars().count(), 2);
}

#[test]
fn a_slug_made_from_a_decomposed_file_name_is_composed() {
    let vault = tempfile::tempdir().expect("vault");
    plant(
        &vault.path().join(format!("{DECOMPOSED}.md")),
        "---\nuid: 01890f3e-7b5d-4c0a-8f14-123456789abc\nkind: domain\ntitle: NFD\n---\nx\n",
    );
    assert_eq!(Session::over(vault.path()).listed_slugs().0, [COMPOSED]);
}

#[test]
fn a_composed_reference_resolves_to_a_decomposed_file_name() {
    let vault = tempfile::tempdir().expect("vault");
    plant(
        &vault.path().join(format!("{DECOMPOSED}.md")),
        "---\nuid: 01890f3e-7b5d-4c0a-8f14-123456789abc\nkind: domain\ntitle: NFD\n---\nx\n",
    );
    plant(
        &vault.path().join("ref.md"),
        &format!(
            "---\nuid: 11890f3e-7b5d-4c0a-8f14-123456789abc\nkind: capability\ntitle: Ref\ndomain: {COMPOSED}\n---\nx\n"
        ),
    );
    let answer = Session::over(vault.path()).call("compile_ontology", r#"{"full":true}"#);
    assert!(!answer.is_error, "{}", answer.value);
    let edges = answer.value["edges"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    assert!(!edges.is_empty(), "{}", answer.value);
    assert!(
        edges.iter().all(|edge| edge["resolved"] != false),
        "{}",
        answer.value
    );
}

/// Each `.md` with a frontmatter `kind:` is a node: a memo without one is counted as skipped, and
/// one artifact's `byKind` agrees with its own `nodeCount`.
#[test]
fn only_a_document_with_a_kind_is_a_node_and_the_rest_are_counted_as_skipped() {
    let vault = tempfile::tempdir().expect("vault");
    plant(
        &vault.path().join("real.md"),
        "---\nuid: 21890f3e-7b5d-4c0a-8f14-123456789abc\nkind: domain\ntitle: Real\n---\nx\n",
    );
    plant(
        &vault.path().join("note.md"),
        "# \u{adf8}\u{b0e5} \u{ba54}\u{baa8}\n",
    );
    plant(
        &vault.path().join("readme-ish.md"),
        "\u{c124}\u{ba85}\u{b9cc} \u{c788}\u{b294} \u{d30c}\u{c77c}\n",
    );
    let summary = Session::over(vault.path()).compile_summary();
    assert_eq!(summary["nodeCount"], 1, "{summary}");
    let by_kind_total: u64 = summary["byKind"]
        .as_object()
        .map(|by_kind| by_kind.values().filter_map(Value::as_u64).sum())
        .unwrap_or(0);
    assert_eq!(
        Some(by_kind_total),
        summary["nodeCount"].as_u64(),
        "{summary}"
    );
    assert_eq!(summary["skippedNonNodeCount"], 2, "{summary}");
}

#[test]
fn a_vault_of_nodes_skips_nothing() {
    let vault = tempfile::tempdir().expect("vault");
    plant(
        &vault.path().join("a.md"),
        "---\nuid: 31890f3e-7b5d-4c0a-8f14-123456789abc\nkind: domain\ntitle: A\n---\nx\n",
    );
    plant(
        &vault.path().join("b.md"),
        "---\nuid: 41890f3e-7b5d-4c0a-8f14-123456789abc\nkind: capability\ntitle: B\n---\nx\n",
    );
    let summary = Session::over(vault.path()).compile_summary();
    assert_eq!(summary["nodeCount"], 2, "{summary}");
    assert_eq!(summary["skippedNonNodeCount"], 0, "{summary}");
}

/// Twelve pages of repeated fixes and their overview, as an agent writes them: no tool calls them a
/// fault, the graph leaves them out, a search finds them as no node, and the one tool that reads
/// them names what they are without advising a `kind:`.
#[test]
fn pages_of_repeated_fixes_are_no_fault_and_are_named_for_what_they_are() {
    let vault = tempfile::tempdir().expect("vault");
    plant(
        &vault.path().join("shop.md"),
        "---\nuid: 21890f3e-7b5d-4c0a-8f14-123456789abc\nkind: project\ntitle: Shop\n---\nSells things.\n",
    );
    let ask = |pages: &str| {
        let mut session = Session::over(vault.path());
        let listed = session.call("list_concepts", r#"{"limit":1}"#).value;
        let validated = session.call("validate_vault", "{}").value;
        let summary = session.compile_summary();
        assert_eq!(summary["nodeCount"], 1, "{pages}: {summary}");
        (
            listed["vaultWarnings"].clone(),
            listed["census"].clone(),
            validated["summary"]["byCode"].clone(),
        )
    };
    let before = ask("no page");

    let folder = vault.path().join("repeated-fixes");
    std::fs::create_dir(&folder).expect("folder");
    plant(
        &folder.join("overview.md"),
        include_str!("../../../../tests/fixtures/repeated-fixes/overview.md"),
    );
    for number in 1..=12 {
        plant(
            &folder.join(format!("problem-{number}.md")),
            include_str!(
                "../../../../tests/fixtures/repeated-fixes/same-count-different-numbers.md"
            ),
        );
    }
    assert_eq!(ask("twelve pages"), before);

    let mut session = Session::over(vault.path());
    let read = session.call(
        "get_concepts",
        r#"{"slugs":["repeated-fixes/problem-1","repeated-fixes/overview"]}"#,
    );
    let said = |row: usize| {
        let warnings = &read.value["concepts"][row]["warnings"];
        assert_eq!(warnings.as_array().map(Vec::len), Some(1), "{warnings}");
        warnings[0]["message"]
            .as_str()
            .expect("a sentence")
            .to_string()
    };
    assert!(said(0).contains("repeated-fixes page"), "{}", said(0));
    assert!(said(1).contains("overview"), "{}", said(1));
    for row in 0..2 {
        assert!(!said(row).contains("add a `kind:`"), "{}", said(row));
    }
    let found = session.call(
        "list_concepts",
        r#"{"mentions":"counted differently","limit":1}"#,
    );
    assert_eq!(found.value["nodes"][0]["isNode"], false, "{}", found.value);
}

/// One unreadable `.md` must fail the compile rather than leave a clean-looking count. Running as
/// root, `chmod 000` blocks nothing, so the test confirms the block before it judges.
#[cfg(unix)]
#[test]
fn a_document_that_cannot_be_read_fails_the_compile() {
    use std::os::unix::fs::PermissionsExt;
    let vault = tempfile::tempdir().expect("vault");
    plant(
        &vault.path().join("ok.md"),
        "---\nuid: 71890f3e-7b5d-4c0a-8f14-123456789abc\nkind: domain\ntitle: OK\n---\nx\n",
    );
    let secret = vault.path().join("secret.md");
    plant(
        &secret,
        "---\nuid: 81890f3e-7b5d-4c0a-8f14-123456789abc\nkind: domain\ntitle: S\n---\nx\n",
    );
    // Readable, the same vault compiles: the refusal below is the unreadable file's alone.
    let readable = Session::over(vault.path()).compile_summary();
    assert_eq!(readable["nodeCount"], 2, "{readable}");
    std::fs::set_permissions(&secret, std::fs::Permissions::from_mode(0o000)).expect("chmod");
    let blocked = std::fs::read_to_string(&secret).is_err();
    let answer = blocked
        .then(|| Session::over(vault.path()).call("compile_ontology", r#"{"summary":true}"#));
    std::fs::set_permissions(&secret, std::fs::Permissions::from_mode(0o644)).expect("chmod");
    if let Some(answer) = answer {
        assert!(answer.is_error, "{}", answer.value);
    }
}
