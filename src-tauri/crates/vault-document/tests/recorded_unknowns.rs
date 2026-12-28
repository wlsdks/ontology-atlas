//! The unknowns of a whole vault: which files the walk gives the reader, what a file it cannot
//! read counts as, and the order of the rows.

#![expect(
    clippy::disallowed_methods,
    reason = "these tests plant the files of a temporary vault, which the reader then walks"
)]

use std::fs;
use std::path::Path;

use confined_files::VaultRoot;
use vault_document::{UnknownState, open_lines, recorded_unknown_counts, recorded_unknowns};

const SECTION: &str = "## Uncertainty\n- Open.\n";

fn write(root: &Path, relative: &str, text: &str) {
    let path = root.join(relative);
    fs::create_dir_all(path.parent().expect("a parent")).expect("folder");
    fs::write(path, text).expect("write");
}

fn concept(kind: &str) -> String {
    format!("---\nkind: {kind}\n---\n{SECTION}")
}

#[test]
fn the_walk_leaves_out_wiki_sources_and_hidden_files_and_rows_follow_slug_order() {
    let folder = tempfile::tempdir().expect("temp");
    let root = folder.path();
    // `a-c.md` sorts before `a.md` as a path and after `a` as a slug.
    write(root, "a-c.md", &concept("domain"));
    write(root, "a.md", &concept("domain"));
    write(root, "wiki/page.md", &concept("document"));
    write(root, "sources/raw.md", &concept("domain"));
    write(root, ".hidden/x.md", &concept("domain"));
    write(
        root,
        "README.md",
        "# Readme\n\n## Uncertainty\n- Not a concept.\n",
    );
    write(root, "broken.md", "---\nkind: domain\n");
    let recorded = recorded_unknowns(&VaultRoot::open(root).expect("vault"));
    let rows: Vec<(&str, Option<usize>, UnknownState)> = recorded
        .rows
        .iter()
        .map(|row| (row.slug.as_str(), row.line, row.state))
        .collect();
    assert_eq!(
        rows,
        vec![
            ("a", Some(5), UnknownState::Unread),
            ("a-c", Some(5), UnknownState::Unread),
        ]
    );
    assert_eq!(recorded.documents_read, 2);
    assert_eq!(recorded.documents_unreadable, 1);
    let counts = recorded_unknown_counts(&VaultRoot::open(root).expect("vault"));
    assert_eq!(
        (
            counts.unread,
            counts.needs_run,
            counts.for_you,
            counts.documents_read,
            counts.documents_unreadable
        ),
        (2, 0, 0, 2, 1)
    );
}

#[cfg(unix)]
#[test]
fn a_file_the_system_refuses_is_counted_and_the_rest_is_still_read() {
    use std::os::unix::fs::PermissionsExt;

    let folder = tempfile::tempdir().expect("temp");
    let root = folder.path();
    write(root, "domains/open.md", &concept("domain"));
    write(root, "domains/locked.md", &concept("domain"));
    let locked = root.join("domains/locked.md");
    fs::set_permissions(&locked, fs::Permissions::from_mode(0o000)).expect("chmod");
    if fs::read(&locked).is_ok() {
        // A process that reads a file with no permission bits (root) cannot plant the case.
        return;
    }
    let recorded = recorded_unknowns(&VaultRoot::open(root).expect("vault"));
    assert_eq!(recorded.documents_read, 1);
    assert_eq!(recorded.documents_unreadable, 1);
    assert_eq!(recorded.rows.len(), 1);
}

/// The Korean and the English storefront say the same things are not known.
#[test]
fn the_storefront_sample_has_open_lines_in_every_domain() {
    let repository = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../..");
    let lines_of = |folder: &str, locale: &str| {
        let root = VaultRoot::open(&repository.join(folder)).expect("vault");
        open_lines(&root, locale)
    };
    let korean = lines_of("samples/storefront.ko", "ko");
    let figures: Vec<(&str, usize)> = korean
        .domains
        .iter()
        .map(|group| {
            let named = group.domain.as_ref();
            (
                named.map_or("", |domain| domain.name.as_str()),
                group.lines.len(),
            )
        })
        .collect();
    assert_eq!(
        figures,
        vec![
            ("마케팅", 18),
            ("상품", 17),
            ("결제", 16),
            ("배송", 14),
            ("재고", 14),
            ("주문", 14),
            ("회원", 12),
            ("고객지원", 10),
            ("적립·멤버십", 7),
        ]
    );
    assert_eq!(korean.documents_unreadable, 0);
    let english: usize = lines_of("samples/storefront", "en")
        .domains
        .iter()
        .map(|domain| domain.lines.len())
        .sum();
    assert_eq!(english, 122);
}
