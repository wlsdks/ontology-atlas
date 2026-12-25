//! The app's library is most of what this workspace compiles: 70 s of processor time from nothing.
//! Cargo gives a library the switches its selected crates ask for, so a selection that asks for one
//! more switch compiles the app and all that uses the changed library again, beside the build it has.
//! The app's tests therefore ask for every switch any crate here asks for, and share one build.

#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "the test asks Cargo for its plan"
)]

use std::collections::{BTreeSet, VecDeque};
use std::process::Command;

use serde_json::{Value, json};

const APP_LIBRARY: &str = "ontology_atlas_lib";

/// Cargo's own plan for building the tests of `selection`. Nothing is built.
fn plan(selection: &[&str]) -> Value {
    let manifest = source_rules::checkout().join("src-tauri/Cargo.toml");
    let output = Command::new(std::env::var_os("CARGO").unwrap_or_else(|| "cargo".into()))
        // The stable Cargo prints its plan only when told it may use an unstable option.
        .env("RUSTC_BOOTSTRAP", "1")
        .args(["test", "--unit-graph", "-Z", "unstable-options", "--locked"])
        .arg("--manifest-path")
        .arg(manifest)
        .args(selection)
        .output()
        .expect("cargo plans");
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    serde_json::from_slice(&output.stdout).expect("the plan is JSON")
}

/// One line for each thing the app's own tests are built from, with all that decides its build.
fn parts_of_the_app(plan: &Value) -> BTreeSet<String> {
    let units = plan.get("units").and_then(Value::as_array).expect("units");
    let app = units
        .iter()
        .position(|unit| {
            unit.pointer("/mode") == Some(&json!("test"))
                && unit.pointer("/target/name") == Some(&json!(APP_LIBRARY))
        })
        .expect("the app's tests are planned");
    let mut seen = BTreeSet::from([app]);
    let mut waiting = VecDeque::from([app]);
    while let Some(unit) = waiting.pop_front().and_then(|index| units.get(index)) {
        let needs = unit.get("dependencies").and_then(Value::as_array);
        for need in needs.into_iter().flatten() {
            let next = need
                .get("index")
                .and_then(Value::as_u64)
                .and_then(|index| usize::try_from(index).ok())
                .expect("an index");
            if seen.insert(next) {
                waiting.push_back(next);
            }
        }
    }
    seen.into_iter()
        .filter_map(|index| units.get(index))
        .map(|unit| {
            let said = |place: &str| unit.pointer(place).unwrap_or(&Value::Null).to_string();
            format!(
                "{} {} {} for {}: features {}, debug information {}",
                said("/pkg_id"),
                said("/target/name"),
                said("/mode"),
                said("/platform"),
                said("/features"),
                said("/profile/debuginfo"),
            )
        })
        .collect()
}

#[test]
fn every_selection_of_crates_shares_one_build_of_the_app() {
    let alone = parts_of_the_app(&plan(&["--package", "ontology-atlas"]));
    let whole = parts_of_the_app(&plan(&["--workspace"]));
    let differs: Vec<&String> = alone.symmetric_difference(&whole).collect();
    assert!(alone.len() > 100, "the app's parts were not listed");
    assert!(
        differs.is_empty(),
        "these are built one way for the app alone and another beside the other crates, so selecting \
         one with the app compiles the app again. Name a missing feature under `[dev-dependencies]` \
         in `src-tauri/Cargo.toml`; keep `debug` under `[profile.dev.build-override]`: {differs:#?}"
    );
}
