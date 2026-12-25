use ts_rs::{Config, TS};

use super::*;
use crate::library::fixture_folder::{fixture_with_vault, offer_as_picked, plant_file};
use crate::library::source_import::import_source_files;
use crate::library::source_offer::{SourceOffer, remember_source_offer};

fn import(vault: &str, id: &str, keys: Vec<String>) -> Vec<String> {
    import_source_files(vault.to_string(), keys, id.to_string())
        .unwrap()
        .into_iter()
        .map(|row| row.status)
        .collect()
}

fn undo(vault: &str, id: &str) -> ImportUndoReport {
    undo_source_import(vault.to_string(), id.to_string()).unwrap()
}

fn kept(report: &ImportUndoReport) -> Vec<(&str, KeptReason)> {
    report
        .kept
        .iter()
        .map(|kept| (kept.relative_path.as_str(), kept.reason))
        .collect()
}

#[test]
fn an_import_is_taken_back_whole_twice_and_the_files_it_came_from_stay() {
    let (fixture, vault) = fixture_with_vault("undo-import");
    let root = Path::new(&vault);
    for name in ["one.txt", "two.txt"] {
        plant_file(&fixture.join(name), 90);
    }
    let picked = || {
        ["one.txt", "two.txt"]
            .map(|name| offer_as_picked(&fixture.join(name)))
            .to_vec()
    };
    for id in ["first", "second"] {
        assert_eq!(import(&vault, id, picked()), ["added", "added"]);
        let report = undo(&vault, id);
        assert_eq!(report.removed, ["sources/one.txt", "sources/two.txt"]);
        assert!(report.kept.is_empty());
        assert!(!root.join("sources").exists(), "the import made it");
        assert!(fixture.join("one.txt").is_file() && fixture.join("two.txt").is_file());
        assert_eq!(
            undo_source_import(vault.clone(), id.into()).unwrap_err(),
            "import-not-undoable"
        );
    }
}

#[test]
fn a_copy_somebody_changed_moved_or_now_owns_alone_is_kept_and_named() {
    let (fixture, vault) = fixture_with_vault("undo-kept");
    let root = Path::new(&vault);
    let names = [
        "alone.txt",
        "edited.txt",
        "moved.txt",
        "older.txt",
        "same.txt",
    ];
    for name in names {
        plant_file(&fixture.join(name), 90);
    }
    let picked = names
        .map(|name| offer_as_picked(&fixture.join(name)))
        .to_vec();
    import(&vault, "kept", picked);
    fs::remove_file(fixture.join("alone.txt")).unwrap();
    // The next version of the original, so the copy holds the only one of the last.
    fs::write(fixture.join("older.txt"), [b'y'; 90]).unwrap();
    // The same length, so only the bytes tell.
    let edited = root.join("sources/edited.txt");
    let mut bytes = fs::read(&edited).unwrap();
    bytes[0] ^= 1;
    fs::write(&edited, &bytes).unwrap();
    fs::rename(
        root.join("sources/moved.txt"),
        root.join("sources/elsewhere.txt"),
    )
    .unwrap();

    let report = undo(&vault, "kept");

    assert_eq!(report.removed, ["sources/same.txt"]);
    assert_eq!(
        kept(&report),
        [
            ("sources/alone.txt", KeptReason::OriginalGone),
            ("sources/edited.txt", KeptReason::Changed),
            ("sources/moved.txt", KeptReason::Gone),
            ("sources/older.txt", KeptReason::OriginalChanged),
        ]
    );
    assert_eq!(fs::read(&edited).unwrap(), bytes);
    assert!(root.join("sources/alone.txt").is_file());
    assert!(root.join("sources/elsewhere.txt").is_file());
}

/// A file refused by its name never went in, so taking the import back names nothing of it.
#[test]
fn a_file_the_import_refused_is_in_no_part_of_the_undo() {
    let (fixture, vault) = fixture_with_vault("undo-refused");
    for name in ["one.txt", "passwords.txt"] {
        plant_file(&fixture.join(name), 90);
    }
    let picked = vec![
        offer_as_picked(&fixture.join("one.txt")),
        fixture.join("passwords.txt").to_string_lossy().into_owned(),
    ];
    let rows = import_source_files(vault.clone(), picked, "refused".into()).unwrap();
    assert_eq!(rows[1].reason.as_deref(), Some("source-secret-name"));

    let report = undo(&vault, "refused");
    assert_eq!(report.removed, ["sources/one.txt"]);
    assert!(report.kept.is_empty());
    assert!(fixture.join("passwords.txt").is_file());
}

#[test]
fn what_the_folder_held_before_stays_and_only_the_last_import_is_taken_back() {
    let (fixture, vault) = fixture_with_vault("undo-last");
    let root = Path::new(&vault);
    fs::create_dir_all(root.join("sources")).unwrap();
    for name in ["first.txt", "later.txt"] {
        plant_file(&fixture.join(name), 90);
    }
    let first = offer_as_picked(&fixture.join("first.txt"));
    import(&vault, "a", vec![first]);
    let later = offer_as_picked(&fixture.join("later.txt"));
    import(&vault, "b", vec![later]);
    // Nothing new landed, so the offer of the import before it stands.
    let again = offer_as_picked(&fixture.join("first.txt"));
    assert_eq!(import(&vault, "c", vec![again]), ["duplicate"]);

    undo_source_import(vault.clone(), "a".into()).unwrap_err();
    undo_source_import(vault.clone(), "c".into()).unwrap_err();
    assert_eq!(undo(&vault, "b").removed, ["sources/later.txt"]);
    assert!(root.join("sources/first.txt").is_file());
}

/// Two imports into one folder would race for the same free names.
#[test]
fn an_import_waits_for_the_one_that_is_running() {
    let (fixture, vault) = fixture_with_vault("undo-busy");
    plant_file(&fixture.join("one.txt"), 90);
    let picked = vec![offer_as_picked(&fixture.join("one.txt"))];
    let running = ImportingFolder::claim(GrantedVault::named(&vault).unwrap().into_path()).unwrap();
    let refused = import_source_files(vault.clone(), picked.clone(), "busy".into());
    assert_eq!(refused.unwrap_err(), "import-already-running");
    assert!(!Path::new(&vault).join("sources/one.txt").exists());
    drop(running);
    assert_eq!(import(&vault, "free", picked), ["added"]);
}

/// `sources/` with nothing in it was the person's before the import.
#[test]
fn a_folder_the_import_did_not_make_stays_though_it_is_empty_again() {
    let (fixture, vault) = fixture_with_vault("undo-folders");
    let root = Path::new(&vault);
    fs::create_dir_all(root.join("sources/theirs")).unwrap();
    for name in ["theirs/a.txt", "ours/deep/b.txt", "ours/c.txt"] {
        plant_file(&fixture.join("drop").join(name), 90);
    }
    let keys = ["theirs/a.txt", "ours/deep/b.txt", "ours/c.txt"]
        .map(|name| {
            let path = fixture.join("drop").join(name);
            let key = path.to_string_lossy().into_owned();
            let canonical = confined_files::verbatim::canonicalize(&path).unwrap();
            let offer = SourceOffer::of_file(canonical, name.to_string()).unwrap();
            remember_source_offer(key.clone(), offer);
            key
        })
        .to_vec();
    import(&vault, "folders", keys);
    fs::write(root.join("sources/ours/mine.txt"), "a person's own").unwrap();

    let report = undo(&vault, "folders");

    assert_eq!(report.removed.len(), 3);
    assert!(root.join("sources/theirs").is_dir());
    assert!(!root.join("sources/ours/deep").exists());
    assert!(root.join("sources/ours/mine.txt").is_file());
}

/// A link in a copy's place, or in the place of a folder above it, leads to somebody else's file.
#[cfg(unix)]
#[test]
fn a_link_put_where_a_copy_or_its_folder_was_removes_nothing() {
    use std::os::unix::fs::symlink;

    let (fixture, vault) = fixture_with_vault("undo-link");
    let root = Path::new(&vault);
    plant_file(&fixture.join("one.txt"), 90);
    let picked = offer_as_picked(&fixture.join("one.txt"));
    import(&vault, "copy", vec![picked]);
    fs::remove_file(root.join("sources/one.txt")).unwrap();
    symlink(fixture.join("one.txt"), root.join("sources/one.txt")).unwrap();
    assert_eq!(
        kept(&undo(&vault, "copy")),
        [("sources/one.txt", KeptReason::Changed)]
    );
    assert!(root.join("sources/one.txt").is_symlink());

    fs::remove_dir_all(root.join("sources")).unwrap();
    let picked = offer_as_picked(&fixture.join("one.txt"));
    import(&vault, "folder", vec![picked]);
    let outside = fixture.join("outside");
    fs::rename(root.join("sources"), &outside).unwrap();
    symlink(&outside, root.join("sources")).unwrap();
    assert!(undo(&vault, "folder").removed.is_empty());
    assert!(outside.join("one.txt").is_file());
}

const BINDINGS: &str = "src/shared/lib/vault-folder/native-vault/import-undo-protocol.ts";
const WRITE_ENV: &str = "ATLAS_WRITE_GOLDENS";

/// A person who keeps the vault's copy may put a link to it where their own file was.
#[cfg(unix)]
#[test]
fn a_copy_the_original_now_links_to_is_the_only_one_and_stays() {
    use std::os::unix::fs::symlink;
    let (fixture, vault) = fixture_with_vault("undo-linked-original");
    let root = Path::new(&vault);
    for name in ["one.txt", "two.txt", "three.txt"] {
        plant_file(&fixture.join(name), 90);
    }
    let picked = ["one.txt", "two.txt", "three.txt"]
        .map(|name| offer_as_picked(&fixture.join(name)))
        .to_vec();
    import(&vault, "linked", picked);
    // One leads to its own copy, the next to another copy of the same bytes.
    for (name, copy) in [("one.txt", "one.txt"), ("two.txt", "one.txt")] {
        fs::remove_file(fixture.join(name)).unwrap();
        symlink(root.join("sources").join(copy), fixture.join(name)).unwrap();
    }

    let report = undo(&vault, "linked");

    assert_eq!(report.removed, ["sources/three.txt"]);
    assert_eq!(
        kept(&report),
        [
            ("sources/one.txt", KeptReason::OriginalGone),
            ("sources/two.txt", KeptReason::OriginalGone),
        ]
    );
    assert_eq!(fs::read(fixture.join("one.txt")).unwrap().len(), 90);
}

#[cfg(unix)]
#[test]
fn a_copy_stays_when_the_folder_of_its_original_became_a_link_to_it() {
    use std::os::unix::fs::symlink;
    let (fixture, vault) = fixture_with_vault("undo-linked-folder");
    let root = Path::new(&vault);
    let original = fixture.join("drop/ours/a.txt");
    plant_file(&original, 90);
    let key = original.to_string_lossy().into_owned();
    let offer = SourceOffer::of_file(
        confined_files::verbatim::canonicalize(&original).unwrap(),
        "ours/a.txt".into(),
    )
    .unwrap();
    remember_source_offer(key.clone(), offer);
    import(&vault, "folder", vec![key]);
    fs::remove_dir_all(fixture.join("drop/ours")).unwrap();
    symlink(root.join("sources/ours"), fixture.join("drop/ours")).unwrap();

    let report = undo(&vault, "folder");

    assert!(report.removed.is_empty());
    assert_eq!(
        kept(&report),
        [("sources/ours/a.txt", KeptReason::OriginalGone)]
    );
    assert_eq!(fs::read(&original).unwrap().len(), 90);
}

fn declaration<T: TS>(config: &Config) -> String {
    format!(
        "{}export {}\n",
        T::docs().unwrap_or_default(),
        T::decl(config)
    )
}

#[test]
fn the_committed_typescript_bindings_match_the_rust_types() {
    let config = Config::new();
    let generated: String = [
        format!(
            "// Generated from `src-tauri/crates/source-library/src/library/import_undo.rs` by ts-rs; do not edit. Regenerate with\n// `{WRITE_ENV}=1 cargo test --manifest-path src-tauri/Cargo.toml -p source-library import_undo::tests::the_committed`.\n"
        ),
        declaration::<ImportUndoReport>(&config),
        declaration::<KeptCopy>(&config),
        declaration::<KeptReason>(&config),
    ]
    .join("\n")
    .lines()
    .map(|line| format!("{}\n", line.trim_end()))
    .collect();
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../..")
        .join(BINDINGS);
    if std::env::var_os(WRITE_ENV).is_some() {
        fs::write(&path, &generated).unwrap();
    }
    let committed = fs::read_to_string(&path)
        .unwrap_or_default()
        .replace("\r\n", "\n");
    assert!(
        committed == generated,
        "{BINDINGS} differs from the Rust types; run `{WRITE_ENV}=1 cargo test --manifest-path src-tauri/Cargo.toml -p source-library import_undo::tests::the_committed`"
    );
}
