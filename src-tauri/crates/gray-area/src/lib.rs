//! Gray area: whether the documents a person chose still say what the connected code does. The bundled
//! MCP server reads both sides, Git dates them, and the answer is evidence with no verdict.
//!
//! A check only reads: it writes nothing into the vault or the code, and stops at fixed counts and sizes.
#![deny(unsafe_code)]
#![cfg_attr(
    test,
    expect(
        clippy::disallowed_methods,
        clippy::disallowed_types,
        reason = "a test makes its repository with the plain Git"
    )
)]

#[cfg(test)]
use test_git_settings as _;

mod changed_code;
mod documents;
mod evidence;
mod left_out;
pub mod operations;
pub mod reads;
#[expect(
    clippy::disallowed_types,
    reason = "the one module that starts a program, the bundled MCP server"
)]
mod rpc;
mod scope;
#[cfg_attr(
    not(unix),
    expect(dead_code, reason = "a check reads code only on Unix")
)]
mod stop;
#[cfg(unix)]
#[expect(
    clippy::disallowed_types,
    reason = "it takes the program `rpc` starts, before it runs"
)]
#[expect(
    unsafe_code,
    reason = "the one module that makes a system call with no safe wrapper"
)]
mod system_calls;

use atlas_contract::{Budget, Count, Moment};
use changed_code::read_drift;
use documents::ReadDocument;
use evidence::{
    CheckEvidence, EvidenceBasis, GrayAreaCoverage, GrayAreaEdge, GrayAreaImport, GrayAreaWitness,
    RecordedRead, SnapshotId, SourceId,
};
use git_calls::repo::verify_identity;
use granted_vault::{BoundSource, GrantedVault, resolve_binding};
use left_out::CheckedVault;
use rpc::EvidenceReader;
use scope::{
    digest, excerpt_source_path, observe_scoped_source, safe_source_path, sha256_of,
    source_witness, vault_digest,
};
use serde_json::{Value, json};
use std::collections::{BTreeSet, HashSet};
use std::path::Path;
use std::time::Duration;
use stop::GrayAreaStop as Stop;

const MAX_FILES: usize = 2000;

/// A check walks the code and hands what it read to the program in ways only Unix has. Asked first, so that
/// nobody picks a folder or waits for a check that then cannot run.
pub(crate) fn refuse_where_no_check_runs() -> Result<(), Stop> {
    if cfg!(unix) {
        Ok(())
    } else {
        Err(Stop::UnsupportedPlatform)
    }
}

/// Whether the code folder is still what it was connected as, told apart from Git not answering.
fn same_folder(binding: &BoundSource) -> Result<(), Stop> {
    verify_identity(binding).map_err(|code| {
        if code == "binding_identity_changed" {
            Stop::BindingIdentityChanged
        } else {
            Stop::GitUnavailable
        }
    })
}

fn string<'a>(row: &'a Value, key: &str) -> &'a str {
    row.get(key).and_then(Value::as_str).unwrap_or("")
}
/// A list the reader program always sends. One that is not there is another program's answer, not
/// an empty list.
fn rows(value: &Value, key: &str) -> Result<Vec<Value>, Stop> {
    let list = value.get(key).and_then(Value::as_array).cloned();
    list.ok_or(Stop::ReaderUnavailable)
}

/// What the documents themselves call unknown: the rows about `scope`, how many the folder has, and
/// whether the program sent fewer.
fn recorded_reads(growth: &Value, scope: &[String]) -> Result<(Vec<Value>, u64, bool), Stop> {
    let sent = rows(growth, "nextReads")?;
    let total = growth
        .pointer("/summary/nextReads")
        .and_then(Value::as_u64)
        .ok_or(Stop::ReaderUnavailable)?;
    let is_cut = total > sent.len() as u64;
    let about_scope = |row: &Value| scope.iter().any(|slug| slug == string(row, "slug"));
    Ok((
        sent.into_iter().filter(about_scope).collect(),
        total,
        is_cut,
    ))
}
/// The most concepts one check chooses, and the most documents and code folders it reads for them.
const MOST_CHOSEN: usize = 12;
const MOST_DOCUMENTS: usize = 40;
const MOST_FOLDERS: usize = 16;

fn dependency(edge: &Value) -> bool {
    matches!(string(edge, "via"), "dependencies" | "depends_on")
}

fn selected_scope(
    nodes: &[Value],
    edges: &[Value],
    project: &str,
    uids: &[String],
) -> Result<(Vec<String>, HashSet<String>), Stop> {
    if uids.len() > MOST_CHOSEN {
        return Err(Stop::ScopeLimit);
    }
    if uids.is_empty()
        || !nodes
            .iter()
            .any(|n| string(n, "slug") == project && string(n, "kind") == "project")
    {
        return Err(Stop::ScopeInvalid);
    }
    let mut contained = HashSet::from([project.to_string()]);
    loop {
        let previous = contained.len();
        for edge in edges {
            let (from, to) = if string(edge, "via") == "domain" {
                (string(edge, "to"), string(edge, "from"))
            } else {
                (string(edge, "from"), string(edge, "to"))
            };
            if matches!(
                string(edge, "via"),
                "domain" | "domains" | "capabilities" | "elements" | "contains"
            ) && contained.contains(from)
            {
                contained.insert(to.to_string());
            }
        }
        if previous == contained.len() {
            break;
        }
    }
    let mut scope = HashSet::new();
    for uid in uids {
        let matches: Vec<_> = nodes.iter().filter(|n| string(n, "uid") == uid).collect();
        let [node] = matches.as_slice() else {
            return Err(Stop::ScopeInvalid);
        };
        if !contained.contains(string(node, "slug")) {
            return Err(Stop::ScopeInvalid);
        }
        scope.insert(string(node, "slug").to_string());
    }
    let mut groups: HashSet<String> = nodes
        .iter()
        .filter(|n| {
            uids.iter().any(|uid| uid == string(n, "uid"))
                && matches!(string(n, "kind"), "project" | "domain" | "capability")
        })
        .map(|n| string(n, "slug").into())
        .collect();
    loop {
        let previous = groups.len();
        for edge in edges {
            if !matches!(
                string(edge, "via"),
                "domains" | "domain" | "capabilities" | "elements" | "contains"
            ) {
                continue;
            }
            let (parent, child) = if string(edge, "via") == "domain" {
                (string(edge, "to"), string(edge, "from"))
            } else {
                (string(edge, "from"), string(edge, "to"))
            };
            if groups.contains(parent) && contained.contains(child) {
                groups.insert(child.into());
            }
        }
        if previous == groups.len() {
            break;
        }
    }
    scope.extend(groups);
    for _ in 0..2 {
        let previous = scope.clone();
        for edge in edges.iter().filter(|e| dependency(e)) {
            let from = string(edge, "from");
            let to = string(edge, "to");
            if previous.contains(from) && contained.contains(to) {
                scope.insert(to.into());
            }
            if previous.contains(to) && contained.contains(from) {
                scope.insert(from.into());
            }
        }
    }
    let mut result: Vec<_> = scope.into_iter().collect();
    result.sort();
    if result.len() > MOST_DOCUMENTS {
        return Err(Stop::ScopeLimit);
    }
    Ok((result, contained))
}

/// The capabilities outside `scope` that an element of it belongs to, as many as there is room for.
/// Their sentences say what the element is for, so its finding shows them; the code of these
/// capabilities is not checked.
fn capabilities_around(nodes: &[Value], edges: &[Value], scope: &[String]) -> Vec<String> {
    let kind_of = |slug: &str, kind: &str| {
        nodes
            .iter()
            .any(|node| string(node, "slug") == slug && string(node, "kind") == kind)
    };
    let holders: BTreeSet<&str> = edges
        .iter()
        .filter(|edge| matches!(string(edge, "via"), "elements" | "contains"))
        .filter(|edge| {
            let to = string(edge, "to");
            scope.iter().any(|slug| slug == to) && kind_of(to, "element")
        })
        .map(|edge| string(edge, "from"))
        .filter(|from| !scope.iter().any(|slug| slug == from) && kind_of(from, "capability"))
        .collect();
    let room = MOST_DOCUMENTS.saturating_sub(scope.len());
    holders.into_iter().take(room).map(str::to_string).collect()
}

/// The folders of the code that the documents of `scope` name, inside the code folder.
fn source_folders(nodes: &[Value], scope: &[String]) -> Result<Vec<String>, Stop> {
    let folders: BTreeSet<String> = nodes
        .iter()
        .filter(|node| scope.iter().any(|slug| slug == string(node, "slug")))
        .map(|node| string(node, "path"))
        .filter(|path| !path.is_empty())
        .map(Path::new)
        .filter(|path| safe_source_path(path))
        .filter_map(|path| {
            let parent = path.parent()?.to_string_lossy();
            Some(if parent.is_empty() {
                ".".into()
            } else {
                parent.into_owned()
            })
        })
        .collect();
    if folders.is_empty() {
        return Err(Stop::ScopeNoCode);
    }
    if folders.len() > MOST_FOLDERS {
        return Err(Stop::ScopeLimit);
    }
    Ok(folders.into_iter().collect())
}

/// What a check goes by, taken before it reads anything.
struct Asked {
    project_slug: String,
    selected_uids: Vec<String>,
    binding: BoundSource,
    body_digest: String,
}

/// Both histories and the commits behind them, each as long as one read of Git may take. Later than
/// that the dates are unread, and the answer goes without them.
const LONGEST_DATES: Duration = Duration::from_mins(6);
/// The program twice, the dates, and the walks of both folders, with room to wait for a turn.
const LONGEST_CHECK: Duration = Duration::from_mins(10);
const _: () =
    assert!(2 * rpc::LONGEST.as_secs() + LONGEST_DATES.as_secs() < LONGEST_CHECK.as_secs());

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
fn read_evidence(
    vault: &GrantedVault,
    checked: &CheckedVault<'_>,
    asked: Asked,
    budget: &Budget,
) -> Result<CheckEvidence, Stop> {
    let Asked {
        project_slug,
        selected_uids,
        binding,
        body_digest,
    } = asked;
    let nothing = scope::SourceObservation::empty();
    let mut reader = EvidenceReader::start(checked.folder(), &nothing, budget)?;
    let graph = reader.call(
        "compile_ontology",
        &json!({"nodesLimit":500,"edgesLimit":500}),
    )?;
    if graph
        .pointer("/nodesPagination/hasMore")
        .and_then(Value::as_bool)
        == Some(true)
        || graph
            .pointer("/edgesPagination/hasMore")
            .and_then(Value::as_bool)
            == Some(true)
    {
        return Err(Stop::GraphLimit);
    }
    let nodes = rows(&graph, "nodes")?;
    let edges = rows(&graph, "edges")?;
    let (mut scope, contained) = selected_scope(&nodes, &edges, &project_slug, &selected_uids)?;
    let source_folders = source_folders(&nodes, &scope)?;
    drop(reader);
    let source_root = binding.granted()?;
    let source = observe_scoped_source(&source_root, &source_folders)?;
    let imports_available = !source.limited;
    let mut reader = EvidenceReader::start(checked.folder(), &source, budget)?;
    let import_result = if imports_available {
        reader
            .call("infer_imports", &json!({"maxFiles":MAX_FILES,"sourceFolders":source_folders,"ignore":source.ignored_names,"reconcile":false,"reviewMode":"full","allowLargeResponse":true}))
            // This one reads code, so its refusal is about the code folder, not the ontology.
            .map_err(|code| if code == Stop::ReaderRefused { Stop::SourceUnavailable } else { code })?
    } else {
        json!({"edges":[],"unresolved":[],"filesScanned":0})
    };
    if imports_available
        && import_result
            .pointer("/readBoundary/contract")
            .and_then(Value::as_str)
            != Some("confinedSourceReads:v1")
    {
        return Err(Stop::ReaderBoundaryUnavailable);
    }
    let imports = rows(&import_result, "edges")?;
    let unresolved = rows(&import_result, "unresolved")?.len();
    let scope_paths: HashSet<_> = nodes
        .iter()
        .filter(|n| scope.iter().any(|s| s == string(n, "slug")))
        .map(|n| string(n, "path"))
        .filter(|p| !p.is_empty())
        .collect();
    let mut implicated_paths = HashSet::new();
    for edge in &imports {
        if scope_paths.contains(string(edge, "from")) || scope_paths.contains(string(edge, "to")) {
            implicated_paths.insert(string(edge, "from"));
            implicated_paths.insert(string(edge, "to"));
        }
    }
    for node in &nodes {
        if contained.contains(string(node, "slug"))
            && implicated_paths.contains(string(node, "path"))
            && !scope.iter().any(|s| s == string(node, "slug"))
        {
            scope.push(string(node, "slug").into());
        }
    }
    scope.sort();
    scope.dedup();
    if scope.len() > MOST_DOCUMENTS {
        return Err(Stop::ScopeLimit);
    }
    let around = capabilities_around(&nodes, &edges, &scope);
    let read: Vec<&String> = scope.iter().chain(&around).collect();
    let mut documents = Vec::new();
    for chunk in read.chunks(20) {
        let result = reader.call("get_concepts", &json!({"slugs":chunk,"body":"full"}))?;
        for row in rows(&result, "concepts")? {
            if row.pointer("/bodyInfo/truncated").and_then(Value::as_bool) == Some(true) {
                return Err(Stop::VaultLimit);
            }
            if row.get("ok").and_then(Value::as_bool) == Some(false) || row.get("body").is_none() {
                return Err(Stop::ScopeChanged);
            }
            documents.push(ReadDocument::of(
                &row,
                checked.document(string(&row, "slug")),
            )?);
        }
    }
    let beside = documents.split_off(scope.len().min(documents.len()));
    let growth = reader.call(
        "query_ontology",
        &json!({"operation":"growth_plan","limit":100}),
    )?;
    let (recorded_reads, reads_total, reads_limited) = recorded_reads(&growth, &scope)?;
    let mut source_paths: Vec<String> = documents
        .iter()
        .filter_map(|read| read.node.code())
        .map(str::to_string)
        .collect();
    source_paths.sort();
    source_paths.dedup();
    let witnesses_limited = source_paths.len() > MOST_WITNESSES;
    source_paths.truncate(MOST_WITNESSES);
    let witnesses: Vec<GrayAreaWitness> = source_paths
        .iter()
        .map(|path| source_witness(&source_root, &source, path))
        .collect();
    let drift = read_drift(
        &vault.to_string_lossy(),
        &binding,
        &documents,
        &budget.share(LONGEST_DATES),
    );
    let nodes = documents
        .into_iter()
        .chain(beside)
        .map(|read| read.node)
        .collect();
    let basis = EvidenceBasis {
        project_slug,
        selected_uids,
        source_id: SourceId(binding.source_id),
        source_fingerprint: source.fingerprint,
        source_roots: source_folders.clone(),
        graph_digest: string(&graph, "graphHash").into(),
        body_digest,
        binding_digest: binding.binding_digest,
    };
    let mut limits = vec![
        "static_imports_only",
        "implementation_parent_folders_only_other_callers_unmeasured",
        "two_recorded_dependency_hops",
        "source_ranges_only",
        "historical_gaps_unverified",
    ];
    if !imports_available {
        limits.push("source_scan_unavailable");
    }
    if witnesses_limited {
        limits.push("witness_file_limit");
    }
    let files_scanned = import_result
        .get("filesScanned")
        .and_then(Value::as_u64)
        .ok_or(Stop::ReaderUnavailable)?;
    let mut identity = serde_json::to_vec(&basis).map_err(|_| Stop::ReaderUnavailable)?;
    identity.extend(serde_json::to_vec(&witnesses).map_err(|_| Stop::ReaderUnavailable)?);
    Ok(CheckEvidence {
        snapshot_id: SnapshotId(digest(&identity)),
        measured_at: Moment::parse(&rfc3339_time::now_text()).ok_or(Stop::Unexplained)?,
        basis,
        nodes,
        edges: edges.iter().map(GrayAreaEdge::of).collect(),
        imports: imports.iter().map(GrayAreaImport::of).collect(),
        drift: drift.rows,
        recorded_reads: recorded_reads.iter().map(RecordedRead::of).collect(),
        witnesses,
        left_out: checked.left_out().to_vec(),
        coverage: GrayAreaCoverage {
            files_scanned: Count::of(files_scanned),
            inventory_files: Count::of(source.files.len() as u64),
            source_folders,
            max_files: Count::of(MAX_FILES as u64),
            imports_available,
            imports_limited: imports_limited(files_scanned, source.files.len()),
            unresolved_imports: Count::of(unresolved as u64),
            unsupported: vec!["runtime dispatch", "unsupported languages"],
            reads_limited,
            recorded_reads_total: Count::of(reads_total),
            dates: drift.dates,
            undated: Count::of(drift.undated as u64),
            limits,
        },
    })
}

/// Whether the import scan left files out: it stopped at the cap while the inventory holds more
/// than the cap. A repository of exactly `MAX_FILES` files, all scanned, is not limited.
fn imports_limited(files_scanned: u64, inventory_files: usize) -> bool {
    files_scanned >= MAX_FILES as u64 && inventory_files > MAX_FILES
}

/// The most code files one check shows lines of.
const MOST_WITNESSES: usize = 16;

/// A code file whose lines were shown, and the digest of its whole text.
struct SeenFile<'a> {
    path: &'a str,
    sha256: &'a str,
}

fn seen_files(witnesses: &[GrayAreaWitness]) -> Vec<SeenFile<'_>> {
    let read = witnesses.iter().filter_map(|witness| match witness {
        GrayAreaWitness::Read {
            path,
            full_file_sha256,
            ..
        } => Some(SeenFile {
            path,
            sha256: full_file_sha256,
        }),
        GrayAreaWitness::Refused { .. } => None,
    });
    read.collect()
}

/// Whether the documents, the connection and the code are all what they were at the check.
fn still_stands(
    vault: &GrantedVault,
    basis: &EvidenceBasis,
    seen: &[SeenFile<'_>],
    budget: &Budget,
) -> Result<bool, Stop> {
    refuse_where_no_check_runs()?;
    let binding = resolve_binding(vault, &basis.project_slug)?;
    if binding.source_id != basis.source_id.0
        || binding.binding_digest != basis.binding_digest
        || vault_digest(vault)? != basis.body_digest
    {
        return Ok(false);
    }
    same_folder(&binding)?;
    if basis.source_roots.is_empty() {
        return Ok(false);
    }
    budget.left()?;
    let source_root = binding.granted()?;
    let source = observe_scoped_source(&source_root, &basis.source_roots)?;
    if source.fingerprint != basis.source_fingerprint {
        return Ok(false);
    }
    for file in seen {
        if !excerpt_source_path(Path::new(file.path)) {
            return Ok(false);
        }
        let text = source_root.read_text(Path::new(file.path))?;
        if text.as_bytes().contains(&0)
            || text.len() > 256 * 1024
            || sha256_of(&text) != file.sha256
        {
            return Ok(false);
        }
    }
    Ok(true)
}
#[cfg(all(test, unix))]
#[path = "tests.rs"]
#[expect(
    clippy::unwrap_used,
    reason = "test helpers unwrap, and Clippy does not read a `cfg(all(test, unix))` module as tests"
)]
mod unix_tests;

#[cfg(all(test, not(unix)))]
#[allow(
    clippy::unwrap_used,
    clippy::indexing_slicing,
    clippy::panic,
    reason = "built only off Unix, where Clippy may not read this module as tests"
)]
mod unsupported_platform_tests {
    use super::*;
    use crate::operations::asked_tests::{evidence, scope, standing};
    use std::fs;

    #[test]
    fn a_connection_that_can_be_read_starts_no_check_and_changes_no_file() {
        let root_temp = tempfile::tempdir().expect("a temporary folder");
        let root = root_temp.path().join(format!(
            "atlas-gray-unsupported-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir(&root).unwrap();
        let root = granted_vault::GrantedVault::named(root.to_str().unwrap()).unwrap();
        fs::create_dir(root.join(".ontology-atlas")).unwrap();
        let source = b"export const untouched = true;\n";
        fs::write(root.join("source.ts"), source).unwrap();
        let recorded = confined_files::verbatim::as_recorded(&root).to_string_lossy();
        let source_id = project_source::source_digest(&[b"folder", recorded.as_bytes()]);
        let binding = json!({"projectSlug":"project","sourceId":source_id,"rootPath":recorded,"kind":"folder","boundAt":"2026-09-28","receipt":{"projectSlug":"project","sourceId":source_id,"sourceKind":"folder"}});
        let sidecar = json!({"contractVersion":1,"bindings":[binding]}).to_string();
        fs::write(root.join(".ontology-atlas/project-sources.json"), &sidecar).unwrap();
        let basis = EvidenceBasis {
            project_slug: "project".into(),
            selected_uids: vec!["node".into()],
            source_id: SourceId(source_id),
            source_fingerprint: "unmeasured".into(),
            source_roots: vec![".".into()],
            graph_digest: "unmeasured".into(),
            body_digest: "unmeasured".into(),
            binding_digest: "unmeasured".into(),
        };
        for stopped in [
            scope(&root, "project", None),
            evidence(&root, &["node"], "unmeasured"),
        ] {
            assert_eq!(stopped["why"], "unsupported-platform", "{stopped}");
        }
        assert_eq!(standing(&root, &basis, &[]), json!(false));
        assert_eq!(
            observe_scoped_source(&root, &[".".into()]).err(),
            Some(Stop::UnsupportedPlatform)
        );
        assert_eq!(fs::read(root.join("source.ts")).unwrap(), source);
        assert_eq!(
            fs::read_to_string(root.join(".ontology-atlas/project-sources.json")).unwrap(),
            sidecar
        );
        assert_eq!(fs::read_dir(&root).unwrap().count(), 2);
        assert_eq!(
            fs::read_dir(root.join(".ontology-atlas")).unwrap().count(),
            1
        );
    }
}
