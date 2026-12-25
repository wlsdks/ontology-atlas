//! The crates cut from the app crate (`kind = "area"`): what a test holds of the app's own source it
//! holds of theirs too. They are found by their manifests, so the next one is read by itself.

use std::path::{Path, PathBuf};

/// The folder of each, with its name.
pub(crate) fn area_crates() -> Vec<(String, PathBuf)> {
    let crates = Path::new(env!("CARGO_MANIFEST_DIR")).join("crates");
    let mut found: Vec<(String, PathBuf)> = std::fs::read_dir(crates)
        .expect("the workspace's crates")
        .map(|entry| entry.expect("an entry"))
        .filter(|entry| {
            std::fs::read_to_string(entry.path().join("Cargo.toml"))
                .is_ok_and(|manifest| is_area(&manifest))
        })
        .map(|entry| {
            let name = entry.file_name().to_string_lossy().into_owned();
            (name, entry.path())
        })
        .collect();
    found.sort();
    assert!(!found.is_empty(), "no crate states `kind = \"area\"`");
    found
}

fn is_area(manifest: &str) -> bool {
    manifest
        .lines()
        .map(str::trim)
        .skip_while(|line| *line != "[package.metadata.atlas]")
        .skip(1)
        .take_while(|line| !line.starts_with('['))
        .any(|line| line.replace(' ', "") == r#"kind="area""#)
}

#[test]
fn a_crate_is_an_area_by_what_its_manifest_states() {
    let of = |kind: &str| {
        is_area(&format!(
            "[package]\nname = \"a\"\n\n[package.metadata.atlas]\nkind = \"{kind}\"\n\n[lib]\n"
        ))
    };
    assert!(of("area"));
    assert!(!of("rule"));
    assert!(!is_area(
        "[package.metadata.atlas]\ndomain = \"vault\"\n[other]\nkind = \"area\"\n"
    ));
    let names: Vec<String> = area_crates().into_iter().map(|(name, _)| name).collect();
    assert!(names.contains(&"granted-vault".to_string()), "{names:?}");
}
