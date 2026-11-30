//! A family crate reaches the disk only through `confined-files` and runs `git` only through
//! `hardened-git`. Two checks hold that, and neither reads source text:
//!
//! 1. Dependencies: every non-dev dependency of a family crate is on that crate's list below. A
//!    crate that wraps the disk (`walkdir`, `ignore`, `tokio`, `memmap2`, `rustix`, `libc`) is
//!    not on any list, so adding one is a review of this table.
//! 2. The standard library: each family crate's `clippy.toml` is `family_clippy.toml`, which
//!    disallows the entry points of `std::fs` and `std::process`. Clippy resolves the item, so
//!    an alias, a macro expansion, a `#[path]` module or a raw string cannot hide a use. A
//!    planted crate holding each of those is linted here to prove the file can fail.
//!
//! `mcp-server` is a family crate for the first check. It has no `clippy.toml` yet: its feature
//! gated test hooks and its tests spawn and write on purpose, and the server slice that owns
//! them adds the file together with the `allow` for those (see `CLIPPY_PENDING`).

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use serde_json::{json, Value};

/// Crates that may name the standard library's disk and process items: the two this rule
/// protects, the app's index crate, which carries its own confinement
/// (`vault-index/src/confine.rs`), and the undo store, which reads the vault and writes only its
/// own folder in the app's data.
const OWNERS: [&str; 4] = [
    "agent-undo",
    "confined-files",
    "hardened-git",
    "vault-index",
];

/// The app itself, which is not a family crate.
const APP: &str = "ontology-atlas";

/// The family crates and the only dependencies each may have outside tests. Anything that wraps
/// the disk or a process is absent on purpose.
const FAMILY: [(&str, &[&str]); 20] = [
    ("analysis-archive-format", &[]),
    (
        "answer-format",
        &[
            "icu_collator",
            "icu_collections",
            "icu_locale_core",
            "icu_normalizer",
            "icu_provider",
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
            "serde_json",
            "sha2",
            "strsim",
            "thiserror",
        ],
    ),
    (
        "raw-source-text",
        &[
            "answer-format",
            "icu_normalizer",
            "miniz_oxide",
            "serde",
            "thiserror",
        ],
    ),
    (
        "ontology-graph",
        &[
            "answer-format",
            "indexmap",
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
            "regex",
            "repository-survey",
            "serde_json",
            "source-scan",
            "thiserror",
        ],
    ),
    (
        "meaning-findings",
        &[
            "answer-format",
            "confined-files",
            "regex",
            "serde_json",
            "vault-document",
        ],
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
            "regex",
            "serde",
            "serde_json",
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
            "project-source",
            "project-meaning",
            "build-depth",
            "saved-constellations",
            "document-absorption",
            "wiki-pages",
            "confined-files",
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
        ],
    ),
    ("map-layout", &["libm"]),
];

const CANONICAL_CLIPPY: &str = include_str!("family_clippy.toml");

/// The lines `mcp-server` adds to `disallowed-methods`: a vault is written only through a permit.
const MCP_SERVER_EXTRA: &str = include_str!("mcp_server_clippy_extra.toml");

/// The clippy file a family crate carries: the shared one, and for `mcp-server` the permit lines
/// at the end of its `disallowed-methods` list.
fn expected_clippy(family: &str) -> String {
    clippy_for(family, CANONICAL_CLIPPY, MCP_SERVER_EXTRA)
}

/// [`expected_clippy`] from the two files as checked out, whatever their line ends.
fn clippy_for(family: &str, canonical: &str, extra: &str) -> String {
    let canonical = lf_line_ends(canonical);
    if family == "mcp-server" {
        let list_end = canonical.len() - "]\n".len();
        format!(
            "{}{}]\n",
            canonical.get(..list_end).unwrap_or_default(),
            lf_line_ends(extra)
        )
    } else {
        canonical
    }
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
    for family in ["mcp-server", "vault-document"] {
        assert_eq!(
            clippy_for(family, &crlf(CANONICAL_CLIPPY), &crlf(MCP_SERVER_EXTRA)),
            expected_clippy(family),
            "{family}"
        );
    }
    assert!(
        slash_separated(br"src\elsewhere\io.rs:1:30: error: use of a disallowed method")
            .contains("elsewhere/io.rs")
    );
}

fn crates_folder() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .expect("the crates folder")
        .to_path_buf()
}

/// Every offence in a `cargo metadata --no-deps` answer.
fn dependency_offences(metadata: &Value) -> Vec<String> {
    let mut offences = Vec::new();
    let packages = metadata["packages"].as_array().cloned().unwrap_or_default();
    for package in &packages {
        let name = package["name"].as_str().unwrap_or_default();
        if OWNERS.contains(&name) || name == APP {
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
            offences.push(format!(
                "{name} depends on {depends_on}, which is not on its list in family_boundary.rs"
            ));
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
    let metadata: Value = serde_json::from_slice(&output.stdout).expect("metadata is JSON");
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
        ]});
        let offences = dependency_offences(&metadata);
        assert_eq!(offences.len(), 2, "{wrapper}: {offences:?}");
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

#[test]
fn every_family_crate_carries_the_shared_clippy_file() {
    let mut checked = 0;
    for (family, _) in FAMILY {
        let file = crates_folder().join(family).join("clippy.toml");
        // A checkout that turns line ends into CRLF (Git for Windows) keeps the same file.
        let found = lf_line_ends(&fs::read_to_string(&file).unwrap_or_default());
        assert_eq!(
            found,
            expected_clippy(family),
            "{} must be a copy of tests/family_clippy.toml (mcp-server: plus tests/mcp_server_clippy_extra.toml)",
            file.display()
        );
        checked += 1;
    }
    assert!(checked > 0, "the check found no family crate to hold");
}

/// One planted way to reach the disk or a process, as the file it lives in.
const PLANTED: [(&str, &str); 9] = [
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
    ("path_module", "#[path = \"elsewhere/io.rs\"]\npub mod io_elsewhere;\n"),
];

/// What a family crate may write: paths and bytes, no disk.
const CLEAN: &str = "use std::path::{Path, PathBuf};\nuse std::io::Write;\n\
pub fn f(p: &Path) -> PathBuf { let mut out = Vec::new(); let _ = out.write(b\"x\"); p.join(\"a\") }\n";

#[test]
fn clippy_with_the_shared_file_refuses_every_planted_way_to_reach_the_disk() {
    let work = tempfile::tempdir().expect("temp dir");
    let krate = work.path().join("planted");
    let source = krate.join("src");
    fs::create_dir_all(source.join("elsewhere")).expect("folders");
    fs::write(
        krate.join("Cargo.toml"),
        "[package]\nname = \"planted\"\nversion = \"0.0.0\"\nedition = \"2021\"\n\n[workspace]\n",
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
            "{name} was not refused:\n{report}"
        );
    }
    assert!(
        !report.lines().any(|line| line.contains("clean.rs")),
        "a file that only names paths and bytes was refused:\n{report}"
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
