//! A family crate reaches the disk only through `confined-files` and runs `git` only through
//! `hardened-git`. Two checks hold that, and neither reads source text:
//!
//! 1. Dependencies: every non-dev dependency of a family crate is on that crate's list below. A
//!    crate that wraps the disk (`walkdir`, `ignore`, `tokio`, `memmap2`, `rustix`, `libc`) is
//!    not on any list, so adding one is a review of this table. `actor-kit` alone
//!    hands work to the blocking pool; a service crate lists `tokio` for the runtime it runs on.
//! 2. The standard library: each family crate's `clippy.toml` is `family_clippy.toml`, which
//!    disallows the entry points of `std::fs` and `std::process`. Clippy resolves the item, so
//!    an alias, a macro expansion, a `#[path]` module or a raw string cannot hide a use. A
//!    planted crate holding each of those is linted here to prove the file can fail.
//!
//! `mcp-server` is a family crate for the first check. It has no `clippy.toml` yet: its feature
//! gated test hooks and its tests spawn and write on purpose, and the server slice that owns
//! them adds the file together with the `allow` for those (see `CLIPPY_PENDING`).
//!
//! 3. Who may depend on whom: every workspace crate states its kind and its domain under
//!    `[package.metadata.atlas]` in its manifest, and an edge between two workspace crates goes
//!    only where its two kinds allow (`structure_offences`). The same answer of `cargo metadata`
//!    writes the register of crates and routes in `docs/ARCHITECTURE.md`, which a hand edit fails
//!    (`the_register_in_the_architecture_document_is_generated`).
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
/// and program come from Rust.
const OWNERS: [&str; 7] = [
    "agent-undo",
    "confined-files",
    "hardened-git",
    "machine-calls",
    "site-data",
    "terminal-host",
    "vault-index",
];

/// The app itself, which is not a family crate.
const APP: &str = "ontology-atlas";

/// The family crates and the only dependencies each may have outside tests. Anything that wraps
/// the disk or a process is absent on purpose.
const FAMILY: [(&str, &[&str]); 59] = [
    (
        "atlas-contract",
        &["iso-time", "serde", "serde_json", "ts-rs", "wire-shape"],
    ),
    ("build-output", &[]),
    ("iso-time", &[]),
    ("rfc3339-time", &["time"]),
    // Tauri started the runtime, and only it can name that one.
    ("command-pool", &["actor-kit", "tauri"]),
    ("secret-text", &[]),
    ("whole-characters", &["memchr"]),
    ("wire-shape", &["proc-macro2", "quote", "syn"]),
    (
        "actor-kit",
        &["atlas-contract", "serde_json", "thiserror", "tokio"],
    ),
    (
        "act-door",
        &[
            "actor-kit",
            "atlas-contract",
            "confined-files",
            // A `Turn` is what a Git command that changes a repository asks for.
            "hardened-git",
            "serde",
            "serde_json",
            "thiserror",
            "tokio",
            "uuid",
        ],
    ),
    // No `serde`: what it holds names the person's folders and is never serialized as it is.
    (
        "machine-facts",
        &["actor-kit", "atlas-contract", "machine-calls", "tokio"],
    ),
    // Reads and writes lines: the pipe they cross is not its own.
    (
        "turn-engine",
        &[
            "actor-kit",
            "agent-programs",
            "agent-protocol",
            "atlas-contract",
            "iso-time",
            "serde",
            "serde_json",
            "tokio",
            // A turn's mandate is held with the turn, and an allow is checked as its line is written.
            "turn-judge",
        ],
    ),
    (
        "agent-programs",
        &["agent-protocol", "atlas-contract", "serde_json"],
    ),
    (
        "agent-protocol",
        &["atlas-contract", "serde", "serde_json", "whole-characters"],
    ),
    (
        "turn-judge",
        &[
            "actor-kit",
            "atlas-contract",
            "confined-files",
            "serde_json",
            "sha2",
        ],
    ),
    (
        "analysis-archive-format",
        &[
            "answer-format",
            "confined-files",
            "indexmap",
            "serde",
            "serde_json",
            "thiserror",
        ],
    ),
    (
        "folder-answers",
        &[
            "answer-format",
            "base64",
            "confined-files",
            "folder-views",
            "icu_properties",
            "meaning-findings",
            "name-match",
            "ontology-graph",
            "open-folder",
            "organization-documents",
            "raw-source-text",
            "serde",
            "ts-rs",
            "vault-document",
            "vault-validation",
            "wiki-pages",
        ],
    ),
    (
        "folder-views",
        &["answer-format", "icu_normalizer", "vault-document"],
    ),
    (
        "open-folder",
        &[
            "answer-format",
            // A folder sent as bytes carries them as base64 (`sent.rs`).
            "base64",
            "confined-files",
            "icu_normalizer",
            "indexmap",
            "name-match",
            "ontology-graph",
            "organization-documents",
            "project-source",
            "rayon",
            "serde",
            // The rows a reopen takes from the derived index, kept as JSON (`rows_cache.rs`).
            "serde_json",
            "thiserror",
            "ts-rs",
            "vault-document",
        ],
    ),
    (
        "agent-file-scan",
        &[
            "answer-format",
            "regex",
            "serde",
            "serde_json",
            "vault-document",
        ],
    ),
    (
        "answer-format",
        &[
            "icu_collator",
            "icu_collections",
            "icu_locale_core",
            "icu_normalizer",
            "icu_provider",
            "iso-time",
            "ryu-js",
            "serde",
            "serde_json",
            "zerovec",
        ],
    ),
    (
        "vault-document",
        &[
            "answer-format",
            "confined-files",
            "icu_normalizer",
            "indexmap",
            "pulldown-cmark",
            "rayon",
            "regex",
            "serde",
            "sha2",
            "thiserror",
        ],
    ),
    (
        "raw-source-text",
        &[
            "answer-format",
            "icu_normalizer",
            "memchr",
            "miniz_oxide",
            "quick-xml",
            "serde",
            "thiserror",
        ],
    ),
    (
        "ontology-graph",
        &[
            "answer-format",
            "indexmap",
            "rayon",
            "serde",
            "sha2",
            "strsim",
            "thiserror",
            "vault-document",
        ],
    ),
    (
        "source-scan",
        &[
            "answer-format",
            "confined-files",
            "hardened-git",
            "indexmap",
            "rayon",
            "serde",
            "serde_json",
            "sha2",
            "thiserror",
            "tree-sitter",
            "tree-sitter-go",
            "tree-sitter-java",
            "tree-sitter-javascript",
            "tree-sitter-kotlin-ng",
            "tree-sitter-python",
            "tree-sitter-rust",
            "tree-sitter-typescript",
            "vault-document",
        ],
    ),
    (
        "repository-survey",
        &[
            "answer-format",
            "confined-files",
            "hardened-git",
            "icu_normalizer",
            "indexmap",
            "rayon",
            "regex",
            "serde",
            "serde_json",
            "source-scan",
        ],
    ),
    (
        "source-reads",
        &[
            "answer-format",
            "confined-files",
            "memchr",
            "rayon",
            "regex",
            "repository-survey",
            "serde_json",
            "source-scan",
            "thiserror",
        ],
    ),
    (
        "meaning-findings",
        &["answer-format", "confined-files", "regex", "vault-document"],
    ),
    (
        "build-depth",
        &[
            "answer-format",
            "confined-files",
            "regex",
            "repository-survey",
            "serde",
            "source-reads",
            "source-scan",
            "vault-document",
        ],
    ),
    (
        "vault-validation",
        &[
            "answer-format",
            "build-depth",
            "confined-files",
            "hardened-git",
            "meaning-findings",
            "serde",
            "sha2",
            "source-scan",
            "vault-document",
        ],
    ),
    (
        "vault-edit",
        &[
            "answer-format",
            "confined-files",
            "icu_normalizer",
            "regex",
            "thiserror",
            "vault-document",
        ],
    ),
    (
        "saved-constellations",
        &[
            "answer-format",
            "atlas-contract",
            "confined-files",
            "serde",
            "serde_json",
            "vault-document",
        ],
    ),
    (
        "document-absorption",
        &["answer-format", "regex", "vault-document"],
    ),
    (
        "wiki-pages",
        &[
            "answer-format",
            "icu_normalizer",
            "regex",
            "serde",
            "vault-document",
        ],
    ),
    (
        "organization-documents",
        &[
            "answer-format",
            // What the page is told of a taught job.
            "atlas-contract",
            "confined-files",
            "icu_normalizer",
            "icu_properties",
            "map-layout",
            "name-match",
            "raw-source-text",
            "rayon",
            "saphyr",
            "saphyr-parser",
            "serde",
            // The request for a job and its answer's lines (`job_request.rs`).
            "serde_json",
            "vault-document",
        ],
    ),
    (
        "automation-flow",
        &[
            "confined-files",
            "saphyr",
            "saphyr-parser",
            "serde",
            "url",
            "vault-document",
        ],
    ),
    (
        "project-source",
        &[
            "answer-format",
            "confined-files",
            "hardened-git",
            "icu_normalizer",
            "indexmap",
            "regex",
            "serde",
            "serde_json",
            "sha2",
            "thiserror",
            "vault-document",
        ],
    ),
    (
        "project-meaning",
        &[
            "answer-format",
            "confined-files",
            "indexmap",
            "ontology-graph",
            "project-source",
            "regex",
            "serde",
            "serde_json",
            "vault-document",
        ],
    ),
    (
        "mcp-server",
        &[
            "analysis-archive-format",
            "map-analysis-record",
            "project-source",
            "project-meaning",
            "build-depth",
            "saved-constellations",
            "document-absorption",
            "wiki-pages",
            "confined-files",
            "whole-characters",
            "hardened-git",
            "vault-document",
            "ontology-graph",
            "source-scan",
            "repository-survey",
            "source-reads",
            "raw-source-text",
            "meaning-findings",
            "vault-validation",
            "vault-edit",
            "answer-format",
            "indexmap",
            "regex",
            "ryu-js",
            "serde",
            "serde_json",
            "sha2",
            "strsim",
            "thiserror",
            "uuid",
        ],
    ),
    (
        "name-match",
        &[
            "answer-format",
            "icu_normalizer",
            "icu_properties",
            "memchr",
            "vault-document",
        ],
    ),
    ("map-layout", &["libm"]),
    // `atlas-contract` for the small map the page is answered with, `libm` for its places.
    (
        "map-model",
        &[
            "answer-format",
            "atlas-contract",
            "libm",
            "map-layout",
            "open-folder",
            "serde",
        ],
    ),
    (
        "map-analysis-record",
        &["answer-format", "confined-files", "serde", "serde_json"],
    ),
    (
        "vault-records",
        &[
            "analysis-archive-format",
            "atlas-contract",
            "confined-files",
            "memchr",
            "saved-constellations",
            "secret-text",
            "serde",
            "serde_json",
            "whole-characters",
        ],
    ),
    (
        "meaning-transition-record",
        &["answer-format", "serde", "sha2"],
    ),
    // It starts no program itself: Git through `hardened-git`, a terminal through `terminal-host`.
    (
        "agent-accounts",
        &["confined-files", "serde", "serde_json", "uuid"],
    ),
    (
        "started-work",
        &[
            "act-door",
            // The account a task runs on for good.
            "agent-accounts",
            "atlas-contract",
            "confined-files",
            "hardened-git",
            "icu_properties",
            "machine-calls",
            "secret-text",
            "serde",
            "serde_json",
            "terminal-host",
            "uuid",
        ],
    ),
    (
        "task-changes",
        &["atlas-contract", "confined-files", "hardened-git"],
    ),
    (
        "changed-file",
        &[
            "atlas-contract",
            "confined-files",
            "secret-text",
            "task-changes",
        ],
    ),
    ("control-tower", &["atlas-contract"]),
    // It is told of changed names by the system and opens no file.
    ("session-signals", &["confined-files", "notify"]),
    // It is handed the lists and the folders of the person, and reads neither itself.
    (
        "tower-watch",
        &[
            "actor-kit",
            "atlas-contract",
            "control-tower",
            "session-signals",
            "tokio",
        ],
    ),
    // It starts no program, not even Git: nobody chose the folders it looks at. `serde` and
    // `serde_json` read and write the one record of what was chosen.
    (
        "folder-projects",
        &[
            "atlas-contract",
            "confined-files",
            "folder-answers",
            "log",
            "serde",
            "serde_json",
            "sha2",
        ],
    ),
    (
        "worktree-conflicts",
        &["confined-files", "hardened-git", "serde"],
    ),
    (
        "workaround-count",
        &[
            "serde",
            "serde_json",
            "tree-sitter",
            "tree-sitter-typescript",
        ],
    ),
    // A test's folders and the index of the vaults in them; no shipped program links it.
    (
        "test-folder",
        &[
            "confined-files",
            "dunce",
            "machine-calls",
            "rustix",
            "tempfile",
            "tokio",
            "vault-index",
        ],
    ),
    // Presses what a test registers; no shipped program links it.
    ("test-acts", &["act-door", "serde_json", "tokio"]),
    // Changes the environment of a test program, and no shipped program links it.
    ("test-git-settings", &["ctor", "rustix", "tempfile"]),
    // Holds the rules of this file; no program links it.
    ("source-rules", &[]),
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
    let kind = package.pointer("/metadata/atlas/kind");
    kind.and_then(Value::as_str) == Some(AREA)
}

/// Every offence in a `cargo metadata --no-deps` answer.
fn dependency_offences(metadata: &Value) -> Vec<String> {
    let mut offences = Vec::new();
    let packages = metadata["packages"].as_array().cloned().unwrap_or_default();
    for package in &packages {
        let name = package["name"].as_str().unwrap_or_default();
        if OWNERS.contains(&name) || name == APP || is_an_area(package) {
            continue;
        }
        let Some((_, allowed)) = FAMILY.iter().find(|(family, _)| *family == name) else {
            offences.push(format!(
                "{name} is a workspace crate this check does not know: classify it as an owner, a family crate or the app"
            ));
            continue;
        };
        for dependency in package["dependencies"].as_array().into_iter().flatten() {
            let kind = dependency["kind"].as_str();
            let depends_on = dependency["name"].as_str().unwrap_or_default();
            if kind == Some("dev") || allowed.contains(&depends_on) {
                continue;
            }
            offences.push(if name == "turn-judge" {
                format!(
                    "[R-TURN-5] `{name}` depends on `{depends_on}`: read the fact before the call and pass it in `JudgeFacts`"
                )
            } else {
                format!(
                    "{name} depends on {depends_on}, which is not on its list in family_boundary.rs"
                )
            });
        }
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
fn every_family_crate_depends_only_on_what_its_list_names() {
    let metadata = workspace_metadata();
    let seen: Vec<&str> = metadata["packages"]
        .as_array()
        .expect("packages")
        .iter()
        .filter_map(|package| package["name"].as_str())
        .collect();
    for (family, _) in FAMILY {
        assert!(seen.contains(&family), "{family} is not a workspace crate");
    }
    assert_eq!(dependency_offences(&metadata), Vec::<String>::new());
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

/// The rule can fail: a crate that wraps the disk is named whatever the family crate is, and a
/// dev-dependency or a listed one is not.
#[test]
fn a_dependency_that_wraps_the_disk_is_named_and_a_listed_or_dev_one_is_not() {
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
            package("vault-document", &[("confined-files", None), (wrapper, None)]),
            package("mcp-server", &[(wrapper, Some("build"))]),
            package("turn-judge", &[(wrapper, None)]),
        ]});
        let offences = dependency_offences(&metadata);
        assert_eq!(offences.len(), 3, "{wrapper}: {offences:?}");
        assert!(
            offences.iter().all(|line| line.contains(wrapper)),
            "{offences:?}"
        );
    }
    let fine = json!({ "packages": [
        package("vault-document", &[("confined-files", None), ("tempfile", Some("dev"))]),
        package("source-scan", &[("hardened-git", None)]),
        package("confined-files", &[("walkdir", None)]),
        package("ontology-atlas", &[("tauri", None)]),
    ]});
    assert_eq!(dependency_offences(&fine), Vec::<String>::new());
    let unknown = json!({ "packages": [package("brand-new-family", &[])] });
    assert_eq!(dependency_offences(&unknown).len(), 1);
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
    for (family, _) in FAMILY {
        let package = packages.iter().find(|package| package["name"] == family);
        let kind = package.and_then(|package| package["metadata"]["atlas"]["kind"].as_str());
        let file = crates_folder().join(family).join("clippy.toml");
        let found = fs::read_to_string(&file).unwrap_or_default();
        offences.extend(clippy_offence(family, kind.unwrap_or_default(), &found));
    }
    assert!(offences.is_empty(), "{}", offences.join("\n"));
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
        _ => "[R-LINT-5] a service crate may wait or queue without a bound",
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

/// The only edges from a rule crate to another rule crate. A new edge needs a line here and
/// its reason in the pull request, and a line whose edge is gone fails until it is removed.
const RULE_EDGES: [(&str, &str); 33] = [
    // The text of a changed file is told only of a file the list has, from the commit it names.
    ("changed-file", "task-changes"),
    // A build file, a source file and a folder of borrowed code are called one thing for both.
    ("folder-projects", "folder-answers"),
    // The page is told these two records by the judge the agents are answered by.
    ("vault-records", "analysis-archive-format"),
    ("vault-records", "saved-constellations"),
    // Every question a screen asks of the folder Rust holds joins that folder to the rule that
    // answers it. The app and the faked runtime of the tests both ask here, so neither joins them
    // itself.
    ("folder-answers", "open-folder"),
    ("folder-answers", "folder-views"),
    ("folder-answers", "ontology-graph"),
    ("folder-answers", "meaning-findings"),
    ("folder-answers", "vault-validation"),
    ("folder-answers", "wiki-pages"),
    // A picked folder is an organization's by the document types that crate names, not by a copy.
    ("folder-answers", "organization-documents"),
    // A saved answer asks for a review when a source holds a word of its question: the desk's own
    // words, looked for in the lines the source reader cites, never a second copy of either.
    ("folder-answers", "name-match"),
    ("folder-answers", "raw-source-text"),
    // The folder Rust holds keeps its graph, the names its searches read, its projects' source
    // paths and which organization documents are drawn by the rules the app and the MCP server
    // share, so neither has a copy of them.
    ("open-folder", "ontology-graph"),
    ("open-folder", "organization-documents"),
    ("open-folder", "name-match"),
    ("open-folder", "project-source"),
    ("vault-validation", "build-depth"),
    ("vault-validation", "meaning-findings"),
    ("vault-validation", "source-scan"),
    ("project-meaning", "ontology-graph"),
    ("project-meaning", "project-source"),
    ("build-depth", "repository-survey"),
    ("build-depth", "source-reads"),
    ("build-depth", "source-scan"),
    ("source-reads", "repository-survey"),
    ("source-reads", "source-scan"),
    ("repository-survey", "source-scan"),
    ("organization-documents", "raw-source-text"),
    // The organization map is placed by the map's unit layout and its Find ranks titles by the
    // app's name matcher; both are pure, so the map's rules test with the folder's on every OS.
    ("organization-documents", "map-layout"),
    ("organization-documents", "name-match"),
    // The map's model is made of the rows the folder Rust holds and is what every view is placed
    // from, so one request reaches its picture without the graph crossing to the WebView and back.
    ("map-model", "open-folder"),
    ("map-model", "map-layout"),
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
    assert!(packages.len() > FAMILY.len(), "the workspace was not read");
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
        ("rule", "rule") if !RULE_EDGES.contains(&(from, to)) => Some(format!(
            "rule crate {from} depends on rule crate {to}, an edge not on RULE_EDGES in family_boundary.rs: remove the dependency, or add the line with its reason in the pull request"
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
    let hosting = area("agent-hosting", &[]);
    assert_eq!(
        offences(
            &[area("work-screen", &[("agent-hosting", None)]), hosting],
            &[]
        ),
        [
            "[R17] area crate work-screen depends on area crate agent-hosting, an edge not on area_edges: have the root pass it in, or put what both need in a crate below"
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
    let hosting = area("agent-hosting", &[("fix-runs", None)]);
    let between = area("fix-runs", &[("workarounds", None)]);
    let listed = ["agent-hosting -> fix-runs", "fix-runs -> workarounds"];
    assert_eq!(
        offences(
            &[in_tests("workarounds", "agent-hosting"), hosting, between],
            &listed
        ),
        [
            "[R17] area crate workarounds takes agent-hosting for its tests, and agent-hosting stands on workarounds: its tests would link two copies of workarounds: put the test in agent-hosting"
        ]
    );
    let fine = [
        area(
            "git-review",
            &[("git-calls", None), ("git-review", Some("dev"))],
        ),
        area("git-calls", &[]),
        in_tests("agent-hosting", "workarounds"),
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
fn a_crate_with_no_kind_a_service_to_service_edge_and_an_unlisted_rule_edge_are_named() {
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

    let unlisted_rule_edge = json!({ "packages": [
        placed_package("source-scan", &rule("connected-source"), &[("wiki-pages", None)]),
        placed_package("wiki-pages", &rule("library"), &[]),
    ]});
    let offences = structure_offences(&unlisted_rule_edge, &[]);
    assert_eq!(offences.len(), 1, "{offences:?}");
    assert!(
        offences[0].starts_with(
            "rule crate source-scan depends on rule crate wiki-pages, an edge not on RULE_EDGES"
        ),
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
    assert_eq!(
        dependency_offences(&held_up_by_an_area).len(),
        1,
        "an area crate has no list"
    );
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
    for (from, to) in RULE_EDGES {
        let edge_exists = metadata["packages"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|package| package["name"].as_str() == Some(from))
            .flat_map(|package| {
                package["dependencies"]
                    .as_array()
                    .cloned()
                    .unwrap_or_default()
            })
            .any(|dependency| {
                dependency["name"].as_str() == Some(to)
                    && dependency["kind"].as_str() != Some("dev")
            });
        assert!(
            edge_exists,
            "[I13] RULE_EDGES lists {from} -> {to}, which is no longer a dependency: remove the line"
        );
    }
}

/// The register's first line; it also says how to write the register again.
const REGISTER_START: &str = "<!-- register:start: written from cargo metadata and the route trees by `ATLAS_WRITE_REGISTER=1 cargo test --manifest-path src-tauri/Cargo.toml -p source-rules --test family_boundary`; change a manifest or a route, never these lines -->";
const REGISTER_END: &str = "<!-- register:end -->";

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

/// A screen's route id as `docs/ARCHITECTURE.md` writes the address, with its layout folder:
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

/// The register of crates and routes, from its first marker to its last.
fn register(metadata: &Value, root: &Path) -> String {
    let (placed, _) = placements(metadata);
    let mut crates: Vec<(usize, String, String, String)> = metadata["packages"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|package| {
            let name = package["name"].as_str()?;
            let placement = placed.get(name)?;
            let manifest = PathBuf::from(package["manifest_path"].as_str()?);
            let folder = manifest.parent()?.strip_prefix(root).ok()?;
            let rank = KINDS.iter().position(|kind| *kind == placement.kind)?;
            Some((
                rank,
                name.to_string(),
                placement.domain.clone(),
                folder.to_string_lossy().replace('\\', "/"),
            ))
        })
        .collect();
    crates.sort();
    assert_eq!(crates.len(), placed.len(), "a placed crate has no folder");
    let routes = route_rows(root);
    assert!(
        routes.len() > 15,
        "the route tree gave {} screens",
        routes.len()
    );

    let mut text = format!("{REGISTER_START}\n\n");
    text.push_str("Crates, by kind, from `[package.metadata.atlas]` in each manifest:\n\n");
    text.push_str("| Crate | Kind | Domain | Folder |\n|---|---|---|---|\n");
    for (rank, name, domain, folder) in &crates {
        let kind = KINDS.get(*rank).copied().unwrap_or_default();
        text.push_str(&format!("| `{name}` | {kind} | {domain} | `{folder}` |\n"));
    }
    text.push_str(
        "\nRoutes, from `src/app/route-tree.gen.ts` (the app's own tree is `src/app/app-route-tree.gen.ts`):\n\n",
    );
    text.push_str("| Route | Layout | In the app | File |\n|---|---|---|---|\n");
    for (address, layout, app, file) in &routes {
        let app = if *app { "yes" } else { "no" };
        text.push_str(&format!(
            "| `{address}` | `{layout}` | {app} | `{file}` |\n"
        ));
    }
    text.push_str(&format!("\n{REGISTER_END}"));
    text
}

/// The register's span in the document, from its first marker to the end of its last.
fn register_span(document: &str) -> Option<std::ops::Range<usize>> {
    let start = document.find("<!-- register:start")?;
    let end = start + document.get(start..)?.find(REGISTER_END)? + REGISTER_END.len();
    Some(start..end)
}

#[test]
fn the_register_in_the_architecture_document_is_generated() {
    let root = source_rules::checkout();
    let path = root.join("docs/ARCHITECTURE.md");
    let document = lf_line_ends(&fs::read_to_string(&path).expect("docs/ARCHITECTURE.md"));
    let span =
        register_span(&document).expect("docs/ARCHITECTURE.md has the register's two markers");
    let expected = register(&workspace_metadata(), &root);
    if std::env::var_os("ATLAS_WRITE_REGISTER").is_some() {
        let mut written = document;
        written.replace_range(span, &expected);
        fs::write(&path, written).expect("write docs/ARCHITECTURE.md");
        return;
    }
    let found = document.get(span).unwrap_or_default();
    assert!(
        found == expected,
        "the register in docs/ARCHITECTURE.md differs from cargo metadata and the route trees; \
         change the manifest or the route, then run ATLAS_WRITE_REGISTER=1 cargo test \
         --manifest-path src-tauri/Cargo.toml -p source-rules --test family_boundary\n\
         --- in the document\n{found}\n--- generated\n{expected}"
    );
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
