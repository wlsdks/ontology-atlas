//! Which files of a vault the one-document read opens: those the lists of questions come from.

#![expect(
    clippy::disallowed_methods,
    reason = "these tests plant the files of a temporary vault, which the reader then opens"
)]

use std::fs;
use std::path::Path;

use confined_files::VaultRoot;
use vault_document::{document_answers, for_you_rows, recorded_unknown_counts};

const ASKS: &str = "---\nkind: domain\n---\n## Uncertainty\n- Who approves?\n";
const ANSWER: &str = "  The shop. (a person's answer, 2026-12-22)\n";

fn write(root: &Path, relative: &str, text: &str) {
    let path = root.join(relative);
    fs::create_dir_all(path.parent().expect("a parent")).expect("folder");
    fs::write(path, text).expect("write");
}

#[test]
fn a_listed_concept_is_read_and_a_slug_that_leaves_the_folder_or_is_hidden_is_not() {
    let base = tempfile::tempdir().expect("temp");
    let root = base.path().join("vault");
    write(base.path(), "outside.md", ASKS);
    for file in [
        "domains/shop.md",
        "domains/환불.md",
        ".hidden.md",
        ".git/note.md",
        "sources/raw.md",
        "wiki/page.md",
        "node_modules/x.md",
    ] {
        write(&root, file, ASKS);
    }
    write(&root, "README.md", "# Readme\n");
    let vault = VaultRoot::open(&root).expect("vault");
    for slug in ["domains/shop", "domains/환불"] {
        let answers = document_answers(&vault, slug).expect(slug);
        assert_eq!(answers.questions.len(), 1, "{slug}");
        assert_eq!(answers.passages, vec![], "{slug}");
    }
    let outside = base.path().join("outside").to_string_lossy().to_string();
    for slug in [
        "",
        "../outside",
        "domains/../../outside",
        "domains/../domains/shop",
        outside.as_str(),
        "domains/shop.md",
        "domains/shop\0",
        "domains/gone",
        ".hidden",
        ".git/note",
        "sources/raw",
        "wiki/page",
        "node_modules/x",
        "README",
    ] {
        assert_eq!(document_answers(&vault, slug), None, "{slug:?}");
    }
}

#[cfg(unix)]
#[test]
fn a_linked_file_and_a_file_in_a_linked_folder_are_not_read() {
    use std::os::unix::fs::symlink;

    let base = tempfile::tempdir().expect("temp");
    let root = base.path().join("vault");
    write(&root, "domains/shop.md", ASKS);
    write(base.path(), "elsewhere/secret.md", ASKS);
    symlink(
        base.path().join("elsewhere/secret.md"),
        root.join("linked.md"),
    )
    .expect("link");
    symlink(root.join("domains/shop.md"), root.join("alias.md")).expect("link");
    symlink(base.path().join("elsewhere"), root.join("folder")).expect("link");
    let vault = VaultRoot::open(&root).expect("vault");
    assert!(document_answers(&vault, "domains/shop").is_some());
    for slug in ["linked", "alias", "folder/secret"] {
        assert_eq!(document_answers(&vault, slug), None, "{slug}");
    }
}

#[test]
fn an_answer_kept_beneath_a_question_leaves_every_list_and_count_as_it_was() {
    let folder = tempfile::tempdir().expect("temp");
    let root = folder.path();
    write(root, "domains/shop.md", ASKS);
    write(
        root,
        "domains/kept.md",
        "---\nkind: domain\nreview_state: human_decides\n---\n## Uncertainty\n- Who pays?\n",
    );
    let vault = VaultRoot::open(root).expect("vault");
    let rows = for_you_rows(&vault, "en", &[]);
    let counts = recorded_unknown_counts(&vault);
    assert_eq!((rows.count(), counts.for_you, counts.unread), (2, 3, 0));

    for file in ["domains/shop.md", "domains/kept.md"] {
        let text = fs::read_to_string(root.join(file)).expect("read");
        write(root, file, &format!("{text}{ANSWER}"));
    }
    assert_eq!(for_you_rows(&vault, "en", &[]), rows);
    assert_eq!(recorded_unknown_counts(&vault), counts);
    let answers = document_answers(&vault, "domains/shop").expect("a concept");
    assert_eq!(
        answers
            .passages
            .first()
            .and_then(|passage| passage.under.as_deref()),
        Some("Who approves?")
    );
}
