use super::version_text::{git_text_at, git_text_before};
use super::*;

/// What the page showed when it read `file` as it is now.
fn shown(file: &std::path::Path) -> RestoreOver {
    file_time(file).map_or(RestoreOver::Deleted, RestoreOver::ReadAt)
}

/// While Git is stopped on a conflict the index holds both sides. `git restore --staged` collapses
/// it to one without a word, and a document that merged cleanly would lose what the merge brought.
#[test]
fn a_restore_waits_for_a_merge_git_stopped_in_the_middle_of() {
    let scratch = crate::git::test_support::Scratch::new("restore-mid-merge");
    let text = |name: &str| fs::read_to_string(scratch.work.join(name)).unwrap();
    let restore = |name: &str, source: &str| {
        let over = shown(&scratch.work.join(name));
        git_restore_file(scratch.vault(), name.into(), source.into(), over)
    };
    scratch.commit("clean.md", "before\n");
    scratch.commit("orders.md", "base\n");
    for command in ["merge", "cherry-pick"] {
        scratch.git(&["checkout", "-q", "-b", command]);
        fs::write(scratch.work.join("clean.md"), format!("theirs {command}\n")).unwrap();
        fs::write(
            scratch.work.join("orders.md"),
            format!("theirs {command}\n"),
        )
        .unwrap();
        scratch.git(&["commit", "-qam", "theirs"]);
        scratch.git(&["checkout", "-q", "main"]);
        scratch.commit("orders.md", &format!("ours {command}\n"));
        let out = std::process::Command::new("git")
            .args([command, command])
            .current_dir(&scratch.work)
            .output()
            .unwrap();
        assert!(
            !out.status.success(),
            "{command} should stop on the conflict"
        );

        let conflicted = text("orders.md");
        assert!(conflicted.contains("<<<<<<<"), "{conflicted}");
        for (name, source) in [
            ("orders.md", "HEAD"),
            ("orders.md", "HEAD~1"),
            ("clean.md", "HEAD"),
        ] {
            // The page sends a hash; the source check admits only `HEAD` and hashes.
            let source = match source {
                "HEAD" => "HEAD".to_string(),
                _ => scratch.git(&["rev-parse", source]).trim().to_string(),
            };
            let refused = restore(name, &source).unwrap_err();
            assert!(
                refused.starts_with("restore-during-operation"),
                "{command} {name}: {refused}"
            );
        }
        assert_eq!(text("orders.md"), conflicted);
        assert_eq!(text("clean.md"), format!("theirs {command}\n"));

        scratch.git(&[command, "--abort"]);
        fs::write(scratch.work.join("orders.md"), "mine\n").unwrap();
        restore("orders.md", "HEAD").unwrap();
        assert_eq!(text("orders.md"), format!("ours {command}\n"));
    }
}

/// A squash merge, a `cherry-pick -n` and a stash pop stop on a conflict and leave no marker file.
#[test]
fn a_restore_refuses_a_conflict_no_marker_file_names() {
    let scratch = crate::git::test_support::Scratch::new("restore-unmerged");
    let file = scratch.work.join("orders.md");
    scratch.commit("orders.md", "base\n");
    fs::write(&file, "stashed\n").unwrap();
    scratch.git(&["stash", "push", "-q"]);
    scratch.commit("orders.md", "ours\n");
    let out = std::process::Command::new("git")
        .args(["stash", "pop", "-q"])
        .current_dir(&scratch.work)
        .output()
        .unwrap();
    assert!(!out.status.success(), "the pop should stop on the conflict");
    let conflicted = fs::read_to_string(&file).unwrap();
    assert!(conflicted.contains("<<<<<<<"), "{conflicted}");

    let refused = git_restore_file(
        scratch.vault(),
        "orders.md".into(),
        "HEAD".into(),
        shown(&file),
    )
    .unwrap_err();
    assert!(refused.starts_with("restore-during-operation"), "{refused}");
    assert_eq!(fs::read_to_string(&file).unwrap(), conflicted);
}

/// Git can be told not to look at a document, so its status lists no change while the text on disk
/// is in no commit. The page then shows nothing uncommitted, and the person is never warned.
#[test]
fn a_restore_refuses_text_git_was_told_not_to_look_at() {
    let scratch = crate::git::test_support::Scratch::new("restore-hidden");
    for name in ["ignored.md", "assumed.md", "skipped.md"] {
        scratch.commit(name, "first\n");
    }
    let first = scratch.git(&["rev-parse", "HEAD"]);
    scratch.git(&["rm", "-q", "--cached", "ignored.md"]);
    scratch.commit(".gitignore", "ignored.md\n");
    scratch.git(&["update-index", "--assume-unchanged", "assumed.md"]);
    scratch.git(&["update-index", "--skip-worktree", "skipped.md"]);
    let restore = |name: &str| {
        git_restore_file(
            scratch.vault(),
            name.into(),
            first.clone(),
            RestoreOver::Unchanged,
        )
    };
    for name in ["ignored.md", "assumed.md", "skipped.md"] {
        let file = scratch.work.join(name);
        fs::write(&file, "months of notes\n").unwrap();
        let refused = restore(name).unwrap_err();
        assert!(
            refused.starts_with("restore-hidden-change"),
            "{name}: {refused}"
        );
        assert_eq!(fs::read_to_string(&file).unwrap(), "months of notes\n");
    }
    // With the file moved away nothing is lost, so the way out the message names works.
    let ignored = scratch.work.join("ignored.md");
    fs::remove_file(&ignored).unwrap();
    restore("ignored.md").unwrap();
    assert_eq!(fs::read_to_string(&ignored).unwrap(), "first\n");
}

/// The person confirms what the page shows. A text another program wrote since is in no commit, so
/// the restore that would drop it is refused.
#[test]
fn a_restore_keeps_what_another_program_wrote_after_the_page_read_the_document() {
    use std::time::{Duration, UNIX_EPOCH};
    let scratch = crate::git::test_support::Scratch::new("restore-meanwhile");
    let file = scratch.work.join("orders.md");
    let write = |text: &str, at: u64| {
        fs::write(&file, text).unwrap();
        let time = UNIX_EPOCH + Duration::from_secs(1_790_000_000 + at);
        let opened = fs::OpenOptions::new().write(true).open(&file).unwrap();
        opened.set_modified(time).unwrap();
    };
    let restore = |over| git_restore_file(scratch.vault(), "orders.md".into(), "HEAD".into(), over);
    let committed = "# Orders\n";
    scratch.commit("orders.md", committed);

    write("# Orders\n\nMine.\n", 10);
    let over_mine = shown(&file);
    write("# Orders\n\nMine.\n\nThe agent's.\n", 20);
    for over in [over_mine, RestoreOver::Unchanged, RestoreOver::Deleted] {
        let refused = restore(over).unwrap_err();
        assert!(refused.starts_with("restore-changed-since"), "{refused}");
        let held = fs::read_to_string(&file).unwrap();
        assert_eq!(held, "# Orders\n\nMine.\n\nThe agent's.\n", "{over:?}");
    }
    restore(shown(&file)).unwrap();
    assert_eq!(fs::read_to_string(&file).unwrap(), committed);
    restore(RestoreOver::Unchanged).unwrap();

    fs::remove_file(&file).unwrap();
    restore(RestoreOver::Deleted).unwrap();
    assert_eq!(fs::read_to_string(&file).unwrap(), committed);
}

/// Staged, then changed again: a restore replaces both texts, and the page shows one of them.
#[test]
fn a_restore_refuses_a_document_whose_staged_text_is_not_the_files() {
    let scratch = crate::git::test_support::Scratch::new("restore-staged");
    let file = scratch.work.join("orders.md");
    scratch.commit("orders.md", "first\n");
    let first = scratch.git(&["rev-parse", "HEAD"]);
    scratch.commit("orders.md", "second\n");
    fs::write(&file, "staged\n").unwrap();
    scratch.git(&["add", "orders.md"]);
    let restore = |source: &str| {
        git_restore_file(
            scratch.vault(),
            "orders.md".into(),
            source.into(),
            shown(&file),
        )
    };
    for on_disk in [Some("on disk\n"), None] {
        match on_disk {
            Some(text) => fs::write(&file, text).unwrap(),
            None => fs::remove_file(&file).unwrap(),
        }
        for source in ["HEAD", first.as_str()] {
            let refused = restore(source).unwrap_err();
            assert!(refused.starts_with("restore-staged-differs"), "{refused}");
        }
        assert_eq!(scratch.git(&["show", ":orders.md"]), "staged");
        assert_eq!(fs::read_to_string(&file).ok().as_deref(), on_disk);
    }
    fs::write(&file, "staged\n").unwrap();
    restore("HEAD").unwrap();
    assert_eq!(fs::read_to_string(&file).unwrap(), "second\n");
}

/// Every file of the working folder with its bytes.
fn files_of(scratch: &crate::git::test_support::Scratch) -> Vec<(String, Vec<u8>)> {
    let listed = scratch.git(&["ls-files", "--cached", "--others"]);
    listed
        .lines()
        .map(|name| (name.to_string(), fs::read(scratch.work.join(name)).unwrap()))
        .collect()
}

/// Two merged branches changed the document and a later commit did too, beside files with changes
/// of their own, staged and not.
#[test]
fn after_a_restore_no_other_file_differs() {
    let scratch = crate::git::test_support::Scratch::new("restore-only-it");
    scratch.commit("orders.md", "top\n\nmiddle\n\nend\n");
    scratch.commit("staged.md", "staged\n");
    scratch.commit("edited.md", "edited\n");
    scratch.git(&["switch", "-q", "-c", "side"]);
    scratch.commit("orders.md", "top\n\nmiddle\n\nend of side\n");
    scratch.git(&["switch", "-q", "main"]);
    scratch.commit("orders.md", "top of main\n\nmiddle\n\nend\n");
    scratch.git(&["merge", "-q", "--no-ff", "-m", "Merge side", "side"]);
    let merge = scratch.git(&["rev-parse", "HEAD"]);
    scratch.commit("orders.md", "top of main\n\nlater\n\nend of side\n");
    fs::write(scratch.work.join("staged.md"), "staged by hand\n").unwrap();
    scratch.git(&["add", "staged.md"]);
    fs::write(scratch.work.join("edited.md"), "edited by hand\n").unwrap();
    fs::write(scratch.work.join("untracked.md"), "untracked\n").unwrap();
    let (before, status) = (files_of(&scratch), scratch.git(&["status", "--porcelain"]));

    let answer = git_text_before(scratch.vault(), "orders.md".into(), merge).unwrap();
    let answer = serde_json::to_value(answer).unwrap();
    git_restore_file(
        scratch.vault(),
        answer["path"].as_str().unwrap().into(),
        answer["source"].as_str().unwrap().into(),
        RestoreOver::ReadAt(answer["readAt"].as_f64().unwrap()),
    )
    .unwrap();

    let mut expected = before;
    for (name, bytes) in &mut expected {
        if name == "orders.md" {
            *bytes = b"top of main\n\nmiddle\n\nend\n".to_vec();
        }
    }
    assert_eq!(files_of(&scratch), expected);
    let changed = scratch.git(&["status", "--porcelain"]);
    let others: Vec<&str> = changed
        .lines()
        .filter(|row| !row.ends_with("orders.md"))
        .collect();
    assert_eq!(others, status.lines().collect::<Vec<_>>());
}

#[test]
fn a_discard_answers_every_place_and_gives_back_the_committed_text() {
    let scratch = crate::git::test_support::Scratch::new("discard-seven");
    let text = |word: &str| {
        (1..=7).fold(String::from("# Orders\n"), |text, at| {
            format!("{text}\n## Part {at}\n\nParagraph {at} says {word}.\n")
        })
    };
    let file = scratch.work.join("orders.md");
    scratch.commit("orders.md", &text("this"));
    fs::write(&file, text("that")).unwrap();
    let answer = git_text_at(scratch.vault(), "orders.md".into(), "HEAD".into()).unwrap();
    let answer = serde_json::to_value(answer).unwrap();
    let leaves = &answer["uncommitted"];
    assert_eq!(leaves["places"], 7);
    let under: Vec<String> = leaves["passages"]
        .as_array()
        .unwrap()
        .iter()
        .map(|passage| passage["under"].as_str().unwrap().to_string())
        .collect();
    let parts: Vec<String> = (1..=7).map(|at| format!("Part {at}")).collect();
    assert_eq!(under, parts);
    git_restore_file(
        scratch.vault(),
        "orders.md".into(),
        answer["source"].as_str().unwrap().into(),
        RestoreOver::ReadAt(answer["readAt"].as_f64().unwrap()),
    )
    .unwrap();
    assert_eq!(fs::read_to_string(&file).unwrap(), text("this"));
    assert_eq!(scratch.git(&["status", "--porcelain"]), "");
}

/// The newest commit that changed a document holds the text the document already has.
#[test]
fn a_restore_says_whether_the_text_became_another() {
    let scratch = crate::git::test_support::Scratch::new("restore-same-text");
    let file = scratch.work.join("orders.md");
    scratch.commit("orders.md", "before\n");
    let first = scratch.git(&["rev-parse", "HEAD"]);
    scratch.commit("orders.md", "now\n");
    let newest = scratch.git(&["rev-parse", "HEAD"]);
    scratch.commit("beside.md", "another document\n");
    let restored = |source: &str| {
        let answer = git_restore_file(
            scratch.vault(),
            "orders.md".into(),
            source.into(),
            shown(&file),
        );
        serde_json::to_value(answer.unwrap()).unwrap()["restored"].clone()
    };
    assert_eq!(restored(&newest), false);
    assert_eq!(scratch.git(&["status", "--porcelain"]), "");
    assert_eq!(restored(&first), true);
    assert_eq!(fs::read_to_string(&file).unwrap(), "before\n");
}

#[test]
fn a_restore_says_whether_the_document_is_an_uncommitted_change_after_it() {
    let scratch = crate::git::test_support::Scratch::new("restore-uncommitted");
    let file = scratch.work.join("orders.md");
    scratch.commit("orders.md", "before\n");
    let first = scratch.git(&["rev-parse", "HEAD"]);
    scratch.commit("orders.md", "now\n");
    let newest = scratch.git(&["rev-parse", "HEAD"]);
    scratch.commit("beside.md", "another document\n");
    let uncommitted = |source: &str| {
        let answer = git_restore_file(
            scratch.vault(),
            "orders.md".into(),
            source.into(),
            shown(&file),
        );
        serde_json::to_value(answer.unwrap()).unwrap()["uncommitted"].clone()
    };
    fs::write(&file, "an edit nobody committed\n").unwrap();
    assert_eq!(uncommitted(&newest), false);
    assert_eq!(scratch.git(&["status", "--porcelain"]), "");
    assert_eq!(uncommitted(&first), true);
}

#[test]
fn a_document_past_the_ceiling_sends_no_diff_at_all() {
    let short = cap_document_diff("a.md".into(), "+one\n+two\n".into(), false);
    assert!(!short.too_large);
    assert_eq!(short.diff, "+one\n+two\n");

    let long: String = (0..=MAX_DOCUMENT_DIFF_LINES)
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
    let now = "---\nuid: u-1111\nslug: domains/orders\nmerged_uids: [u-2222]\n---\n# Orders\n";
    let same =
        "---\nuid: \"u-1111\"\nslug: 'domains/orders'\nmerged_uids: [u-2222]\n---\nolder body\n";
    assert_eq!(
        identity_difference(&read_identity(now), &read_identity(same)),
        None
    );

    let other_uid = "---\nuid: u-9999\nslug: domains/orders\nmerged_uids: [u-2222]\n---\n";
    assert_eq!(
        identity_difference(&read_identity(now), &read_identity(other_uid)).as_deref(),
        Some("uid u-1111 -> u-9999")
    );
    let renamed = "---\nuid: u-1111\nslug: domains/order\nmerged_uids: [u-2222]\n---\n";
    assert_eq!(
        identity_difference(&read_identity(now), &read_identity(renamed)).as_deref(),
        Some("slug domains/orders -> domains/order")
    );
    let pre_merge = "---\nuid: u-1111\nslug: domains/orders\n---\n";
    assert_eq!(
        identity_difference(&read_identity(now), &read_identity(pre_merge)).as_deref(),
        Some("merged_uids would drop u-2222")
    );
    assert_eq!(
        identity_difference(&read_identity("# a"), &read_identity("# b")),
        None
    );
}

/// The vault reads a `uid:` or `slug:` written as a number or a boolean as no declared name, so a
/// source that writes one that way drops it.
#[test]
fn a_uid_or_slug_written_as_a_number_or_a_boolean_is_no_declared_identity() {
    let now = "---\nuid: u-1\nslug: \"2024\"\n---\n";
    let numbered = "---\nuid: u-1\nslug: 2024\n---\n";
    assert_eq!(
        identity_difference(&read_identity(now), &read_identity(numbered)).as_deref(),
        Some("slug 2024 -> (none)")
    );
    let quoted = "---\nuid: \"true\"\n---\n";
    assert_eq!(
        identity_difference(
            &read_identity(quoted),
            &read_identity("---\nuid: true\n---\n")
        )
        .as_deref(),
        Some("uid true -> (none)")
    );
    assert_eq!(
        read_identity("---\nuid: 7\nslug: false\n---\n"),
        DocumentIdentity::default()
    );
}

/// The graph resolves every uid `merged_uids` lists, trimmed, to this document, so a restore may
/// add merged uids but must keep each one the file lists now.
#[test]
fn a_restore_that_drops_any_merged_uid_is_refused() {
    let now = "---\nuid: u-1\nmerged_uids: [m1, m2]\n---\n";
    let swapped = "---\nuid: u-1\nmerged_uids: [zz]\n---\n";
    assert_eq!(
        identity_difference(&read_identity(now), &read_identity(swapped)).as_deref(),
        Some("merged_uids would drop m1, m2")
    );
    let one_left = "---\nuid: u-1\nmerged_uids:\n  - \" m2 \"\n---\n";
    assert_eq!(
        identity_difference(&read_identity(now), &read_identity(one_left)).as_deref(),
        Some("merged_uids would drop m1")
    );
    let more = "---\nuid: u-1\nmerged_uids: [m2, m3, \" m1 \"]\n---\n";
    assert_eq!(
        identity_difference(&read_identity(now), &read_identity(more)),
        None
    );
    let blank = "---\nuid: u-1\nmerged_uids: [\" \"]\n---\n";
    assert_eq!(
        identity_difference(
            &read_identity(blank),
            &read_identity("---\nuid: u-1\n---\n")
        ),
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

/// The vault reader keeps a key's last value, and a list is no `uid`; the guard must refuse a
/// restore that leaves the document without the identity it has now.
#[test]
fn a_uid_written_again_as_a_list_is_no_identity_and_stops_the_restore() {
    let now = "---\nuid: A1\n---\n# Orders\n";
    let planted = "---\nuid: A1\nuid:\n  - B2\n---\n# Orders\n";
    assert_eq!(read_identity(planted), DocumentIdentity::default());
    assert_eq!(
        identity_difference(&read_identity(now), &read_identity(planted)).as_deref(),
        Some("uid A1 -> (none)")
    );

    let scratch = crate::git::test_support::Scratch::new("restore-planted-uid");
    scratch.commit("orders.md", planted);
    let source = scratch.git(&["rev-parse", "HEAD"]);
    let file = scratch.work.join("orders.md");
    fs::write(&file, now).unwrap();
    let err =
        git_restore_file(scratch.vault(), "orders.md".into(), source, shown(&file)).unwrap_err();
    assert!(err.starts_with("restore-identity-mismatch"), "{err}");
    assert_eq!(fs::read_to_string(&file).unwrap(), now);
}

/// A line that only looks like a fence closes nothing, and a fence with spaces after it closes the
/// frontmatter, for the Rust and the TypeScript readers alike: each source below reads uid B, so
/// restoring it over a file that reads uid A is refused.
#[test]
fn a_source_whose_fence_lines_make_its_uid_another_is_refused() {
    let now = "---\nuid: A\n---\nbody\n";
    let sources = [
        (
            "a fence with spaces",
            "---\nuid: B\n--- \nuid: A\n---\nbody\n",
        ),
        (
            "a fence and a carriage return",
            "---\nuid: A\n---\r\r\nuid: B\n---\nbody\n",
        ),
        ("four dashes", "---\nuid: A\n----\nuid: B\n---\nbody\n"),
    ];
    let scratch = crate::git::test_support::Scratch::new("restore-fence-lines");
    for (index, (name, source)) in sources.into_iter().enumerate() {
        assert_eq!(
            identity_difference(&read_identity(now), &read_identity(source)).as_deref(),
            Some("uid A -> B"),
            "{name}"
        );
        let document = format!("note-{index}.md");
        scratch.commit(&document, source);
        let commit = scratch.git(&["rev-parse", "HEAD"]);
        let file = scratch.work.join(&document);
        fs::write(&file, now).unwrap();
        let err = git_restore_file(scratch.vault(), document, commit, shown(&file)).unwrap_err();
        assert!(
            err.starts_with("restore-identity-mismatch"),
            "{name}: {err}"
        );
        assert_eq!(fs::read_to_string(&file).unwrap(), now, "{name}");
    }
}

/// Every frontmatter of up to three lines from a set of pieces, fence lines among them, framed
/// plainly and with a byte-order mark and CRLF, restored over every other: whenever the graph would
/// know the document by another uid, or no longer resolve a merged uid to it, the guard refuses.
#[test]
fn the_guard_refuses_whenever_the_graph_would_know_the_document_otherwise() {
    use vault_document::Document;

    const PIECES: [&str; 18] = [
        "uid: 01890f3e-7b5d-4c0a-8f14-123456789abc",
        "uid: \"5b2c9a1d-3e4f-4a6b-9c8d-7e6f5a4b3c2d\"",
        "'uid': 5b2c9a1d-3e4f-4a6b-9c8d-7e6f5a4b3c2d",
        "uid: 01890F3E-7B5D-4C0A-8F14-123456789ABC",
        "uid: 7",
        "uid:",
        "  - 01890f3e-7b5d-4c0a-8f14-123456789abc",
        "  uid: 5b2c9a1d-3e4f-4a6b-9c8d-7e6f5a4b3c2d",
        "# uid: 5b2c9a1d-3e4f-4a6b-9c8d-7e6f5a4b3c2d",
        "merged_uids: [m1, m2]",
        "merged_uids: [\" m1 \"]",
        "merged_uids:",
        "---",
        "--- \t",
        "---\r\r",
        "----",
        "---x",
        "notes: |",
    ];
    let mut bodies: Vec<Vec<&str>> = vec![Vec::new()];
    let mut shorter: Vec<Vec<&str>> = vec![Vec::new()];
    for _ in 0..3 {
        shorter = shorter
            .iter()
            .flat_map(|lines| {
                PIECES.iter().map(move |piece| {
                    let mut longer = lines.clone();
                    longer.push(*piece);
                    longer
                })
            })
            .collect();
        bodies.extend(shorter.iter().cloned());
    }
    // A pair's verdict depends only on both identities, so each one seen is kept once.
    let mut seen: Vec<(DocumentIdentity, Option<String>, Vec<String>, String)> = Vec::new();
    for lines in bodies {
        let plain = format!("---\n{}\n---\nbody\n", lines.join("\n"));
        let windows = format!("\u{feff}---\r\n{}\r\n---\r\nbody\r\n", lines.join("\r\n"));
        for text in [plain, windows] {
            let document = Document::from_text(&text);
            let frontmatter = document.frontmatter();
            let uid = ontology_graph::valid_uid(frontmatter).map(str::to_string);
            let merged = ontology_graph::merged_uids(frontmatter);
            let guard = read_identity(&text);
            if !seen.iter().any(|(held, held_uid, held_merged, _)| {
                *held == guard && *held_uid == uid && *held_merged == merged
            }) {
                seen.push((guard, uid, merged, text));
            }
        }
    }
    for (current, current_uid, current_merged, current_text) in &seen {
        for (source, source_uid, source_merged, source_text) in &seen {
            let graph_differs = current_uid != source_uid
                || current_merged
                    .iter()
                    .any(|uid| !source_merged.contains(uid));
            assert!(
                !graph_differs || identity_difference(current, source).is_some(),
                "restoring {source_text:?} over {current_text:?}"
            );
        }
    }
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
    let err = git_restore_file(
        vault.clone(),
        "orders.md".into(),
        "HEAD".into(),
        shown(&file),
    )
    .unwrap_err();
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
    let done = git_restore_file(vault, "orders.md".into(), "HEAD".into(), shown(&file)).unwrap();
    assert!(done.restored);
    assert_eq!(fs::read_to_string(&file).unwrap(), committed);
}

#[cfg(unix)]
#[test]
fn restoring_a_document_named_like_a_pattern_leaves_other_documents_alone() {
    let dir_temp = tempfile::tempdir().expect("a temporary folder");
    let dir = dir_temp.path().join("atlas-restore-name");
    fs::create_dir_all(dir.join("docs/sub")).unwrap();
    let dir = crate::verbatim::canonicalize(&dir).unwrap();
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
    let over = shown(&dir.join(documents[0]));
    let done = git_restore_file(vault, documents[0].into(), "HEAD".into(), over).unwrap();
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

/// Git restores everything below a folder's name, with checks made for one document.
#[test]
fn a_folder_is_not_restored_as_a_document() {
    let scratch = crate::git::test_support::Scratch::new("restore-folder");
    fs::create_dir_all(scratch.work.join("notes")).unwrap();
    scratch.commit("notes/b.md", "b\n");
    fs::write(scratch.work.join("notes/b.md"), "staged only\n").unwrap();
    scratch.git(&["add", "notes/b.md"]);
    fs::remove_dir_all(scratch.work.join("notes")).unwrap();
    let refused = git_restore_file(
        scratch.vault(),
        "notes".into(),
        "HEAD".into(),
        RestoreOver::Deleted,
    )
    .unwrap_err();
    assert!(refused.starts_with("restore-source-missing"), "{refused}");
    assert_eq!(scratch.git(&["show", ":notes/b.md"]), "staged only");
}
