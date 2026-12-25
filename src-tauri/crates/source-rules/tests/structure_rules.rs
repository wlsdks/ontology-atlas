//! What keeps the catalogue and the app crate in shape, read from the Rust the app ships
//! (`docs/architecture/ai-extension.md` 6, `docs/architecture/quality-and-budgets.md` 4 and 6):
//! T1 to T4, T6, T8 and I3 of every operation, T16 to T18, T20, T24, T25 and R11 of the app crate, R-LIFE-6 of every
//! shipped crate, which types cross without `#[wire(…)]` (R-SER-1), and the ratchets R1 and R4,
//! whose lists are `src-tauri/shrinking-lists.toml`. And over every crate, its tests included, the
//! rules on names, lints, features and variables (`tree_names.rs`, `tree_switches.rs`).
//!
//! It does not see:
//! - an operation's name in a test: a wrong one fails that test;
//! - an edge that only a test makes, or anything the root lends by a `*`;
//! - an edge spelled by a macro another module defines;
//! - `Child::kill`: the standard library sends nothing once the child is collected.

#![expect(
    clippy::disallowed_methods,
    clippy::indexing_slicing,
    clippy::panic,
    reason = "this test reads the shipped source, which is no vault; a helper outside a test may fail it"
)]

#[path = "structure_rules/app_crate.rs"]
mod app_crate;
#[path = "structure_rules/feature_cases.rs"]
mod feature_cases;
#[path = "structure_rules/feature_folders.rs"]
mod feature_folders;
#[path = "structure_rules/front_doors.rs"]
mod front_doors;
#[path = "structure_rules/inputs.rs"]
mod inputs;
#[path = "structure_rules/lines_afterwards.rs"]
mod lines_afterwards;
#[path = "structure_rules/linked_crates.rs"]
mod linked_crates;
#[path = "structure_rules/machine_reads.rs"]
mod machine_reads;
#[path = "structure_rules/marks.rs"]
mod marks;
#[path = "app_files_inventory/names_in_use.rs"]
mod names_in_use;
#[path = "structure_rules/operations.rs"]
mod operations;
#[path = "structure_rules/planted_cases.rs"]
mod planted_cases;
#[path = "structure_rules/service_crates.rs"]
mod service_crates;
#[path = "app_files_inventory/shipped_source.rs"]
mod shipped_source;
#[path = "structure_rules/tree_cases.rs"]
mod tree_cases;
#[path = "structure_rules/tree_names.rs"]
mod tree_names;
#[path = "structure_rules/tree_switches.rs"]
mod tree_switches;
#[path = "structure_rules/turns.rs"]
mod turns;
#[path = "structure_rules/variables.rs"]
mod variables;
#[path = "structure_rules/waits.rs"]
mod waits;
#[path = "structure_rules/wire_types.rs"]
mod wire_types;
#[path = "structure_rules/words.rs"]
mod words;

use std::path::PathBuf;

use app_crate::Lists;

#[test]
fn a_service_crate_is_closed_and_a_port_has_one_fake() {
    let services = service_crates::folders(&workspace(), "service");
    assert!(!services.is_empty(), "none was read");
    let of_service = |(name, folder): &(String, PathBuf)| service_crates::offences(name, folder);
    let mut offences: Vec<String> = services.iter().flat_map(of_service).collect();
    for file in service_crates::all_files(&workspace()) {
        let place = file.to_string_lossy().replace('\\', "/");
        let text = std::fs::read_to_string(&file).expect("a file is text");
        offences.extend(service_crates::fake_offences(&place, &text));
    }
    assert!(offences.is_empty(), "{}", offences.join("\n"));
}

fn workspace() -> PathBuf {
    source_rules::checkout().join("src-tauri")
}

#[test]
fn every_crate_keeps_to_one_kind_of_line_and_reads_only_listed_switches() {
    let mut offences = tree_names::one_kind_of_line_offences(&workspace());
    let crates = shipped_source::workspace_crates(&workspace());
    offences.extend(tree_switches::feature_offences(&crates));
    let mut modules = shipped_source::read_crates(crates.clone()).modules;
    for (name, folder) in &crates {
        modules.extend(tree_switches::other_roots(name, folder));
    }
    let read = tree_switches::variables_read(&modules);
    offences.extend(tree_switches::variable_offences(&read, &variables::LISTED));
    assert!(offences.is_empty(), "{}", offences.join("\n"));
}

/// What the rules on every file refuse outright, and what they refuse unless it is listed.
fn tree_offenders() -> (Vec<String>, Vec<tree_names::Offender>) {
    let files = tree_names::files(&workspace());
    let mut misnamed = tree_names::type_name_offences(&files);
    misnamed.extend(tree_names::test_name_offences(&files));
    let areas = service_crates::folders(&workspace(), "area").into_iter();
    let areas = areas.map(|(name, _)| name.replace('-', "_")).collect();
    let root = std::fs::read_to_string(workspace().join(front_doors::ROOT)).expect("the root");
    let lent = front_doors::lent(&root, &areas);
    assert!(lent.contains("vault"), "the root lends {lent:?}");
    misnamed.extend(front_doors::offences(&files, &lent));
    misnamed.extend(front_doors::beside_the_root(&files, &root));
    misnamed.extend(front_doors::second_clients(&files));
    misnamed.extend(front_doors::past_its_line(&files));
    misnamed.extend(front_doors::past_the_vault(&files));
    misnamed.extend(front_doors::past_the_root(&files, &areas));
    let linked = shipped_source::linked_by(&shipped_source::manifest(&workspace()));
    misnamed.extend(linked_crates::offences(&linked, &files));
    let mut offenders = tree_names::offenders(&files);
    offenders.extend(files.iter().flat_map(tree_switches::lint_offenders));
    offenders.extend(tree_switches::golden_offenders(&files));
    (misnamed, offenders)
}

#[test]
fn every_operation_is_listed_and_named_and_the_app_crate_only_shrinks() {
    // Every file is parsed for these rules, beside the shipped source, which takes as long.
    let tree = std::thread::spawn(tree_offenders);
    let source = shipped_source::read(&workspace());
    assert!(source.files > 1_000, "only {} files read", source.files);
    let file = workspace().join("shrinking-lists.toml");
    let text = std::fs::read_to_string(&file)
        .expect("the lists")
        .replace("\r\n", "\n");
    let mut committed = Lists::read(&text);
    let files = operations::files(&workspace());
    let (names, mut offences) =
        operations::offences(&files, &source.modules, &committed.kept_names);
    assert!(!names.is_empty() && !files.is_empty(), "no operation read");

    let crates = source.crates.keys().cloned().collect();
    let mut app = app_crate::read(&source.modules, &crates);
    offences.extend(feature_folders::offences(
        &source.modules,
        &crates,
        &feature_folders::REACHES_ELSEWHERE,
    ));
    assert!(!app.now.shell_commands.is_empty(), "no handler list read");
    app.now.kept_names = names
        .union(&app.now.commands)
        .filter(|name| operations::naming_fault(name).is_some())
        .cloned()
        .collect();
    offences.extend(inputs::offences(&source.modules));
    offences.extend(wire_types::offences(&source.modules));
    let (before_the_rules, unread) = wire_types::before_the_rules(&source.modules);
    app.now.spelled_before_the_rules = before_the_rules;
    offences.extend(unread);
    offences.extend(app.misplaced);
    offences.extend(machine_reads::offences(&source.modules));
    offences.extend(turns::offences(&source.modules));
    offences.extend(turns::second_rights(&source.modules));
    offences.extend(lines_afterwards::offences(&source.modules));
    app.now.unowned_reads = machine_reads::unowned_reads(&source.modules);
    let areas = service_crates::folders(&workspace(), "area").into_iter();
    let areas: Vec<String> = areas.map(|(name, _)| name.replace('-', "_")).collect();
    app.now.waits = waits::left(&source.modules, &areas);
    offences.extend(service_crates::port_name_offences(&source.modules));
    let (misnamed, mut offenders) = tree.join().expect("the tree is read");
    offences.extend(misnamed);
    offenders.extend(tree_names::named_events(&source.modules));
    app.now.tree = app_crate::listed(&offenders);
    assert!(
        !app.now.unowned_reads.is_empty(),
        "no read of the machine found"
    );
    if std::env::var_os("ATLAS_LOWER_LISTS").is_some() {
        committed = committed.shared_with(&app.now);
        let head: String = text
            .lines()
            .take_while(|line| line.starts_with('#'))
            .fold(String::new(), |head, line| head + line + "\n");
        std::fs::write(&file, committed.text(&head)).expect("the lists are written");
    }
    offences.extend(app_crate::list_offences(&committed, &app.now));
    offences.extend(app_crate::tree_offences(&committed, &offenders));
    assert!(offences.is_empty(), "{}", offences.join("\n"));
    println!("{} operations; {}", names.len(), committed.counts());
}
