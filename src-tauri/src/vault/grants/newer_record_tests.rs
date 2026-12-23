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
    registry.persist();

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
    registry.persist_sources();

    assert!(registry.is_source_granted(&picked), "held for this launch");
    assert_eq!(fs::read(&launch.sources).unwrap(), NEWER_SOURCES);
    assert_eq!(
        launch.files(),
        ["granted-source-roots.json", "granted-vault-roots.json"]
    );
}

#[test]
fn a_grants_file_past_the_cap_is_kept_and_no_grant_is_written_over_it() {
    let past_the_cap = vec![b' '; usize::try_from(GRANT_RECORD_MAX_BYTES).unwrap() + 1];
    let launch = Launch::over(&past_the_cap, b"[]");
    let mut registry = launch.restored();
    registry.grant(&launch.picked("vault"), None);
    registry.persist();
    assert!(
        fs::read(&launch.vaults).unwrap() == past_the_cap,
        "the bytes are kept"
    );
}

#[test]
fn a_file_a_newer_atlas_writes_while_this_one_runs_is_kept() {
    let launch = Launch::over(b"[]", b"[]");
    let mut registry = launch.restored();
    fs::write(&launch.vaults, NEWER_VAULTS).unwrap();
    registry.grant(&launch.picked("vault"), None);
    registry.persist();
    assert_eq!(fs::read(&launch.vaults).unwrap(), NEWER_VAULTS);
}

#[test]
fn a_refusal_says_when_a_newer_atlas_wrote_the_grants() {
    let launch = Launch::over(NEWER_VAULTS, b"[]");
    let _scope = EnforcedScope::restoring(&launch.vaults, &launch.sources);
    assert_eq!(
        explain_refusal("vault-root-not-granted".into()),
        "vault-root-not-granted: granted-by-newer-atlas"
    );
    for unexplained in ["source-root-not-granted", "No such file or directory"] {
        assert_eq!(explain_refusal(unexplained.into()), unexplained);
    }
}
