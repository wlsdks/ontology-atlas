#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]
mod changed_code;
mod documents;
mod left_out;
pub(crate) mod operations;
pub(crate) mod reads;
mod rpc;
pub(crate) mod scope;

use crate::git::verify_identity;
use crate::vault::project_binding::{
    BoundSource, readable_source_root, resolve_binding, resolve_binding_metadata,
};
use crate::vault::read::read_text_without_links;
use changed_code::read_drift;
use documents::ReadDocument;
use left_out::CheckedVault;
use rpc::EvidenceReader;
use scope::{
    digest, excerpt_source_path, observe_scoped_source, safe_source_path, source_witness,
    vault_digest,
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::{BTreeSet, HashSet};
use std::path::{Path, PathBuf};

const MAX_FILES: usize = 2000;
#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EvidenceBasis {
    project_slug: String,
    selected_uids: Vec<String>,
    source_id: String,
    source_fingerprint: String,
    source_roots: Vec<String>,
    graph_digest: String,
    body_digest: String,
    binding_digest: String,
}

/// The granted ontology folder. Whatever the system says of one it cannot open is not the code's.
fn opened_vault(vault_path: &str) -> Result<PathBuf, String> {
    crate::canonical_root(vault_path).map_err(|code| {
        if code == "vault-root-not-granted" {
            code
        } else {
            "vault_unavailable".into()
        }
    })
}

/// Whether the code folder is still what it was connected as, told apart from Git not answering.
fn same_folder(binding: &BoundSource) -> Result<(), String> {
    verify_identity(binding).map_err(|code| {
        if code == "binding_identity_changed" {
            code
        } else {
            "git_unavailable".into()
        }
    })
}

fn string<'a>(row: &'a Value, key: &str) -> &'a str {
    row.get(key).and_then(Value::as_str).unwrap_or("")
}
/// A list the reader program always sends. One that is not there is another program's answer, not
/// an empty list.
fn rows(value: &Value, key: &str) -> Result<Vec<Value>, String> {
    let list = value.get(key).and_then(Value::as_array).cloned();
    list.ok_or_else(|| "reader_unavailable".into())
}

/// What the documents themselves call unknown: the rows about `scope`, how many the folder has, and
/// whether the program sent fewer.
fn recorded_reads(growth: &Value, scope: &[String]) -> Result<(Vec<Value>, u64, bool), String> {
    let sent = rows(growth, "nextReads")?;
    let total = growth
        .pointer("/summary/nextReads")
        .and_then(Value::as_u64)
        .ok_or("reader_unavailable")?;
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
) -> Result<(Vec<String>, HashSet<String>), String> {
    if uids.len() > MOST_CHOSEN {
        return Err("scope_limit".into());
    }
    if uids.is_empty()
        || !nodes
            .iter()
            .any(|n| string(n, "slug") == project && string(n, "kind") == "project")
    {
        return Err("scope_invalid".into());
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
            return Err("scope_invalid".into());
        };
        if !contained.contains(string(node, "slug")) {
            return Err("scope_invalid".into());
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
        return Err("scope_limit".into());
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
fn source_folders(nodes: &[Value], scope: &[String]) -> Result<Vec<String>, String> {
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
        return Err("scope_no_code".into());
    }
    if folders.len() > MOST_FOLDERS {
        return Err("scope_limit".into());
    }
    Ok(folders.into_iter().collect())
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
fn read_evidence(
    vault_path: &str,
    checked: &CheckedVault<'_>,
    project_slug: String,
    selected_uids: Vec<String>,
    binding: BoundSource,
    body_digest: String,
) -> Result<Value, String> {
    let mut reader = EvidenceReader::start(checked.folder(), &scope::SourceObservation::empty())?;
    let graph = reader.call(
        "compile_ontology",
        json!({"nodesLimit":500,"edgesLimit":500}),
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
        return Err("graph_limit".into());
    }
    let nodes = rows(&graph, "nodes")?;
    let edges = rows(&graph, "edges")?;
    let (mut scope, contained) = selected_scope(&nodes, &edges, &project_slug, &selected_uids)?;
    let source_folders = source_folders(&nodes, &scope)?;
    drop(reader);
    let source = observe_scoped_source(&binding.root, &source_folders)?;
    let imports_available = !source.limited;
    let mut reader = EvidenceReader::start(checked.folder(), &source)?;
    let import_result = if imports_available {
        reader
            .call("infer_imports", json!({"maxFiles":MAX_FILES,"sourceFolders":source_folders,"ignore":source.ignored_names,"reconcile":false,"reviewMode":"full","allowLargeResponse":true}))
            // This one reads code, so its refusal is about the code folder, not the ontology.
            .map_err(|code| if code == "reader_refused" { "source_unavailable".into() } else { code })?
    } else {
        json!({"edges":[],"unresolved":[],"filesScanned":0})
    };
    if imports_available
        && import_result
            .pointer("/readBoundary/contract")
            .and_then(Value::as_str)
            != Some("confinedSourceReads:v1")
    {
        return Err("reader_boundary_unavailable".into());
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
        return Err("scope_limit".into());
    }
    let around = capabilities_around(&nodes, &edges, &scope);
    let read: Vec<&String> = scope.iter().chain(&around).collect();
    let mut documents = Vec::new();
    for chunk in read.chunks(20) {
        let result = reader.call("get_concepts", json!({"slugs":chunk,"body":"full"}))?;
        for row in rows(&result, "concepts")? {
            if row.pointer("/bodyInfo/truncated").and_then(Value::as_bool) == Some(true) {
                return Err("vault_limit".into());
            }
            if row.get("ok").and_then(Value::as_bool) == Some(false) || row.get("body").is_none() {
                return Err("scope_changed".into());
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
        json!({"operation":"growth_plan","limit":100}),
    )?;
    let (recorded_reads, reads_total, reads_limited) = recorded_reads(&growth, &scope)?;
    let mut source_paths: Vec<String> = documents
        .iter()
        .map(|read| string(&read.row, "path").to_string())
        .filter(|p| !p.is_empty())
        .collect();
    source_paths.sort();
    source_paths.dedup();
    let witnesses_limited = source_paths.len() > 16;
    source_paths.truncate(16);
    let witnesses: Vec<Value> = source_paths
        .iter()
        .map(|path| source_witness(&binding.root, &source, path))
        .collect();
    let drift = read_drift(vault_path, &binding, &documents);
    let documents: Vec<Value> = documents
        .into_iter()
        .chain(beside)
        .map(|read| read.row)
        .collect();
    let basis = EvidenceBasis {
        project_slug,
        selected_uids,
        source_id: binding.source_id,
        source_fingerprint: source.fingerprint,
        source_roots: source_folders.clone(),
        graph_digest: string(&graph, "graphHash").into(),
        body_digest,
        binding_digest: binding.binding_digest,
    };
    if !check_basis(vault_path, &basis, &witnesses)? {
        return Err("changed_during_read".into());
    }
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
        .ok_or("reader_unavailable")?;
    let mut identity = serde_json::to_vec(&basis).map_err(|_| "reader_unavailable")?;
    identity.extend(serde_json::to_vec(&witnesses).map_err(|_| "reader_unavailable")?);
    Ok(json!({
        "contract":"grayAreaEvidence:v1","leftOut":checked.left_out(),"snapshotId":digest(&identity),"measuredAt":crate::rfc3339::now_text(),"basis":basis,
        "nodes":documents,"edges":edges,"imports":imports,"drift":drift.rows,"recordedReads":recorded_reads,"witnesses":witnesses,
        "coverage":{"filesScanned":files_scanned,"inventoryFiles":source.files.len(),"sourceFolders":source_folders,"maxFiles":MAX_FILES,"importsAvailable":imports_available,"importsLimited":imports_limited(files_scanned, source.files.len()),"unresolvedImports":unresolved,"unsupported":["runtime dispatch","unsupported languages"],"readsLimited":reads_limited,"recordedReadsTotal":reads_total,"dates":drift.dates,"undated":drift.undated,"limits":limits}
    }))
}

/// The evidence of one check. A document whose `uid` does not tell it apart is left out and named
/// under `leftOut`, in the answer and beside the `code` of a refusal it may have caused.
#[tauri::command(async)]
pub fn read_gray_area_evidence(
    vault_path: String,
    project_slug: String,
    selected_uids: Vec<String>,
    expected_binding_digest: String,
) -> Result<Value, Value> {
    crate::blocking::in_place(|| {
        let vault = opened_vault(&vault_path).map_err(Value::String)?;
        let binding = resolve_binding(&vault, &project_slug).map_err(Value::String)?;
        same_folder(&binding).map_err(Value::String)?;
        if binding.binding_digest != expected_binding_digest {
            return Err(json!("binding_changed"));
        }
        // Taken before the notes may be copied, so words saved in between never pass as the ones read.
        let body_digest = vault_digest(&vault).map_err(Value::String)?;
        let checked = CheckedVault::of(&vault).map_err(Value::String)?;
        read_evidence(
            &vault_path,
            &checked,
            project_slug,
            selected_uids,
            binding,
            body_digest,
        )
        .map_err(|code| {
            if checked.left_out().is_empty() {
                Value::String(code)
            } else {
                json!({"code":code,"leftOut":checked.left_out()})
            }
        })
    })
}

/// Whether the import scan left files out: it stopped at the cap while the inventory holds more
/// than the cap. A repository of exactly `MAX_FILES` files, all scanned, is not limited.
fn imports_limited(files_scanned: u64, inventory_files: usize) -> bool {
    files_scanned >= MAX_FILES as u64 && inventory_files > MAX_FILES
}

fn check_basis(
    vault_path: &str,
    basis: &EvidenceBasis,
    witnesses: &[Value],
) -> Result<bool, String> {
    if witnesses.len() > 16 {
        return Ok(false);
    }
    let vault = opened_vault(vault_path)?;
    let binding = resolve_binding(&vault, &basis.project_slug)?;
    if binding.source_id != basis.source_id
        || binding.binding_digest != basis.binding_digest
        || vault_digest(&vault)? != basis.body_digest
    {
        return Ok(false);
    }
    same_folder(&binding)?;
    if basis.source_roots.is_empty() {
        return Ok(false);
    }
    let source = observe_scoped_source(&binding.root, &basis.source_roots)?;
    if source.fingerprint != basis.source_fingerprint {
        return Ok(false);
    }
    for witness in witnesses.iter().filter(|w| string(w, "status") == "read") {
        let path = string(witness, "path");
        if !excerpt_source_path(Path::new(path)) {
            return Ok(false);
        }
        let text = read_text_without_links(&binding.root, Path::new(path))
            .map_err(|_| "source_unavailable")?;
        if text.as_bytes().contains(&0)
            || text.len() > 256 * 1024
            || digest(text.as_bytes()).trim_start_matches("sha256:")
                != string(witness, "fullFileSha256")
        {
            return Ok(false);
        }
    }
    Ok(true)
}
#[tauri::command(async)]
pub fn check_gray_area_evidence(
    vault_path: String,
    basis: EvidenceBasis,
    witnesses: Vec<Value>,
) -> Result<bool, String> {
    crate::blocking::in_place(|| check_basis(&vault_path, &basis, &witnesses))
}

#[tauri::command(async)]
pub fn preview_gray_area_scope(
    vault_path: String,
    project_slug: String,
    selected_source_path: Option<String>,
    expected_binding_digest: Option<String>,
) -> Result<Value, Value> {
    crate::blocking::in_place(|| {
        let vault = opened_vault(&vault_path).map_err(Value::String)?;
        let binding = resolve_binding_metadata(&vault, &project_slug).map_err(Value::String)?;
        if let Some(reason) = crate::vault_root_rejection(&binding.root) {
            return Err(json!(format!("vault-root-rejected:{reason}")));
        }
        if selected_source_path.is_some() != expected_binding_digest.is_some()
            || expected_binding_digest
                .as_ref()
                .is_some_and(|digest| digest != &binding.binding_digest)
        {
            return Err(json!("binding_changed"));
        }
        if let Some(selected) = selected_source_path
            && crate::verbatim::canonicalize(selected).ok().as_ref() != Some(&binding.root)
        {
            return Err(json!("source_selection_mismatch"));
        }
        if let Err(error) = readable_source_root(&binding) {
            if error != "source-root-not-granted" {
                return Err(Value::String(error));
            }
            let explained = crate::vault::grants::explain_refusal(error);
            let (code, detail) = explained
                .split_once(": ")
                .map_or((explained.as_str(), None), |(code, detail)| {
                    (code, Some(detail))
                });
            return Err(
                json!({"code":code,"detail":detail,"sourcePath":binding.root.to_string_lossy(),"bindingDigest":binding.binding_digest}),
            );
        }
        same_folder(&binding).map_err(Value::String)?;
        Ok(
            json!({"projectSlug":project_slug,"sourcePath":binding.root.to_string_lossy(),"sourceId":binding.source_id,"bindingDigest":binding.binding_digest,"maxFiles":MAX_FILES}),
        )
    })
}

#[cfg(all(test, unix))]
#[path = "gray_area/tests.rs"]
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
    use std::fs;

    #[test]
    fn existing_folders_do_not_enable_the_unsupported_reader_or_change_files() {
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
        let root = crate::canonical_root(root.to_str().unwrap()).unwrap();
        fs::create_dir(root.join(".ontology-atlas")).unwrap();
        let source = b"export const untouched = true;\n";
        fs::write(root.join("source.ts"), source).unwrap();
        let source_id =
            ::project_source::source_digest(&[b"folder", root.to_string_lossy().as_bytes()]);
        let binding = json!({"projectSlug":"project","sourceId":source_id,"rootPath":root,"kind":"folder","boundAt":"2026-09-28","receipt":{"projectSlug":"project","sourceId":source_id,"sourceKind":"folder"}});
        let sidecar = json!({"contractVersion":1,"bindings":[binding]}).to_string();
        fs::write(root.join(".ontology-atlas/project-sources.json"), &sidecar).unwrap();
        let basis = EvidenceBasis {
            project_slug: "project".into(),
            selected_uids: vec!["node".into()],
            source_id,
            source_fingerprint: "unmeasured".into(),
            source_roots: vec![".".into()],
            graph_digest: "unmeasured".into(),
            body_digest: "unmeasured".into(),
            binding_digest: "unmeasured".into(),
        };
        let path = root.to_string_lossy().into_owned();
        assert_eq!(
            preview_gray_area_scope(path.clone(), "project".into(), None, None).unwrap_err(),
            json!("unsupported_platform")
        );
        assert_eq!(
            read_gray_area_evidence(
                path.clone(),
                "project".into(),
                vec!["node".into()],
                "unmeasured".into()
            )
            .unwrap_err(),
            json!("unsupported_platform")
        );
        assert_eq!(
            check_gray_area_evidence(path, basis, vec![])
                .err()
                .as_deref(),
            Some("unsupported_platform")
        );
        assert_eq!(
            read_text_without_links(&root, Path::new("source.ts"))
                .err()
                .as_deref(),
            Some("unsupported_platform")
        );
        assert_eq!(
            observe_scoped_source(&root, &[".".into()]).err().as_deref(),
            Some("unsupported_platform")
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
