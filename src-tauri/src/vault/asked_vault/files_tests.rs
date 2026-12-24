use std::io::Read;
use std::path::Path;

use act_door::{Became, Turn, Turns};

use super::{NotRemoved, VaultFiles};
use crate::test_folder::TestFolder;
use crate::vault::{AskedVault, EnforcedScope, VaultRefused};

fn folder(name: &str) -> (TestFolder, EnforcedScope) {
    let vault = TestFolder::canonical(name);
    for (file, text) in [
        ("plan.md", "plan"),
        ("deep/note.md", "note"),
        ("deep/secret.md", "secret"),
        ("deep/list.csv", "a,b"),
        (".hidden/note.md", "hidden"),
        (".env", "KEY=1"),
    ] {
        let file = vault.join(file);
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(file, text).unwrap();
    }
    let scope = EnforcedScope::granting(std::slice::from_ref(&vault));
    (vault, scope)
}

fn files(vault: &Path) -> VaultFiles {
    AskedVault::from(vault).files().unwrap()
}

fn turn(vault: &Path, file: &str) -> Turn {
    let claim = AskedVault::from(vault).claim(file);
    Turns::shared_with_nobody().wait([claim]).unwrap()
}

#[test]
fn a_feature_reads_a_granted_folder_by_the_names_in_it_alone() {
    let (vault, _scope) = folder("vault-files-read");
    let files = files(&vault);
    assert_eq!(files.notes().unwrap(), ["deep/note.md", "plan.md"]);
    let mut names: Vec<_> = files.names("deep").unwrap();
    names.sort_by(|one, other| one.name.cmp(&other.name));
    let names: Vec<_> = names.iter().map(|one| one.name.as_str()).collect();
    assert_eq!(names, ["list.csv", "note.md"]);
    assert_eq!(files.names("gone").unwrap(), []);

    assert_eq!(files.read_text("plan.md").unwrap().unwrap(), "plan");
    let mut csv = String::new();
    let opened = files.open_file("deep/list.csv").unwrap();
    opened.unwrap().read_to_string(&mut csv).unwrap();
    assert_eq!(csv, "a,b");

    let outside = vault.join("plan.md");
    let outside = outside.to_str().unwrap();
    for nowhere in ["gone.md", ".env", "deep/secret.md", "../plan.md", "deep"] {
        assert_eq!(files.read_text(nowhere), Ok(None), "{nowhere}");
    }
    for nowhere in ["gone.md", ".env", "deep/secret.md", "../plan.md"] {
        assert!(files.open_file(nowhere).unwrap().is_none(), "{nowhere}");
    }
    let by_path = VaultFiles::read_text(&files, outside);
    assert!(matches!(by_path, Ok(None | Some(_))), "{by_path:?}");
    std::fs::write(vault.join("plan.md"), [0xff]).unwrap();
    assert_eq!(files.read_text("plan.md"), Err(VaultRefused::Unreadable));
}

#[test]
fn a_folder_nobody_granted_gives_no_files() {
    let vault = TestFolder::canonical("vault-files-ungranted");
    let _scope = EnforcedScope::granting(&[]);
    let refused = AskedVault::from(&*vault).files().err();
    assert_eq!(refused, Some(VaultRefused::NotGranted));
}

#[cfg(unix)]
#[test]
fn a_link_leads_to_no_hidden_file_and_to_none_outside() {
    let (vault, _scope) = folder("vault-files-links");
    let elsewhere = TestFolder::canonical("vault-files-elsewhere");
    std::fs::write(elsewhere.join("note.md"), "theirs").unwrap();
    for (to, name) in [
        (vault.join(".env"), "env.md"),
        (elsewhere.join("note.md"), "out.md"),
        (vault.join("deep/note.md"), "in.md"),
    ] {
        std::os::unix::fs::symlink(to, vault.join(name)).unwrap();
    }
    let files = files(&vault);
    assert_eq!(files.read_text("env.md"), Ok(None));
    assert_eq!(files.read_text("out.md"), Ok(None));
    assert_eq!(files.read_text("in.md").unwrap().unwrap(), "note");
}

#[test]
fn a_file_goes_only_while_it_holds_what_was_seen() {
    let (vault, _scope) = folder("vault-files-removal");
    let (files, turn) = (files(&vault), turn(&vault, "plan.md"));
    let kept = Became::NotDone(NotRemoved);
    assert_eq!(files.remove_file("plan.md", "older", &turn), kept);
    assert_eq!(files.remove_file(".env", "KEY=1", &turn), kept);
    assert_eq!(files.remove_file("../plan.md", "plan", &turn), kept);
    assert_eq!(files.remove_file("deep", "", &turn), kept);
    assert!(vault.join("plan.md").exists() && vault.join(".env").exists());

    let gone = files.remove_file("plan.md", "plan", &turn);
    assert_eq!(gone, Became::Done(()));
    assert!(!vault.join("plan.md").exists());
}
