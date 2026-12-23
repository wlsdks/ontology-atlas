use super::*;

#[test]
fn parse_porcelain_reads_status_codes_and_paths() {
    let rows = parse_porcelain("?? docs/new.md\0 M docs/edit.md\0D  docs/gone.md\0");
    assert_eq!(rows.len(), 3);
    assert_eq!(rows[0].index, '?');
    assert_eq!(rows[0].worktree, '?');
    assert_eq!(rows[0].path, "docs/new.md");
    assert_eq!(rows[1].index, ' ');
    assert_eq!(rows[1].worktree, 'M');
    assert_eq!(rows[2].index, 'D');
}

#[test]
fn parse_porcelain_reads_rename_source() {
    let rows = parse_porcelain("R  docs/new name.md\0docs/old -> name.md\0 M docs/b.md\0");
    assert_eq!(rows.len(), 2);
    assert_eq!(rows[0].index, 'R');
    assert_eq!(rows[0].renamed_from.as_deref(), Some("docs/old -> name.md"));
    assert_eq!(rows[0].path, "docs/new name.md");
    assert_eq!(rows[1].path, "docs/b.md");
    assert_eq!(rows[1].renamed_from, None);
}

#[test]
fn classify_change_maps_status_codes() {
    let mk = |i: char, w: char| PorcelainRow {
        index: i,
        worktree: w,
        path: "x".into(),
        renamed_from: None,
    };
    assert_eq!(classify_change(&mk('?', '?')), "added");
    assert_eq!(classify_change(&mk('A', ' ')), "added");
    assert_eq!(classify_change(&mk(' ', 'M')), "modified");
    assert_eq!(classify_change(&mk('D', ' ')), "deleted");
    assert_eq!(classify_change(&mk(' ', 'D')), "deleted");
    assert_eq!(classify_change(&mk('R', ' ')), "renamed");
}

/// A file only changed on disk is not staged, one renamed counts by its new name, and a vault that is
/// the whole repository has no outside.
#[test]
fn only_what_is_staged_outside_the_vault_is_named() {
    let scratch = crate::git::test_support::Scratch::new("staged-outside");
    scratch.commit("moved.rs", "a file long enough to be known again\n");
    let docs = scratch.work.join("docs");
    fs::create_dir_all(&docs).unwrap();
    for (name, text) in [
        ("docs/in.md", "in"),
        ("new.rs", "new"),
        ("loose.rs", "loose"),
    ] {
        fs::write(scratch.work.join(name), text).unwrap();
    }
    scratch.git(&["add", "docs/in.md", "new.rs"]);
    scratch.git(&["mv", "moved.rs", "renamed.rs"]);
    fs::write(scratch.work.join("one.md"), "changed, not staged").unwrap();

    let outside = |pathspec| staged_outside_vault(&scratch.work, pathspec).unwrap();
    assert_eq!(outside("docs"), ["new.rs", "renamed.rs"]);
    assert_eq!(outside("."), Vec::<String>::new());
}

#[test]
fn build_commit_message_embeds_auto_summary_for_custom_message() {
    let changes = vec![ChangeEntry {
        path: "docs/a.md".into(),
        status: "added".into(),
        kind: None,
        slug: "a".into(),
        renamed_from: None,
        read_at: None,
    }];
    let msg = build_commit_message(
        "my subject",
        "ontology snapshot: +1 concept (a)",
        &changes,
        true,
    );
    assert!(msg.starts_with("my subject\n\n"));
    assert!(msg.contains("ontology snapshot: +1 concept (a)"));
    assert!(msg.contains("  A  docs/a.md"));
}

#[test]
fn read_kind_slug_extracts_frontmatter_fields() {
    let dir_temp = tempfile::tempdir().expect("a temporary folder");
    let dir = dir_temp.path().join("atlas-git-test");
    let _ = fs::create_dir_all(&dir);
    let file = dir.join("node.md");
    fs::write(
        &file,
        "---\nkind: capability\nslug: \"my-cap\"\n---\n# Body\n",
    )
    .unwrap();
    let (kind, slug) = read_kind_slug(&file);
    assert_eq!(kind.as_deref(), Some("capability"));
    assert_eq!(slug.as_deref(), Some("my-cap"));
}

#[test]
fn read_kind_slug_reads_quotes_as_the_document_reader_does() {
    let dir = tempfile::tempdir().expect("a temporary folder");
    let file = dir.path().join("node.md");
    fs::write(&file, "---\nslug: 'capabilities/it''s'\n---\n").unwrap();
    assert_eq!(
        read_kind_slug(&file).1.as_deref(),
        Some("capabilities/it's")
    );
}

#[test]
fn read_kind_slug_reads_no_further_than_the_frontmatter() {
    let dir_temp = tempfile::tempdir().expect("a temporary folder");
    let dir = dir_temp.path().join("atlas-git-front");
    let _ = fs::create_dir_all(&dir);
    let file = dir.join("node.md");
    let mut bytes = b"---\nkind: element\nslug: reader\n---\n".to_vec();
    bytes.extend_from_slice(&[0xff, 0xfe, b'\n']);
    fs::write(&file, bytes).unwrap();
    let (kind, slug) = read_kind_slug(&file);
    assert_eq!(kind.as_deref(), Some("element"));
    assert_eq!(slug.as_deref(), Some("reader"));
}

#[test]
fn read_kind_slug_takes_the_keys_at_the_frontmatter_margin_only() {
    let dir = tempfile::tempdir().expect("a temporary folder");
    let nested = dir.path().join("nested.md");
    fs::write(
        &nested,
        "---\nslug: s\nsteps:\n  - id: a\n    kind: action\n---\n",
    )
    .unwrap();
    assert_eq!(read_kind_slug(&nested), (None, Some("s".to_string())));
    let indented = dir.path().join("indented.md");
    fs::write(&indented, "---\n  kind: capability\n  slug: s\n---\n").unwrap();
    assert_eq!(
        read_kind_slug(&indented),
        (Some("capability".to_string()), Some("s".to_string()))
    );
}

fn entry(status: &str, slug: &str) -> ChangeEntry {
    ChangeEntry {
        path: format!("docs/{slug}.md"),
        status: status.into(),
        kind: None,
        slug: slug.into(),
        renamed_from: None,
        read_at: None,
    }
}

/// A fixture's name, its changes as (status, slug), and the line Rust must write for them.
type SummaryCase = (&'static str, Vec<(&'static str, String)>, &'static str);

/// The summary line the panel shows as the predicted subject, pinned to fixed outputs. Each
/// row was a fixture of the removed TypeScript copy's contract.
#[test]
fn format_snapshot_summary_matches_the_fixed_lines() {
    let five_added: Vec<(&str, String)> = (0..5).map(|i| ("added", format!("n{i}"))).collect();
    let cases: Vec<SummaryCase> = vec![
        (
            "one added one modified",
            vec![
                ("added", "capabilities/foo".into()),
                ("modified", "elements/bar".into()),
            ],
            "ontology snapshot: +1 concept, ~1 updated (capabilities/foo, elements/bar)",
        ),
        (
            "five added (slug truncation)",
            five_added,
            "ontology snapshot: +5 concepts (n0, n1, n2, +2)",
        ),
        (
            "rename + delete",
            vec![("renamed", "moved".into()), ("deleted", "gone".into())],
            "ontology snapshot: \u{2192}1 renamed, -1 removed (moved, gone)",
        ),
        (
            "no changes",
            Vec::new(),
            "ontology snapshot: no concept changes",
        ),
    ];
    for (name, rows, expected) in cases {
        let changes: Vec<ChangeEntry> = rows
            .iter()
            .map(|(status, slug)| entry(status, slug))
            .collect();
        assert_eq!(format_snapshot_summary(&changes), expected, "{name}");
    }
}

#[test]
fn an_added_settings_file_is_counted_as_a_file_not_a_concept() {
    let settings = ChangeEntry {
        path: "docs/.mcp.json".into(),
        ..entry("added", ".mcp.json")
    };
    assert_eq!(
        format_snapshot_summary(&[entry("added", "capabilities/foo"), settings]),
        "ontology snapshot: +1 concept, +1 file (capabilities/foo, .mcp.json)"
    );
}

#[test]
fn count_by_status_counts_each_status_and_the_total() {
    let changes = vec![
        entry("added", "a"),
        entry("added", "b"),
        entry("modified", "c"),
        entry("deleted", "d"),
        entry("renamed", "e"),
    ];
    assert_eq!(
        count_by_status(&changes),
        SnapshotCounts {
            added: 2,
            modified: 1,
            deleted: 1,
            renamed: 1,
            total: 5,
        }
    );
}

#[test]
fn count_by_status_is_zero_for_no_changes() {
    assert_eq!(
        count_by_status(&[]),
        SnapshotCounts {
            added: 0,
            modified: 0,
            deleted: 0,
            renamed: 0,
            total: 0,
        }
    );
}

/// The counts name four statuses, so every porcelain code must classify into one of them;
/// otherwise `total` would exceed their sum.
#[test]
fn classify_change_returns_only_the_four_counted_statuses() {
    let codes = [' ', 'M', 'T', 'A', 'D', 'R', 'C', 'U', '?', '!'];
    for index in codes {
        for worktree in codes {
            let row = PorcelainRow {
                index,
                worktree,
                path: "x".into(),
                renamed_from: None,
            };
            let status = classify_change(&row);
            assert!(
                ["added", "modified", "deleted", "renamed"].contains(&status),
                "{index}{worktree} -> {status}"
            );
        }
    }
}
