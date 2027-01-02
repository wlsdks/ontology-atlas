//! A family crate reaches the disk only through `confined-files` and runs `git` only through
//! `hardened-git`. Two checks hold that, and neither reads source text:
//!
//! 1. Dependencies: every family crate states in its own manifest, as `stands_on` under
//!    `[package.metadata.atlas]`, which of its dependencies reach outside the program or are
//!    another rule crate (`stands_on_offences`). A crate from outside the workspace that is not on
//!    `PLAIN` below (`walkdir`, `tokio`, `rustix`) counts as one that does, and so does a workspace
//!    crate that itself states one, so the way to the disk is stated at each step. The rest of
//!    `[dependencies]` needs no second line. The tool server, a program, states what it reaches at
//!    any depth. `pnpm review:facts` names each line that joined a crate's statement.
//! 2. The standard library: each family crate's `clippy.toml` is `family_clippy.toml`, which
//!    disallows the entry points of `std::fs` and `std::process`. Clippy resolves the item, so
//!    an alias, a macro expansion, a `#[path]` module or a raw string cannot hide a use. A
//!    planted crate holding each of those is linted here to prove the file can fail.
//!
//!    Each crate keeps a copy: Clippy reads the nearest file above a crate, so one file in `crates/`
//!    would hide the app's own from the area crates beside it.
//!
//! 3. Who may depend on whom: every workspace crate states its kind and its domain under
//!    `[package.metadata.atlas]` in its manifest, and an edge between two workspace crates goes
//!    only where its two kinds allow (`structure_offences`). The same answer of `cargo metadata`
//!    writes the register of crates and routes, `docs/.generated/crates-and-routes.md`, which a hand
//!    edit fails (`the_register_of_crates_and_routes_is_generated`).
//!
//!    A crate of the kind `area` is code that left the app crate whole, along the edges it had there.
//!    It has no list and no `clippy.toml`: Clippy then reads the app's own, one folder up, so what the
//!    app refuses stays refused.
//!
//!    Which area crate stands on which other one is a list, `area_edges` of `shrinking-lists.toml`, that
//!    names the edges of the crates still to leave too, so it only shrinks (`area_edge_offences`).
//!
//! 4. Every workspace crate is named for what it owns (R-NAME-1) and takes its lints from the
//!    workspace (R-LINT-1).

#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "the test reads the workspace and starts Cargo and Clippy on planted crates"
)]

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use serde_json::{Value, json};

/// Crates that may name the standard library's disk and process items: the two this rule
/// protects, the app's index crate, which carries its own confinement
/// (`vault-index/src/confine.rs`), the undo store, which reads the vault and writes only its
/// own folder in the app's data, and the `site-data` program, which reads only its standard input
/// and the font file its caller names, which only the site build and the tests run, and the one
/// place that lists and signals processes, and the one that runs the person's shells, whose folder
/// and program come from Rust, and the door, which keeps the local socket an agent calls the app by, and
/// the relay of an agent's hook, which opens the socket of its run's folder and notes there what was missed,
/// and the one that holds the terminals of a closed Atlas, which starts itself and keeps a socket for the next.
const OWNERS: [&str; 10] = [
    "agent-undo",
    "confined-files",
    "hardened-git",
    "held-terminals",
    "hook-relay",
    "machine-calls",
    "site-data",
    "terminal-host",
    "turn-door",
    "vault-index",
];

/// The app itself, which is not a family crate.
const APP: &str = "ontology-atlas";

/// The crates from outside the workspace that open no file, start no program or thread, send nothing
/// and read no clock or chance: any family crate may take one. A new one is reviewed here or stated by
/// the crate that takes it. What a listed one can still reach (`quick-xml`'s `from_file`) is
/// `family_clippy.toml`'s to refuse.
const PLAIN: [&str; 37] = [
    "base64",
    "icu_collator",
    "icu_collections",
    "icu_locale_core",
    "icu_normalizer",
    "icu_properties",
    "icu_provider",
    "indexmap",
    "libm",
    "memchr",
    "miniz_oxide",
    "proc-macro2",
    "pulldown-cmark",
    "quick-xml",
    "quote",
    "regex",
    "ryu-js",
    "saphyr",
    "saphyr-parser",
    "serde",
    "serde_json",
    "sha2",
    "similar",
    "strsim",
    "syn",
    "thiserror",
    "tree-sitter",
    "tree-sitter-go",
    "tree-sitter-java",
    "tree-sitter-javascript",
    "tree-sitter-kotlin-ng",
    "tree-sitter-python",
    "tree-sitter-rust",
    "tree-sitter-typescript",
    "ts-rs",
    "url",
    "zerovec",
];

/// What a crate never takes, though others may, and why.
const NEVER: [(&str, &str, &str); 2] = [
    (
        "machine-facts",
        "serde",
        "what it holds names the person's folders and is never serialized as it is",
    ),
    (
        "machine-facts",
        "serde_json",
        "what it holds names the person's folders and is never serialized as it is",
    ),
];

const CANONICAL_CLIPPY: &str = include_str!("family_clippy.toml");

/// The lines `mcp-server` adds to `disallowed-methods`: a vault is written only through a permit.
const MCP_SERVER_EXTRA: &str = include_str!("mcp_server_clippy_extra.toml");

/// The lines a service crate adds: to `disallowed-methods`, and to `disallowed-types`.
const SERVICE_EXTRA: &str = include_str!("service_clippy_extra.toml");
const SERVICE_TYPES_EXTRA: &str = include_str!("service_clippy_types_extra.toml");

/// What a crate's own file adds to the shared one.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Extra {
    Nothing,
    /// `mcp-server`: the permit lines.
    Permit,
    /// A service crate: the lines that keep its waiting, its clock and its state in `actor-kit`.
    Service,
}

impl Extra {
    fn of(name: &str, kind: &str) -> Self {
        match (name, kind) {
            ("mcp-server", _) => Self::Permit,
            (_, "service") => Self::Service,
            _ => Self::Nothing,
        }
    }
}

/// The clippy file a family crate carries: the shared one, with its extra lines at the end of each
/// list they belong to. The files are read as checked out, whatever their line ends.
fn clippy_for(extra: Extra, canonical: &str) -> String {
    let canonical = lf_line_ends(canonical);
    let (types, methods) = match extra {
        Extra::Nothing => return canonical,
        Extra::Permit => ("", MCP_SERVER_EXTRA),
        Extra::Service => (SERVICE_TYPES_EXTRA, SERVICE_EXTRA),
    };
    let (type_list, method_list) = canonical
        .split_once("]\n\ndisallowed-methods")
        .expect("the types come first");
    let method_list = method_list.strip_suffix("]\n").expect("the methods end it");
    format!(
        "{type_list}{}]\n\ndisallowed-methods{method_list}{}]\n",
        lf_line_ends(types),
        lf_line_ends(methods)
    )
}

/// `text` with CRLF line ends written LF, so a Windows checkout compares as the committed bytes.
fn lf_line_ends(text: &str) -> String {
    text.replace("\r\n", "\n")
}

/// A clippy report with Windows separators written `/`: `src\elsewhere\io.rs` is `src/elsewhere/io.rs`.
fn slash_separated(report: &[u8]) -> String {
    String::from_utf8_lossy(report).replace('\\', "/")
}

#[test]
fn a_windows_checkout_of_the_clippy_files_and_its_report_compare_as_committed() {
    let crlf = |text: &str| text.replace('\n', "\r\n");
    for extra in [Extra::Nothing, Extra::Permit, Extra::Service] {
        assert_eq!(
            clippy_for(extra, &crlf(CANONICAL_CLIPPY)),
            clippy_for(extra, CANONICAL_CLIPPY),
            "{extra:?}"
        );
    }
    assert!(
        slash_separated(br"src\elsewhere\io.rs:1:30: error: use of a disallowed method")
            .contains("elsewhere/io.rs")
    );
}

fn crates_folder() -> PathBuf {
    source_rules::checkout().join("src-tauri/crates")
}

/// `cargo metadata --no-deps` for the whole workspace: every crate, its manifest's metadata and
/// its direct dependencies.
fn workspace_metadata() -> Value {
    let manifest = crates_folder().join("../Cargo.toml");
    let output = Command::new(std::env::var_os("CARGO").unwrap_or_else(|| "cargo".into()))
        .args([
            "metadata",
            "--no-deps",
            "--format-version",
            "1",
            "--manifest-path",
        ])
        .arg(&manifest)
        .output()
        .expect("cargo metadata runs");
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    serde_json::from_slice(&output.stdout).expect("metadata is JSON")
}

fn is_an_area(package: &Value) -> bool {
    kind_of(package) == Some(AREA)
}

/// A crate whose dependencies `stands_on_offences` leaves alone: the app and its areas, which other
/// rules hold, and the crates that may reach the disk themselves.
fn states_nothing(package: &Value) -> bool {
    let name = package["name"].as_str().unwrap_or_default();
    OWNERS.contains(&name) || name == APP || is_an_area(package)
}

fn family_crates(packages: &[Value]) -> impl Iterator<Item = &Value> {
    packages.iter().filter(|package| !states_nothing(package))
}

/// The names under `stands_on` in a crate's manifest, or nothing when it has no such list of names.
fn stands_on(package: &Value) -> Option<BTreeSet<&str>> {
    let names = package.pointer("/metadata/atlas/stands_on")?.as_array()?;
    names.iter().map(Value::as_str).collect()
}

fn kind_of(package: &Value) -> Option<&str> {
    package.pointer("/metadata/atlas/kind")?.as_str()
}

/// The dependencies of a crate outside its tests.
fn shipped_dependencies(package: &Value) -> BTreeSet<&str> {
    let dependencies = package["dependencies"].as_array().into_iter().flatten();
    dependencies
        .filter(|dependency| dependency["kind"].as_str() != Some("dev"))
        .filter_map(|dependency| dependency["name"].as_str())
        .filter(|name| package["name"] != *name)
        .collect()
}

/// What a program reaches outside the workspace's rules, through every crate it is built from: the
/// owners of the disk and of Git, and the outside crates that are not plain.
fn reached_by<'a>(program: &'a Value, workspace: &BTreeMap<&str, &'a Value>) -> BTreeSet<&'a str> {
    let mut reached = BTreeSet::new();
    let mut seen = BTreeSet::new();
    let mut waiting = vec![program];
    while let Some(package) = waiting.pop() {
        for name in shipped_dependencies(package) {
            match workspace.get(name) {
                Some(inside) if !states_nothing(inside) => {
                    if seen.insert(name) {
                        waiting.push(inside);
                    }
                }
                None if PLAIN.contains(&name) => {}
                _ => {
                    reached.insert(name);
                }
            }
        }
    }
    reached
}

/// What the manifest of a family crate has to state.
fn to_state<'a>(package: &'a Value, workspace: &BTreeMap<&str, &'a Value>) -> BTreeSet<&'a str> {
    if kind_of(package) == Some("program") {
        return reached_by(package, workspace);
    }
    let is_a_rule = kind_of(package) == Some("rule");
    let dependencies = shipped_dependencies(package).into_iter();
    dependencies
        .filter(|name| match workspace.get(name) {
            None => !PLAIN.contains(name),
            Some(inside) => {
                (is_a_rule && kind_of(inside) == Some("rule"))
                    || stands_on(inside).is_none_or(|names| !names.is_empty())
            }
        })
        .collect()
}

/// Every family crate of a `cargo metadata --no-deps` answer whose `stands_on` is missing, lacks a
/// dependency it has to state, or holds one it has not.
fn stands_on_offences(metadata: &Value) -> Vec<String> {
    let packages = metadata["packages"]
        .as_array()
        .map_or(&[][..], Vec::as_slice);
    let workspace: BTreeMap<&str, &Value> = packages
        .iter()
        .filter_map(|package| Some((package["name"].as_str()?, package)))
        .collect();
    let mut offences = Vec::new();
    for package in packages {
        let name = package["name"].as_str().unwrap_or_default();
        if states_nothing(package) {
            if stands_on(package).is_some() {
                offences.push(format!(
                    "{name} states `stands_on`, which nothing reads for the app, an area crate or an owner: take it out"
                ));
            }
            continue;
        }
        for (_, taken, why) in NEVER.iter().filter(|(of, _, _)| *of == name) {
            if shipped_dependencies(package).contains(taken) {
                offences.push(format!("{name} depends on {taken}: {why}"));
            }
        }
        let Some(stated) = stands_on(package) else {
            offences.push(format!(
                "{name} states no `stands_on`: list under [package.metadata.atlas] in its Cargo.toml the dependencies that reach outside the program and the rule crates it depends on, or `[]`"
            ));
            continue;
        };
        let needed = to_state(package, &workspace);
        offences.extend(needed.difference(&stated).map(|taken| {
            if name == "turn-judge" {
                return format!(
                    "[R-TURN-5] `{name}` depends on `{taken}`: read the fact before the call and pass it in `JudgeFacts`"
                );
            }
            let through = if shipped_dependencies(package).contains(taken) {
                ""
            } else {
                " through a crate it is built from"
            };
            let review = if workspace.contains_key(taken) {
                ""
            } else {
                "; a crate that reaches nothing outside the program goes on PLAIN in family_boundary.rs instead"
            };
            format!(
                "{name} depends on {taken}{through}, which is not on its list: remove the dependency, or add it to `stands_on` in its Cargo.toml with the reason in the pull request{review}"
            )
        }));
        offences.extend(stated.difference(&needed).map(|idle| {
            format!(
                "{name} lists {idle} in `stands_on`, which it does not depend on or need not state: take it off"
            )
        }));
    }
    offences
}

fn package(name: &str, dependencies: &[(&str, Option<&str>)]) -> Value {
    json!({
        "name": name,
        "dependencies": dependencies
            .iter()
            .map(|(dependency, kind)| json!({ "name": dependency, "kind": kind }))
            .collect::<Vec<_>>(),
    })
}

#[test]
fn every_family_crate_states_what_it_stands_on() {
    let metadata = workspace_metadata();
    let packages = metadata["packages"].as_array().expect("packages");
    let stated: usize = family_crates(packages)
        .filter_map(stands_on)
        .map(|names| names.len())
        .sum();
    assert!(stated > 50, "only {stated} dependencies were stated");
    assert_eq!(
        stands_on_offences(&metadata),
        Vec::<String>::new(),
        "[I13] a dependency its crate does not state"
    );
}

/// Where something that ships would turn on a crate's `test-hooks`: a dependency outside tests, or a
/// feature of another name. Cargo builds a crate without its dev-dependencies, so nothing else can.
fn shipped_test_hooks(metadata: &Value) -> Vec<String> {
    const HOOKS: &str = "test-hooks";
    let names_hooks = |value: &Value| {
        let named = value.as_str().unwrap_or_default();
        named == HOOKS || named.ends_with(&format!("/{HOOKS}"))
    };
    let mut offences = Vec::new();
    for package in metadata["packages"].as_array().into_iter().flatten() {
        let name = package["name"].as_str().unwrap_or_default();
        for dependency in package["dependencies"].as_array().into_iter().flatten() {
            let features = dependency["features"].as_array();
            let ships = dependency["kind"].as_str() != Some("dev");
            if ships && features.into_iter().flatten().any(names_hooks) {
                offences.push(format!(
                    "{name} ships the test hooks of {}",
                    dependency["name"]
                ));
            }
        }
        for (feature, turns_on) in package["features"].as_object().into_iter().flatten() {
            let turns_on = turns_on.as_array().into_iter().flatten();
            if feature != HOOKS && turns_on.into_iter().any(names_hooks) {
                offences.push(format!("{name}'s feature {feature} turns on test hooks"));
            }
        }
    }
    offences
}

/// The hooks of `terminal-host`, for one, open a terminal as an account a caller makes up.
/// The crates whose tests take the plain `tempfile`, which looks through no folder as it goes. On
/// Windows there is nothing to look for.
fn take_the_plain_tempfile_for_tests(packages: &[Value]) -> Vec<&str> {
    let plain = |package: &&Value| {
        let mut taken = package["dependencies"].as_array().into_iter().flatten();
        taken.any(|taken| {
            taken["name"] == "tempfile"
                && taken["kind"].as_str() == Some("dev")
                && taken["target"].as_str() != Some("cfg(windows)")
        })
    };
    let names = packages.iter().filter(plain);
    names
        .filter_map(|package| package["name"].as_str())
        .collect()
}

#[test]
fn tests_take_their_folders_from_the_crate_that_looks_through_them() {
    let planted = [
        package("plain", &[("tempfile", Some("dev"))]),
        package("shipped", &[("tempfile", None)]),
        package("looked-through", &[("test-tempfile", Some("dev"))]),
    ];
    assert_eq!(take_the_plain_tempfile_for_tests(&planted), ["plain"]);

    let metadata = workspace_metadata();
    let packages = metadata["packages"].as_array().expect("packages");
    assert_eq!(
        take_the_plain_tempfile_for_tests(packages),
        [""; 0],
        "write `tempfile = {{ package = \"test-tempfile\", path = \"../test-tempfile\" }}` under \
         [dev-dependencies]: it fails a test that leaves a file name Windows cannot have"
    );
}

#[test]
fn no_crate_ships_with_another_crate_s_test_hooks() {
    let metadata = workspace_metadata();
    assert_eq!(shipped_test_hooks(&metadata), Vec::<String>::new());

    let of = |kind: Option<&str>| {
        json!({ "packages": [{
            "name": "app",
            "dependencies": [{ "name": "terminal-host", "kind": kind, "features": ["test-hooks"] }],
            "features": {
                "default": ["terminal-host/test-hooks"],
                "test-hooks": ["terminal-host/test-hooks"],
            },
        }]})
    };
    assert_eq!(shipped_test_hooks(&of(Some("dev"))).len(), 1);
    assert_eq!(shipped_test_hooks(&of(None)).len(), 2);
    assert_eq!(shipped_test_hooks(&of(Some("build"))).len(), 2);
}

/// Which packages ship `quiet-hand` with its feature `hand`, the part that reaches and presses an app.
fn ships_the_hand(metadata: &Value) -> Vec<&str> {
    let has_the_hand = |dependency: &&Value| {
        let mut features = dependency["features"].as_array().into_iter().flatten();
        dependency["name"] == "quiet-hand"
            && dependency["kind"].as_str() != Some("dev")
            && (dependency["uses_default_features"] == true
                || features.any(|feature| feature == "hand"))
    };
    let packages = metadata["packages"].as_array().into_iter().flatten();
    packages
        .filter(|package| {
            let mut dependencies = package["dependencies"].as_array().into_iter().flatten();
            dependencies.any(|dependency| has_the_hand(&dependency))
        })
        .filter_map(|package| package["name"].as_str())
        .collect()
}

/// macOS asks the person about the program that presses, so no other program of Atlas may be able to.
#[test]
fn one_program_alone_ships_what_presses_an_app() {
    assert_eq!(ships_the_hand(&workspace_metadata()), ["atlas-hand"]);

    let of = |kind: Option<&str>, defaults: bool, features: &[&str]| {
        json!({ "packages": [{
            "name": "app",
            "dependencies": [{
                "name": "quiet-hand", "kind": kind,
                "uses_default_features": defaults, "features": features,
            }],
        }]})
    };
    assert_eq!(ships_the_hand(&of(None, false, &["hand"])), ["app"]);
    assert_eq!(ships_the_hand(&of(None, true, &[])), ["app"]);
    assert!(ships_the_hand(&of(None, false, &[])).is_empty());
    assert!(ships_the_hand(&of(Some("dev"), false, &["hand"])).is_empty());
}

/// A crate of `kind` whose manifest states `stands_on`.
fn standing(name: &str, kind: &str, on: &[&str], dependencies: &[(&str, Option<&str>)]) -> Value {
    placed_package(
        name,
        &json!({ "kind": kind, "domain": "shared", "stands_on": on }),
        dependencies,
    )
}

/// The rule can fail: a crate that wraps the disk is named whatever the family crate is, and a
/// dev-dependency, a plain one or a stated one is not.
#[test]
fn a_dependency_that_wraps_the_disk_is_named_and_a_stated_or_dev_one_is_not() {
    let files = || package("confined-files", &[("walkdir", None)]);
    for wrapper in [
        "ignore",
        "tokio",
        "memmap2",
        "rustix",
        "walkdir",
        "libc",
        "tempfile",
        "fs_err",
        "async-std",
        "std-fs-extra",
    ] {
        let metadata = json!({ "packages": [
            files(),
            standing("vault-document", "foundation", &["confined-files"], &[("confined-files", None), (wrapper, None)]),
            standing("mcp-server", "program", &[], &[(wrapper, Some("build"))]),
            standing("turn-judge", "rule", &[], &[(wrapper, None)]),
        ]});
        let offences = stands_on_offences(&metadata);
        assert_eq!(offences.len(), 3, "{wrapper}: {offences:?}");
        assert!(
            offences.iter().all(|line| line.contains(wrapper)),
            "{offences:?}"
        );
    }
    let fine = json!({ "packages": [
        files(),
        package("ontology-atlas", &[("tauri", None)]),
        standing("vault-document", "foundation", &["confined-files"], &[("confined-files", None), ("serde", None), ("tempfile", Some("dev"))]),
        standing("iso-time", "foundation", &[], &[]),
        standing("wiki-pages", "rule", &["vault-document"], &[("vault-document", None), ("iso-time", None)]),
        standing("mcp-server", "program", &["confined-files"], &[("wiki-pages", None)]),
    ]});
    assert_eq!(stands_on_offences(&fine), Vec::<String>::new());
}

/// Each planted crate breaks the statement one way, and the offence says which.
#[test]
fn a_statement_that_is_missing_short_or_idle_is_named() {
    let around = [
        package("confined-files", &[("walkdir", None)]),
        standing(
            "vault-document",
            "foundation",
            &["confined-files"],
            &[("confined-files", None)],
        ),
        standing("map-layout", "rule", &[], &[("libm", None)]),
        standing(
            "wiki-pages",
            "rule",
            &["vault-document"],
            &[("vault-document", None)],
        ),
    ];
    let cases = [
        (
            package("brand-new-family", &[]),
            "brand-new-family states no `stands_on`",
        ),
        (
            placed_package(
                "desk",
                &json!({ "kind": "rule", "stands_on": "serde" }),
                &[],
            ),
            "desk states no `stands_on`",
        ),
        (
            standing("desk", "rule", &[], &[("vault-document", None)]),
            "desk depends on vault-document, which is not on its list",
        ),
        (
            standing("desk", "rule", &[], &[("map-layout", None)]),
            "desk depends on map-layout, which is not on its list",
        ),
        (
            standing("desk", "program", &[], &[("wiki-pages", None)]),
            "desk depends on confined-files through a crate it is built from, which is not on its list",
        ),
        (
            standing("desk", "rule", &["map-layout"], &[]),
            "desk lists map-layout in `stands_on`",
        ),
        (
            standing("desk", "rule", &["serde"], &[("serde", None)]),
            "desk lists serde in `stands_on`",
        ),
        (
            standing("vault-desk", AREA, &["tokio"], &[("tokio", None)]),
            "vault-desk states `stands_on`, which nothing reads",
        ),
        (
            standing("machine-facts", "service", &[], &[("serde", None)]),
            "machine-facts depends on serde: what it holds names the person's folders",
        ),
    ];
    for (planted, says) in cases {
        let packages: Vec<Value> = around.iter().cloned().chain([planted]).collect();
        let offences = stands_on_offences(&json!({ "packages": packages }));
        assert_eq!(offences.len(), 1, "{says}: {offences:?}");
        assert!(offences[0].starts_with(says), "{says}: {offences:?}");
    }
}

/// What is wrong with the clippy file `found` of a crate.
fn clippy_offence(name: &str, kind: &str, found: &str) -> Option<String> {
    let extra = Extra::of(name, kind);
    if lf_line_ends(found) == clippy_for(extra, CANONICAL_CLIPPY) {
        return None;
    }
    Some(if extra == Extra::Service {
        format!(
            "[R-LINT-5] service crate `{name}` does not include the service lint file: its \
             clippy.toml is tests/family_clippy.toml with tests/service_clippy_types_extra.toml at \
             the end of its types and tests/service_clippy_extra.toml at the end of its methods, \
             which refuse thread spawn, unbounded channels, blocking calls, locks and clock reads"
        )
    } else {
        format!(
            "[R-LINT-1] the clippy.toml of `{name}` must be a copy of tests/family_clippy.toml \
             (mcp-server: plus tests/mcp_server_clippy_extra.toml)"
        )
    })
}

#[test]
fn every_family_crate_carries_the_shared_clippy_file() {
    let metadata = workspace_metadata();
    let packages = metadata["packages"].as_array().expect("packages");
    let mut offences = Vec::new();
    let mut read = 0;
    for package in family_crates(packages) {
        let name = package["name"].as_str().unwrap_or_default();
        let file = crates_folder().join(name).join("clippy.toml");
        let found = fs::read_to_string(&file).unwrap_or_default();
        let kind = kind_of(package).unwrap_or_default();
        offences.extend(clippy_offence(name, kind, &found));
        read += 1;
    }
    assert!(read >= 25, "only {read} family crates were read");
    assert!(offences.is_empty(), "{}", offences.join("\n"));
}

/// The lint files that hide the one a crate is to read, among those `exists` answers for: Clippy takes
/// the nearest above a crate, and `.clippy.toml` before `clippy.toml`.
fn hiding_lint_files(crates: &[&str], exists: impl Fn(&str) -> bool) -> Vec<String> {
    let above = ["crates/clippy.toml", "crates/.clippy.toml", ".clippy.toml"].map(String::from);
    let beside = crates
        .iter()
        .map(|name| format!("crates/{name}/.clippy.toml"));
    let hiding = above.into_iter().chain(beside).filter(|file| exists(file));
    hiding
        .map(|file| {
            format!(
                "[R-LINT-1] src-tauri/{file} hides the lint file crates are to read: remove it; a family \
                 crate keeps its own `clippy.toml`, and an area crate reads src-tauri/clippy.toml"
            )
        })
        .collect()
}

#[test]
fn no_lint_file_hides_the_one_a_crate_is_to_read() {
    let metadata = workspace_metadata();
    let packages = metadata["packages"].as_array().expect("packages");
    let names = packages
        .iter()
        .filter_map(|package| package["name"].as_str());
    let crates: Vec<&str> = names.filter(|name| *name != APP).collect();
    let found = hiding_lint_files(&crates, |file| {
        crates_folder().join("..").join(file).exists()
    });
    assert!(found.is_empty(), "{}", found.join("\n"));

    for stray in [
        "crates/clippy.toml",
        ".clippy.toml",
        "crates/desk/.clippy.toml",
    ] {
        let found = hiding_lint_files(&["desk"], |file| file == stray);
        assert_eq!(found.len(), 1, "{stray}");
        assert!(found[0].contains(stray), "{found:?}");
    }
}

/// An area crate with a lint file of its own no longer reads the app's.
fn area_offence(name: &str, has_a_lint_file: bool) -> Option<String> {
    has_a_lint_file.then(|| {
        format!(
            "[R-LINT-1] area crate `{name}` has a clippy.toml of its own, which hides what the app \
             refuses: remove it, and Clippy reads src-tauri/clippy.toml"
        )
    })
}

#[test]
fn an_area_crate_has_no_lint_file_of_its_own() {
    let metadata = workspace_metadata();
    let packages = metadata["packages"].as_array().expect("packages");
    let offences: Vec<String> = packages
        .iter()
        .filter(|package| is_an_area(package))
        .filter_map(|package| {
            let name = package["name"].as_str()?;
            let folder = crates_folder().join(name);
            let hides = ["clippy.toml", ".clippy.toml"].map(|file| folder.join(file).exists());
            area_offence(name, hides.contains(&true))
        })
        .collect();
    assert!(offences.is_empty(), "{}", offences.join("\n"));
    assert!(area_offence("vault-desk", true).is_some_and(|line| line.contains("`vault-desk`")));
    assert_eq!(area_offence("vault-desk", false), None);
}

/// The workspace crates of `packages` that hold Tauri's window half, or stand on one that does: a test
/// program of theirs may link its menu code. O(crates x edges).
fn reaching_the_windows_menu(packages: &[Value]) -> BTreeSet<&str> {
    let holds = |package: &Value| {
        let mut dependencies = package["dependencies"].as_array().into_iter().flatten();
        dependencies.any(|dependency| {
            let mut features = dependency["features"].as_array().into_iter().flatten();
            dependency["name"] == "tauri"
                && (dependency["uses_default_features"] == true
                    || features.any(|feature| feature == "wry"))
        })
    };
    let name = |package: &'_ Value| package["name"].as_str().map(str::to_string);
    let mut reaching: BTreeSet<String> = packages
        .iter()
        .filter(|it| holds(it))
        .filter_map(name)
        .collect();
    loop {
        let stands_on_one = |package: &Value| {
            let mut dependencies = package["dependencies"].as_array().into_iter().flatten();
            dependencies.any(|it| it["name"].as_str().is_some_and(|it| reaching.contains(it)))
        };
        let more: Vec<String> = packages
            .iter()
            .filter(|it| stands_on_one(it))
            .filter_map(name)
            .collect();
        let before = reaching.len();
        reaching.extend(more);
        if reaching.len() == before {
            break;
        }
    }
    let names = packages
        .iter()
        .filter_map(|package| package["name"].as_str());
    names.filter(|name| reaching.contains(*name)).collect()
}

/// `build` is the text of a crate's build script, empty without one.
fn manifest_offences(packages: &[Value], build: impl Fn(&str) -> String) -> Vec<String> {
    let reaching = reaching_the_windows_menu(packages);
    let areas = packages.iter().filter(|package| is_an_area(package));
    areas
        .filter_map(|package| package["name"].as_str())
        .filter(|name| reaching.contains(name))
        .filter(|name| !build(name).contains("app_manifest::embed_in_every_target("))
        .map(|name| {
            format!(
                "area crate `{name}` links Tauri's menu code and no Windows manifest, so its tests \
                 cannot start there: copy `granted-vault/build.rs`"
            )
        })
        .collect()
}

#[test]
fn an_area_crate_that_links_the_menu_code_embeds_the_windows_manifest() {
    let metadata = workspace_metadata();
    let packages = metadata["packages"].as_array().expect("packages");
    let build = |name: &str| {
        fs::read_to_string(crates_folder().join(name).join("build.rs")).unwrap_or_default()
    };
    assert!(reaching_the_windows_menu(packages).contains("granted-vault"));
    assert_eq!(manifest_offences(packages, build), Vec::<String>::new());

    let area = |name: &str, on: Value| json!({ "name": name, "metadata": { "atlas": { "kind": AREA } }, "dependencies": [on] });
    let tauri = |defaults: bool, features: &[&str]| json!({ "name": "tauri", "uses_default_features": defaults, "features": features });
    let planted = [
        area("vault-desk", tauri(false, &["wry"])),
        area("vault-lamp", tauri(true, &[])),
        area("vault-shelf", json!({ "name": "vault-desk" })),
        area("vault-ink", tauri(false, &[])),
    ];
    let offences = manifest_offences(&planted, |_| String::new());
    assert_eq!(offences.len(), 3, "{offences:?}");
    for (offence, name) in offences
        .iter()
        .zip(["vault-desk", "vault-lamp", "vault-shelf"])
    {
        assert!(
            offence.starts_with(&format!("area crate `{name}` ")),
            "{offence}"
        );
    }
}

/// What the app refuses, as code of an area crate, and the reason each refusal gives.
const PLANTED_IN_AN_AREA: [(&str, &str, &str); 4] = [
    (
        "opens_a_folder",
        "pub fn f() { confined_files::VaultRoot::of_real_path(); }\n",
        "GrantedVault",
    ),
    (
        "keeps_beside_a_folder",
        "use confined_files::VaultSidecar as Kept;\npub fn f() { Kept::new(); }\n",
        "GrantedVault",
    ),
    (
        "waits_for_ever",
        "pub fn f(git: &mut std::process::Command) { let _ = git.output(); }\n",
        "waits for ever",
    ),
    (
        "resolves_a_path",
        "pub fn f(at: &std::path::Path) { let _ = at.canonicalize(); }\n",
        "real_path",
    ),
];

/// The planted crates stand as in the workspace: the app's lint file above `crates/`. The stand-in for
/// `confined-files` has the names alone; that the names are real, Clippy says when it reads the app.
#[test]
fn an_area_crate_is_refused_what_the_app_refuses() {
    let work = tempfile::tempdir().expect("temp dir");
    let write = |file: &str, text: &str| {
        let file = work.path().join(file);
        fs::create_dir_all(file.parent().expect("a folder")).expect("folders");
        fs::write(file, text).expect("planted");
    };
    let manifest = |name: &str, rest: &str| {
        format!("[package]\nname = \"{name}\"\nversion = \"0.0.0\"\nedition = \"2024\"\n{rest}")
    };
    write(
        "Cargo.toml",
        "[workspace]\nresolver = \"3\"\nmembers = [\"crates/*\"]\n",
    );
    write(
        "clippy.toml",
        &fs::read_to_string(crates_folder().join("../clippy.toml")).expect("the app's lint file"),
    );
    write(
        "crates/confined-files/Cargo.toml",
        &manifest("confined-files", ""),
    );
    write(
        "crates/confined-files/src/lib.rs",
        "pub struct VaultRoot;\nimpl VaultRoot { pub fn of_real_path() {} pub fn open() {} }\n\
         pub struct VaultSidecar;\nimpl VaultSidecar { pub fn new() {} pub fn of_real_path() {} }\n",
    );
    write(
        "crates/planted/Cargo.toml",
        &manifest(
            "planted",
            "[dependencies]\nconfined-files = { path = \"../confined-files\" }\n",
        ),
    );
    let mut lib = "#![allow(clippy::disallowed_types, clippy::new_ret_no_self)]\n".to_string();
    for (name, text, _) in PLANTED_IN_AN_AREA {
        write(&format!("crates/planted/src/{name}.rs"), text);
        lib.push_str(&format!("pub mod {name};\n"));
    }
    write("crates/planted/src/lib.rs", &lib);

    let output = Command::new(std::env::var_os("CARGO").unwrap_or_else(|| "cargo".into()))
        .args(["clippy", "--quiet", "--offline", "-p", "planted"])
        .args(["--message-format", "short", "--manifest-path"])
        .arg(work.path().join("Cargo.toml"))
        .args(["--", "-D", "clippy::disallowed_methods"])
        .env("CARGO_TARGET_DIR", work.path().join("target"))
        .env_remove("CLIPPY_CONF_DIR")
        .env_remove("RUSTC_WORKSPACE_WRAPPER")
        .output()
        .expect("cargo clippy runs");
    let report = slash_separated(&output.stderr);
    for (name, _, reason) in PLANTED_IN_AN_AREA {
        assert!(
            report
                .lines()
                .any(|line| line.contains(&format!("{name}.rs")) && line.contains("error")),
            "[R-VAL-5] an area crate may do what the app refuses ({name}: {reason}):\n{report}"
        );
    }
}

#[test]
fn a_service_crate_without_the_service_lines_is_named() {
    let family = lf_line_ends(CANONICAL_CLIPPY);
    let offence = clippy_offence("desk-facts", "service", &family).expect("an offence");
    assert!(
        offence.starts_with("[R-LINT-5] service crate `desk-facts`"),
        "{offence}"
    );
    assert_eq!(clippy_offence("desk-rules", "rule", &family), None);
}

/// One planted way to reach the disk or a process, as the file it lives in. The last two open a
/// file through quick-xml, the one dependency of a family crate that can.
const PLANTED: [(&str, &str); 11] = [
    (
        "alias",
        "use std as s;\npub fn f(p: &str) { let _ = s::fs::read(p); }\n",
    ),
    (
        "extern_crate",
        "extern crate std as s;\npub fn f(p: &str) { let _ = s::fs::read(p); }\n",
    ),
    (
        "macro_expansion",
        "macro_rules! m { ($x:ident) => { std::$x::read(\"p\") } }\npub fn f() { let _ = m!(fs); }\n",
    ),
    (
        "raw_string",
        "pub fn f(p: &str) { let _x = br#\"\"\"#; let _ = std::fs::read(p); let _y = \"\"; }\n",
    ),
    (
        "open_a_file",
        "pub fn f(p: &str) { let _ = std::fs::File::open(p); }\n",
    ),
    (
        "open_options",
        "use std::fs::OpenOptions;\npub fn f(p: &str) { let _ = OpenOptions::new().write(true).open(p); }\n",
    ),
    (
        "ask_the_path",
        "pub fn f(p: &std::path::Path) -> bool { p.exists() }\n",
    ),
    (
        "spawn",
        "pub fn f() { let _ = std::process::Command::new(\"git\").status(); }\n",
    ),
    // The file is `elsewhere/io.rs`, included by a `#[path]` module in `lib.rs`.
    (
        "path_module",
        "#[path = \"elsewhere/io.rs\"]\npub mod io_elsewhere;\n",
    ),
    (
        "xml_reader_file",
        "pub fn f(p: &str) -> bool { quick_xml::Reader::from_file(p).is_ok() }\n",
    ),
    (
        "xml_namespace_reader_file",
        "pub fn f(p: &str) -> bool { quick_xml::NsReader::from_file(p).is_ok() }\n",
    ),
];

/// What a family crate could do if its lint file let the planted `name` through.
fn reached_as(name: &str) -> &'static str {
    match name {
        "spawn" => "[R-LIFE-5] a family crate may start a program of its own",
        "open_options" => "[R-PERS-2] a family crate may write a file of its own",
        _ => "[R-LINT-1] a family crate may reach the disk by itself",
    }
}

/// What a family crate may write: paths and bytes, no disk.
const CLEAN: &str = "use std::path::{Path, PathBuf};\nuse std::io::Write;\n\
pub fn f(p: &Path) -> PathBuf { let mut out = Vec::new(); let _ = out.write(b\"x\"); p.join(\"a\") }\n";

/// Puts the locked packages `krate` is built from in Cargo's cache, where a planted crate finds them
/// `--offline`. This test may be a kept program, so no compiler need have run on the machine before
/// it. Cargo only plans the build, and with nothing to download asks no network.
fn have_packages_of(krate: &str) {
    let output = Command::new(std::env::var_os("CARGO").unwrap_or_else(|| "cargo".into()))
        // The stable Cargo prints its plan only when told it may use an unstable option.
        .env("RUSTC_BOOTSTRAP", "1")
        .args(["check", "--unit-graph", "-Z", "unstable-options"])
        .args(["--locked", "-p", krate, "--manifest-path"])
        .arg(crates_folder().join("../Cargo.toml"))
        .output()
        .expect("cargo plans");
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
}

/// The workspace's own XML crate version, so `--offline` finds it in every target's cache.
fn workspace_xml_version() -> String {
    let manifest = crates_folder().join("raw-source-text/Cargo.toml");
    fs::read_to_string(manifest)
        .expect("raw-source-text's manifest")
        .lines()
        .find_map(|line| line.strip_prefix("quick-xml = \""))
        .and_then(|rest| rest.strip_suffix('"'))
        .expect("raw-source-text names its quick-xml version")
        .to_string()
}

#[test]
fn clippy_with_the_shared_file_refuses_every_planted_way_to_reach_the_disk() {
    have_packages_of("raw-source-text");
    let work = tempfile::tempdir().expect("temp dir");
    let krate = work.path().join("planted");
    let source = krate.join("src");
    fs::create_dir_all(source.join("elsewhere")).expect("folders");
    fs::write(
        krate.join("Cargo.toml"),
        format!(
            "[package]\nname = \"planted\"\nversion = \"0.0.0\"\nedition = \"2021\"\n\n\
[dependencies]\nquick-xml = \"={}\"\n\n[workspace]\n",
            workspace_xml_version()
        ),
    )
    .expect("manifest");
    let mut lib = String::new();
    for (name, text) in PLANTED {
        if name == "path_module" {
            fs::write(
                source.join("elsewhere/io.rs"),
                "pub fn g(p: &str) { let _ = std::fs::read(p); }\n",
            )
            .expect("path target");
            lib.push_str(text);
        } else {
            fs::write(source.join(format!("{name}.rs")), text).expect("planted");
            lib.push_str(&format!("pub mod {name};\n"));
        }
    }
    fs::write(source.join("clean.rs"), CLEAN).expect("clean");
    lib.push_str("pub mod clean;\n");
    fs::write(source.join("lib.rs"), lib).expect("lib");
    let configuration = work.path().join("configuration");
    fs::create_dir_all(&configuration).expect("configuration");
    fs::write(configuration.join("clippy.toml"), CANONICAL_CLIPPY).expect("clippy.toml");

    let output = Command::new(std::env::var_os("CARGO").unwrap_or_else(|| "cargo".into()))
        .args([
            "clippy",
            "--quiet",
            "--offline",
            "--message-format",
            "short",
            "--manifest-path",
        ])
        .arg(krate.join("Cargo.toml"))
        .args(["--", "-D", "warnings"])
        .env("CLIPPY_CONF_DIR", &configuration)
        .env("CARGO_TARGET_DIR", work.path().join("target"))
        .env_remove("RUSTC_WORKSPACE_WRAPPER")
        .output()
        .expect("cargo clippy runs");
    let report = slash_separated(&output.stderr);
    assert!(
        !output.status.success(),
        "clippy passed the planted crate:\n{report}"
    );
    for (name, _) in PLANTED {
        let places = if name == "path_module" {
            "elsewhere/io.rs".to_string()
        } else {
            format!("{name}.rs")
        };
        assert!(
            report
                .lines()
                .any(|line| line.contains(&places) && line.contains("disallowed")),
            "{}: {name} was not refused:\n{report}",
            reached_as(name)
        );
    }
    assert!(
        !report.lines().any(|line| line.contains("clean.rs")),
        "a file that only names paths and bytes was refused:\n{report}"
    );
}

/// What a service crate must not do, each in its own file with the words Clippy names it by. The
/// last is a default lint of Clippy, which every crate has: a lock held across a wait.
const PLANTED_IN_A_SERVICE: [(&str, &str, &str); 21] = [
    (
        "blocking_pool_of_a_handle",
        "tokio::runtime::Handle::spawn_blocking",
        "pub fn f(on: &tokio::runtime::Handle) { drop(on.spawn_blocking(|| ())); }\n",
    ),
    (
        "spawn",
        "std::thread::spawn",
        "pub fn f() { std::thread::spawn(|| ()); }\n",
    ),
    (
        "builder",
        "std::thread::Builder::spawn",
        "pub fn f() { let _ = std::thread::Builder::new().spawn(|| ()); }\n",
    ),
    (
        "sleep",
        "std::thread::sleep",
        "pub fn f(d: std::time::Duration) { std::thread::sleep(d); }\n",
    ),
    (
        "channel",
        "std::sync::mpsc::channel",
        "pub fn f() { let _ = std::sync::mpsc::channel::<u8>(); }\n",
    ),
    (
        "unbounded",
        "tokio::sync::mpsc::unbounded_channel",
        "use tokio::sync::mpsc::unbounded_channel as queue;\npub fn f() { let _ = queue::<u8>(); }\n",
    ),
    (
        "blocking_pool",
        "tokio::task::spawn_blocking",
        "pub fn f() { drop(tokio::task::spawn_blocking(|| ())); }\n",
    ),
    (
        "in_place",
        "tokio::task::block_in_place",
        "pub fn f() { tokio::task::block_in_place(|| ()); }\n",
    ),
    (
        "waits",
        "tokio::runtime::Handle::block_on",
        "pub fn f(on: &tokio::runtime::Handle) { on.block_on(async {}); }\n",
    ),
    (
        "instant",
        "std::time::Instant::now",
        "pub fn f() -> std::time::Instant { std::time::Instant::now() }\n",
    ),
    (
        "elapsed",
        "std::time::Instant::elapsed",
        "pub fn f(since: std::time::Instant) -> bool { since.elapsed().is_zero() }\n",
    ),
    (
        "wall_clock",
        "std::time::SystemTime::now",
        "pub fn f() -> std::time::SystemTime { std::time::SystemTime::now() }\n",
    ),
    (
        "wall_elapsed",
        "std::time::SystemTime::elapsed",
        "pub fn f(since: std::time::SystemTime) -> bool { since.elapsed().is_ok() }\n",
    ),
    (
        "runtime_instant",
        "tokio::time::Instant::now",
        "pub fn f() -> tokio::time::Instant { tokio::time::Instant::now() }\n",
    ),
    (
        "runtime_elapsed",
        "tokio::time::Instant::elapsed",
        "pub fn f(since: tokio::time::Instant) -> bool { since.elapsed().is_zero() }\n",
    ),
    (
        "catches",
        "std::panic::catch_unwind",
        "pub fn f() { let _ = std::panic::catch_unwind(|| ()); }\n",
    ),
    (
        "lock",
        "std::sync::Mutex",
        "pub static HELD: std::sync::Mutex<u8> = std::sync::Mutex::new(0);\n",
    ),
    (
        "read_lock",
        "std::sync::RwLock",
        "pub static HELD: std::sync::RwLock<u8> = std::sync::RwLock::new(0);\n",
    ),
    (
        "runtime_lock",
        "tokio::sync::Mutex",
        "pub fn f(held: &tokio::sync::Mutex<u8>) -> bool { held.try_lock().is_ok() }\n",
    ),
    (
        "runtime_read_lock",
        "tokio::sync::RwLock",
        "pub fn f(held: &tokio::sync::RwLock<u8>) -> bool { held.try_read().is_ok() }\n",
    ),
    (
        "lock_across_a_wait",
        "`MutexGuard` is held across an await point",
        "#![allow(clippy::disallowed_types)]\npub async fn f(held: &std::sync::Mutex<u8>, wait: tokio::task::JoinHandle<()>) {\n\
    let Ok(guard) = held.lock() else { return };\n    let _ = wait.await;\n    drop(guard);\n}\n",
    ),
];

/// What a service crate could do if its lint file let `refused` through.
fn passed_as(refused: &str) -> &'static str {
    match refused {
        "std::panic::catch_unwind" => "[R-ERR-8] a service crate may catch a panic",
        clock if clock.ends_with("::now") || clock.ends_with("::elapsed") => {
            "[R-TEST-6] a service crate may read the clock"
        }
        lock if lock.contains("Mutex") || lock.contains("RwLock") => {
            "[R-PERS-6] a service crate may hold a lock, or hold one while it waits"
        }
        queue if queue.contains("unbounded") => "[C2] a service crate may queue without a bound",
        _ => "[R-LINT-5] a service crate may wait without a bound",
    }
}

/// What a service crate does instead.
const CLEAN_SERVICE: &str = "use std::sync::Arc;\n\
pub async fn f(told: &mut tokio::sync::watch::Receiver<Arc<u8>>) -> Option<Arc<u8>> {\n\
    told.changed().await.ok()?;\n    Some(told.borrow().clone())\n}\n";

#[test]
fn clippy_with_the_service_lines_refuses_each_way_around_the_kit() {
    have_packages_of("actor-kit");
    let work = tempfile::tempdir().expect("temp dir");
    let krate = work.path().join("planted");
    let source = krate.join("src");
    fs::create_dir_all(&source).expect("folders");
    fs::write(
        krate.join("Cargo.toml"),
        "[package]\nname = \"planted\"\nversion = \"0.0.0\"\nedition = \"2024\"\n\n\
[dependencies]\ntokio = { version = \"1\", features = [\"rt-multi-thread\", \"sync\", \"time\"] }\n\n[workspace]\n",
    )
    .expect("manifest");
    let mut lib = String::from("pub mod clean;\n");
    for (name, _, text) in PLANTED_IN_A_SERVICE {
        fs::write(source.join(format!("{name}.rs")), text).expect("planted");
        lib.push_str(&format!("pub mod {name};\n"));
    }
    fs::write(source.join("clean.rs"), CLEAN_SERVICE).expect("clean");
    fs::write(source.join("lib.rs"), lib).expect("lib");
    let configuration = work.path().join("configuration");
    fs::create_dir_all(&configuration).expect("configuration");
    fs::write(
        configuration.join("clippy.toml"),
        clippy_for(Extra::Service, CANONICAL_CLIPPY),
    )
    .expect("clippy.toml");

    let output = Command::new(std::env::var_os("CARGO").unwrap_or_else(|| "cargo".into()))
        .args([
            "clippy",
            "--quiet",
            "--offline",
            "--message-format",
            "short",
        ])
        .arg("--manifest-path")
        .arg(krate.join("Cargo.toml"))
        .args(["--", "-D", "warnings"])
        .env("CLIPPY_CONF_DIR", &configuration)
        .env("CARGO_TARGET_DIR", work.path().join("target"))
        .env_remove("RUSTC_WORKSPACE_WRAPPER")
        .output()
        .expect("cargo clippy runs");
    let report = slash_separated(&output.stderr);
    for (name, refused, _) in PLANTED_IN_A_SERVICE {
        assert!(
            report
                .lines()
                .any(|line| line.contains(&format!("src/{name}.rs")) && line.contains(refused)),
            "{}: `{refused}` was not refused:\n{report}",
            passed_as(refused)
        );
    }
    assert!(
        !report.lines().any(|line| line.contains("clean.rs")),
        "a wait on what a lane publishes was refused:\n{report}"
    );
}

/// Planted ways for a write handler of `mcp-server` to write around its permit, each in its own file,
/// then a read tool calling each writer another crate keeps for the server, and the one file
/// (`write_checkpoint.rs`) and the one permit-holding call site that may.
const PLANTED_PERMIT_BYPASSES: [(&str, &str); 13] = [
    (
        "handler_write_path",
        "use confined_files::VaultRoot;\npub fn handler(vault: &VaultRoot) { let _ = vault.write_path(\"a\"); }\n",
    ),
    (
        "handler_writable",
        "use confined_files::VaultRoot;\npub fn handler(vault: &VaultRoot) { let _ = vault.writable(\"a\"); }\n",
    ),
    (
        "handler_plan",
        "pub fn handler() { let _ = confined_files::apply_all_or_nothing(Vec::new()); }\n",
    ),
    (
        "handler_atomic_write",
        "pub fn handler(path: &confined_files::WritablePath) { let _ = confined_files::write_atomically(path); }\n",
    ),
    (
        "read_tool_appends_a_sidecar_line",
        "pub fn read_tool(sidecar: &confined_files::VaultSidecar) { let _ = sidecar.append_line(\"a\", \"b\"); }\n",
    ),
    (
        "read_tool_replaces_a_sidecar_file",
        "pub fn read_tool(sidecar: &confined_files::VaultSidecar) { let _ = sidecar.replace_text(\"a\", \"b\"); }\n",
    ),
    (
        "read_tool_creates_a_sidecar_file",
        "pub fn read_tool(sidecar: &confined_files::VaultSidecar) { let _ = sidecar.create_text_exclusive(\"a\", \"b\"); }\n",
    ),
    (
        "read_tool_writes_a_binding",
        "pub fn read_tool() { let _ = project_source::write_source_binding(\"v\"); }\n",
    ),
    (
        "read_tool_removes_bindings",
        "pub fn read_tool() { let _ = project_source::remove_source_bindings(\"v\"); }\n",
    ),
    (
        "read_tool_writes_a_receipt",
        "pub fn read_tool() { let _ = project_meaning::finalize_meaning_receipt(\"v\"); }\n",
    ),
    (
        "read_tool_runs_git",
        "pub fn read_tool() { let _ = hardened_git::run_git(\"commit\"); }\n",
    ),
    (
        "read_tool_builds_a_git_command",
        "pub fn read_tool() { let _ = hardened_git::hardened_command(\"commit\"); }\n",
    ),
    (
        "read_tool_through_an_alias",
        "use project_source::write_source_binding as bind;\npub fn read_tool() { let _ = bind(\"v\"); }\n",
    ),
];

const CHECKPOINT_FILE: &str = "#![allow(clippy::disallowed_methods, reason = \"the one file that makes write paths\")]\n\
use confined_files::VaultRoot;\npub fn permit(vault: &VaultRoot) { let _ = vault.write_path(\"a\"); }\n";

/// A write tool's `call`, which holds its permit, says so at the call; an `expect` that nothing
/// fulfils would itself fail `-D warnings`.
const PERMIT_HOLDER: &str = "pub struct Permit;\npub fn call(_permit: &Permit) {\n\
    #[expect(clippy::disallowed_methods, reason = \"`call` holds this write's Permit\")]\n\
    let _ = project_source::write_source_binding(\"v\");\n}\n";

const PERMIT_CLEAN: &str = "use confined_files::VaultRoot;\npub fn handler(vault: &VaultRoot) { let _ = vault.read_path(\"a\"); }\n";

/// Stand-ins for the crates the server's writers live in, with the same item paths, so the
/// planted crate builds offline.
const STAND_INS: [(&str, &str); 4] = [
    (
        "confined-files",
        "pub struct VaultRoot;\npub struct WritablePath;\npub struct VaultSidecar;\n\
impl VaultRoot {\n    pub fn write_path(&self, _slug: &str) -> WritablePath { WritablePath }\n\
    pub fn writable(&self, _file: &str) -> WritablePath { WritablePath }\n\
    pub fn read_path(&self, _slug: &str) -> usize { 0 }\n}\n\
impl VaultSidecar {\n    pub fn append_line(&self, _file: &str, _line: &str) -> usize { 0 }\n\
    pub fn replace_text(&self, _file: &str, _text: &str) -> usize { 0 }\n\
    pub fn create_text_exclusive(&self, _file: &str, _text: &str) -> usize { 0 }\n}\n\
pub fn apply_all_or_nothing(_plan: Vec<u8>) -> usize { 0 }\n\
pub fn write_atomically(_target: &WritablePath) -> usize { 0 }\n",
    ),
    (
        "project-source",
        "mod source_bindings {\n    pub fn write_source_binding(_vault: &str) -> usize { 0 }\n\
    pub fn remove_source_bindings(_vault: &str) -> usize { 0 }\n}\n\
pub use source_bindings::{remove_source_bindings, write_source_binding};\n",
    ),
    (
        "project-meaning",
        "pub fn finalize_meaning_receipt(_vault: &str) -> usize { 0 }\n",
    ),
    (
        "hardened-git",
        "pub fn run_git(_verb: &str) -> usize { 0 }\npub fn hardened_command(_verb: &str) -> usize { 0 }\n",
    ),
];

#[test]
fn a_write_handler_that_goes_around_its_permit_fails_clippy_with_the_servers_own_file() {
    let work = tempfile::tempdir().expect("temp dir");
    let mut dependencies = String::new();
    for (name, text) in STAND_INS {
        let stand_in = work.path().join(name);
        fs::create_dir_all(stand_in.join("src")).expect("stand-in folders");
        fs::write(
            stand_in.join("Cargo.toml"),
            format!("[package]\nname = \"{name}\"\nversion = \"0.0.0\"\nedition = \"2021\"\n\n[workspace]\n"),
        )
        .expect("stand-in manifest");
        fs::write(stand_in.join("src/lib.rs"), text).expect("stand-in");
        dependencies.push_str(&format!("{name} = {{ path = \"../{name}\" }}\n"));
    }
    let krate = work.path().join("planted");
    let source = krate.join("src");
    fs::create_dir_all(&source).expect("folders");
    fs::write(
        krate.join("Cargo.toml"),
        format!(
            "[package]\nname = \"planted\"\nversion = \"0.0.0\"\nedition = \"2021\"\n\n\
[dependencies]\n{dependencies}\n[workspace]\n"
        ),
    )
    .expect("manifest");
    let mut lib = String::new();
    for (name, text) in PLANTED_PERMIT_BYPASSES {
        fs::write(source.join(format!("{name}.rs")), text).expect("planted");
        lib.push_str(&format!("pub mod {name};\n"));
    }
    fs::write(source.join("write_checkpoint.rs"), CHECKPOINT_FILE).expect("checkpoint");
    fs::write(source.join("permit_holder.rs"), PERMIT_HOLDER).expect("permit holder");
    fs::write(source.join("permit_clean.rs"), PERMIT_CLEAN).expect("clean");
    lib.push_str("pub mod write_checkpoint;\npub mod permit_holder;\npub mod permit_clean;\n");
    fs::write(source.join("lib.rs"), lib).expect("lib");
    let configuration = work.path().join("configuration");
    fs::create_dir_all(&configuration).expect("configuration");
    fs::copy(
        crates_folder().join("mcp-server/clippy.toml"),
        configuration.join("clippy.toml"),
    )
    .expect("the server's clippy.toml");

    let output = Command::new(std::env::var_os("CARGO").unwrap_or_else(|| "cargo".into()))
        .args([
            "clippy",
            "--quiet",
            "--message-format",
            "short",
            "--manifest-path",
        ])
        .arg(krate.join("Cargo.toml"))
        .args(["--", "-D", "warnings"])
        .env("CLIPPY_CONF_DIR", &configuration)
        .env("CARGO_TARGET_DIR", work.path().join("target"))
        .env_remove("RUSTC_WORKSPACE_WRAPPER")
        .output()
        .expect("cargo clippy runs");
    let report = String::from_utf8_lossy(&output.stderr);
    assert!(
        !output.status.success(),
        "clippy passed the planted handlers:\n{report}"
    );
    for (name, _) in PLANTED_PERMIT_BYPASSES {
        assert!(
            report
                .lines()
                .any(|line| line.contains(&format!("{name}.rs")) && line.contains("disallowed")),
            "{name} was not refused:\n{report}"
        );
    }
    for allowed in ["write_checkpoint.rs", "permit_holder.rs", "permit_clean.rs"] {
        assert!(
            !report.lines().any(|line| line.contains(allowed)),
            "{allowed} was refused:\n{report}"
        );
    }
}

/// The kinds a crate states, in the order an edge may point: a crate depends on crates of its own
/// kind or an earlier one, never a later one (architecture spec, 3.1).
const KINDS: [&str; 5] = ["foundation", "rule", "service", AREA, "program"];

/// Code that left the app crate whole.
const AREA: &str = "area";

/// The fourteen domains of the architecture spec (3.2), and `shared` for a crate that serves every
/// domain and owns none of their facts.
const DOMAINS: [&str; 15] = [
    "vault",
    "library",
    "organization",
    "connected-source",
    "repository",
    "hosted-sessions",
    "machine",
    "conversations",
    "standing-work",
    "agent-setup",
    "harness",
    "consent-and-settings",
    "record",
    "shell",
    "shared",
];

/// The last word of a name that says what sort of thing a crate is, not what it owns.
const KIND_WORDS: [&str; 13] = [
    "common", "core", "helper", "helpers", "lib", "manager", "managers", "misc", "service",
    "services", "shared", "util", "utils",
];

/// `[R-NAME-1]` for every crate of a `cargo metadata --no-deps` answer that is named for a kind or
/// not in kebab-case.
fn name_offences(metadata: &Value) -> Vec<String> {
    let packages = metadata["packages"].as_array().into_iter().flatten();
    packages
        .filter_map(|package| package["name"].as_str())
        .filter_map(|name| {
            let last = name.rsplit(['-', '_']).next().unwrap_or_default();
            if KIND_WORDS.contains(&last) {
                return Some(format!(
                    "[R-NAME-1] crate `{name}` is named for a kind: name it for what it owns"
                ));
            }
            name.contains('_').then(|| {
                format!(
                    "[R-NAME-1] crate `{name}` is not in kebab-case: write `{}`",
                    name.replace('_', "-")
                )
            })
        })
        .collect()
}

/// `[R-LINT-1]` when the manifest of crate `name` does anything but take the workspace's lints.
fn lint_table_offence(name: &str, manifest: &str) -> Option<String> {
    let manifest: toml::Table = manifest.parse().expect("a manifest is TOML");
    let the_workspaces = toml::Table::from_iter([("workspace".to_string(), true.into())]);
    (manifest.get("lints") != Some(&toml::Value::Table(the_workspaces)))
        .then(|| format!("[R-LINT-1] crate `{name}` has its own `[lints]`: use `workspace = true`"))
}

#[test]
fn every_crate_is_named_for_what_it_owns_and_takes_the_workspace_s_lints() {
    let metadata = workspace_metadata();
    let packages = metadata["packages"].as_array().expect("packages");
    assert!(packages.len() >= 25, "the workspace was not read");
    let mut offences = name_offences(&metadata);
    offences.extend(packages.iter().filter_map(|package| {
        let manifest = package["manifest_path"].as_str().expect("its manifest");
        let manifest = fs::read_to_string(manifest).expect("a readable manifest");
        lint_table_offence(package["name"].as_str().unwrap_or_default(), &manifest)
    }));
    assert_eq!(offences, Vec::<String>::new());
}

#[test]
fn a_crate_named_for_a_kind_and_a_lint_table_of_its_own_are_named() {
    let planted = json!({ "packages": [
        package("x-utils", &[]),
        package("process-manager", &[]),
        package("path-helper", &[]),
        package("agent-services", &[]),
        package("lock-managers", &[]),
        package("machine_facts", &[]),
        package("shared-folder", &[]),
        package("machine-calls", &[]),
    ]});
    assert_eq!(
        name_offences(&planted),
        [
            "[R-NAME-1] crate `x-utils` is named for a kind: name it for what it owns",
            "[R-NAME-1] crate `process-manager` is named for a kind: name it for what it owns",
            "[R-NAME-1] crate `path-helper` is named for a kind: name it for what it owns",
            "[R-NAME-1] crate `agent-services` is named for a kind: name it for what it owns",
            "[R-NAME-1] crate `lock-managers` is named for a kind: name it for what it owns",
            "[R-NAME-1] crate `machine_facts` is not in kebab-case: write `machine-facts`",
        ]
    );
    for own in [
        "",
        "[lints.clippy]\nunwrap_used = \"allow\"\n",
        "[lints]\nclippy.unwrap_used = \"allow\"\n",
        "[lints]\nworkspace = false\n",
        "lints.workspace = true\nlints.rust.unsafe_code = \"allow\"\n",
    ] {
        assert_eq!(
            lint_table_offence("x", own).as_deref(),
            Some("[R-LINT-1] crate `x` has its own `[lints]`: use `workspace = true`"),
            "{own}"
        );
    }
    for shared in [
        "[lints]\n# The workspace's.\nworkspace = true\n\n[features]\nx = []\n",
        "[lints]\nworkspace=true # the workspace's\n",
        "lints.workspace = true\n",
    ] {
        assert_eq!(lint_table_offence("x", shared), None, "{shared}");
    }
}

/// A workspace crate's stated kind and domain.
struct Placement {
    kind: String,
    domain: String,
}

/// Each workspace crate that states a known kind and domain, by name, and an offence for every
/// crate that does not.
fn placements(metadata: &Value) -> (BTreeMap<String, Placement>, Vec<String>) {
    let mut placed = BTreeMap::new();
    let mut offences = Vec::new();
    for package in metadata["packages"].as_array().into_iter().flatten() {
        let name = package["name"].as_str().unwrap_or_default();
        let atlas = |key: &str| {
            package
                .get("metadata")
                .and_then(|metadata| metadata.get("atlas"))
                .and_then(|atlas| atlas.get(key))
                .and_then(Value::as_str)
        };
        let kind = stated(name, "kind", atlas("kind"), &KINDS, &mut offences);
        let domain = stated(name, "domain", atlas("domain"), &DOMAINS, &mut offences);
        if let (Some(kind), Some(domain)) = (kind, domain) {
            placed.insert(
                name.to_string(),
                Placement {
                    kind: kind.to_string(),
                    domain: domain.to_string(),
                },
            );
        }
    }
    (placed, offences)
}

/// `value` when it is one of `known`; otherwise an offence naming the crate and the key.
fn stated<'a>(
    name: &str,
    key: &str,
    value: Option<&'a str>,
    known: &[&str],
    offences: &mut Vec<String>,
) -> Option<&'a str> {
    match value {
        Some(value) if known.contains(&value) => Some(value),
        Some(value) => {
            offences.push(format!(
                "{name} states {key} \"{value}\"; [package.metadata.atlas] {key} is one of {known:?}"
            ));
            None
        }
        None => {
            offences.push(format!(
                "{name} states no {key}: add {key} (one of {known:?}) under [package.metadata.atlas] in its Cargo.toml"
            ));
            None
        }
    }
}

/// Why the edge `from` -> `to` between two workspace crates of the given kinds is not allowed, or
/// nothing when it is.
fn edge_offence(from: &str, from_kind: &str, to: &str, to_kind: &str) -> Option<String> {
    let rank = |kind: &str| KINDS.iter().position(|known| *known == kind);
    match (from_kind, to_kind) {
        ("service", "service") => Some(format!(
            "service crate {from} depends on service crate {to}: services meet through a fact, a composition or a port, never a dependency"
        )),
        ("program", "program") => Some(format!(
            "program {from} depends on program {to}: move what both need into a rule crate"
        )),
        _ if rank(to_kind) > rank(from_kind) => Some(format!(
            "{from_kind} crate {from} depends on {to_kind} crate {to}: a crate depends only on its own kind or an earlier one ({})",
            KINDS.join(", ")
        )),
        _ => None,
    }
}

/// `area_edges` of `shrinking-lists.toml`: which area crate may stand on which other one.
fn listed_area_edges() -> Vec<(String, String)> {
    let text = fs::read_to_string(crates_folder().join("../shrinking-lists.toml"));
    let lists: toml::Table = text.expect("the lists").parse().expect("they are TOML");
    let lines = lists.get("area_edges").and_then(toml::Value::as_array);
    let edge = |line: &toml::Value| {
        let (from, to) = line.as_str()?.split_once(" -> ")?;
        Some((from.to_string(), to.to_string()))
    };
    lines
        .expect("the list `area_edges`")
        .iter()
        .map(|line| edge(line).expect("a line of `area_edges` is `from -> to`"))
        .collect()
}

/// Where the area crates stand on each other otherwise than `listed` says. The other kinds are held by
/// `edge_offence`, and a listed edge is passed over until both its crates have left the app crate.
fn area_edge_offences(metadata: &Value, listed: &[(String, String)]) -> Vec<String> {
    let packages = metadata["packages"].as_array().into_iter().flatten();
    let areas: BTreeMap<&str, &Value> = packages
        .filter(|package| is_an_area(package))
        .filter_map(|package| Some((package["name"].as_str()?, package)))
        .collect();
    let edges = |in_tests: bool| -> BTreeSet<(&str, &str)> {
        let all = areas.iter().flat_map(|(from, package)| {
            let dependencies = package["dependencies"].as_array().into_iter().flatten();
            dependencies.map(move |dependency| (*from, dependency))
        });
        all.filter(|(_, dependency)| (dependency["kind"].as_str() == Some("dev")) == in_tests)
            .filter_map(|(from, dependency)| Some((from, dependency["name"].as_str()?)))
            .filter(|(from, to)| from != to && areas.contains_key(to))
            .collect()
    };
    let shipped = edges(false);
    let stands_on = |upper: &str, lower: &str| {
        let mut waiting = vec![upper];
        let mut seen = BTreeSet::new();
        while let Some(at) = waiting.pop() {
            if at == lower {
                return true;
            }
            if seen.insert(at) {
                waiting.extend(
                    shipped
                        .iter()
                        .filter(|(from, _)| *from == at)
                        .map(|(_, to)| to),
                );
            }
        }
        false
    };
    let listed: BTreeSet<(&str, &str)> = listed
        .iter()
        .map(|(from, to)| (from.as_str(), to.as_str()))
        .collect();
    let new = shipped.difference(&listed).map(|(from, to)| {
        format!(
            "[R17] area crate {from} depends on area crate {to}, an edge not on area_edges: have the root pass it in, or put what both need in a crate below"
        )
    });
    let gone = listed
        .difference(&shipped)
        .filter(|(from, to)| areas.contains_key(from) && areas.contains_key(to))
        .map(|(from, to)| {
            format!(
                "[R17] area_edges lists {from} -> {to}, which is no longer a dependency: take the line off"
            )
        });
    let round = edges(true)
        .into_iter()
        .filter(|(from, to)| stands_on(to, from))
        .map(|(from, to)| {
            format!(
                "[R17] area crate {from} takes {to} for its tests, and {to} stands on {from}: its tests would link two copies of {from}: put the test in {to}"
            )
        });
    new.chain(gone).chain(round).collect()
}

/// Every offence against the crate structure in a `cargo metadata --no-deps` answer: a crate with no
/// known kind or domain, every non-dev edge between workspace crates its kinds forbid, and every edge
/// between area crates that `listed_areas` does not hold, or holds in vain.
fn structure_offences(metadata: &Value, listed_areas: &[(String, String)]) -> Vec<String> {
    let (placed, mut offences) = placements(metadata);
    for package in metadata["packages"].as_array().into_iter().flatten() {
        let name = package["name"].as_str().unwrap_or_default();
        let Some(from) = placed.get(name) else {
            continue;
        };
        for dependency in package["dependencies"].as_array().into_iter().flatten() {
            let depends_on = dependency["name"].as_str().unwrap_or_default();
            if dependency["kind"].as_str() == Some("dev") || depends_on == name {
                continue;
            }
            let Some(to) = placed.get(depends_on) else {
                continue;
            };
            offences.extend(edge_offence(name, &from.kind, depends_on, &to.kind));
        }
    }
    offences.extend(area_edge_offences(metadata, listed_areas));
    offences
}

fn placed_package(name: &str, atlas: &Value, dependencies: &[(&str, Option<&str>)]) -> Value {
    let mut placed = package(name, dependencies);
    if let Some(fields) = placed.as_object_mut() {
        fields.insert("metadata".to_string(), json!({ "atlas": atlas }));
    }
    placed
}

fn area_edges(lines: &[&str]) -> Vec<(String, String)> {
    let parts = lines.iter().filter_map(|line| line.split_once(" -> "));
    parts
        .map(|(from, to)| (from.to_string(), to.to_string()))
        .collect()
}

#[test]
fn an_edge_between_area_crates_that_is_new_gone_or_closes_a_circle_in_tests_is_named() {
    let area = |name: &str, dependencies: &[(&str, Option<&str>)]| {
        placed_package(
            name,
            &json!({ "kind": "area", "domain": "shared" }),
            dependencies,
        )
    };
    let offences = |packages: &[Value], listed: &[&str]| {
        structure_offences(&json!({ "packages": packages }), &area_edges(listed))
    };
    let talks = area("agent-talk", &[]);
    assert_eq!(
        offences(&[area("work-screen", &[("agent-talk", None)]), talks], &[]),
        [
            "[R17] area crate work-screen depends on area crate agent-talk, an edge not on area_edges: have the root pass it in, or put what both need in a crate below"
        ]
    );
    let part = |name: &str, dependencies: &[(&str, Option<&str>)]| {
        let atlas = json!({ "kind": "area", "domain": "shared", "cut_from": "git-review" });
        placed_package(name, &atlas, dependencies)
    };
    assert_eq!(
        offences(
            &[
                part("git-history", &[("shown-changes", None)]),
                part("shown-changes", &[]),
            ],
            &[]
        ),
        [
            "[R17] area crate git-history depends on area crate shown-changes, an edge not on area_edges: have the root pass it in, or put what both need in a crate below"
        ],
        "an edge between two parts of one area is listed too"
    );
    assert_eq!(
        offences(
            &[area("automations", &[]), area("agent-harness", &[])],
            &["automations -> agent-harness"]
        ),
        [
            "[R17] area_edges lists automations -> agent-harness, which is no longer a dependency: take the line off"
        ]
    );
    let in_tests = |from: &str, to: &str| area(from, &[(to, Some("dev"))]);
    let talks = area("agent-talk", &[("fix-runs", None)]);
    let between = area("fix-runs", &[("workarounds", None)]);
    let listed = ["agent-talk -> fix-runs", "fix-runs -> workarounds"];
    assert_eq!(
        offences(
            &[in_tests("workarounds", "agent-talk"), talks, between],
            &listed
        ),
        [
            "[R17] area crate workarounds takes agent-talk for its tests, and agent-talk stands on workarounds: its tests would link two copies of workarounds: put the test in agent-talk"
        ]
    );
    let fine = [
        area(
            "git-review",
            &[("git-calls", None), ("git-review", Some("dev"))],
        ),
        area("git-calls", &[]),
        in_tests("agent-talk", "workarounds"),
        area("workarounds", &[("git-calls", None)]),
    ];
    let listed = [
        "git-review -> git-calls",
        "workarounds -> git-calls",
        "gray-area -> git-review",
    ];
    assert_eq!(offences(&fine, &listed), Vec::<String>::new());
}

/// The rule can fail: each forbidden shape is named, and the shapes the structure allows are not.
#[test]
fn a_crate_with_no_kind_and_a_service_to_service_edge_are_named() {
    let rule = |domain: &str| json!({ "kind": "rule", "domain": domain });
    let service = json!({ "kind": "service", "domain": "repository" });
    let foundation = json!({ "kind": "foundation", "domain": "vault" });
    let area = json!({ "kind": "area", "domain": "vault" });

    let no_kind = json!({ "packages": [
        placed_package("brand-new-rule", &json!({ "domain": "vault" }), &[]),
        package("no-table-at-all", &[]),
    ]});
    let offences = structure_offences(&no_kind, &[]);
    assert_eq!(offences.len(), 3, "{offences:?}");
    assert!(
        offences[0].starts_with("brand-new-rule states no kind"),
        "{offences:?}"
    );
    assert!(
        offences[1].starts_with("no-table-at-all states no kind"),
        "{offences:?}"
    );
    assert!(
        offences[2].starts_with("no-table-at-all states no domain"),
        "{offences:?}"
    );

    let service_to_service = json!({ "packages": [
        placed_package("turn-engine", &service.clone(), &[("standing-work", None)]),
        placed_package("standing-work", &service, &[]),
    ]});
    let offences = structure_offences(&service_to_service, &[]);
    assert_eq!(offences.len(), 1, "{offences:?}");
    assert!(
        offences[0].starts_with("service crate turn-engine depends on service crate standing-work"),
        "{offences:?}"
    );

    let upward = json!({ "packages": [
        placed_package("confined-files", &foundation, &[("source-scan", None)]),
        placed_package("source-scan", &rule("connected-source"), &[]),
    ]});
    assert_eq!(structure_offences(&upward, &[]).len(), 1);

    let unknown = json!({ "packages": [
        placed_package("odd", &json!({ "kind": "helper", "domain": "elsewhere" }), &[]),
    ]});
    assert_eq!(structure_offences(&unknown, &[]).len(), 2);

    let fine = json!({ "packages": [
        placed_package("source-reads", &rule("connected-source"), &[("source-scan", None), ("confined-files", None)]),
        placed_package("source-scan", &rule("connected-source"), &[("wiki-pages", Some("dev"))]),
        placed_package("wiki-pages", &rule("library"), &[]),
        placed_package("confined-files", &foundation, &[("confined-files", Some("dev"))]),
        placed_package("agent-undo", &json!({ "kind": "foundation", "domain": "record" }), &[("confined-files", None)]),
        placed_package("turn-engine", &service, &[("source-reads", None), ("confined-files", None)]),
        placed_package("vault-desk", &area, &[("turn-engine", None), ("source-reads", None)]),
        placed_package("git-desk", &area, &[("vault-desk", None), ("tauri", None)]),
        placed_package("ontology-atlas", &json!({ "kind": "program", "domain": "shell" }), &[("turn-engine", None), ("git-desk", None), ("tauri", None)]),
    ]});
    assert_eq!(
        structure_offences(&fine, &area_edges(&["git-desk -> vault-desk"])),
        Vec::<String>::new()
    );

    let held_up_by_an_area = json!({ "packages": [
        placed_package("turn-engine", &service, &[("vault-desk", None)]),
        placed_package("vault-desk", &area, &[]),
    ]});
    assert_eq!(structure_offences(&held_up_by_an_area, &[]).len(), 1);
}

#[test]
fn every_workspace_crate_states_its_kind_and_domain_and_every_edge_is_allowed() {
    let metadata = workspace_metadata();
    assert_eq!(
        structure_offences(&metadata, &listed_area_edges()),
        Vec::<String>::new(),
        "[I13] an edge the crate structure does not allow"
    );
    let (placed, _) = placements(&metadata);
    assert!(
        placed.len() >= 25,
        "only {} workspace crates were placed",
        placed.len()
    );
}

/// Where the register stands: a file of its own, so a new crate or route changes no line a person wrote.
const REGISTER: &str = "docs/.generated/crates-and-routes.md";
const WRITE_REGISTER: &str = "ATLAS_WRITE_REGISTER=1 cargo test --manifest-path src-tauri/Cargo.toml -p source-rules --test family_boundary";

/// The route ids (`/$locale/_app/topology`) a committed TanStack route tree declares.
fn route_ids(tree: &str) -> Vec<String> {
    let body = tree
        .split("export interface FileRoutesById {")
        .nth(1)
        .and_then(|rest| rest.split('}').next())
        .unwrap_or_default();
    body.lines()
        .filter_map(|line| line.trim().strip_prefix('\'')?.split('\'').next())
        .map(str::to_string)
        .collect()
}

/// A screen's route id as the register writes the address, with its layout folder:
/// `/$locale/_site/guide/$segment` is `/guide/[segment]` in `_site`. Layouts and the language
/// redirects are not screens.
fn route_address(id: &str) -> Option<(String, String)> {
    let inside = id.strip_prefix("/$locale/")?;
    let (layout, rest) = inside.split_once('/')?;
    let segments: Vec<String> = rest
        .split('/')
        .filter(|segment| !segment.is_empty())
        .map(|segment| match segment.strip_prefix('$') {
            Some(param) if !param.is_empty() => format!("[{param}]"),
            _ => segment.to_string(),
        })
        .collect();
    Some((layout.to_string(), format!("/{}", segments.join("/"))))
}

/// One row of the route register: address, layout folder, whether the app's tree has it, file.
type RouteRow = (String, String, bool, String);

/// Every screen of the route trees under `root`, sorted by address.
fn route_rows(root: &Path) -> Vec<RouteRow> {
    let read_tree = |file: &str| {
        lf_line_ends(&fs::read_to_string(root.join("src/app").join(file)).expect("a route tree"))
    };
    let in_the_app = route_ids(&read_tree("app-route-tree.gen.ts"));
    let mut routes: Vec<RouteRow> = route_ids(&read_tree("route-tree.gen.ts"))
        .into_iter()
        .filter_map(|id| {
            let (layout, address) = route_address(&id)?;
            let file = if id.ends_with('/') {
                format!("src/app/routes{id}index.tsx")
            } else {
                format!("src/app/routes{id}.tsx")
            };
            assert!(root.join(&file).is_file(), "{id} has no route file {file}");
            Some((address, layout, in_the_app.contains(&id), file))
        })
        .collect();
    routes.sort();
    routes
}

/// Each crate as a row of the register, by kind, and an offence for each whose manifest has no
/// `description`, which is the sentence that says what the crate holds.
fn crate_rows(metadata: &Value) -> (Vec<String>, Vec<String>) {
    let (placed, _) = placements(metadata);
    let mut offences = Vec::new();
    let mut rows = Vec::new();
    for package in metadata["packages"].as_array().into_iter().flatten() {
        let name = package["name"].as_str().unwrap_or_default();
        let Some(Placement { kind, domain }) = placed.get(name) else {
            continue;
        };
        let holds = package["description"].as_str().unwrap_or_default().trim();
        if holds.is_empty() {
            offences.push(format!(
                "{name} states no `description`: say in one sentence of its Cargo.toml what the crate holds"
            ));
        }
        let holds = holds.replace('|', "\\|").replace('\n', " ");
        let rank = KINDS.iter().position(|known| known == kind);
        rows.push((
            rank,
            name.to_string(),
            format!("| `{name}` | {kind} | {domain} | {holds} |\n"),
        ));
    }
    rows.sort();
    (rows.into_iter().map(|(_, _, row)| row).collect(), offences)
}

/// The text of the register of crates and routes.
fn register(crates: &[String], root: &Path) -> String {
    let routes = route_rows(root);
    assert!(
        routes.len() > 15,
        "the route tree gave {} screens",
        routes.len()
    );
    let mut text = format!(
        "# Crates and routes\n\n\
         <!-- Written from cargo metadata and the route trees by `{WRITE_REGISTER}`. Change a manifest or a route, never this file. -->\n\n\
         ## Crates\n\n\
         By kind, from `[package.metadata.atlas]` and `description` in each manifest. The app is\n\
         `src-tauri/`; every other crate is the folder of its name in `src-tauri/crates/`.\n\n\
         | Crate | Kind | Domain | What it holds |\n|---|---|---|---|\n"
    );
    text.extend(crates.iter().map(String::as_str));
    text.push_str(
        "\n## Routes\n\n\
         From `src/app/route-tree.gen.ts` (the app's own tree is `src/app/app-route-tree.gen.ts`).\n\n\
         | Route | Layout | In the app | File |\n|---|---|---|---|\n",
    );
    for (address, layout, app, file) in &routes {
        let app = if *app { "yes" } else { "no" };
        text.push_str(&format!(
            "| `{address}` | `{layout}` | {app} | `{file}` |\n"
        ));
    }
    text
}

#[test]
fn the_register_of_crates_and_routes_is_generated() {
    let root = source_rules::checkout();
    let metadata = workspace_metadata();
    let (crates, offences) = crate_rows(&metadata);
    assert_eq!(offences, Vec::<String>::new());
    let packages = metadata["packages"].as_array().expect("packages");
    for package in packages.iter().filter(|package| package["name"] != APP) {
        let name = package["name"].as_str().unwrap_or_default();
        let manifest = package["manifest_path"].as_str().unwrap_or_default();
        assert!(
            Path::new(manifest).ends_with(format!("crates/{name}/Cargo.toml")),
            "{manifest} is not in the folder of its crate's name, as the register says"
        );
    }
    assert_eq!(crates.len(), packages.len(), "a crate has no row");

    let expected = register(&crates, &root);
    let path = root.join(REGISTER);
    if std::env::var_os("ATLAS_WRITE_REGISTER").is_some() {
        fs::write(&path, expected).expect("write the register");
        return;
    }
    let found = lf_line_ends(&fs::read_to_string(&path).unwrap_or_default());
    let differs = |(at, line): (usize, &str), other: &str| {
        (!other.lines().any(|it| it == line)).then(|| format!("{}: {line}", at + 1))
    };
    let in_the_file = found.lines().enumerate();
    let from_the_sources = expected.lines().enumerate();
    assert!(
        found == expected,
        "{REGISTER} differs from cargo metadata and the route trees; change the manifest or the route, \
         then run {WRITE_REGISTER}\n--- only in the file\n{}\n--- only generated\n{}",
        Vec::from_iter(in_the_file.filter_map(|line| differs(line, &expected))).join("\n"),
        Vec::from_iter(from_the_sources.filter_map(|line| differs(line, &found))).join("\n"),
    );
}

#[test]
fn a_crate_that_says_nothing_of_itself_is_named() {
    let mut told = placed_package("desk", &json!({ "kind": "rule", "domain": "vault" }), &[]);
    let untold = json!({ "packages": [told.clone()] });
    assert!(crate_rows(&untold).1[0].starts_with("desk states no `description`"));
    told["description"] = json!("A desk | its lamp");
    let (rows, offences) = crate_rows(&json!({ "packages": [told] }));
    assert_eq!(rows, ["| `desk` | rule | vault | A desk \\| its lamp |\n"]);
    assert_eq!(offences, Vec::<String>::new());
}

#[test]
fn a_route_id_reads_as_the_documented_address() {
    let cases = [
        ("/$locale/_app/", Some(("_app", "/"))),
        ("/$locale/_app/ontology/", Some(("_app", "/ontology"))),
        ("/$locale/_app/$", Some(("_app", "/$"))),
        (
            "/$locale/_site/guide/$segment",
            Some(("_site", "/guide/[segment]")),
        ),
        ("/$locale/_app", None),
        ("/$locale", None),
        ("/", None),
    ];
    for (id, expected) in cases {
        let expected = expected.map(|(layout, address)| (layout.to_string(), address.to_string()));
        assert_eq!(route_address(id), expected, "{id}");
    }
}
