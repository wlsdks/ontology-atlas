#![expect(
    clippy::unwrap_used,
    reason = "a helper outside a test fails the test that called it"
)]

mod common;

use common::TempVault;
use std::path::Path;
use vault_index::{
    Check, Error, ListedFile, Progress, Searcher, VAULT_NOTE_MAX_BYTES, Volume, sync, sync_changed,
    sync_listed,
};

fn plant(root: &Path, relative: &str, text: &str) {
    let path = root.join(relative);
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, text).unwrap();
}

fn hits(vault: &TempVault, query: &str) -> Vec<String> {
    Searcher::open(&vault.root)
        .unwrap()
        .unwrap()
        .search(query, 10)
        .unwrap()
        .hits
        .into_iter()
        .map(|hit| hit.path)
        .collect()
}

/// What the app's walk hands over: each file with the stamp its listing read (none on Windows,
/// whose listing carries no change time).
fn listed(vault: &TempVault) -> Vec<ListedFile> {
    let volume = Volume::of(&vault.root);
    let mut files = Vec::new();
    confined_files::walk_vault_files(&vault.root, &mut |file| {
        let confined_files::WalkedEntry::Disk(entry) = file.entry else {
            unreachable!("a folder on disk lists files on disk");
        };
        files.push(ListedFile {
            path: file.relative.to_string(),
            stamp: volume.stamp_listed(&entry.metadata().unwrap()),
        });
    })
    .unwrap();
    files
}

/// Before, a pass stamped every file twice: once in the app's walk and again here. Handed the
/// walk's stamps, the index makes no `stat` of its own; given paths alone, one per file and one per
/// folder above them. On Windows the walk hands no stamp over, so the index stamps each file once.
#[test]
fn a_pass_handed_the_walk_s_stamps_stats_nothing_again() {
    let vault = TempVault::new("passes-stamps");
    for index in 0..40 {
        plant(&vault.root, &format!("notes/n{index}.md"), "alpha");
    }
    plant(&vault.root, "b.md", "beta");
    let paths = vault.files();
    let by_paths = sync(&vault.root, &paths, &Progress::default(), Check::Always).unwrap();
    // One per file, and the folder above 40 of them once per stamping thread.
    assert!((42..=44).contains(&by_paths.stats), "{}", by_paths.stats);
    let by_stamps = sync_listed(
        &vault.root,
        &listed(&vault),
        &Progress::default(),
        Check::IfInterrupted,
    )
    .unwrap();
    #[cfg(unix)]
    assert_eq!(by_stamps.stats, 0);
    #[cfg(windows)]
    assert!((42..=44).contains(&by_stamps.stats), "{}", by_stamps.stats);
    // Written a moment ago, so each is compared by hash rather than taken on its stamp.
    assert_eq!((by_stamps.files, by_stamps.indexed), (41, 0));
}

#[test]
fn a_changed_pass_reads_only_the_reported_paths_and_keeps_every_other_row() {
    let vault = TempVault::new("passes-changed");
    for index in 0..30 {
        plant(&vault.root, &format!("n{index}.md"), "alpha");
    }
    let progress = Progress::default();
    sync(&vault.root, &vault.files(), &progress, Check::Always).unwrap();
    plant(&vault.root, "n3.md", "gamma");
    plant(&vault.root, "new.md", "gamma");
    std::fs::remove_file(vault.root.join("n4.md")).unwrap();
    // A file changed but not reported is the full pass's to find, not this one's.
    plant(&vault.root, "n5.md", "delta");
    let changed = ["n3.md".to_string(), "new.md".into(), "n4.md".into()];
    let report = sync_changed(&vault.root, &changed, &progress, Check::IfInterrupted).unwrap();
    assert_eq!(report.stats, 3);
    assert_eq!((report.indexed, report.removed), (2, 1));
    assert_eq!(report.files, 30);
    assert_eq!(report.unchanged, 28);
    let mut found = hits(&vault, "gamma");
    found.sort();
    assert_eq!(found, ["n3.md", "new.md"]);
    assert!(hits(&vault, "delta").is_empty());
    assert_eq!(
        hits(&vault, "alpha").len(),
        10,
        "the search's limit, so rows stayed"
    );
}

#[test]
fn a_changed_pass_over_a_new_index_asks_for_a_full_one() {
    let vault = TempVault::new("passes-new");
    plant(&vault.root, "a.md", "alpha");
    let outcome = sync_changed(
        &vault.root,
        &["a.md".to_string()],
        &Progress::default(),
        Check::Always,
    );
    assert!(matches!(outcome, Err(Error::NeedsFullPass)), "{outcome:?}");
}

/// A note past the cap is reported, never read: the file here is sparse, so reading it would
/// take its whole length of zeros into memory.
#[test]
fn a_note_past_the_size_cap_is_reported_and_left_out_unread() {
    let vault = TempVault::new("passes-oversized");
    plant(&vault.root, "a.md", "alpha");
    let big = std::fs::File::create(vault.root.join("huge.md")).unwrap();
    big.set_len(VAULT_NOTE_MAX_BYTES + 1).unwrap();
    let report = sync(
        &vault.root,
        &vault.files(),
        &Progress::default(),
        Check::Always,
    )
    .unwrap();
    assert_eq!(report.oversized, ["huge.md"]);
    assert_eq!((report.files, report.indexed), (1, 1));
}

/// A new note past the cap gets no row, so a changed pass must not count it as one the index now
/// keeps: before, it counted toward the new rows and the count of kept rows went below zero.
#[test]
fn a_changed_pass_over_a_new_note_past_the_size_cap_keeps_every_count() {
    let vault = TempVault::new("passes-changed-oversized");
    plant(&vault.root, "a.md", "alpha");
    let progress = Progress::default();
    sync(&vault.root, &vault.files(), &progress, Check::Always).unwrap();
    let big = std::fs::File::create(vault.root.join("huge.md")).unwrap();
    big.set_len(VAULT_NOTE_MAX_BYTES + 1).unwrap();

    let alone = sync_changed(
        &vault.root,
        &["huge.md".to_string()],
        &progress,
        Check::IfInterrupted,
    )
    .unwrap();
    assert_eq!(alone.oversized, ["huge.md"]);
    assert_eq!((alone.files, alone.unchanged, alone.indexed), (1, 1, 0));

    plant(&vault.root, "b.md", "beta");
    let beside = sync_changed(
        &vault.root,
        &["huge.md".to_string(), "b.md".into()],
        &progress,
        Check::IfInterrupted,
    )
    .unwrap();
    assert_eq!(beside.oversized, ["huge.md"]);
    assert_eq!((beside.files, beside.unchanged, beside.indexed), (2, 1, 1));
    assert_eq!(hits(&vault, "beta"), ["b.md"]);
}
