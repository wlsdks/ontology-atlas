//! The code folder a vault's project is connected to, as the vault's own file records it
//! (`.ontology-atlas/project-sources.json`). The page and an agent can write that file, so a binding
//! is refused unless it agrees with itself and its folder is there. Each refusal names the part that
//! is wrong; `check-failure.ts` holds its sentence.

use std::io::ErrorKind;
use std::path::{Path, PathBuf};

use ::project_source::source_digest;
use confined_files::sha256_hex;
use serde_json::Value;

use super::read::read_text_without_links;
use super::scope::canonical_source_root;

pub(crate) struct BoundSource {
    pub root: PathBuf,
    pub source_id: String,
    pub kind: String,
    pub binding_digest: String,
}

pub(crate) fn resolve_binding(vault: &Path, project: &str) -> Result<BoundSource, String> {
    let binding = resolve_binding_metadata(vault, project)?;
    readable_source_root(&binding)?;
    Ok(binding)
}

/// Refuses a bound folder the person has not granted, or one that cannot be opened any more.
pub(crate) fn readable_source_root(binding: &BoundSource) -> Result<PathBuf, String> {
    canonical_source_root(&binding.root.to_string_lossy()).map_err(|code| {
        if code == "source-root-not-granted" {
            code
        } else {
            "source_unavailable".into()
        }
    })
}

pub(crate) fn resolve_binding_metadata(vault: &Path, project: &str) -> Result<BoundSource, String> {
    let record = Path::new(".ontology-atlas/project-sources.json");
    let text = read_text_without_links(vault, record).map_err(|code| match code.as_str() {
        "source_unavailable" => "binding_missing",
        "unsupported_platform" => "unsupported_platform",
        _ => "binding_unreadable",
    })?;
    let data: Value = serde_json::from_str(&text).map_err(|_| "binding_record_invalid")?;
    binding_from_value(&data, project)
}

fn binding_from_value(data: &Value, project: &str) -> Result<BoundSource, String> {
    match data.get("contractVersion").and_then(Value::as_u64) {
        Some(1) => {}
        Some(newer) if newer > 1 => return Err("binding_record_newer".into()),
        _ => return Err("binding_record_invalid".into()),
    }
    let matches: Vec<_> = data
        .get("bindings")
        .and_then(Value::as_array)
        .ok_or("binding_record_invalid")?
        .iter()
        .filter(|b| b.get("projectSlug").and_then(Value::as_str) == Some(project))
        .collect();
    let binding = match matches.as_slice() {
        [binding] => binding,
        [] => return Err("binding_missing".into()),
        _ => return Err("binding_ambiguous".into()),
    };
    let root = binding
        .get("rootPath")
        .and_then(Value::as_str)
        .ok_or("binding_invalid")?;
    let source_id = binding
        .get("sourceId")
        .and_then(Value::as_str)
        .ok_or("binding_invalid")?;
    let kind = binding
        .get("kind")
        .and_then(Value::as_str)
        .ok_or("binding_invalid")?;
    if !matches!(kind, "git" | "folder")
        || !Path::new(root).is_absolute()
        || binding.get("boundAt").and_then(Value::as_str).is_none()
    {
        return Err("binding_invalid".into());
    }
    let receipt = binding.get("receipt").ok_or("binding_invalid")?;
    if receipt.get("projectSlug").and_then(Value::as_str) != Some(project)
        || receipt.get("sourceId").and_then(Value::as_str) != Some(source_id)
        || receipt.get("sourceKind").and_then(Value::as_str) != Some(kind)
    {
        return Err("binding_invalid".into());
    }
    let root = crate::verbatim::canonicalize(root).map_err(|error| match error.kind() {
        ErrorKind::NotFound | ErrorKind::NotADirectory => "source_missing",
        _ => "source_unavailable",
    })?;
    if !root.is_dir() {
        return Err("source_missing".into());
    }
    if source_digest(&[kind.as_bytes(), root.to_string_lossy().as_bytes()]) != source_id {
        return Err("binding_identity_changed".into());
    }
    Ok(BoundSource {
        root,
        source_id: source_id.into(),
        kind: kind.into(),
        binding_digest: format!(
            "sha256:{}",
            sha256_hex(
                serde_json::to_string(binding)
                    .map_err(|_| "binding_invalid")?
                    .as_bytes(),
            )
        ),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn duplicate_bindings_are_refused_before_a_root_is_used() {
        let binding = json!({"projectSlug":"project"});
        assert!(
            binding_from_value(
                &json!({"contractVersion":1,"bindings":[binding.clone(),binding]}),
                "project"
            )
            .is_err()
        );
    }
}
