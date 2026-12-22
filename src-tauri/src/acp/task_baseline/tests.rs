use std::fs;
use std::path::Path;
use std::time::{Duration, UNIX_EPOCH};

use super::{
    AskedDocument, BaselineDocument, CaptureFailure, MAX_DOCUMENT_BYTES, MAX_DOCUMENTS,
    MAX_TOTAL_BYTES, TaskBaselineReply, capture,
};
use crate::test_folder::TestFolder;
use crate::vault::grants::EnforcedScope;

fn vault(label: &str) -> (TestFolder, EnforcedScope) {
    let folder = TestFolder::canonical(&format!("task-baseline-{label}"));
    let scope = EnforcedScope::granting(std::slice::from_ref(&*folder));
    (folder, scope)
}

fn write_note(root: &Path, path: &str, bytes: &[u8], modified_ms: u64) {
    let file = root.join(path);
    fs::create_dir_all(file.parent().unwrap()).unwrap();
    fs::write(&file, bytes).unwrap();
    fs::File::options()
        .write(true)
        .open(&file)
        .unwrap()
        .set_modified(UNIX_EPOCH + Duration::from_millis(modified_ms))
        .unwrap();
}

fn asked(slug: &str, path: Option<&str>) -> AskedDocument {
    AskedDocument {
        slug: slug.to_string(),
        path: path.map(str::to_string),
    }
}

fn run(root: &Path, documents: Vec<AskedDocument>) -> TaskBaselineReply {
    capture(root.to_str().unwrap(), documents, &|| {}).unwrap()
}

fn failure(reply: &TaskBaselineReply) -> Option<(CaptureFailure, u32, u64)> {
    match reply {
        TaskBaselineReply::Failed {
            reason,
            captured,
            bytes,
            ..
        } => Some((*reason, *captured, *bytes)),
        TaskBaselineReply::Complete { .. } => None,
    }
}

#[test]
fn a_complete_baseline_keeps_each_note_s_exact_text_and_hashes_as_the_page_did() {
    let (root, _scope) = vault("complete");
    write_note(&root, "capabilities/refund.md", b"before", 10);
    let reply = run(
        &root,
        vec![asked("capabilities/refund", Some("capabilities/refund.md"))],
    );
    // Digests from Node: sha256("before"), then of `JSON.stringify([{ slug, mtime, contentDigest }])`.
    let digest = "sha256:6db7d803e74f1ffa7d8f5adc0bf95b3e15bf4c8373fffadf546227cc6c6742cb";
    let expected_document = BaselineDocument {
        slug: "capabilities/refund".into(),
        raw: "before".into(),
        mtime: 10,
        content_digest: digest.into(),
    };
    let TaskBaselineReply::Complete {
        slugs,
        documents,
        bytes,
        meaning_basis,
    } = reply
    else {
        panic!("expected a complete baseline, got {reply:?}");
    };
    assert_eq!(slugs, vec!["capabilities/refund".to_string()]);
    assert_eq!(documents, vec![expected_document]);
    assert_eq!(bytes, 6);
    let json =
        format!(r#"[{{"slug":"capabilities/refund","mtime":10,"contentDigest":"{digest}"}}]"#);
    assert_eq!(
        meaning_basis,
        format!(
            "meaning:sha256:{}",
            confined_files::sha256_hex(json.as_bytes())
        )
    );
}

#[test]
fn the_meaning_basis_escapes_strings_as_json_stringify_does() {
    let documents = vec![
        BaselineDocument {
            slug: "capabilities/refund".into(),
            raw: String::new(),
            mtime: 10,
            content_digest:
                "sha256:6db7d803e74f1ffa7d8f5adc0bf95b3e15bf4c8373fffadf546227cc6c6742cb".into(),
        },
        BaselineDocument {
            slug: "도메인/\"q\"\\\u{1}\u{7f}\u{2028}".into(),
            raw: String::new(),
            mtime: -5,
            content_digest:
                "sha256:80404d9a7661085b04c165dd1dc13a4749fd15479ea78c3bfaf8b822c6f59575".into(),
        },
    ];
    // Node: sha256(JSON.stringify(rows)) for the same two rows.
    assert_eq!(
        super::meaning_basis(&documents),
        "meaning:sha256:0508168086ca400fe2a5a01f589d320975050b44ccb06b8a2df162372ca3365a"
    );
}

#[test]
fn a_byte_order_mark_is_kept_and_bytes_that_are_not_utf8_are_refused() {
    let (root, _scope) = vault("utf8");
    let raw = "\u{feff}---\ntitle: 한글\n---\n";
    write_note(&root, "node.md", raw.as_bytes(), 1);
    let TaskBaselineReply::Complete { documents, .. } =
        run(&root, vec![asked("node", Some("node.md"))])
    else {
        panic!("a note with a byte-order mark is read");
    };
    assert_eq!(documents[0].raw, raw);

    write_note(&root, "bad.md", &[0xc3, 0x28], 1);
    let reply = run(&root, vec![asked("bad", Some("bad.md"))]);
    assert_eq!(failure(&reply), Some((CaptureFailure::ReadFailed, 0, 0)));
}

#[test]
fn bytes_changed_between_the_two_reads_are_caught_even_at_the_same_time() {
    let (root, _scope) = vault("changed");
    write_note(&root, "node.md", b"first", 10);
    let file = root.join("node.md");
    let reply = capture(
        root.to_str().unwrap(),
        vec![asked("node", Some("node.md"))],
        &|| write_note(file.parent().unwrap(), "node.md", b"other", 10),
    )
    .unwrap();
    assert_eq!(
        failure(&reply),
        Some((CaptureFailure::DocumentChangedDuringCapture, 0, 0))
    );
}

#[test]
fn the_scope_is_trimmed_deduplicated_and_sorted_by_utf16_units() {
    let (root, _scope) = vault("scope");
    write_note(&root, "b.md", b"b", 1);
    write_note(&root, "a.md", b"a", 1);
    write_note(&root, "z.md", b"z", 1);
    // U+FF21 sorts after U+1F600's surrogates in UTF-16 order, but before it by code point.
    write_note(&root, "\u{ff21}.md", b"w", 1);
    write_note(&root, "\u{1f600}.md", b"e", 1);
    let reply = run(
        &root,
        vec![
            asked(" b ", Some("b.md")),
            asked("\u{ff21}", Some("\u{ff21}.md")),
            asked("a", Some("a.md")),
            asked("b", Some("z.md")),
            asked("\u{1f600}", Some("\u{1f600}.md")),
            asked("  ", None),
        ],
    );
    let TaskBaselineReply::Complete {
        slugs, documents, ..
    } = reply
    else {
        panic!("expected a complete baseline, got {reply:?}");
    };
    assert_eq!(slugs, vec!["a", "b", "\u{1f600}", "\u{ff21}"]);
    assert_eq!(
        documents[1].raw, "b",
        "a repeated slug keeps its first path"
    );
}

#[test]
fn an_empty_scope_too_many_notes_and_a_note_without_a_file_take_no_baseline() {
    let (root, _scope) = vault("refusals");
    assert_eq!(
        failure(&run(&root, vec![asked(" ", None)])),
        Some((CaptureFailure::EmptyScope, 0, 0))
    );
    let many = (0..=MAX_DOCUMENTS)
        .map(|at| asked(&format!("n{at}"), Some("n.md")))
        .collect();
    assert_eq!(
        failure(&run(&root, many)),
        Some((CaptureFailure::ScopeTooLarge, 0, 0))
    );
    assert_eq!(
        failure(&run(&root, vec![asked("missing", None)])),
        Some((CaptureFailure::DocumentMissing, 0, 0))
    );
    assert_eq!(
        failure(&run(&root, vec![asked("gone", Some("gone.md"))])),
        Some((CaptureFailure::ReadFailed, 0, 0))
    );
}

#[test]
fn a_note_over_the_cap_and_a_scope_over_the_total_are_refused_with_their_progress() {
    let (root, _scope) = vault("sizes");
    write_note(&root, "a.md", b"small", 1);
    write_note(
        &root,
        "b.md",
        &vec![b'x'; usize::try_from(MAX_DOCUMENT_BYTES).unwrap() + 1],
        1,
    );
    let reply = run(
        &root,
        vec![asked("a", Some("a.md")), asked("b", Some("b.md"))],
    );
    assert_eq!(
        failure(&reply),
        Some((CaptureFailure::DocumentTooLarge, 1, 5))
    );

    let notes = MAX_TOTAL_BYTES / MAX_DOCUMENT_BYTES + 1;
    let full = vec![b'x'; usize::try_from(MAX_DOCUMENT_BYTES).unwrap()];
    let documents = (0..notes)
        .map(|at| {
            let path = format!("full-{at:02}.md");
            write_note(&root, &path, &full, 1);
            asked(&format!("full-{at:02}"), Some(&path))
        })
        .collect();
    let read = u32::try_from(MAX_TOTAL_BYTES / MAX_DOCUMENT_BYTES).unwrap();
    assert_eq!(
        failure(&run(&root, documents)),
        Some((
            CaptureFailure::TotalTooLarge,
            read,
            u64::from(read) * MAX_DOCUMENT_BYTES
        ))
    );
}

#[test]
fn only_visible_markdown_inside_the_vault_is_read() {
    let base = TestFolder::canonical("task-baseline-confined");
    let root = base.join("vault");
    fs::create_dir_all(&root).unwrap();
    let _granted = EnforcedScope::granting(std::slice::from_ref(&root));
    write_note(&base, "outside.md", b"secret", 1);
    write_note(&root, ".hidden/note.md", b"hidden", 1);
    write_note(&root, "notes.txt", b"plain", 1);
    write_note(&root, "id_rsa.md", b"key", 1);
    #[cfg(unix)]
    std::os::unix::fs::symlink(base.join("outside.md"), root.join("link.md")).unwrap();
    let refused = [
        "../outside.md",
        "/etc/hosts",
        ".hidden/note.md",
        "notes.txt",
        "id_rsa.md",
    ]
    .into_iter()
    .chain(cfg!(unix).then_some("link.md"));
    for path in refused {
        let reply = run(&root, vec![asked("x", Some(path))]);
        assert_eq!(
            failure(&reply),
            Some((CaptureFailure::ReadFailed, 0, 0)),
            "{path} is not read"
        );
    }
}

#[test]
fn a_folder_the_person_did_not_grant_is_an_error() {
    let folder = TestFolder::canonical("task-baseline-ungranted");
    let _scope = EnforcedScope::granting(&[]);
    write_note(&folder, "node.md", b"text", 1);
    let error = capture(
        folder.to_str().unwrap(),
        vec![asked("node", Some("node.md"))],
        &|| {},
    )
    .unwrap_err();
    assert_eq!(error, "vault-root-not-granted");
}
