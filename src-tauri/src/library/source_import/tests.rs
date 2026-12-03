use super::*;
use crate::library::file_hashing::hash_path;
use crate::library::fixture_folder::{fixture_with_vault, offer_as_picked, plant_file};
use std::fs;
use std::path::PathBuf;

#[test]
fn an_import_streams_the_copy_and_refuses_the_same_bytes_twice() {
    let root = std::env::temp_dir().join(format!("atlas-import-{}", std::process::id()));
    let _ = fs::remove_dir_all(&root);
    fs::create_dir_all(&root).unwrap();
    let root_path = fs::canonicalize(&root)
        .unwrap()
        .to_string_lossy()
        .to_string();
    let picked = root.join("scan.pdf");
    let body: Vec<u8> = (0..300_000_u32).map(|i| (i % 251) as u8).collect();
    fs::write(&picked, &body).unwrap();

    let vended = offer_as_picked(&picked);
    let first = import_source_files(root_path.clone(), vec![vended.clone()]).unwrap();
    assert_eq!(first[0].status, "added");
    assert_eq!(first[0].size, Some(body.len() as u64));
    assert_eq!(fs::read(root.join("sources/scan.pdf")).unwrap(), body);
    assert_eq!(
        first[0].sha256,
        hash_path(&root.join("sources/scan.pdf")).ok()
    );

    let vended = offer_as_picked(&picked);
    let second = import_source_files(root_path, vec![vended]).unwrap();
    assert_eq!(second[0].status, "duplicate");
    assert_eq!(second[0].relative_path.as_deref(), Some("sources/scan.pdf"));
    let _ = fs::remove_dir_all(&root);
}

#[test]
fn import_refuses_a_source_the_app_never_offered() {
    let root = std::env::temp_dir().join(format!("atlas-vended-{}", std::process::id()));
    let _ = fs::remove_dir_all(&root);
    fs::create_dir_all(&root).unwrap();
    let root_path = fs::canonicalize(&root)
        .unwrap()
        .to_string_lossy()
        .to_string();

    let chosen = root.join("chosen.pdf");
    fs::write(&chosen, b"%PDF-1.7 chosen\n").unwrap();
    let secret = root.join("stolen.pdf");
    fs::write(&secret, b"%PDF-1.7 secret\n").unwrap();

    let offered = offer_as_picked(&chosen);
    let results = import_source_files(
        root_path.clone(),
        vec![offered.clone(), secret.to_string_lossy().to_string()],
    )
    .unwrap();
    let outcome = |name: &str| {
        results
            .iter()
            .find(|result| result.picked_name == name)
            .unwrap()
    };
    assert_eq!(outcome("chosen.pdf").status, "added");
    assert_eq!(outcome("stolen.pdf").status, "failed");
    assert_eq!(
        outcome("stolen.pdf").reason.as_deref(),
        Some("source-not-offered")
    );
    assert!(!root.join("sources/stolen.pdf").exists());

    let replay = import_source_files(root_path, vec![offered]).unwrap();
    assert_eq!(replay[0].status, "failed");
    assert_eq!(replay[0].reason.as_deref(), Some("source-not-offered"));
    let _ = fs::remove_dir_all(&root);
}

/// The page can send any string; one Rust never offered is refused and never opened.
#[test]
fn a_home_ssh_key_the_page_sends_fails_source_not_offered() {
    let (fixture, vault) = fixture_with_vault("ssh-key");
    let home = std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir);
    let key = home
        .join(".ssh")
        .join("id_ed25519")
        .to_string_lossy()
        .into_owned();
    let results = import_sources(&vault, vec![key], &ImportControl::default()).unwrap();
    assert_eq!(results[0].status, "failed");
    assert_eq!(results[0].reason.as_deref(), Some("source-not-offered"));
    assert_eq!(results[0].sha256, None);
    assert!(fs::read_dir(PathBuf::from(&vault).join("sources"))
        .unwrap()
        .next()
        .is_none());
    fs::remove_dir_all(fixture).unwrap();
}

#[test]
fn stop_ends_an_import_between_files_and_keeps_what_landed() {
    let (fixture, vault) = fixture_with_vault("stop");
    let mut keys = Vec::new();
    for index in 0..5 {
        let file = fixture.join(format!("note-{index}.txt"));
        plant_file(&file, 100 + index);
        keys.push(offer_as_picked(&file));
    }
    let stop = AtomicBool::new(false);
    let seen = std::cell::Cell::new(0);
    let progress = |done: usize, _total: usize| {
        seen.set(done);
        if done == 2 {
            stop.store(true, Ordering::Relaxed);
        }
    };
    let results = import_sources(
        &vault,
        keys,
        &ImportControl {
            stop: Some(&stop),
            progress: Some(&progress),
        },
    )
    .unwrap();
    assert_eq!(results.len(), 2);
    assert_eq!(seen.get(), 2);
    let landed = fs::read_dir(PathBuf::from(&vault).join("sources"))
        .unwrap()
        .count();
    assert_eq!(landed, 2);
    fs::remove_dir_all(fixture).unwrap();
}
