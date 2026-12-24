//! Each rule on the Rust side of a feature finds its planted fault, and what is right passes.

use std::collections::BTreeSet;

use crate::feature_folders::offences;
use crate::planted_cases::only;
use crate::shipped_source::planted;

const TOP: &str = "";
const LIGHT: &str = "operations::lamp_light";
const HOURS: &str = "operations::lamp_hours";
const CUE: &str = "impl Operation for LampLight {} impl Cue for LampLight {}";
const FETCH: &str = "impl Operation for LampHours {} impl Fetch for LampHours {}";
const LIST: &str = "act_door::operations! { pub(crate) register for super::Needs; \
                    cue lamp_light::LampLight; fetch lamp_hours::LampHours; }";

/// What the rules say of the feature `lamp` with `text` added to its module `place`.
fn lamp(place: &str, text: &str) -> Vec<String> {
    let files = [
        (TOP, "use tauri::AppHandle; use crate::MAIN_WINDOW_LABEL;"),
        ("operations", LIST),
        (LIGHT, CUE),
        (HOURS, FETCH),
        ("wording", ""),
    ];
    let mut modules = Vec::new();
    for (name, written) in files {
        let added = if name == place { text } else { "" };
        let path = ["ontology_atlas::features::lamp", name].join("::");
        let text = format!("{written} {added}");
        modules.extend(planted(path.trim_end_matches("::"), &text));
    }
    let crates = ["act_door", "atlas_contract", "vault_edit"].map(String::from);
    offences(&modules, &BTreeSet::from(crates))
}

#[test]
fn a_feature_names_no_other() {
    let own = "use super::Needs; use crate::features::lamp::Lamp; use atlas_contract::Cue;";
    assert_eq!(lamp("wording", own), Vec::<String>::new());
    for other in [
        "use super::super::clock::Clock;",
        "use crate::features::clock::Clock;",
    ] {
        only(
            &lamp("wording", other),
            "[T18] `ontology_atlas::features::lamp::wording` names the feature `clock`",
        );
    }
}

#[test]
fn what_a_cue_reaches_behind_the_needs_of_its_feature_changes_nothing() {
    let tidies = "impl Needs { fn tidy(&self) { std::fs::remove_file(\"shelf\"); } }";
    only(
        &lamp(TOP, tidies),
        "[T8] `ontology_atlas::features::lamp` names `fs`",
    );
    let runs = "use std::process::Command; fn tidy() { Command::new(\"rm\").spawn(); }";
    only(
        &lamp("wording", runs),
        "[T8] `ontology_atlas::features::lamp::wording` names `process`",
    );
    let asks_the_reader = "fn tidy(&self) { super::lamp_hours::read(); }";
    only(
        &lamp(LIGHT, asks_the_reader),
        "[T8] `ontology_atlas::features::lamp::operations::lamp_light` names `lamp_hours`",
    );
}

#[test]
fn a_fetch_may_read_a_disk_and_changes_none() {
    assert_eq!(
        lamp(HOURS, "fn read() { std::fs::read(\"hours\"); }"),
        Vec::<String>::new()
    );
    for changes in [
        "fn tidy() { std::fs::remove_file(\"hours\"); }",
        "use std::fs::{self, read}; fn tidy() { fs::write(\"hours\", \"\"); }",
        "use std::fs::File; fn tidy() { File::create(\"hours\"); }",
        "fn tidy() { std::fs::OpenOptions::new(); }",
    ] {
        only(
            &lamp(HOURS, changes),
            "[T8] `ontology_atlas::features::lamp::operations::lamp_hours` changes a file",
        );
    }
}

#[test]
fn a_feature_uses_of_the_app_only_what_is_listed_for_it() {
    for (writes, named) in [
        ("fn tidy() { crate::vault::write_note(); }", "vault"),
        ("use super::super::super::super::git::commit;", "git"),
        ("fn tidy() { vault_edit::apply(); }", "vault_edit"),
    ] {
        let place = if named == "git" { LIGHT } else { TOP };
        let found = lamp(place, writes);
        let wanted = format!("uses `{named}` of the app");
        assert!(
            matches!(found.as_slice(), [one] if one.starts_with("[T18]") && one.contains(&wanted)),
            "{found:#?}"
        );
    }
}
