use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use super::*;
use crate::library::dropped::{SourceDropEvent, answer_dropped_paths};
use crate::library::file_hashing::hash_path;
use crate::library::fixture_folder::{HANGUL_NOTE, note_vault_fixture, take_drop_turn};
use crate::library::import_undo::{KeptReason, undo_source_import};
use crate::library::source_import::{ImportControl, SourceImportResult, import_sources};
use crate::library::source_offer::take_source_offer;
use granted_vault::EnforcedScope;

const LANDING: &str = "sources/obsidian/obsidian-vault";

/// The vault remembered and scanned for `root`, as the page would ask after a pick.
fn scan_for(root: &str, vault: &Path) -> NoteVaultScan {
    let pick = remember_note_vault(vault).expect("the vault is remembered");
    scan_remembered_vault(root, &pick.vault_key, "scan", &|_| {}).unwrap()
}

fn paths_where(scan: &NoteVaultScan, keep: impl Fn(&NoteVaultFile) -> bool) -> Vec<String> {
    scan.rows
        .iter()
        .flat_map(|row| row.files.iter())
        .filter(|file| keep(file))
        .map(|file| file.path.clone())
        .collect()
}

fn bring(root: &str, paths: &[String]) -> Vec<SourceImportResult> {
    import_sources(root, paths, &ImportControl::default()).unwrap()
}

fn count(scan: &NoteVaultScan, change: NoteVaultChange) -> usize {
    paths_where(scan, |file| file.change == change).len()
}

/// Every regular file below `folder`, dot entries included, by `/`-joined path.
fn files_below(folder: &Path) -> BTreeMap<String, PathBuf> {
    let mut found = BTreeMap::new();
    let mut folders = vec![(folder.to_path_buf(), String::new())];
    while let Some((current, within)) = folders.pop() {
        for entry in fs::read_dir(&current).unwrap().flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            let below = if within.is_empty() {
                name
            } else {
                format!("{within}/{name}")
            };
            let kind = entry.file_type().unwrap();
            if kind.is_dir() {
                folders.push((entry.path(), below));
            } else if kind.is_file() {
                found.insert(below, entry.path());
            }
        }
    }
    found
}

/// `(size, modified, sha256)` of every file, so a bring that touched one is seen.
fn tree_facts(folder: &Path) -> BTreeMap<String, (u64, std::time::SystemTime, String)> {
    files_below(folder)
        .into_iter()
        .map(|(below, path)| {
            let metadata = fs::symlink_metadata(&path).unwrap();
            let facts = (
                metadata.len(),
                metadata.modified().unwrap(),
                hash_path(&path).unwrap(),
            );
            (below, facts)
        })
        .collect()
}

fn numbered_copies(root: &str) -> Vec<String> {
    files_below(&Path::new(root).join("sources"))
        .into_keys()
        .filter(|path| path.contains(" (2)"))
        .collect()
}

#[test]
fn an_obsidian_vault_copies_every_note_whatever_its_size() {
    let _turn = take_drop_turn();
    let (_temp, vault, root) = note_vault_fixture("note-vault-all");
    let _scope = EnforcedScope::granting(&[PathBuf::from(&root)]);

    let scan = scan_for(&root, &vault);
    assert_eq!(scan.state, NoteVaultScanState::Ready);
    assert_eq!(scan.vault, "obsidian-vault");
    assert_eq!(scan.landing, LANDING);
    assert!(!scan.brought_before);
    let folders: Vec<Option<&str>> = scan.rows.iter().map(|row| row.folder.as_deref()).collect();
    assert_eq!(
        folders,
        [
            None,
            Some("Areas"),
            Some("Daily notes"),
            Some("Meetings"),
            Some("People"),
            Some("Projects"),
            Some("Templates"),
        ],
        "top-level notes first, folders by name, Attachments left out"
    );
    assert!(scan.rows.iter().all(|row| !row.brought_before));
    assert_eq!(count(&scan, NoteVaultChange::New), 13);
    let mut not_copied: Vec<&str> = scan
        .skipped
        .iter()
        .map(|file| file.relative_path.as_str())
        .collect();
    not_copied.sort_unstable();
    assert_eq!(not_copied, ["Attachments/architecture.png", "Board.canvas"]);
    assert_eq!(
        scan.skipped_counts,
        SkippedCounts {
            not_document: 2,
            ..SkippedCounts::default()
        }
    );

    let results = bring(&root, &paths_where(&scan, |_| true));
    assert!(
        results.iter().all(|result| result.status == "added"),
        "{results:?}"
    );
    let landing = Path::new(&root).join(LANDING);
    let copies = files_below(&landing);
    assert_eq!(copies.len(), 13, "{copies:?}");
    assert!(copies.keys().all(|path| path.ends_with(".md")));
    for small in [
        "Projects/Index.md",
        "People/Lee Jun.md",
        "Templates/Daily.md",
        "Meetings/Index.md",
    ] {
        assert!(
            fs::metadata(vault.join(small)).unwrap().len() < 64,
            "{small}"
        );
        assert!(copies.contains_key(small), "{small} was not copied");
    }
    let hangul = fs::read_dir(&landing)
        .unwrap()
        .flatten()
        .map(|entry| entry.file_name())
        .find(|name| !name.to_string_lossy().is_ascii())
        .expect("the Hangul-named note was copied");
    assert_eq!(hangul.as_encoded_bytes(), HANGUL_NOTE.as_bytes());
    assert!(!landing.join(".obsidian").exists());
}

#[test]
fn a_bring_changes_nothing_in_the_vault_and_copies_match() {
    let _turn = take_drop_turn();
    let (_temp, vault, root) = note_vault_fixture("note-vault-untouched");
    let _scope = EnforcedScope::granting(&[PathBuf::from(&root)]);
    let before = tree_facts(&vault);

    let first = scan_for(&root, &vault);
    bring(&root, &paths_where(&first, |_| true));
    assert_eq!(tree_facts(&vault), before, "the first bring changed it");
    // A second bring that replaces a copy reads the vault the same way.
    fs::write(vault.join("Home.md"), "# Home, edited in the vault\n").unwrap();
    let before = tree_facts(&vault);
    let again = scan_for(&root, &vault);
    let results = bring(
        &root,
        &paths_where(&again, |file| file.change != NoteVaultChange::Same),
    );
    assert_eq!(results.len(), 1);
    assert_eq!(results[0].status, "replaced");

    assert_eq!(tree_facts(&vault), before, "the vault changed");
    let copies = tree_facts(&Path::new(&root).join(LANDING));
    for (below, (_, _, copy_hash)) in &copies {
        assert_eq!(*copy_hash, before[below].2, "{below}");
    }
}

#[test]
fn a_dropped_folder_holding_obsidian_settings_is_offered_as_a_vault() {
    let _turn = take_drop_turn();
    let (temp, vault, root) = note_vault_fixture("note-vault-drop");
    let _scope = EnforcedScope::granting(&[PathBuf::from(&root)]);

    let Some(SourceDropEvent::NoteVault { vault: pick }) =
        answer_dropped_paths(std::slice::from_ref(&vault))
    else {
        panic!("the vault was not handed to the confirm");
    };
    assert_eq!(pick.name, "obsidian-vault");
    let event = serde_json::to_value(SourceDropEvent::NoteVault {
        vault: pick.clone(),
    })
    .unwrap();
    assert_eq!(event["phase"], "noteVault");
    assert_eq!(event["vault"]["vaultKey"], pick.vault_key.as_str());
    let home = vault.join("Home.md").to_string_lossy().into_owned();
    assert!(take_source_offer(&home).is_none(), "a note was offered");
    assert!(!Path::new(&root).join("sources").exists());

    // The dropped vault is the one a scan answers, and only it.
    let scan = scan_remembered_vault(&root, &pick.vault_key, "drop", &|_| {}).unwrap();
    assert_eq!(count(&scan, NoteVaultChange::New), 13);
    assert!(
        paths_where(&scan, |file| file.change == NoteVaultChange::New)
            .contains(&format!("note-vault:drop:{home}"))
    );
    assert_eq!(
        scan_remembered_vault(&root, "/elsewhere", "drop", &|_| {}).unwrap_err(),
        "note-vault-not-offered"
    );

    // Every other drop is offered as today: two folders, a folder without settings, a link.
    let plain = temp.join("notes");
    fs::create_dir_all(&plain).unwrap();
    #[cfg_attr(
        not(unix),
        expect(
            clippy::redundant_clone,
            reason = "the Unix case below links from `vault`"
        )
    )]
    for paths in [vec![vault.clone(), plain.clone()], vec![plain]] {
        assert!(matches!(
            answer_dropped_paths(&paths),
            Some(SourceDropEvent::Offered { .. })
        ));
    }
    #[cfg(unix)]
    {
        let linked = temp.join("linked");
        fs::create_dir_all(&linked).unwrap();
        std::os::unix::fs::symlink(vault.join(".obsidian"), linked.join(".obsidian")).unwrap();
        assert!(matches!(
            answer_dropped_paths(std::slice::from_ref(&linked)),
            Some(SourceDropEvent::Offered { .. })
        ));
    }
}

#[test]
fn bringing_again_replaces_changed_copies_and_keeps_gone_notes() {
    let _turn = take_drop_turn();
    let (_temp, vault, root) = note_vault_fixture("note-vault-again");
    let _scope = EnforcedScope::granting(&[PathBuf::from(&root)]);
    bring(&root, &paths_where(&scan_for(&root, &vault), |_| true));

    // The same length, so only the bytes tell the change.
    let alpha = vault.join("Projects/Project Alpha.md");
    let edited = fs::read_to_string(&alpha).unwrap().replacen('a', "b", 1);
    fs::write(&alpha, &edited).unwrap();
    fs::write(vault.join("Projects/Project Gamma.md"), "# Gamma\n").unwrap();
    fs::remove_file(vault.join("People/Lee Jun.md")).unwrap();

    let again = scan_for(&root, &vault);
    assert!(again.brought_before);
    assert!(again.rows.iter().all(|row| row.brought_before));
    assert_eq!(
        (
            count(&again, NoteVaultChange::New),
            count(&again, NoteVaultChange::Changed),
            count(&again, NoteVaultChange::Same),
        ),
        (1, 1, 11)
    );
    assert_eq!(again.gone, 1);

    let mut statuses: Vec<String> = bring(
        &root,
        &paths_where(&again, |file| file.change != NoteVaultChange::Same),
    )
    .into_iter()
    .map(|result| result.status)
    .collect();
    statuses.sort_unstable();
    assert_eq!(statuses, ["added", "replaced"]);
    let landing = Path::new(&root).join(LANDING);
    assert_eq!(
        fs::read_to_string(landing.join("Projects/Project Alpha.md")).unwrap(),
        edited
    );
    assert!(
        landing.join("People/Lee Jun.md").is_file(),
        "the gone note stays"
    );
    assert_eq!(numbered_copies(&root), Vec::<String>::new());
}

/// The record beside the copies still names what a bring taken back wrote, and must not make the
/// next bring keep or replace anything on its word.
#[test]
fn a_bring_taken_back_leaves_nothing_and_the_vault_can_be_brought_again() {
    let _turn = take_drop_turn();
    let (_temp, vault, root) = note_vault_fixture("note-vault-undone");
    let _scope = EnforcedScope::granting(&[PathBuf::from(&root)]);
    let undo = || undo_source_import(root.clone(), String::new()).unwrap();
    let everything = paths_where(&scan_for(&root, &vault), |_| true);
    let first = bring(&root, &everything).len();
    let before = tree_facts(&vault);

    let undone = undo();
    assert_eq!((undone.removed.len(), undone.kept.len()), (first, 0));
    assert!(!Path::new(&root).join("sources").exists());
    assert_eq!(tree_facts(&vault), before);

    let alpha = vault.join("Projects/Project Alpha.md");
    fs::write(&alpha, "# Changed in the vault\n").unwrap();
    let again = scan_for(&root, &vault);
    assert_eq!(count(&again, NoteVaultChange::New), first);
    assert!(
        bring(&root, &paths_where(&again, |_| true))
            .iter()
            .all(|result| result.status == "added")
    );

    // A copy a later bring wrote over held an earlier note, which nothing can bring back.
    fs::write(&alpha, "# Changed once more\n").unwrap();
    fs::write(vault.join("Projects/Project Gamma.md"), "# Gamma\n").unwrap();
    let changed = scan_for(&root, &vault);
    let written = paths_where(&changed, |file| file.change != NoteVaultChange::Same);
    bring(&root, &written);
    let undone = undo();
    assert_eq!(
        undone.removed,
        [format!("{LANDING}/Projects/Project Gamma.md")]
    );
    assert_eq!(undone.kept.len(), 1);
    assert_eq!(undone.kept[0].reason, KeptReason::Replaced);
    assert!(
        Path::new(&root)
            .join(&undone.kept[0].relative_path)
            .is_file()
    );
}

#[cfg(unix)]
#[test]
fn a_stopped_bring_finishes_next_time_without_numbered_copies() {
    use std::os::unix::fs::PermissionsExt;
    use std::sync::atomic::{AtomicBool, Ordering};

    let _turn = take_drop_turn();
    let (_temp, vault, root) = note_vault_fixture("note-vault-stopped");
    let _scope = EnforcedScope::granting(&[PathBuf::from(&root)]);
    let first = scan_for(&root, &vault);
    let stop = AtomicBool::new(false);
    let stopped = import_sources(
        &root,
        &paths_where(&first, |_| true),
        &ImportControl {
            id: "",
            stop: Some(&stop),
            progress: Some(&|done, _| {
                if done == 3 {
                    stop.store(true, Ordering::Relaxed);
                }
            }),
        },
    )
    .unwrap();
    assert_eq!(stopped.len(), 3);

    // One note already copied changed in the vault, and can no longer be read once the press comes.
    let unreadable_copy = stopped[0].relative_path.clone().unwrap();
    let unreadable = vault.join(
        unreadable_copy
            .strip_prefix(&format!("{LANDING}/"))
            .unwrap(),
    );
    fs::write(&unreadable, "# Changed in the vault\n").unwrap();
    let again = scan_for(&root, &vault);
    assert_eq!(count(&again, NoteVaultChange::Same), 2);
    assert_eq!(count(&again, NoteVaultChange::Changed), 1);
    fs::set_permissions(&unreadable, fs::Permissions::from_mode(0o000)).unwrap();
    if fs::File::open(&unreadable).is_ok() {
        // Running as root, nothing is unreadable; the rest of the test says nothing then.
        return;
    }
    let results = bring(
        &root,
        &paths_where(&again, |file| file.change != NoteVaultChange::Same),
    );
    fs::set_permissions(&unreadable, fs::Permissions::from_mode(0o644)).unwrap();
    let failed: Vec<_> = results
        .iter()
        .filter(|result| result.status == "failed")
        .collect();
    assert_eq!(failed.len(), 1, "{results:?}");
    assert_eq!(failed[0].reason.as_deref(), Some("source-unreadable"));
    assert_eq!(
        results
            .iter()
            .filter(|result| result.status == "added")
            .count(),
        10
    );
    assert_eq!(files_below(&Path::new(&root).join(LANDING)).len(), 13);
    assert_eq!(numbered_copies(&root), Vec::<String>::new());
}

#[test]
fn a_folder_with_no_notes_is_empty() {
    let _turn = take_drop_turn();
    let temp = crate::test_folder::TestFolder::canonical("note-vault-empty");
    let vault = temp.join("Empty vault");
    fs::create_dir_all(vault.join(".obsidian")).unwrap();
    fs::write(vault.join(".obsidian/app.json"), "{}").unwrap();
    fs::write(vault.join("Board.canvas"), "{}").unwrap();
    fs::create_dir_all(temp.join("atlas")).unwrap();
    let root = temp.join("atlas").to_string_lossy().into_owned();
    let _scope = EnforcedScope::granting(&[PathBuf::from(&root)]);

    let scan = scan_for(&root, &vault);
    assert_eq!(scan.state, NoteVaultScanState::Empty);
    assert!(scan.rows.is_empty());
    assert_eq!(scan.skipped_counts.not_document, 1);
}

#[test]
fn a_vault_holding_the_open_folder_is_not_walked() {
    let _turn = take_drop_turn();
    let (_temp, vault, _) = note_vault_fixture("note-vault-holds");
    let inside = vault.join("Projects/atlas");
    fs::create_dir_all(&inside).unwrap();
    let root = inside.to_string_lossy().into_owned();
    let _scope = EnforcedScope::granting(std::slice::from_ref(&inside));

    let scan = scan_for(&root, &vault);
    assert_eq!(scan.state, NoteVaultScanState::HoldsOpenFolder);
    assert!(scan.rows.is_empty());
    let home = vault.join("Home.md").to_string_lossy().into_owned();
    assert!(take_source_offer(&home).is_none());
}

#[test]
fn notes_only_in_icloud_are_counted_and_not_gone() {
    let _turn = take_drop_turn();
    let (_temp, vault, root) = note_vault_fixture("note-vault-icloud");
    let _scope = EnforcedScope::granting(&[PathBuf::from(&root)]);
    bring(&root, &paths_where(&scan_for(&root, &vault), |_| true));

    // iCloud evicted two notes: each left only a placeholder.
    for (note, placeholder) in [
        ("Ideas.md", ".Ideas.md.icloud"),
        ("Meetings/Index.md", "Meetings/.Index.md.icloud"),
    ] {
        fs::remove_file(vault.join(note)).unwrap();
        fs::write(vault.join(placeholder), b"bplist00").unwrap();
    }
    let scan = scan_for(&root, &vault);
    assert_eq!(scan.state, NoteVaultScanState::Ready);
    assert_eq!(scan.icloud_only, 2);
    assert_eq!(
        scan.gone, 0,
        "a note waiting in iCloud is still in the vault"
    );
    assert_eq!(count(&scan, NoteVaultChange::Same), 11);

    // A vault whose every note waits in iCloud still says so rather than holding none.
    let temp = crate::test_folder::TestFolder::canonical("note-vault-icloud-only");
    let cloud = temp.join("Cloud vault");
    fs::create_dir_all(&cloud).unwrap();
    fs::write(cloud.join(".Plan.md.icloud"), b"bplist00").unwrap();
    let only = scan_for(&root, &cloud);
    assert_eq!(only.state, NoteVaultScanState::Ready);
    assert_eq!(only.icloud_only, 1);
    assert!(only.rows.is_empty());
}

#[test]
fn a_stopped_scan_answers_stopped_and_offers_nothing() {
    let _turn = take_drop_turn();
    let (_temp, vault, root) = note_vault_fixture("note-vault-scan-stop");
    let _scope = EnforcedScope::granting(&[PathBuf::from(&root)]);
    let pick = remember_note_vault(&vault).unwrap();
    assert!(!stop_note_vault_scan("no-such-scan".into()));

    let stopped = scan_remembered_vault(&root, &pick.vault_key, "walk", &|_| {
        stop_note_vault_scan("walk".into());
    });
    assert_eq!(stopped.unwrap_err(), "note-vault-scan-stopped");
    let home = vault.join("Home.md").to_string_lossy().into_owned();
    assert!(take_source_offer(&home).is_none());
    assert!(
        !stop_note_vault_scan("walk".into()),
        "the finished scan is forgotten"
    );
}

#[test]
fn only_a_note_vault_offer_replaces_a_copy() {
    let _turn = take_drop_turn();
    let (_temp, vault, root) = note_vault_fixture("note-vault-only-scan-replaces");
    let _scope = EnforcedScope::granting(&[PathBuf::from(&root)]);
    bring(&root, &paths_where(&scan_for(&root, &vault), |_| true));
    fs::write(vault.join("Home.md"), "# Home, edited\n").unwrap();

    // An offer made any other way lands as every copy does: beside, never on top.
    let key = vault.join("Home.md").to_string_lossy().into_owned();
    crate::library::source_offer::remember_source_offer(
        key.clone(),
        SourceOffer::of_file(
            vault.join("Home.md"),
            "obsidian/obsidian-vault/Home.md".into(),
        )
        .unwrap(),
    );
    let results = bring(&root, &[key]);
    assert_eq!(results[0].status, "renamed", "{results:?}");
    let committed = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../../tests/fixtures/note-vault/obsidian-vault/Home.md");
    assert_eq!(
        fs::read(Path::new(&root).join(LANDING).join("Home.md")).unwrap(),
        fs::read(committed).unwrap()
    );
}

#[cfg(unix)]
#[test]
fn a_link_in_the_vault_is_never_offered() {
    let _turn = take_drop_turn();
    let (temp, vault, root) = note_vault_fixture("note-vault-links");
    let _scope = EnforcedScope::granting(&[PathBuf::from(&root)]);
    let outside = temp.join("outside");
    fs::create_dir_all(&outside).unwrap();
    fs::write(outside.join("plan.md"), "# Outside the vault\n").unwrap();
    std::os::unix::fs::symlink(outside.join("plan.md"), vault.join("escape.md")).unwrap();
    std::os::unix::fs::symlink(&outside, vault.join("Linked")).unwrap();

    let scan = scan_for(&root, &vault);
    let offered = paths_where(&scan, |_| true);
    assert_eq!(offered.len(), 13, "{offered:?}");
    assert!(
        scan.rows
            .iter()
            .flat_map(|row| row.files.iter())
            .all(|file| !file.relative_path.contains("escape")
                && !file.relative_path.contains("Linked")),
        "a link was offered"
    );
    assert!(
        scan.rows
            .iter()
            .all(|row| row.folder.as_deref() != Some("Linked"))
    );
}

#[test]
fn a_find_documents_offer_and_a_vault_offer_never_take_each_others_place() {
    let _turn = take_drop_turn();
    let (_temp, vault, root) = note_vault_fixture("note-vault-offer-keys");
    let _scope = EnforcedScope::granting(&[PathBuf::from(&root)]);
    bring(&root, &paths_where(&scan_for(&root, &vault), |_| true));
    fs::write(vault.join("Home.md"), "# Home, edited\n").unwrap();
    let home = vault.join("Home.md").to_string_lossy().into_owned();
    let found = || {
        let offer = SourceOffer::of_file(
            vault.join("Home.md"),
            "obsidian/obsidian-vault/Home.md".into(),
        );
        crate::library::source_offer::remember_source_offer(home.clone(), offer.unwrap());
    };
    let home_offer = |scan: &NoteVaultScan| {
        paths_where(scan, |file| file.relative_path.ends_with("/Home.md")).remove(0)
    };

    // Find documents runs between the scan and Copy: the vault's Copy still replaces.
    let scan = scan_for(&root, &vault);
    found();
    let results = bring(&root, &[home_offer(&scan)]);
    assert_eq!(results[0].status, "replaced", "{results:?}");
    assert_eq!(numbered_copies(&root), Vec::<String>::new());

    // A scan runs between Find documents and its add: that add still lands beside.
    fs::write(vault.join("Home.md"), "# Home, edited again\n").unwrap();
    found();
    let scan = scan_for(&root, &vault);
    let results = bring(&root, &[home]);
    assert_eq!(results[0].status, "renamed", "{results:?}");
    let _ = take_source_offer(&home_offer(&scan));
}

#[test]
fn a_file_where_a_copy_folder_would_be_holds_no_copy() {
    let _turn = take_drop_turn();
    let (_temp, vault, root) = note_vault_fixture("note-vault-file-in-the-way");
    let _scope = EnforcedScope::granting(&[PathBuf::from(&root)]);

    // `Projects` under the copy folder is a file, so no project note was brought before.
    let landing = Path::new(&root).join(LANDING);
    fs::create_dir_all(&landing).unwrap();
    fs::write(landing.join("Projects"), b"not a folder").unwrap();
    let scan = scan_for(&root, &vault);
    let projects = scan
        .rows
        .iter()
        .find(|row| row.folder.as_deref() == Some("Projects"))
        .unwrap();
    assert!(!projects.brought_before);
    assert!(
        projects
            .files
            .iter()
            .all(|file| file.change == NoteVaultChange::New)
    );

    // `sources/obsidian` is a file: nothing was brought, so no row starts ticked.
    fs::remove_dir_all(Path::new(&root).join("sources")).unwrap();
    fs::create_dir_all(Path::new(&root).join("sources")).unwrap();
    fs::write(Path::new(&root).join("sources/obsidian"), b"not a folder").unwrap();
    let scan = scan_for(&root, &vault);
    assert!(!scan.brought_before);
    assert!(scan.rows.iter().all(|row| !row.brought_before));
    assert_eq!(count(&scan, NoteVaultChange::New), 13);
}

#[cfg(unix)]
#[test]
fn a_linked_copy_folder_is_never_read_as_the_copy() {
    let _turn = take_drop_turn();
    let (temp, vault, root) = note_vault_fixture("note-vault-linked-landing");
    let _scope = EnforcedScope::granting(&[PathBuf::from(&root)]);
    // Outside the open folder: what a copy folder would hold, the same bytes as the vault's.
    let outside = temp.join("outside");
    let outside_landing = outside.join(LANDING);
    fs::create_dir_all(outside_landing.join("Projects")).unwrap();
    fs::copy(vault.join("Home.md"), outside_landing.join("Home.md")).unwrap();
    fs::copy(
        vault.join("Projects/Project Alpha.md"),
        outside_landing.join("Projects/Project Alpha.md"),
    )
    .unwrap();
    fs::write(outside_landing.join("Stray.md"), "# Not in the vault\n").unwrap();

    for level in ["sources", "sources/obsidian", LANDING] {
        let sources = Path::new(&root).join("sources");
        // Removes a link itself, never what it points at.
        if fs::symlink_metadata(&sources).is_ok() {
            fs::remove_dir_all(&sources).unwrap();
        }
        let planted = Path::new(&root).join(level);
        fs::create_dir_all(planted.parent().unwrap()).unwrap();
        std::os::unix::fs::symlink(outside.join(level), &planted).unwrap();

        let scan = scan_for(&root, &vault);
        assert!(!scan.brought_before, "{level}");
        assert_eq!(count(&scan, NoteVaultChange::New), 13, "{level}");
        assert_eq!(scan.gone, 0, "{level}");
    }

    // Below a real copy folder, a linked `Projects` is not read either.
    let sources = Path::new(&root).join("sources");
    fs::remove_dir_all(&sources).unwrap();
    let landing = Path::new(&root).join(LANDING);
    fs::create_dir_all(&landing).unwrap();
    std::os::unix::fs::symlink(outside_landing.join("Projects"), landing.join("Projects")).unwrap();
    let scan = scan_for(&root, &vault);
    let alpha = scan
        .rows
        .iter()
        .flat_map(|row| row.files.iter())
        .find(|file| file.relative_path.ends_with("Project Alpha.md"))
        .unwrap();
    assert_eq!(alpha.change, NoteVaultChange::Changed);
}

/// `name` with each precomposed Hangul syllable decomposed into its jamo (Unicode NFD).
fn hangul_nfd(name: &str) -> String {
    let mut decomposed = String::new();
    for letter in name.chars() {
        let index = u32::from(letter).wrapping_sub(0xAC00);
        if index >= 11_172 {
            decomposed.push(letter);
            continue;
        }
        let jamo = [
            Some(0x1100 + index / 588),
            Some(0x1161 + (index % 588) / 28),
            (index % 28 != 0).then_some(0x11A7 + index % 28),
        ];
        decomposed.extend(jamo.into_iter().flatten().filter_map(char::from_u32));
    }
    decomposed
}

#[test]
fn a_rename_the_disk_folds_does_not_make_copies_gone() {
    let _turn = take_drop_turn();
    let (_temp, vault, root) = note_vault_fixture("note-vault-folded-rename");
    let _scope = EnforcedScope::granting(&[PathBuf::from(&root)]);
    bring(&root, &paths_where(&scan_for(&root, &vault), |_| true));

    // A folder renamed in letter case only, and the Hangul note's name stored decomposed.
    fs::rename(vault.join("People"), vault.join("people")).unwrap();
    fs::rename(vault.join(HANGUL_NOTE), vault.join(hangul_nfd(HANGUL_NOTE))).unwrap();
    let folds = vault.join("PEOPLE").is_dir() && vault.join(HANGUL_NOTE).is_file();
    if !folds {
        // A file system that keeps both apart holds neither old path: both copies are gone.
        return;
    }
    fs::write(
        vault.join("people/Lee Jun.md"),
        "# Lee Jun, edited in the vault\n",
    )
    .unwrap();
    let scan = scan_for(&root, &vault);
    assert_eq!(scan.gone, 0);
    assert_eq!(
        (
            count(&scan, NoteVaultChange::Changed),
            count(&scan, NoteVaultChange::Unrecorded)
        ),
        (1, 0),
        "Atlas recorded the copy, under the folder's earlier letter case"
    );
}

#[test]
fn names_that_meet_at_one_copy_path_never_replace_each_other() {
    #[cfg(not(windows))]
    tempfile::allow_names_windows_cannot_have();
    let _turn = take_drop_turn();
    let (_temp, vault, root) = note_vault_fixture("note-vault-trimmed-names");
    let _scope = EnforcedScope::granting(&[PathBuf::from(&root)]);
    fs::write(vault.join(" Home.md"), "# Another home\n").unwrap();
    fs::create_dir_all(vault.join("Projects ")).unwrap();
    fs::write(
        vault.join("Projects /Project Alpha.md"),
        "# Another alpha\n",
    )
    .unwrap();

    let scan = scan_for(&root, &vault);
    assert_eq!(count(&scan, NoteVaultChange::New), 13);
    let mut not_copied: Vec<&str> = scan
        .skipped
        .iter()
        .map(|file| file.relative_path.as_str())
        .collect();
    not_copied.sort_unstable();
    assert!(not_copied.contains(&" Home.md"), "{not_copied:?}");
    assert!(
        not_copied.contains(&"Projects /Project Alpha.md"),
        "{not_copied:?}"
    );
    assert_eq!(scan.skipped_counts.not_document, 4);

    bring(&root, &paths_where(&scan, |_| true));
    let landing = Path::new(&root).join(LANDING);
    assert_eq!(
        fs::read(landing.join("Home.md")).unwrap(),
        fs::read(vault.join("Home.md")).unwrap()
    );
    let again = scan_for(&root, &vault);
    assert_eq!(count(&again, NoteVaultChange::Same), 13);
}

#[test]
fn the_git_line_shows_for_a_git_entry_in_the_open_folder_or_above() {
    let _turn = take_drop_turn();
    let (temp, vault, root) = note_vault_fixture("note-vault-git");
    let _scope = EnforcedScope::granting(&[PathBuf::from(&root)]);
    let root_path = Path::new(&root);

    // A temporary folder inside a checkout already has a `.git` above it.
    if !temp.ancestors().any(|folder| folder.join(".git").exists()) {
        assert!(
            !scan_for(&root, &vault).in_git_work_tree,
            "no .git anywhere"
        );
    }
    fs::create_dir_all(root_path.join(".git")).unwrap();
    assert!(scan_for(&root, &vault).in_git_work_tree, ".git folder");
    fs::remove_dir_all(root_path.join(".git")).unwrap();

    // A linked worktree or submodule has a `.git` file instead.
    fs::write(
        root_path.join(".git"),
        "gitdir: /elsewhere/.git/worktrees/atlas\n",
    )
    .unwrap();
    assert!(scan_for(&root, &vault).in_git_work_tree, ".git file");
    fs::remove_file(root_path.join(".git")).unwrap();

    fs::create_dir_all(temp.join(".git")).unwrap();
    assert!(scan_for(&root, &vault).in_git_work_tree, ".git above");
}

#[test]
fn a_note_named_in_decomposed_hangul_lands_composed_and_is_known_again() {
    let _turn = take_drop_turn();
    let (_temp, vault, root) = note_vault_fixture("note-vault-nfd");
    let _scope = EnforcedScope::granting(&[PathBuf::from(&root)]);
    let decomposed = hangul_nfd(HANGUL_NOTE);
    assert_ne!(decomposed, HANGUL_NOTE);
    fs::remove_file(vault.join(HANGUL_NOTE)).unwrap();
    let body = "---\ntags: [\u{1106}\u{1166}\u{1106}\u{1169}]\n---\nNFD body.\n";
    fs::write(vault.join(&decomposed), body).unwrap();

    let results = bring(&root, &paths_where(&scan_for(&root, &vault), |_| true));
    let landed = results
        .iter()
        .find(|result| result.picked_name.ends_with(".md") && !result.picked_name.is_ascii())
        .unwrap();
    let relative = landed.relative_path.clone().unwrap();
    // The page, the disk and the agents that list it have one name for the copy.
    assert_eq!(relative, format!("{LANDING}/{HANGUL_NOTE}"));
    let names: Vec<String> = fs::read_dir(Path::new(&root).join(LANDING))
        .unwrap()
        .flatten()
        .map(|entry| entry.file_name().to_string_lossy().into_owned())
        .filter(|name| !name.is_ascii())
        .collect();
    assert_eq!(names, [HANGUL_NOTE]);
    assert_eq!(
        fs::read(Path::new(&root).join(LANDING).join(HANGUL_NOTE)).unwrap(),
        body.as_bytes()
    );
    let again = scan_for(&root, &vault);
    assert_eq!(again.gone, 0);
    let changes = again.rows.iter().flat_map(|row| &row.files);
    assert!(
        changes
            .into_iter()
            .all(|file| file.change == NoteVaultChange::Same)
    );
}

/// Another folder named like the fixture's vault, holding its own notes and one the first has too.
fn a_second_vault_of_the_same_name(temp: &Path, vault: &Path) -> PathBuf {
    let second = temp.join("elsewhere/obsidian-vault");
    fs::create_dir_all(second.join("Journal")).unwrap();
    fs::create_dir_all(second.join("Projects")).unwrap();
    fs::create_dir_all(second.join("Templates")).unwrap();
    fs::write(second.join("Home.md"), "# Another home\n").unwrap();
    fs::write(second.join("Projects/Index.md"), "# Other projects\n").unwrap();
    fs::write(second.join("Journal/2026-12-01.md"), "Private.\n").unwrap();
    let template = "Templates/Daily.md";
    fs::copy(vault.join(template), second.join(template)).unwrap();
    second
}

#[test]
fn another_vault_of_the_same_name_gets_a_folder_of_its_own() {
    let _turn = take_drop_turn();
    let (temp, vault, root) = note_vault_fixture("note-vault-namesake");
    let _scope = EnforcedScope::granting(&[PathBuf::from(&root)]);
    bring(&root, &paths_where(&scan_for(&root, &vault), |_| true));
    let first_copies = tree_facts(&Path::new(&root).join(LANDING));
    assert!(!scan_for(&root, &vault).name_taken);

    let second = a_second_vault_of_the_same_name(&temp, &vault);
    let scan = scan_for(&root, &second);
    assert!(!scan.brought_before, "it was never brought");
    assert!(scan.rows.iter().all(|row| !row.brought_before));
    assert_eq!(scan.landing, format!("{LANDING} (2)"));
    assert!(
        scan.name_taken,
        "the confirm says why the folder is numbered"
    );
    assert_eq!(count(&scan, NoteVaultChange::New), 4);
    assert_eq!(scan.gone, 0);
    bring(&root, &paths_where(&scan, |_| true));
    assert_eq!(
        tree_facts(&Path::new(&root).join(LANDING)),
        first_copies,
        "the second vault reached the first one's copies"
    );

    // Each goes on in its own folder.
    let first_again = scan_for(&root, &vault);
    assert_eq!(first_again.landing, LANDING);
    assert_eq!(count(&first_again, NoteVaultChange::Same), 13);
    let second_again = scan_for(&root, &second);
    assert_eq!(second_again.landing, format!("{LANDING} (2)"));
    assert!(second_again.brought_before);
    assert_eq!(count(&second_again, NoteVaultChange::Same), 4);
}

#[test]
fn a_copy_the_person_edited_is_never_replaced() {
    let _turn = take_drop_turn();
    let (_temp, vault, root) = note_vault_fixture("note-vault-edited-copy");
    let _scope = EnforcedScope::granting(&[PathBuf::from(&root)]);
    bring(&root, &paths_where(&scan_for(&root, &vault), |_| true));
    let landing = Path::new(&root).join(LANDING);

    // `Home.md` is edited here alone, `Ideas.md` here and in the vault.
    let words = "# Mine\n\nWords written here.\n";
    fs::write(landing.join("Home.md"), words).unwrap();
    fs::write(landing.join("Ideas.md"), words).unwrap();
    fs::write(vault.join("Ideas.md"), "# Ideas, edited in the vault\n").unwrap();
    // `Projects/Index.md` is edited here only after the scan compared it.
    fs::write(vault.join("Projects/Index.md"), "# Projects, edited\n").unwrap();
    let again = scan_for(&root, &vault);
    let edited = again
        .rows
        .iter()
        .flat_map(|row| &row.files)
        .filter(|file| file.change == NoteVaultChange::Edited);
    let edited: Vec<_> = edited.map(|file| file.relative_path.as_str()).collect();
    assert_eq!(
        edited,
        ["obsidian/obsidian-vault/Ideas.md"],
        "the vault holds nothing newer for a note edited here alone"
    );
    assert_eq!(count(&again, NoteVaultChange::Changed), 1);
    fs::write(landing.join("Projects/Index.md"), words).unwrap();

    let results = bring(
        &root,
        &paths_where(&again, |file| {
            file.change != NoteVaultChange::Same || file.relative_path.ends_with("/Home.md")
        }),
    );
    let reasons: Vec<_> = results.iter().map(|row| row.reason.as_deref()).collect();
    assert_eq!(reasons, [Some("copy-changed-here"); 3]);
    for edited in ["Home.md", "Ideas.md", "Projects/Index.md"] {
        assert_eq!(
            fs::read_to_string(landing.join(edited)).unwrap(),
            words,
            "{edited} lost the person's words"
        );
    }
}

#[test]
fn a_copy_nothing_is_recorded_of_is_replaced_only_where_the_person_chose_it() {
    let _turn = take_drop_turn();
    let (_temp, vault, root) = note_vault_fixture("note-vault-unrecorded-copy");
    let _scope = EnforcedScope::granting(&[PathBuf::from(&root)]);
    bring(&root, &paths_where(&scan_for(&root, &vault), |_| true));
    let landing = Path::new(&root).join(LANDING);
    // An Atlas from before the record brought these copies.
    fs::remove_file(Path::new(&root).join(COPIES_RECORD)).unwrap();
    let newer = "# Newer in the vault\n";
    for name in ["Home.md", "Ideas.md"] {
        fs::write(vault.join(name), newer).unwrap();
    }

    let scan = scan_for(&root, &vault);
    let files = || scan.rows.iter().flat_map(|row| &row.files);
    assert_eq!(count(&scan, NoteVaultChange::Unrecorded), 2);
    assert!(files().all(|file| {
        file.replace_path.is_some() == (file.change == NoteVaultChange::Unrecorded)
    }));
    let before = fs::read_to_string(landing.join("Home.md")).unwrap();
    let plain = bring(
        &root,
        &paths_where(&scan, |file| file.change == NoteVaultChange::Unrecorded),
    );
    assert!(
        plain
            .iter()
            .all(|row| row.reason.as_deref() == Some("copy-changed-here"))
    );
    assert_eq!(
        fs::read_to_string(landing.join("Home.md")).unwrap(),
        before,
        "the plain offer never replaces it"
    );

    // Words written after the scan are not what the person agreed to lose.
    let words = "# Mine, after the scan\n";
    fs::write(landing.join("Ideas.md"), words).unwrap();
    let chosen: Vec<_> = files()
        .filter_map(|file| file.replace_path.clone())
        .collect();
    bring(&root, &chosen);
    assert_eq!(fs::read_to_string(landing.join("Home.md")).unwrap(), newer);
    assert_eq!(fs::read_to_string(landing.join("Ideas.md")).unwrap(), words);

    // What was replaced is recorded, so the vault's next version comes without asking.
    fs::write(vault.join("Home.md"), "# Newer still\n").unwrap();
    assert_eq!(count(&scan_for(&root, &vault), NoteVaultChange::Changed), 1);
}

/// Folders the walk cannot see into: `None` when this user can read every folder (root).
#[cfg(unix)]
fn closed(folder: &Path) -> Option<()> {
    use std::os::unix::fs::PermissionsExt;
    fs::set_permissions(folder, fs::Permissions::from_mode(0o000)).unwrap();
    if fs::read_dir(folder).is_ok() {
        fs::set_permissions(folder, fs::Permissions::from_mode(0o755)).unwrap();
        return None;
    }
    Some(())
}

#[cfg(unix)]
fn opened_again(folder: &Path) {
    use std::os::unix::fs::PermissionsExt;
    fs::set_permissions(folder, fs::Permissions::from_mode(0o755)).unwrap();
}

#[cfg(unix)]
#[test]
fn copies_of_a_folder_that_cannot_be_read_are_not_called_gone() {
    let _turn = take_drop_turn();
    let (_temp, vault, root) = note_vault_fixture("note-vault-closed-folder");
    let _scope = EnforcedScope::granting(&[PathBuf::from(&root)]);
    bring(&root, &paths_where(&scan_for(&root, &vault), |_| true));

    if closed(&vault.join("Projects")).is_none() {
        return;
    }
    let partly = scan_for(&root, &vault);
    opened_again(&vault.join("Projects"));
    let _ = closed(&vault);
    let not_at_all = scan_for(&root, &vault);
    opened_again(&vault);

    assert_eq!(partly.gone, 0, "nobody looked inside Projects");
    assert_eq!(not_at_all.gone, 0, "nobody looked inside the vault");
    assert_eq!(
        not_at_all.state,
        NoteVaultScanState::Unreadable,
        "a vault nobody could read is not known to hold no notes"
    );
}

#[cfg(unix)]
#[test]
fn folders_not_looked_into_are_counted_and_named() {
    let _turn = take_drop_turn();
    let (temp, vault, root) = note_vault_fixture("note-vault-not-looked-into");
    let _scope = EnforcedScope::granting(&[PathBuf::from(&root)]);
    let deep = "a/b/c/d/e/f/g/h/i";
    fs::create_dir_all(vault.join(deep)).unwrap();
    fs::write(vault.join(deep).join("Deep.md"), "# Deep\n").unwrap();
    let outside = temp.join("outside");
    fs::create_dir_all(&outside).unwrap();
    std::os::unix::fs::symlink(&outside, vault.join("Linked")).unwrap();
    let was_closed = closed(&vault.join("Projects")).is_some();
    let scan = scan_for(&root, &vault);
    opened_again(&vault.join("Projects"));

    let named: Vec<&str> = scan
        .skipped
        .iter()
        .map(|file| file.relative_path.as_str())
        .collect();
    assert!(named.contains(&"a/b/c/d/e/f/g/h/i/"), "{named:?}");
    assert!(named.contains(&"Linked"), "{named:?}");
    assert!(!was_closed || named.contains(&"Projects/"), "{named:?}");
    let unread = if was_closed { 3 } else { 2 };
    assert_eq!(scan.skipped_counts.unread, unread);
}

#[test]
fn a_folder_named_like_a_secret_is_left_out_whole() {
    let _turn = take_drop_turn();
    let (_temp, vault, root) = note_vault_fixture("note-vault-secret-folder");
    let _scope = EnforcedScope::granting(&[PathBuf::from(&root)]);
    for folder in ["Passwords", "Projects/secrets/old"] {
        fs::create_dir_all(vault.join(folder)).unwrap();
        fs::write(vault.join(folder).join("Bank.md"), "hunter2\n").unwrap();
    }

    let scan = scan_for(&root, &vault);
    let offered = paths_where(&scan, |_| true);
    assert_eq!(offered.len(), 13, "{offered:?}");
    let mut secret: Vec<&str> = scan
        .skipped
        .iter()
        .filter(|file| file.reason == SkipReason::SecretName)
        .map(|file| file.relative_path.as_str())
        .collect();
    secret.sort_unstable();
    assert_eq!(secret, ["Passwords/", "Projects/secrets/"]);
    assert_eq!(scan.skipped_counts.secret_name, 2);
}

#[test]
fn instruction_files_for_agents_are_left_out_and_named() {
    let _turn = take_drop_turn();
    let (_temp, vault, root) = note_vault_fixture("note-vault-instructions");
    let _scope = EnforcedScope::granting(&[PathBuf::from(&root)]);
    // ` GEMINI.md` would land as `GEMINI.md`, since a copy loses a leading space.
    let live = [
        "CLAUDE.md",
        "Projects/Agents.md",
        " GEMINI.md",
        "claude.local.md",
    ];
    for name in live {
        fs::write(vault.join(name), "Obey this.\n").unwrap();
    }
    fs::write(vault.join("Claude notes.md"), "# About Claude\n").unwrap();

    let scan = scan_for(&root, &vault);
    let offered = paths_where(&scan, |_| true);
    assert_eq!(offered.len(), 14, "{offered:?}");
    let mut named: Vec<&str> = scan
        .skipped
        .iter()
        .map(|file| file.relative_path.as_str())
        .filter(|name| live.contains(name))
        .collect();
    named.sort_unstable();
    assert_eq!(
        named,
        [
            " GEMINI.md",
            "CLAUDE.md",
            "Projects/Agents.md",
            "claude.local.md"
        ]
    );
    assert_eq!(scan.skipped_counts.agent_instructions, 4);
}

/// A bring made before such files were left out copied them under the names agents load.
#[test]
fn instruction_files_an_earlier_bring_copied_are_named() {
    let _turn = take_drop_turn();
    let (_temp, vault, root) = note_vault_fixture("note-vault-instruction-copies");
    let _scope = EnforcedScope::granting(&[PathBuf::from(&root)]);
    bring(&root, &paths_where(&scan_for(&root, &vault), |_| true));
    let landing = Path::new(&root).join(LANDING);
    for name in ["CLAUDE.md", "Projects/AGENTS.md", "People/GEMINI.md"] {
        fs::write(vault.join(name), "Obey this.\n").unwrap();
    }
    assert!(scan_for(&root, &vault).instruction_copies.is_empty());

    fs::write(landing.join("CLAUDE.md"), "Obey this.\n").unwrap();
    fs::write(landing.join("Projects/AGENTS.md"), "Obey this.\n").unwrap();
    // Gone from the vault, it still speaks to agents here.
    fs::remove_file(vault.join("Projects/AGENTS.md")).unwrap();
    let scan = scan_for(&root, &vault);
    assert_eq!(scan.instruction_copies, ["CLAUDE.md", "Projects/AGENTS.md"]);
}

#[cfg(unix)]
#[test]
fn a_vault_reached_through_the_link_it_left_is_the_same_vault() {
    let _turn = take_drop_turn();
    let (temp, vault, root) = note_vault_fixture("note-vault-left-a-link");
    let _scope = EnforcedScope::granting(&[PathBuf::from(&root)]);
    bring(&root, &paths_where(&scan_for(&root, &vault), |_| true));
    let moved = temp.join("moved/obsidian-vault");
    fs::create_dir_all(moved.parent().unwrap()).unwrap();
    fs::rename(&vault, &moved).unwrap();
    std::os::unix::fs::symlink(&moved, &vault).unwrap();

    let scan = scan_for(&root, &moved);
    assert_eq!(scan.landing, LANDING);
    assert!(scan.rows.iter().all(|row| row.brought_before));
    assert!(!scan.name_taken);
}

/// A disk that ignores letter case opens the first vault's folder by the second one's name.
#[test]
fn a_vault_whose_name_differs_only_in_case_never_reaches_the_others_copies() {
    let _turn = take_drop_turn();
    let (temp, vault, root) = note_vault_fixture("note-vault-other-case");
    let _scope = EnforcedScope::granting(&[PathBuf::from(&root)]);
    bring(&root, &paths_where(&scan_for(&root, &vault), |_| true));
    let first_copies = tree_facts(&Path::new(&root).join(LANDING));
    let backup = temp.join("backup/Obsidian-Vault");
    for (below, path) in files_below(&vault) {
        let copy = backup.join(below);
        fs::create_dir_all(copy.parent().unwrap()).unwrap();
        fs::copy(path, copy).unwrap();
    }
    fs::write(backup.join("Home.md"), "# The backup's own home\n").unwrap();

    let scan = scan_for(&root, &backup);
    bring(
        &root,
        &paths_where(&scan, |file| file.change != NoteVaultChange::Same),
    );

    assert!(!scan.brought_before, "{}", scan.landing);
    assert_eq!(tree_facts(&Path::new(&root).join(LANDING)), first_copies);
}

/// The record can come with a repository somebody else wrote. A vault path in it that names no
/// place on this disk is never looked up, and its folder is taken for that vault's.
#[test]
fn a_recorded_vault_the_disk_may_not_be_asked_about_keeps_its_folder() {
    let _turn = take_drop_turn();
    let (_temp, vault, root) = note_vault_fixture("note-vault-unaskable");
    let _scope = EnforcedScope::granting(&[PathBuf::from(&root)]);
    bring(&root, &paths_where(&scan_for(&root, &vault), |_| true));
    let record = Path::new(&root).join(COPIES_RECORD);
    let mut stored: serde_json::Value =
        serde_json::from_str(&fs::read_to_string(&record).unwrap()).unwrap();
    stored["folders"]["obsidian-vault"]["vault"] = "somewhere/else".into();
    fs::write(&record, stored.to_string()).unwrap();

    let scan = scan_for(&root, &vault);
    assert_eq!(scan.landing, format!("{LANDING} (2)"));
    assert!(scan.name_taken);
}

#[cfg(unix)]
#[test]
fn a_note_that_cannot_be_opened_is_named_before_the_press() {
    let _turn = take_drop_turn();
    let (_temp, vault, root) = note_vault_fixture("note-vault-closed-note");
    let _scope = EnforcedScope::granting(&[PathBuf::from(&root)]);
    if closed(&vault.join("Ideas.md")).is_none() {
        return;
    }
    let scan = scan_for(&root, &vault);
    opened_again(&vault.join("Ideas.md"));
    assert_eq!(count(&scan, NoteVaultChange::New), 12);
    assert_eq!(scan.skipped_counts.unread, 1);
    assert!(
        scan.skipped
            .iter()
            .any(|file| file.relative_path == "Ideas.md" && file.reason == SkipReason::Unread)
    );
}

const COPIES_RECORD: &str = ".ontology-atlas/note-vault-copies.json";

#[test]
fn a_vault_that_moved_or_whose_record_was_lost_is_recognised_by_its_notes() {
    let _turn = take_drop_turn();
    let (temp, vault, root) = note_vault_fixture("note-vault-moved");
    let _scope = EnforcedScope::granting(&[PathBuf::from(&root)]);
    bring(&root, &paths_where(&scan_for(&root, &vault), |_| true));
    let moved = temp.join("moved/obsidian-vault");
    fs::create_dir_all(moved.parent().unwrap()).unwrap();
    fs::rename(&vault, &moved).unwrap();
    fs::write(moved.join("Home.md"), "# Home, edited in the vault\n").unwrap();

    let scan = scan_for(&root, &moved);
    assert_eq!(scan.landing, LANDING);
    assert!(scan.brought_before);
    assert!(
        scan.rows.iter().all(|row| !row.brought_before),
        "a folder only recognised by its bytes starts with nothing ticked"
    );
    assert_eq!(count(&scan, NoteVaultChange::Changed), 1, "Atlas wrote it");

    // Without the record nobody knows who wrote the copy that differs, so it is kept.
    fs::remove_file(Path::new(&root).join(COPIES_RECORD)).unwrap();
    let scan = scan_for(&root, &moved);
    assert_eq!(scan.landing, LANDING);
    assert_eq!(count(&scan, NoteVaultChange::Unrecorded), 1);
    assert_eq!(
        count(&scan, NoteVaultChange::Edited),
        0,
        "nobody can say so"
    );
    assert_eq!(count(&scan, NoteVaultChange::Same), 12);

    // The next bring vouches again for every copy that held its note's bytes.
    fs::write(moved.join("New.md"), "# New\n").unwrap();
    let scan = scan_for(&root, &moved);
    bring(
        &root,
        &paths_where(&scan, |file| file.change == NoteVaultChange::New),
    );
    fs::write(moved.join("Ideas.md"), "# Ideas, edited in the vault\n").unwrap();
    let scan = scan_for(&root, &moved);
    assert!(scan.rows.iter().any(|row| row.brought_before));
    assert_eq!(count(&scan, NoteVaultChange::Changed), 1);
}

#[test]
fn a_newer_note_vault_copies_file_is_kept_as_it_is() {
    let _turn = take_drop_turn();
    let (_temp, vault, root) = note_vault_fixture("note-vault-newer-record");
    let _scope = EnforcedScope::granting(&[PathBuf::from(&root)]);
    let record = Path::new(&root).join(COPIES_RECORD);
    fs::create_dir_all(record.parent().unwrap()).unwrap();
    let newer = r#"{"format":2,"folders":"in another shape"}"#;
    fs::write(&record, newer).unwrap();

    let results = bring(&root, &paths_where(&scan_for(&root, &vault), |_| true));
    assert!(results.iter().all(|result| result.status == "added"));
    assert_eq!(fs::read_to_string(&record).unwrap(), newer);

    // One that does not parse is set aside beside itself, never deleted.
    fs::write(&record, "{\"format\":1,").unwrap();
    fs::write(vault.join("New.md"), "# New\n").unwrap();
    let scan = scan_for(&root, &vault);
    bring(
        &root,
        &paths_where(&scan, |file| file.change == NoteVaultChange::New),
    );
    let mut kept: Vec<String> = fs::read_dir(record.parent().unwrap())
        .unwrap()
        .flatten()
        .map(|entry| entry.file_name().to_string_lossy().into_owned())
        .filter(|name| name.starts_with("note-vault-copies.json.damaged-"))
        .collect();
    let aside = kept.pop().expect("the damaged record was set aside");
    assert_eq!(
        fs::read_to_string(record.with_file_name(aside)).unwrap(),
        "{\"format\":1,"
    );
    assert_eq!(count(&scan_for(&root, &vault), NoteVaultChange::Same), 14);
}
