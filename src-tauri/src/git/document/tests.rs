use super::*;

#[test]
fn a_document_past_the_ceiling_sends_no_diff_at_all() {
    let short = cap_document_diff("a.md".into(), "+one\n+two\n".into(), false);
    assert!(!short.too_large);
    assert_eq!(short.diff, "+one\n+two\n");

    let long: String = (0..MAX_DOCUMENT_DIFF_LINES + 1)
        .map(|i| format!(" line {i}\n"))
        .collect();
    let capped = cap_document_diff("a.md".into(), long, false);
    assert!(capped.too_large);
    assert_eq!(capped.diff, "");
    assert_eq!(capped.path, "a.md");
}

#[test]
fn restore_path_stays_inside_the_vault() {
    assert_eq!(
        vault_document_path("domains/orders.md", ".").unwrap(),
        "domains/orders.md"
    );
    assert_eq!(
        vault_document_path(" domains/orders.md ", ".").unwrap(),
        "domains/orders.md"
    );
    assert_eq!(
        vault_document_path("docs/ontology/domains/orders.md", "docs/ontology").unwrap(),
        "docs/ontology/domains/orders.md"
    );
    for bad in [
        "",
        "/etc/passwd",
        "../outside.md",
        "a/../b.md",
        "a//b.md",
        "./a.md",
        "a\\b.md",
    ] {
        let err = vault_document_path(bad, ".").unwrap_err();
        assert!(err.starts_with("restore-path-invalid"), "{bad}: {err}");
    }
    for outside in ["README.md", "docs/other/x.md", "docs/ontologyx/a.md"] {
        let err = vault_document_path(outside, "docs/ontology").unwrap_err();
        assert!(err.starts_with("restore-path-invalid"), "{outside}: {err}");
    }
}

#[test]
fn restore_source_is_head_or_a_hash() {
    assert_eq!(validate_restore_source("HEAD").unwrap(), "HEAD");
    assert_eq!(validate_restore_source("A1B2C3D").unwrap(), "a1b2c3d");
    for bad in [
        "",
        "HEAD~1",
        "main",
        "abc",
        "--output=x",
        "a1b2c3d..a1b2c3e",
    ] {
        let err = validate_restore_source(bad).unwrap_err();
        assert!(err.starts_with("restore-source-invalid"), "{bad}: {err}");
    }
}

#[test]
fn identity_guard_names_the_field_that_would_change() {
    let now = "---\nuid: 11111111\nslug: domains/orders\nmerged_uids: [22222222]\n---\n# Orders\n";
    let same = "---\nuid: \"11111111\"\nslug: 'domains/orders'\nmerged_uids: [22222222]\n---\nolder body\n";
    assert_eq!(
        identity_difference(&read_identity(now), &read_identity(same)),
        None
    );

    let other_uid = "---\nuid: 99999999\nslug: domains/orders\nmerged_uids: [22222222]\n---\n";
    assert_eq!(
        identity_difference(&read_identity(now), &read_identity(other_uid)).as_deref(),
        Some("uid 11111111 -> 99999999")
    );
    let renamed = "---\nuid: 11111111\nslug: domains/order\nmerged_uids: [22222222]\n---\n";
    assert_eq!(
        identity_difference(&read_identity(now), &read_identity(renamed)).as_deref(),
        Some("slug domains/orders -> domains/order")
    );
    let pre_merge = "---\nuid: 11111111\nslug: domains/orders\n---\n";
    assert_eq!(
        identity_difference(&read_identity(now), &read_identity(pre_merge)).as_deref(),
        Some("merged_uids would be dropped")
    );
    assert_eq!(
        identity_difference(&read_identity("# a"), &read_identity("# b")),
        None
    );
}

#[test]
fn the_identity_guard_reads_the_keys_at_the_frontmatter_margin_only() {
    let now = "---\nuid: 11111111\nslug: domains/orders\n---\n";
    let nested =
        "---\nuid: 11111111\nslug: domains/orders\nsteps:\n  - id: a\n    uid: 99999999\n---\n";
    assert_eq!(
        identity_difference(&read_identity(now), &read_identity(nested)),
        None
    );
    let indented = "---\n  uid: 11111111\n  slug: domains/order\n---\n";
    assert_eq!(
        identity_difference(&read_identity(now), &read_identity(indented)).as_deref(),
        Some("slug domains/orders -> domains/order")
    );
}

#[test]
fn a_document_that_cannot_be_read_stops_the_restore() {
    // A read failing for any reason but absence means the guard never ran.
    let dir_temp = tempfile::tempdir().expect("a temporary folder");
    let dir = dir_temp.path().join("atlas-restore-test");
    fs::create_dir_all(&dir).unwrap();
    let git = |args: &[&str]| {
        let out = std::process::Command::new("git")
            .args(args)
            .current_dir(&dir)
            .output()
            .unwrap();
        assert!(
            out.status.success(),
            "git {args:?}: {}",
            String::from_utf8_lossy(&out.stderr)
        );
    };
    git(&["init", "-q"]);
    git(&["config", "user.email", "test@example.invalid"]);
    git(&["config", "user.name", "atlas test"]);
    git(&["config", "commit.gpgsign", "false"]);
    // autocrlf would return CRLF and fail a test about identity.
    git(&["config", "core.autocrlf", "false"]);
    let file = dir.join("orders.md");
    let committed = "---\nuid: 11111111\nslug: domains/orders\n---\n# Orders\n";
    fs::write(&file, committed).unwrap();
    git(&["add", "orders.md"]);
    git(&["commit", "-qm", "seed"]);

    // 0xff never appears in valid UTF-8.
    let unreadable = [0xffu8, 0xfe, 0xff];
    fs::write(&file, unreadable).unwrap();
    let vault = dir.to_string_lossy().into_owned();
    let err = git_restore_file(vault.clone(), "orders.md".into(), "HEAD".into()).unwrap_err();
    assert!(err.starts_with("restore-identity-check-failed"), "{err}");
    assert_eq!(
        fs::read(&file).unwrap(),
        unreadable,
        "a refusal must leave the document alone"
    );

    fs::write(
        &file,
        "---\nuid: 11111111\nslug: domains/orders\n---\n# Changed\n",
    )
    .unwrap();
    let done = git_restore_file(vault, "orders.md".into(), "HEAD".into()).unwrap();
    assert!(done.restored);
    assert_eq!(fs::read_to_string(&file).unwrap(), committed);
}

#[cfg(unix)]
#[test]
fn restoring_a_document_named_like_a_pattern_leaves_other_documents_alone() {
    let dir_temp = tempfile::tempdir().expect("a temporary folder");
    let dir = dir_temp.path().join("atlas-restore-name");
    fs::create_dir_all(dir.join("docs/sub")).unwrap();
    let dir = fs::canonicalize(&dir).unwrap();
    let _scope = crate::vault::grants::EnforcedScope::granting(std::slice::from_ref(&dir));
    let git = |args: &[&str]| {
        let out = std::process::Command::new("git")
            .args(args)
            .current_dir(&dir)
            .output()
            .unwrap();
        assert!(
            out.status.success(),
            "git {args:?}: {}",
            String::from_utf8_lossy(&out.stderr)
        );
    };
    git(&["init", "-q"]);
    git(&["config", "user.email", "test@example.invalid"]);
    git(&["config", "user.name", "atlas test"]);
    git(&["config", "commit.gpgsign", "false"]);
    git(&["config", "core.autocrlf", "false"]);
    let documents = ["*.md", "docs/mine.md", "docs/sub/deep.md"];
    let committed = |name: &str| format!("---\nuid: 11111111\nslug: {name}\n---\nsaved\n");
    let edited = |name: &str| format!("---\nuid: 11111111\nslug: {name}\n---\nunsaved\n");
    for name in documents {
        fs::write(dir.join(name), committed(name)).unwrap();
    }
    git(&["add", "--", "."]);
    git(&["commit", "-qm", "seed"]);
    for name in documents {
        fs::write(dir.join(name), edited(name)).unwrap();
    }

    let vault = dir.to_string_lossy().into_owned();
    let done = git_restore_file(vault, documents[0].into(), "HEAD".into()).unwrap();
    assert!(done.restored);
    assert_eq!(
        fs::read_to_string(dir.join(documents[0])).unwrap(),
        committed(documents[0])
    );
    for name in &documents[1..] {
        assert_eq!(
            fs::read_to_string(dir.join(name)).unwrap(),
            edited(name),
            "{name} keeps its uncommitted edit"
        );
    }
}

/// A document read at a merge is what the merge brought onto the first-parent line, the same
/// change the step's diff shows; a clean merge's combined diff would leave the reader empty.
#[test]
fn a_document_read_at_a_merge_is_what_it_brought_in() {
    let scratch = crate::git::test_support::Scratch::new("document-at-merge");
    let (vault, merge_hash) = scratch.merged_side_branch();

    let read = git_document_diff(vault, "docs/two.md".into(), Some(merge_hash), None).unwrap();
    assert!(!read.too_large);
    assert!(read.diff.contains("+two"), "{}", read.diff);
}
