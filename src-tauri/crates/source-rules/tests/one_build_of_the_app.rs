//! The app's library is most of what this workspace compiles: 70 s of processor time from nothing.
//! Cargo gives a library the switches its selected crates ask for, so a selection that asks for one
//! more switch compiles the app and all that uses the changed library again, beside the build it has.
//! The app's tests therefore ask for every switch any crate here asks for, and share one build.
//!
//! The crates cut from the app stand on each other, and `granted-vault` with all below it is the next
//! largest part. Their tests ask for one set of `test-hooks`, each in its own manifest, so that the
//! tests of one after the other build the crates below them once.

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
    parts_of(plan, APP_LIBRARY, "test").expect("the app's tests are planned")
}

/// The same for the library `name`, built in `mode`; none when the plan does not have it.
fn parts_of(plan: &Value, name: &str, mode: &str) -> Option<BTreeSet<String>> {
    let units = plan.get("units").and_then(Value::as_array).expect("units");
    let whole = units.iter().position(|unit| {
        unit.pointer("/mode") == Some(&json!(mode))
            && unit.pointer("/target/name") == Some(&json!(name))
    })?;
    let mut seen = BTreeSet::from([whole]);
    let mut waiting = VecDeque::from([whole]);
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
    let parts = seen
        .into_iter()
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
        .collect();
    Some(parts)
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

/// The crates of the kind `area`, by their manifests.
fn area_crates() -> Vec<String> {
    let crates = source_rules::checkout().join("src-tauri/crates");
    let folders = std::fs::read_dir(crates).expect("the crates are listed");
    let mut areas: Vec<String> = folders
        .map(|folder| folder.expect("a folder").path())
        .filter(|folder| {
            let manifest = std::fs::read_to_string(folder.join("Cargo.toml")).unwrap_or_default();
            manifest.lines().any(|line| line == "kind = \"area\"")
        })
        .filter_map(|folder| Some(folder.file_name()?.to_str()?.to_owned()))
        .collect();
    areas.sort();
    areas
}

/// Why the tests of two crates cut from the app build a third one below them twice, by the parts that
/// differ. `plans` has the name of each crate with the plan of its tests alone.
fn built_twice(plans: &[(String, Value)]) -> Vec<String> {
    let mut twice = Vec::new();
    for (below, _) in plans {
        let library = below.replace('-', "_");
        // Its own tests from outside build it as it ships, without a hook.
        let above = plans.iter().filter(|(of, _)| of != below);
        let builds = above.filter_map(|(of, plan)| {
            let parts = parts_of(plan, &library, "build")?;
            Some((of, parts))
        });
        let builds: Vec<_> = builds.collect();
        for pair in builds.windows(2) {
            let [(one, its), (other, others)] = pair else {
                continue;
            };
            let differs: Vec<&String> = its.symmetric_difference(others).collect();
            if !differs.is_empty() {
                twice.push(format!(
                    "the tests of `{one}` and of `{other}` each build `{below}` their own way: name one \
                     set of features under `[dev-dependencies]` in both manifests: {differs:#?}"
                ));
            }
        }
    }
    twice
}

#[test]
fn the_tests_of_the_crates_cut_from_the_app_share_one_build_of_those_below() {
    let plans: Vec<(String, Value)> = area_crates()
        .into_iter()
        .map(|name| {
            let plan = plan(&["--package", &name]);
            (name, plan)
        })
        .collect();
    let has_the_vault =
        |(_, plan): &&(String, Value)| parts_of(plan, "granted_vault", "build").is_some();
    assert!(
        plans.iter().filter(has_the_vault).count() > 1,
        "no two crates stand on the vault: this compares nothing"
    );
    let twice = built_twice(&plans);
    assert!(twice.is_empty(), "{twice:#?}");
}

#[test]
fn a_crate_that_asks_for_a_switch_less_is_named() {
    let plan = |features: &[&str]| {
        json!({ "units": [
            { "mode": "build", "target": { "name": "below" }, "features": features, "dependencies": [] },
        ] })
    };
    let plans = |last: &[&str]| {
        [
            ("above".to_owned(), plan(&["test-hooks"])),
            ("below".to_owned(), json!({ "units": [] })),
            ("beside".to_owned(), plan(last)),
        ]
    };
    assert!(built_twice(&plans(&["test-hooks"])).is_empty());
    let twice = built_twice(&plans(&[]));
    assert!(
        matches!(&twice[..], [one] if one.contains("`above` and of `beside`")),
        "{twice:?}"
    );
}
