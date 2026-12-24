use super::*;
use crate::meaning_transition_archive::append::append_meaning_transition_bundle_blocking;
use crate::meaning_transition_archive::tests::{fixture, identity};
use std::fs;

/// The folder standing in the vault's place holds the same record, so only its identity tells.
#[test]
fn a_folder_put_in_the_vault_s_place_is_not_read() {
    let (root, name, body, artifact) = fixture();
    let vault = identity(&root);
    let path = root.to_string_lossy().into_owned();
    append_meaning_transition_bundle_blocking(
        path.clone(),
        vault.clone(),
        name.clone(),
        body.clone(),
        vec![artifact],
    )
    .unwrap();
    let moved = root.with_extension("old");
    fs::rename(&root, &moved).unwrap();
    fs::create_dir_all(root.join(DIRECTORY)).unwrap();
    fs::copy(
        moved.join(DIRECTORY).join(&name),
        root.join(DIRECTORY).join(&name),
    )
    .unwrap();
    fs::remove_dir_all(moved).unwrap();

    let read = |vault| read_meaning_transition_record_text(path.clone(), vault, name.clone());
    assert_eq!(read(identity(&root)), Ok(body));
    assert_eq!(read(vault), Err("selected vault identity changed".into()));
}

/// The file behind the link is a record that reads, so only the link is refused.
#[test]
fn a_record_that_is_a_link_is_not_read() {
    let (root, name, body, _) = fixture();
    let record = root.join(DIRECTORY).join(&name);
    fs::create_dir_all(root.join(DIRECTORY)).unwrap();
    fs::write(&record, &body).unwrap();
    let path = root.to_string_lossy().into_owned();
    let read = || read_meaning_transition_record_text(path.clone(), identity(&root), name.clone());
    assert_eq!(read(), Ok(body));
    fs::rename(&record, root.join("outside")).unwrap();
    std::os::unix::fs::symlink(root.join("outside"), &record).unwrap();
    assert!(read().is_err());
}
