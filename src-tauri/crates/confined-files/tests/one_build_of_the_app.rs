//! The app's library is most of what this workspace compiles: 70 s of processor time from nothing.
//! Cargo gives a library the switches its selected crates ask for, so a selection that asks for one
//! more switch compiles the app and all below it again, beside the build it has. The app's tests
//! therefore ask for every switch any crate here asks for, and every selection shares one build.

use std::collections::BTreeSet;
use std::path::Path;
use std::process::Command;

/// Each package a test build of `selection` holds, with its version and its switches.
fn packages_with_switches(selection: &[&str]) -> BTreeSet<String> {
    let manifest = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../Cargo.toml");
    let output = Command::new(std::env::var_os("CARGO").unwrap_or_else(|| "cargo".into()))
        .args(["tree", "--locked", "--prefix", "none"])
        .args(["--edges", "normal,build,dev", "--format", "{p}|{f}"])
        .arg("--manifest-path")
        .arg(manifest)
        .args(selection)
        .output()
        .expect("cargo tree runs");
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    String::from_utf8_lossy(&output.stdout)
        .lines()
        // A package printed before is marked, and its own needs are left out.
        .map(|line| line.trim_end_matches(" (*)").to_string())
        .collect()
}

#[test]
fn every_selection_of_crates_shares_one_build_of_the_app() {
    let alone = packages_with_switches(&["--package", "ontology-atlas"]);
    let whole = packages_with_switches(&["--workspace"]);
    let differs: Vec<&String> = alone.difference(&whole).collect();
    assert!(alone.len() > 100, "the app's packages were not listed");
    assert!(
        differs.is_empty(),
        "another crate asks more of these than the app's tests do, so selecting it with the app \
         compiles the app again: name the missing switches under `[dev-dependencies]` in \
         `src-tauri/Cargo.toml` ({differs:#?})"
    );
}
