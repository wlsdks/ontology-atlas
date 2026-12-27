//! Each rule over every crate finds its planted fault, and what is right passes.

use std::collections::{BTreeMap, BTreeSet};

use crate::app_crate::{self, Lists};
use crate::front_doors;
use crate::linked_crates;
use crate::planted_cases::only;
use crate::shipped_source::planted;
use crate::tree_names::{self, File, Offender, planted_file};
use crate::tree_switches;

const NONE: [&str; 0] = [];

fn said(offenders: Vec<Offender>) -> Vec<String> {
    offenders.into_iter().map(|one| one.said).collect()
}

fn of_places(places: &[&str]) -> Vec<String> {
    let files: Vec<File> = places.iter().map(|place| planted_file(place, "")).collect();
    said(tree_names::offenders(&files))
}

#[test]
fn a_file_or_folder_named_for_a_kind_is_named() {
    only(
        &of_places(&["crates/vault-search/src/vectors/types.rs"]),
        "[R-NAME-2] `crates/vault-search/src/vectors/types.rs` is named for a kind: name it for what its types \
         describe",
    );
    for place in [
        "src/git/utils/branch.rs",
        "src/git/path_helpers.rs",
        "src/git/helpers_tests.rs",
        "src/git/v2.rs",
        "src/git/old.rs",
        "src/git/option_b.rs",
    ] {
        only(&of_places(&[place]), "[R-NAME-2]");
    }
    let right = [
        "crates/vault-edit/src/new_node.rs",
        "crates/agent-setup/src/install/node/older.rs",
        "crates/granted-vault/src/operations/generated_types_tests.rs",
        "src/words_in_common.rs",
    ];
    assert_eq!(of_places(&right), NONE);
}

#[test]
fn a_module_file_named_mod_is_named() {
    only(
        &of_places(&["src/git/mod.rs"]),
        "[R-NAME-3] new `src/git/mod.rs`: write `name.rs` beside the folder",
    );
    assert_eq!(of_places(&["src/git.rs", "src/git/model.rs"]), NONE);
}

#[test]
fn an_event_announced_by_name_is_named() {
    let of = |text: &str| said(tree_names::named_events(&planted("desk", text)));
    only(
        &of("use tauri::Emitter; fn f(app: App) { app.emit(\"x-changed\", ()); }"),
        "[R-NAME-8] `emit(\"x-changed\")` in `desk` is outside the signal hub: declare a topic in \
         `topics!`",
    );
    for text in [
        "use tauri::{App, Emitter as _}; fn f(app: App) { app.emit_to(MAIN, CHANGED, ()); }",
        "fn f(app: App) { log::info!(\"{:?}\", tauri::Emitter::emit(&app, \"x\", ())); }",
    ] {
        only(&of(text), "[R-NAME-8]");
    }
    for text in [
        "fn f(events: &mut Events) { events.emit(Body::Said(\"x\")); }",
        "use tauri::Emitter; trait Emit { fn emit(&self, status: &Status); }",
    ] {
        assert_eq!(of(text), NONE, "{text}");
    }
}

#[test]
fn a_type_named_for_a_pattern_is_named() {
    let of = |text| tree_names::type_name_offences(&[planted_file("src/a.rs", text)]);
    only(
        &of("struct SessionManager;"),
        "[R-NAME-11] `struct SessionManager` in `src/a.rs`: name what it holds or decides (an \
         owner, an actor, a table)",
    );
    for text in ["fn f() { enum FaultHandler {} }", "type WriteImpl = u8;"] {
        only(&of(text), "[R-NAME-11]");
    }
    assert_eq!(of("struct Managers; struct ServiceName;"), NONE);
}

#[test]
fn a_test_whose_name_is_no_sentence_is_named() {
    let of = |text| tree_names::test_name_offences(&[planted_file("src/a_tests.rs", text)]);
    only(
        &of("#[test] fn test_remove() {}"),
        "[R-NAME-14] test `test_remove` in `src/a_tests.rs`: name the behaviour and its condition \
         as a sentence",
    );
    for text in [
        "#[tokio::test(flavor = \"multi_thread\")] async fn removes_it() {}",
        "proptest! { #[test] fn test_any_name_is_kept(name in \".*\") {} }",
    ] {
        only(&of(text), "[R-NAME-14]");
    }
    let right = "#[test] #[ignore] fn a_removed_worktree_is_reported_gone() {}
        #[test] fn a_uid_is_a_uuid_version_4() {}
        fn test_folder() {}";
    assert_eq!(of(right), NONE);
}

#[test]
fn a_file_of_one_kind_of_line_with_another_is_named() {
    let list = "act_door::operations! { pub(crate) register for Shelf; fetch book::ShelfBook; }";
    let of = |more: &str| {
        let text = format!("use super::Shelf; {list} #[cfg(test)] mod book_tests; {more}");
        tree_names::line_offences("src/shelf/operations.rs", &text)
    };
    only(
        &of("fn title() -> u8 { 1 }"),
        "[R-NAME-17] `src/shelf/operations.rs` holds a function body: it lists operations, put the \
         logic in `operations/<name>.rs`",
    );
    only(
        &of("fn register(c: &mut C) { c.fetch::<Book>(1); }"),
        "[R-NAME-17]",
    );
    only(&of("struct Book;"), "[R-NAME-17]");
    let root = |text| tree_names::line_offences("crates/x/src/lib.rs", text);
    only(&root("mod book; const A: u8 = 1;"), "[R-NAME-17]");
    let ports = |text| tree_names::line_offences("crates/x/src/ports.rs", text);
    only(&ports("trait Clock {} struct SystemClock;"), "[R-NAME-17]");

    assert_eq!(ports("use std::time::Instant; pub trait Clock {}"), NONE);
    let spelled = "atlas_contract::spelled_before_the_rules!(input: a::B;);";
    assert_eq!(of(spelled), NONE);
    assert_eq!(root("mod book; pub use book::Shelf;"), NONE);
}

#[test]
fn a_lint_switched_off_for_ever_or_without_a_reason_is_named() {
    let of = |text| {
        said(tree_switches::lint_offenders(&planted_file(
            "src/a.rs", text,
        )))
    };
    only(
        &of("#[allow(dead_code)] fn f() {}"),
        "[R-LINT-2] `src/a.rs` holds `allow(dead_code)`: use `#[expect(…, reason = \"…\")]`",
    );
    for text in [
        "#![allow(clippy::panic, reason = \"a test\")]",
        "#![cfg_attr(windows, allow(dead_code, unused_imports))]",
        "#[expect(dead_code)] fn f() {}",
        "fn f() { quiet!(#[allow(unused_mut)] let mut a = 1;); }",
    ] {
        only(&of(text), "[R-LINT-2]");
    }
    let right = "#[expect(dead_code, reason = \"a build reads it\")]
        #[cfg_attr(test, expect(unused, reason = \"it is\"))]
        /// `#[allow(dead_code)]` is refused.
        fn allow() {}";
    assert_eq!(of(right), NONE);
}

#[test]
fn a_feature_off_the_list_is_named() {
    let of = |text: &str| {
        tree_switches::undeclared_features("x", &text.parse().expect("a planted manifest"))
    };
    only(
        &of("[features]\nfast-path = []"),
        "[R-FLAG-1] feature `fast-path` in crate `x` is not on the list: wire the code at the \
         root, or remove it",
    );
    only(
        &of("[dependencies]\nrayon = { version = \"1\", optional = true }"),
        "[R-FLAG-1] feature `rayon`",
    );
    let right = "[features]\ntypescript = [\"dep:ts-rs\"]\ntest-hooks = []
        [dependencies]\nts-rs = { version = \"12\", optional = true }";
    assert_eq!(of(right), NONE);
}

#[test]
fn a_variable_nobody_listed_is_named() {
    let listed = [("HOME", "the home folder"), ("desk", "a lookup")];
    let of = |text: &str| {
        let mut read = tree_switches::variables_read(&planted("desk", text));
        for (name, _) in listed {
            read.entry(name.to_string()).or_default();
        }
        tree_switches::variable_offences(&read, &listed)
    };
    only(
        &of("fn f() { std::env::var(\"X\"); }"),
        "[R-FLAG-2] `std::env::var(\"X\")` in `desk` is not on the list: add it with its purpose, \
         or pass the value in",
    );
    for text in [
        "const SWITCH: &str = \"FAST\"; fn f() { matches!(env::var_os(SWITCH), Some(_)); }",
        "const TREE: Option<&str> = option_env!(\"BUILD_TREE\");",
        "fn f() { given(\"FAST\"); } fn given(name: &str) { std::env::var(name); }",
        "#[cfg(windows)] fn f() { std::env::var(if a { \"HOME\" } else { \"HOMEDRIVE\" }); }",
    ] {
        only(&of(text), "[R-FLAG-2]");
    }
    for text in [
        "fn f() { std::env::var_os(\"HOME\"); std::env::vars_os(); }",
        "fn f() { env!(\"CARGO_PKG_VERSION\"); }",
        "#[cfg(test)] mod tests { fn f() { std::env::var(\"X\"); } }",
        "fn f(var: impl Fn(&str)) { say(\"FAST\"); }",
    ] {
        assert_eq!(of(text), NONE, "{text}");
    }
    let whole = tree_switches::variables_read(&planted("shelf", "fn f() { std::env::vars(); }"));
    only(
        &tree_switches::variable_offences(&whole, &[]),
        "[R-FLAG-2] `std::env::var(\"shelf\")`",
    );
    only(
        &tree_switches::variable_offences(&BTreeMap::new(), &listed[..1]),
        "[R-FLAG-2] nothing reads `HOME`: take it off the list",
    );
}

#[test]
fn a_test_of_one_module_from_outside_is_named() {
    let of = |test: File, more: &[&str]| {
        let mut files = vec![test];
        files.extend(more.iter().map(|place| planted_file(place, "")));
        let mut said = said(tree_names::offenders(&files));
        said.retain(|one| one.starts_with("[R-TEST-10]"));
        said
    };
    let test = || planted_file("crates/x/tests/ports.rs", "");
    only(
        &of(test(), &["crates/x/src/ports.rs"]),
        "[R-TEST-10] `crates/x/tests/ports.rs` tests one module from outside: move it beside the \
         module",
    );
    only(
        &of(test(), &["crates/x/src/in/ports/mod.rs"]),
        "[R-TEST-10]",
    );

    assert_eq!(of(test(), &["crates/y/src/ports.rs"]), NONE);
    let whole = planted_file("crates/x/tests/catalogue.rs", "");
    assert_eq!(of(whole, &["crates/x/src/ports.rs"]), NONE);
    let starts = "const PROGRAM: &str = env!(\"CARGO_BIN_EXE_x\");";
    let starts = planted_file("crates/x/tests/ports.rs", starts);
    assert_eq!(of(starts, &["crates/x/src/ports.rs"]), NONE);
}

#[test]
fn a_golden_with_its_own_switch_or_no_command_is_named() {
    let of = |switch: &str, failure: &str| {
        let text = format!(
            "const SWITCH: &str = \"{switch}\";
             const COMMAND: &str = \"cargo test -p x\";
             #[test]
             fn the_golden_is_what_rust_writes() {{
                 if std::env::var_os(SWITCH).is_some() {{ write(); }}
                 assert!(same, \"{failure}\");
             }}"
        );
        let files = [planted_file("src/a_tests.rs", &text)];
        said(tree_switches::golden_offenders(&files))
    };
    let told = "it differs: run `{SWITCH}=1 {COMMAND}`";
    only(
        &of("ATLAS_WRITE_GOLDENS", "it differs"),
        "[R-TEST-11] this golden's failure does not name its rewrite command: `src/a_tests.rs`",
    );
    only(
        &of("ATLAS_WRITE_GOLDENS", "rerun with {SWITCH}=1"),
        "[R-TEST-11] this golden's failure",
    );
    only(
        &of("SHELF_WRITE_BINDINGS", told),
        "[R-TEST-11] `SHELF_WRITE_BINDINGS` in `src/a_tests.rs` rewrites a golden",
    );
    assert_eq!(of("ATLAS_WRITE_GOLDENS", told), NONE);
    assert_eq!(of("ATLAS_PLAYS_THE_SERVER", "it differs"), NONE);
}

#[test]
fn a_listed_offender_passes_and_one_that_is_gone_is_named() {
    let found = |place| tree_names::offenders(&[planted_file(place, "")]);
    let holding = |place| Lists {
        tree: app_crate::listed(&found(place)),
        ..Lists::default()
    };
    let committed = holding("src/git/mod.rs");
    let same = found("src/git/mod.rs");
    assert_eq!(app_crate::tree_offences(&committed, &same), NONE);
    only(
        &app_crate::tree_offences(&committed, &[]),
        "[R-NAME-3] on `mod_files` and no longer an offender: src/git/mod.rs: run",
    );
    let lowered = committed.shared_with(&holding("src/harness_source/mod.rs"));
    assert!(lowered.tree["mod_files"].is_empty(), "a list never grows");
}

#[test]
fn a_second_http_client_is_refused_and_its_headers_are_not() {
    let of = |place: &str, text: &str| front_doors::second_clients(&[planted_file(place, text)]);
    for text in [
        "fn f() { reqwest::blocking::get(url) }",
        "use reqwest::{Client, header::HeaderMap};",
        "use reqwest as wire;",
        "#[cfg(test)] mod tests { fn f() { ::reqwest::Client::new() } }",
    ] {
        only(
            &of("src/app_shell/app_log.rs", text),
            "[T24] `src/app_shell/app_log.rs` names `reqwest`",
        );
    }
    let headers =
        "use reqwest::header::{HeaderMap, LOCATION}; fn f() { reqwest::header::HeaderMap::new() }";
    assert_eq!(of("src/app_shell/deep_link.rs", headers), NONE);
    assert_eq!(
        of("crates/model-calls/src/http.rs", "use reqwest::Client;"),
        NONE
    );
    let builder = "const _: fn(reqwest::ClientBuilder) = |_| {};";
    assert_eq!(of("src/app_shell/update_install.rs", builder), NONE);
    for (place, text) in [
        ("src/app_shell/update_install.rs", "use reqwest::Client;"),
        ("src/app_shell/update_offer.rs", builder),
        ("src/lib.rs", builder),
        ("crates/turn-engine/src/lib.rs", "use reqwest::Client;"),
    ] {
        only(
            &of(place, text),
            &format!("[T24] `{place}` names `reqwest`"),
        );
    }
}

#[test]
fn a_crate_takes_of_the_model_calls_what_its_line_names() {
    let of = |place: &str, text: &str| front_doors::past_its_line(&[planted_file(place, text)]);
    let (vault, review) = (
        "crates/vault-search/src/vectors.rs",
        "crates/git-history/src/briefing.rs",
    );
    let whole = "model_calls under another name or whole";
    for (place, text, taken) in [
        (
            vault,
            "fn f() { ::model_calls::secrets::read_secret(\"openai\") }",
            "model_calls::secrets",
        ),
        (review, "use model_calls::secrets;", "model_calls::secrets"),
        (
            "crates/agent-setup/src/connectors.rs",
            "use model_calls::requests::registry;",
            "model_calls::requests::registry",
        ),
        (
            review,
            "use granted_vault::model_calls::meaning;",
            "granted_vault::model_calls::meaning",
        ),
        (vault, "use model_calls as calls;", whole),
        (vault, "use model_calls::*;", whole),
    ] {
        only(&of(place, text), &format!("[T24] `{place}` takes `{taken}"));
    }
    let on_its_line = "use model_calls::meaning::{EmbedError, RunEnd};";
    assert_eq!(of(vault, on_its_line), NONE);
    let its_own = "use model_calls::secrets::KEYS_STAND_IN;";
    assert_eq!(of("crates/model-calls/tests/keys.rs", its_own), NONE);
}

/// A root of the app that lends as `src/lib.rs` does.
const LENDS: &str =
    "use agent_talk::opening; use ::agent_setup::connectors; use granted_vault as vault;
    use vault_agent::llm; use ::vault_screens::open_vault; use ::workarounds;
    use git_calls::repo::find_repo_root; use machine_calls::home; mod app_shell;";

fn areas() -> BTreeSet<String> {
    let names = [
        "agent_setup",
        "agent_talk",
        "automations",
        "connected_code",
        "document_recheck",
        "git_calls",
        "git_review",
        "granted_vault",
        "gray_area",
        "model_calls",
        "vault_agent",
        "vault_screens",
        "work_screen",
        "workarounds",
    ];
    names.map(String::from).into()
}

#[test]
fn what_the_root_takes_for_itself_no_other_file_names() {
    let root = "use ::agent_setup::{isolation, detection};\nuse granted_vault as vault;";
    let of =
        |place: &str, text: &str| front_doors::beside_the_root(&[planted_file(place, text)], root);
    for text in [
        "fn f() { crate::isolation::end_copy() }",
        "use crate::detection::search_path;",
        "use super::super::isolation::{self, end_copy};",
    ] {
        assert_eq!(of("src/app_shell/tray.rs", text).len(), 1, "{text}");
        assert_eq!(of("src/lib.rs", text), NONE);
    }
    for text in [
        "fn f() { crate::vault::detection::initialize() }",
        "mod detection; fn f() { detection::now() }",
        "fn f() { crate::app_shell::detection::now() }",
    ] {
        assert_eq!(of("src/app_shell/tray.rs", text), NONE, "{text}");
    }
}

#[test]
fn a_command_named_past_a_front_door_is_refused() {
    let lent = front_doors::lent(LENDS, &areas());
    let names = [
        "connectors",
        "find_repo_root",
        "llm",
        "open_vault",
        "opening",
        "vault",
        "workarounds",
    ];
    assert_eq!(lent, names.map(String::from).into());
    let of = |place: &str, text: &str| front_doors::offences(&[planted_file(place, text)], &lent);
    for (text, past) in [
        (
            "fn f() { crate::vault::commands::pick_vault_directory(app) }",
            "vault::commands",
        ),
        (
            "use crate::vault::{commands, GrantedVault};",
            "vault::commands",
        ),
        (
            "use crate::vault; fn f() { vault::commands::pick_vault_directory(app) }",
            "vault::commands",
        ),
        (
            "#[cfg(test)] mod tests { fn f() { json!(crate::vault::commands::pick()) } }",
            "vault::commands",
        ),
        ("use crate::llm::commands::registry;", "llm::commands"),
        (
            "use crate::vault::{GrantedVault, operations::register};",
            "vault::operations",
        ),
        ("fn f(at: crate::vault::reads::Reads) {}", "vault::reads"),
        (
            "fn f() { crate::vault::launch::grant_launch_vault_root(root) }",
            "vault::launch",
        ),
        (
            "use crate::open_vault::commands::open_vault_start;",
            "open_vault::commands",
        ),
        (
            "use crate::opening::operations::register;",
            "opening::operations",
        ),
        (
            "use crate::workarounds::operations;",
            "workarounds::operations",
        ),
    ] {
        only(
            &of("src/app_shell/app_log.rs", text),
            &format!("[T24] `src/app_shell/app_log.rs` names `{past}`: only `lib.rs` does"),
        );
    }
    for (text, door) in [
        (
            "use crate::vault as folders; fn f() { folders::commands::read(x) }",
            "vault",
        ),
        ("fn f() { use crate::{vault as v, llm}; }", "vault"),
        ("use crate::llm::{self as model};", "llm"),
        ("use crate::open_vault::*;", "open_vault"),
        ("use super::super::vault as folders;", "vault"),
        ("use crate::connectors::*;", "connectors"),
    ] {
        for place in ["src/app_shell/app_log.rs", "src/lib.rs"] {
            only(
                &of(place, text),
                &format!("[T24] `{place}` takes `{door}` under another name or whole"),
            );
        }
    }
    let by_the_root = "fn f() { tauri::generate_handler![vault::commands::pick] }";
    assert_eq!(of("src/lib.rs", by_the_root), NONE);
    for fine in [
        "use crate::vault::initialize_undo_store as begin;",
        "use crate::find_repo_root; use crate::vault::vectors::commands;",
        "use crate::compositions::work_changes::reads::Reads;",
    ] {
        assert_eq!(of("src/app_shell/deep_link.rs", fine), NONE);
    }
}

#[test]
fn the_root_alone_names_a_crate_cut_from_the_app() {
    let areas = areas();
    let of =
        |place: &str, text: &str| front_doors::past_the_root(&[planted_file(place, text)], &areas);
    for library in &areas {
        for text in [
            format!("use {library}::commands::one;"),
            format!("use ::{library}::commands::one;"),
            format!("use {library} as other;"),
            format!("use {library}::*;"),
            format!("fn f() {{ ::{library}::inner::one(p); }}"),
            format!("#[cfg(test)] mod tests {{ use {library}::inner; }}"),
        ] {
            for place in ["src/app_shell/app_log.rs", "src/act_crash_tests.rs"] {
                only(
                    &of(place, &text),
                    &format!("[T24] `{place}` names `{library}`"),
                );
            }
            assert_eq!(of("src/lib.rs", &text), NONE);
            assert_eq!(of("crates/work-screen/src/lib.rs", &text), NONE);
            assert_eq!(of(&format!("src/features/{library}.rs"), &text), NONE);
            let another = "src/features/lamp.rs";
            only(
                &of(another, &text),
                &format!("[T24] `{another}` names `{library}`"),
            );
        }
    }
    let lent = "use crate::workarounds::fix_worktree::located; use crate::opening::first::Opens;";
    assert_eq!(of("src/app_shell/app_log.rs", lent), NONE);
    let counted = "fn f(git_calls: usize) -> usize { git_calls }";
    assert_eq!(of("src/app_shell/app_log.rs", counted), NONE);
}

#[test]
fn another_crate_asks_of_the_vault_what_is_not_there_for_the_root() {
    let of = |place: &str, text: &str| front_doors::past_the_vault(&[planted_file(place, text)]);
    let chat = "crates/model-calls/src/chat.rs";
    for text in [
        "use granted_vault::launch::grant_launch_vault_root;",
        "use granted_vault::{GrantedVault, commands};",
        "use granted_vault as folders;",
    ] {
        only(
            &of(chat, text),
            &format!("[T24] `{chat}` goes past the door of `granted_vault`"),
        );
    }
    let through_the_door = "use granted_vault::{GrantedVault, SaveOver};";
    assert_eq!(of(chat, through_the_door), NONE);
    let its_own = "use granted_vault::launch::GRANTS_STAND_IN;";
    assert_eq!(of("crates/granted-vault/tests/asks.rs", its_own), NONE);
}

#[test]
fn a_linked_crate_that_nothing_names_is_refused() {
    let linked = ["lamp-light".to_string()].into();
    let lit = planted_file("src/lamp.rs", "fn on() { lamp_light::shine() }");
    assert_eq!(linked_crates::offences(&linked, &[lit]), NONE);
    let in_a_comment = planted_file("src/lamp.rs", "/// By lamp_light.\nfn on() {}");
    let elsewhere = planted_file("crates/lamp/src/lib.rs", "use lamp_light::shine;");
    only(
        &linked_crates::offences(&linked, &[in_a_comment, elsewhere]),
        "[T25] nothing in `src/` names the crate `lamp-light`: take it out of",
    );
}
