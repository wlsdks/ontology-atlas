//! Each rule on the Rust side of a feature finds its planted fault, and what is right passes.

use std::collections::BTreeSet;

use crate::feature_folders::offences;
use crate::planted_cases::only;
use crate::shipped_source::planted;

const TOP: &str = "";
const LIGHT: &str = "operations::lamp_light";
const HOURS: &str = "operations::lamp_hours";
const SMASH: &str = "operations::lamp_smash";
const CUE: &str = "impl Operation for LampLight {} impl Cue for LampLight {}";
const FETCH: &str = "impl Operation for LampHours {} impl Fetch for LampHours {}";
const ACT: &str = "impl Operation for LampSmash {} impl Act for LampSmash {}";
const LIST: &str = "act_door::operations! { pub(crate) register for super::Needs; \
                    cue lamp_light::LampLight; fetch lamp_hours::LampHours; \
                    act lamp_smash::LampSmash; }";

/// What the rules say of the feature `lamp`, which reads a shelf of its own, with `text` added to its
/// module `place`.
fn lamp(place: &str, text: &str) -> Vec<String> {
    told(place, text, &[("lamp", "the shelf it stands on")])
}

fn told(place: &str, text: &str, elsewhere: &[(&str, &str)]) -> Vec<String> {
    let files = [
        (TOP, "use tauri::AppHandle; use crate::MAIN_WINDOW_LABEL;"),
        ("operations", LIST),
        (LIGHT, CUE),
        (HOURS, FETCH),
        (SMASH, ACT),
        ("operations::lamp_smash::pieces", ""),
        ("wording", ""),
    ];
    let mut modules = Vec::new();
    for (name, written) in files {
        let added = if name == place { text } else { "" };
        let path = ["ontology_atlas::features::lamp", name].join("::");
        let text = format!("{written} {added}");
        modules.extend(planted(path.trim_end_matches("::"), &text));
    }
    let crates = ["act_door", "atlas_contract", "lamp", "vault_edit"].map(String::from);
    offences(&modules, &BTreeSet::from(crates), elsewhere)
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
fn a_feature_that_is_a_crate_names_that_crate_alone() {
    let own = "pub(super) use ::lamp::operations; use ::lamp::reads::Reads;";
    assert_eq!(lamp("wording", own), Vec::<String>::new());
    for other in ["use vault_edit::Save;", "use ::vault_edit::Save;"] {
        only(
            &lamp("wording", other),
            "[T18] `ontology_atlas::features::lamp::wording` uses `vault_edit`",
        );
    }
}

#[test]
fn a_feature_that_is_a_crate_says_what_it_reads_and_one_that_is_gone_says_nothing() {
    let own = "pub(super) use ::lamp::operations;";
    only(
        &told("wording", own, &[]),
        "[T8] the feature `lamp` is a crate, and nothing says what it reads",
    );
    let gone = [("lamp", "a shelf"), ("clock", "the tower")];
    only(
        &told("wording", own, &gone),
        "[T8] `REACHES_ELSEWHERE` names `clock`, which is no feature",
    );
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
        let told = lamp(HOURS, changes);
        only(
            &told,
            "[T8] `ontology_atlas::features::lamp::operations::lamp_hours` changes a file",
        );
        assert!(
            told[0].contains("`pnpm operation:new -- --kind=act` asks which"),
            "{told:#?}"
        );
    }
}

#[test]
fn a_feature_changes_a_file_where_its_act_performs_and_nowhere_else() {
    let smashes = "fn smash() { std::fs::remove_file(\"lamp\"); }";
    for place in [SMASH, "operations::lamp_smash::pieces"] {
        assert_eq!(lamp(place, smashes), Vec::<String>::new(), "{place}");
    }
    let performs = |function: &str| {
        format!(
            "impl Performs<LampSmash> for Needs {{ fn {function}() {{ std::fs::remove_file(\"lamp\"); }} }}"
        )
    };
    assert_eq!(lamp(SMASH, &performs("perform")), Vec::<String>::new());
    for reads in ["offer", "look", "recorded", "claims"] {
        only(
            &lamp(SMASH, &performs(reads)),
            &format!(
                "[T8] `ontology_atlas::features::lamp::operations::lamp_smash` changes a file with `std::fs::remove_file` in `{reads}`"
            ),
        );
    }
    let asks_the_act = "fn tidy() { super::lamp_smash::smash(); }";
    only(
        &lamp(HOURS, asks_the_act),
        "[T8] `ontology_atlas::features::lamp::operations::lamp_hours` changes a file with `super::lamp_smash::smash`",
    );
    only(
        &lamp(LIGHT, asks_the_act),
        "[T8] `ontology_atlas::features::lamp::operations::lamp_light` names `lamp_smash`",
    );
}

#[test]
fn a_feature_uses_of_the_app_only_what_is_listed_for_it() {
    for (writes, named) in [
        (
            "fn tidy() { crate::vault::write_note(); }",
            "vault::write_note",
        ),
        ("use crate::vault::GrantedVault;", "vault::GrantedVault"),
        (
            "use super::super::super::super::git::commit;",
            "git::commit",
        ),
        ("fn tidy() { vault_edit::apply(); }", "vault_edit"),
    ] {
        let place = if named == "git::commit" { LIGHT } else { TOP };
        let found = lamp(place, writes);
        let wanted = format!("uses `{named}` of the app");
        assert!(
            matches!(found.as_slice(), [one] if one.starts_with("[T18]") && one.contains(&wanted)),
            "{found:#?}"
        );
    }
}

#[test]
fn a_feature_reads_the_open_folder_by_the_names_in_it() {
    let reads = "use crate::vault::{AskedVault, VaultFiles, VaultRefused}; \
                 fn read(vault: &AskedVault) { vault.files()?.read_text(\"plan.md\"); }";
    assert_eq!(told(HOURS, reads, &[]), Vec::<String>::new());
    let claims = "fn claims(vault: &crate::vault::AskedVault) { vault.claim(\"plan.md\"); }";
    assert_eq!(told(SMASH, claims, &[]), Vec::<String>::new());
    for (takes, named) in [
        (
            "fn read(vault: &AskedVault) { vault.granted(); }",
            "granted",
        ),
        (
            "fn read(vault: &AskedVault) { vault.as_named(); }",
            "as_named",
        ),
    ] {
        only(
            &told(HOURS, takes, &[]),
            &format!(
                "[T18] `ontology_atlas::features::lamp::operations::lamp_hours` asks a folder for `{named}`"
            ),
        );
    }
}

#[test]
fn a_feature_that_reaches_a_disk_by_itself_is_named_with_what_it_reads_there() {
    for (place, reaches) in [
        (HOURS, "fn read() { std::fs::read(\"hours\"); }"),
        (
            HOURS,
            "use std::fs::{self}; fn read() { fs::read(\"hours\"); }",
        ),
        (
            HOURS,
            "use std::fs::File; fn read() { File::open(\"hours\"); }",
        ),
        (
            HOURS,
            "fn read(shelf: &std::path::Path) { shelf.exists(); }",
        ),
        (
            HOURS,
            "fn read(shelf: &std::path::Path) { shelf.read_dir(); }",
        ),
        (SMASH, "fn smash() { std::fs::remove_file(\"lamp\"); }"),
        (
            "operations::lamp_smash::pieces",
            "fn one() { std::fs::metadata(\"lamp\"); }",
        ),
    ] {
        only(
            &told(place, reaches, &[]),
            &format!("[T8] `ontology_atlas::features::lamp::{place}` reaches a disk by itself"),
        );
        assert_eq!(lamp(place, reaches), Vec::<String>::new(), "{reaches}");
    }
}
