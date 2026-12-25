use crate::library::dropped;
use crate::library::fixture_folder::{
    fixture_with_vault, import_offered, offer_as_picked, plant_file, take_drop_turn,
};
use crate::library::import_destination::SOURCES_DIR;
use crate::library::source_import::import_source_files;
#[cfg(unix)]
use crate::library::source_import::{ImportControl, import_sources};
use crate::library::source_offer::{SourceOffer, remember_source_offer};
use std::fs;
use std::path::{Path, PathBuf};

#[test]
fn the_same_offered_file_ticked_twice_reports_one_add_and_one_duplicate() {
    let root_temp = tempfile::tempdir().expect("a temporary folder");
    let root = root_temp.path().join("atlas-twice");
    fs::create_dir_all(&root).unwrap();
    let root_path = confined_files::verbatim::canonicalize(&root)
        .unwrap()
        .to_string_lossy()
        .to_string();
    let picked = root.join("once.pdf");
    fs::write(&picked, b"%PDF-1.7 once\n").unwrap();

    let offered = offer_as_picked(&picked);
    let results =
        import_source_files(root_path, vec![offered.clone(), offered], "import".into()).unwrap();
    assert_eq!(results[0].status, "added");
    assert_eq!(results[1].status, "duplicate");
    assert_eq!(
        results[1].relative_path.as_deref(),
        Some("sources/once.pdf")
    );
}

#[test]
fn an_offered_file_that_has_since_gone_missing_says_so() {
    let root_temp = tempfile::tempdir().expect("a temporary folder");
    let root = root_temp.path().join("atlas-gone");
    fs::create_dir_all(&root).unwrap();
    let root_path = confined_files::verbatim::canonicalize(&root)
        .unwrap()
        .to_string_lossy()
        .to_string();
    let picked = root.join("gone.pdf");
    fs::write(&picked, b"%PDF-1.7 gone\n").unwrap();

    let offered = offer_as_picked(&picked);
    fs::remove_file(&picked).unwrap();
    let results = import_source_files(root_path, vec![offered], "import".into()).unwrap();
    assert_eq!(results[0].status, "failed");
    assert_eq!(results[0].reason.as_deref(), Some("source-missing"));
}

#[test]
fn exhausted_source_names_preserve_originals_and_the_last_free_slot_still_works() {
    for occupied in [999, 998] {
        let nonce = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let fixture_temp = tempfile::tempdir().expect("a temporary folder");
        let fixture = fixture_temp.path().join(format!(
            "atlas-source-name-limit-{}-{nonce}-{occupied}",
            std::process::id()
        ));
        let vault = fixture.join("vault");
        let sources = vault.join(SOURCES_DIR);
        fs::create_dir_all(&sources).unwrap();
        for index in 1..=occupied {
            let name = if index == 1 {
                "source.txt".to_string()
            } else {
                format!("source ({index}).txt")
            };
            fs::write(sources.join(name), b"preserved original").unwrap();
        }
        let picked = fixture.join("source.txt");
        fs::write(&picked, b"new selected original").unwrap();
        let offered = offer_as_picked(&picked);
        let outcome = import_source_files(
            vault.to_string_lossy().into_owned(),
            vec![offered],
            "import".into(),
        )
        .unwrap();
        for index in 1..=occupied {
            let name = if index == 1 {
                "source.txt".to_string()
            } else {
                format!("source ({index}).txt")
            };
            assert_eq!(fs::read(sources.join(name)).unwrap(), b"preserved original");
        }
        if occupied == 999 {
            assert_eq!(outcome[0].status, "failed");
            assert_eq!(outcome[0].relative_path, None);
            assert_eq!(fs::read_dir(&sources).unwrap().count(), 999);
        } else {
            assert_eq!(outcome[0].status, "renamed");
            assert_eq!(
                outcome[0].relative_path.as_deref(),
                Some("sources/source (999).txt")
            );
            assert_eq!(
                fs::read(sources.join("source (999).txt")).unwrap(),
                b"new selected original"
            );
        }
        fs::remove_dir_all(fixture).unwrap();
    }
}

#[cfg(unix)]
#[test]
fn a_linked_folder_inside_sources_is_refused_not_followed() {
    let (fixture, vault) = fixture_with_vault("linked-sub");
    let outside = fixture.join("outside");
    fs::create_dir_all(&outside).unwrap();
    fs::create_dir_all(PathBuf::from(&vault).join("sources")).unwrap();
    std::os::unix::fs::symlink(&outside, PathBuf::from(&vault).join("sources/meetings")).unwrap();
    let original = fixture.join("weekly.pdf");
    plant_file(&original, 200);
    let key = format!("linked-sub-{}", fixture.display());
    remember_source_offer(
        key.clone(),
        SourceOffer::of_file(
            confined_files::verbatim::canonicalize(&original).unwrap(),
            "meetings/weekly.pdf".into(),
        )
        .unwrap(),
    );
    let results = import_sources(&vault, &[key], &ImportControl::default()).unwrap();
    assert_eq!(
        results[0].reason.as_deref(),
        Some("import-destination-not-a-folder")
    );
    assert!(!outside.join("weekly.pdf").exists());
    fs::remove_dir_all(fixture).unwrap();
}

/// On a case-insensitive disk `Meetings/weekly.md` is `meetings/weekly.md`; it must not be replaced.
#[test]
fn a_copy_never_replaces_a_source_in_a_folder_named_in_another_case() {
    let _turn = take_drop_turn();
    let (fixture, vault) = fixture_with_vault("case-folder");
    let vault_path = PathBuf::from(&vault);
    let existing = vault_path.join("sources/meetings/weekly.md");
    plant_file(&existing, 300);
    let before = fs::read(&existing).unwrap();
    let dropped = fixture.join("Meetings");
    fs::create_dir_all(&dropped).unwrap();
    fs::write(dropped.join("weekly.md"), [b'n'; 300]).unwrap();
    let offer = dropped::offer_dropped_paths(std::slice::from_ref(&dropped));
    let results = import_offered(&vault, &[offer.files[0].path.clone()]);
    assert_eq!(results[0].status, "renamed", "{results:?}");
    assert_eq!(
        results[0].relative_path.as_deref(),
        Some("sources/meetings/weekly (2).md")
    );
    assert_eq!(fs::read(&existing).unwrap(), before);
    let folders: Vec<String> = fs::read_dir(vault_path.join("sources"))
        .unwrap()
        .flatten()
        .map(|entry| entry.file_name().to_string_lossy().into_owned())
        .collect();
    assert_eq!(folders, vec!["meetings"]);
    fs::remove_dir_all(fixture).unwrap();
}

/// An editor that empties a file before it writes it again leaves both reads of the copy short
/// alike, so their hashes agree; only the length the file was offered at tells.
#[test]
fn a_file_read_while_it_is_being_saved_is_not_the_file_offered() {
    let whole = b"# Home\n\nEvery line of the note.\n";
    let offered = whole.len() as u64;
    assert!(super::hash_offered(&mut &whole[..], offered).is_ok());
    for read in [&whole[..0], &whole[..6]] {
        assert_eq!(
            super::hash_offered(&mut &read[..], offered),
            Err("source-changed-since-offered")
        );
    }
}

/// A Korean name as macOS programs store it, decomposed, and as the folder's listing names it.
const DECOMPOSED: &str = "\u{1112}\u{116c}\u{110b}\u{1174}-4";
const COMPOSED: &str = "\u{d68c}\u{c758}-4";

#[test]
fn a_copy_is_answered_by_the_name_the_listing_gives_it() {
    let (root, vault) = fixture_with_vault("decomposed-name");
    let picked = root.join(format!("{DECOMPOSED}/{DECOMPOSED}.docx"));
    plant_file(&picked, 80);
    let listed = |file: &str| Some(format!("sources/{file}"));

    let keys = [offer_as_picked(&picked), offer_as_picked(&picked)];
    let added = import_offered(&vault, &keys);
    let statuses: Vec<&str> = added.iter().map(|copy| copy.status.as_str()).collect();
    assert_eq!(statuses, ["added", "duplicate"]);
    for copy in &added {
        assert_eq!(copy.relative_path, listed(&format!("{COMPOSED}.docx")));
    }

    // Found by its bytes on the disk, in a later import, and beside another file of that name.
    let again = import_offered(&vault, &[offer_as_picked(&picked)]);
    assert_eq!(again[0].status, "duplicate");
    assert_eq!(again[0].relative_path, listed(&format!("{COMPOSED}.docx")));
    fs::write(&picked, b"another meeting under the same name").unwrap();
    let renamed = import_offered(&vault, &[offer_as_picked(&picked)]);
    assert_eq!(renamed[0].status, "renamed");
    assert_eq!(
        renamed[0].relative_path,
        listed(&format!("{COMPOSED} (2).docx"))
    );

    let root = granted_vault::GrantedVault::at(std::path::Path::new(&vault))
        .open()
        .unwrap();
    let mut folder = open_folder::OpenFolder::new(root, 1);
    folder.open(&open_folder::Cancellation::default(), &mut |_| {});
    let named: Vec<&str> = folder.sources().iter().map(|file| &*file.path).collect();
    for copy in [&added[0], &renamed[0]] {
        assert!(named.contains(&copy.relative_path.as_deref().unwrap()));
    }
}

/// A name on disk is the composed one, folder and file, whatever the file it came from was named:
/// an agent that lists the folder and a page that names the file then spell it alike.
#[test]
fn a_copy_is_stored_under_a_composed_name() {
    let (root, vault) = fixture_with_vault("composed-copy");
    let picked = root.join(format!("{DECOMPOSED}.docx"));
    plant_file(&picked, 80);
    let key = offer_as_picked(&picked);
    let below = format!("{DECOMPOSED}/{DECOMPOSED}.docx");
    let offer = SourceOffer::of_file(picked, below).unwrap();
    remember_source_offer(key.clone(), offer);
    assert_eq!(import_offered(&vault, &[key])[0].status, "added");
    let names_in = |folder: &Path| -> Vec<String> {
        fs::read_dir(folder)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().into_string().unwrap())
            .collect()
    };
    let sources = Path::new(&vault).join("sources");
    assert_eq!(names_in(&sources), [COMPOSED]);
    assert_eq!(
        names_in(&sources.join(COMPOSED)),
        [format!("{COMPOSED}.docx")]
    );
}
