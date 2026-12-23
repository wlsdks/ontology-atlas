use std::fs;
use std::path::{Path, PathBuf};

use super::record::GRANT_RECORD_MAX_BYTES;
use super::*;

const NEWER_VAULTS: &[u8] =
    include_bytes!("../../../tests/fixtures/format-plus-one/grants/granted-vault-roots.json");
const NEWER_SOURCES: &[u8] =
    include_bytes!("../../../tests/fixtures/format-plus-one/grants/granted-source-roots.json");

struct Launch {
    folder: crate::test_folder::TestFolder,
    vaults: PathBuf,
    sources: PathBuf,
}

impl Launch {
    fn over(vaults: &[u8], sources: &[u8]) -> Self {
        let folder = crate::test_folder::TestFolder::new("newer-grants");
        let launch = Self {
            vaults: folder.join("granted-vault-roots.json"),
            sources: folder.join("granted-source-roots.json"),
            folder,
        };
        fs::write(&launch.vaults, vaults).unwrap();
        fs::write(&launch.sources, sources).unwrap();
        launch
    }

    fn restored(&self) -> Registry {
        let mut registry = Registry::default();
        let restored = read_restorable(&self.vaults, &self.sources, None);
        registry.restore(self.vaults.clone(), self.sources.clone(), restored);
        registry
    }

    fn picked(&self, name: &str) -> PathBuf {
        let picked = self.folder.join(name);
        fs::create_dir_all(&picked).unwrap();
        crate::verbatim::canonicalize(&picked).unwrap()
    }

    fn files(&self) -> Vec<String> {
        let mut names: Vec<String> = fs::read_dir(&*self.folder)
            .unwrap()
            .flatten()
            .filter(|entry| entry.file_type().unwrap().is_file())
            .map(|entry| entry.file_name().to_string_lossy().into_owned())
            .collect();
        names.sort();
        names
    }
}

#[test]
fn a_newer_vault_grants_file_is_kept_as_it_is() {
    let launch = Launch::over(NEWER_VAULTS, b"[]");
    let mut registry = launch.restored();
    assert!(registry.vaults.is_empty(), "nothing is granted from it");
    assert!(!registry.is_vault_granted(Path::new("/home/person/notes")));

    let picked = launch.picked("vault");
    registry.grant(&picked, None);
    let _ = registry.persist();

    assert!(registry.is_vault_granted(&picked), "held for this launch");
    assert_eq!(fs::read(&launch.vaults).unwrap(), NEWER_VAULTS);
    assert_eq!(
        launch.files(),
        ["granted-source-roots.json", "granted-vault-roots.json"]
    );
}

#[test]
fn a_newer_source_grants_file_is_kept_as_it_is() {
    let launch = Launch::over(b"[]", NEWER_SOURCES);
    let mut registry = launch.restored();
    assert!(registry.sources.is_empty(), "nothing is granted from it");

    let picked = launch.picked("code");
    registry.grant_source(&picked);
    let _ = registry.persist_sources();

    assert!(registry.is_source_granted(&picked), "held for this launch");
    assert_eq!(fs::read(&launch.sources).unwrap(), NEWER_SOURCES);
    assert_eq!(
        launch.files(),
        ["granted-source-roots.json", "granted-vault-roots.json"]
    );
}

fn past_the_cap(mut start: Vec<u8>) -> Vec<u8> {
    start.resize(usize::try_from(GRANT_RECORD_MAX_BYTES).unwrap() + 1, b' ');
    start
}

#[test]
fn a_newer_grants_file_past_the_cap_is_kept_as_it_is() {
    let newer = past_the_cap(NEWER_VAULTS.to_vec());
    let launch = Launch::over(&newer, b"[]");
    let mut registry = launch.restored();
    registry.grant(&launch.picked("vault"), None);
    let _ = registry.persist();
    assert!(fs::read(&launch.vaults).unwrap() == newer, "bytes kept");
}

#[test]
fn a_damaged_grants_file_is_set_aside_with_its_bytes_and_the_next_grant_is_saved() {
    for damaged in [
        b"{}".to_vec(),
        b"null".to_vec(),
        b"[2]".to_vec(),
        br#"["/a", 1]"#.to_vec(),
        br#"{"format":1,"roots":[]}"#.to_vec(),
        br#"{"format":"2"}"#.to_vec(),
        past_the_cap(Vec::new()),
        past_the_cap(b"[2".to_vec()),
    ] {
        let shown = String::from_utf8_lossy(damaged.get(..24).unwrap_or(&damaged)).into_owned();
        let launch = Launch::over(&damaged, b"[]");
        let mut registry = launch.restored();
        assert!(registry.vaults.is_empty(), "{shown}");
        let picked = launch.picked("vault");
        registry.grant(&picked, None);
        let _ = registry.persist();

        let aside: Vec<String> = launch
            .files()
            .into_iter()
            .filter(|name| name.starts_with("granted-vault-roots.json.damaged-"))
            .collect();
        assert_eq!(aside.len(), 1, "{shown}");
        assert!(
            fs::read(launch.folder.join(&aside[0])).unwrap() == damaged,
            "{shown}"
        );
        assert!(launch.restored().is_vault_granted(&picked), "{shown}");
    }
}

#[cfg(unix)]
#[test]
fn a_grants_file_that_cannot_be_read_is_left_alone() {
    use std::os::unix::fs::PermissionsExt;
    let launch = Launch::over(br#"["/a"]"#, b"[]");
    let set_mode = |mode| {
        fs::set_permissions(&launch.vaults, fs::Permissions::from_mode(mode)).unwrap();
    };
    set_mode(0o000);
    if fs::read(&launch.vaults).is_ok() {
        return;
    }
    let mut registry = launch.restored();
    registry.grant(&launch.picked("vault"), None);
    let _ = registry.persist();
    set_mode(0o600);
    assert_eq!(fs::read(&launch.vaults).unwrap(), br#"["/a"]"#);
    assert_eq!(launch.files().len(), 2);
}

#[test]
fn a_file_a_newer_atlas_writes_while_this_one_runs_is_kept() {
    let launch = Launch::over(b"[]", b"[]");
    let mut registry = launch.restored();
    fs::write(&launch.vaults, NEWER_VAULTS).unwrap();
    registry.grant(&launch.picked("vault"), None);
    let _ = registry.persist();
    assert_eq!(fs::read(&launch.vaults).unwrap(), NEWER_VAULTS);
}

#[test]
fn the_exists_command_says_when_a_newer_atlas_wrote_the_grants() {
    let launch = Launch::over(NEWER_VAULTS, b"[]");
    let named = launch.picked("vault").to_string_lossy().into_owned();
    let asked = || crate::vault::write::answer_path_exists(&named, "a.md", "file").unwrap_err();
    {
        let _scope = EnforcedScope::restoring(&launch.vaults, &launch.sources);
        assert_eq!(asked(), "vault-root-not-granted: granted-by-newer-atlas");
    }
    fs::write(&launch.vaults, "[]").unwrap();
    let _scope = EnforcedScope::restoring(&launch.vaults, &launch.sources);
    assert_eq!(asked(), "vault-root-not-granted");
}
