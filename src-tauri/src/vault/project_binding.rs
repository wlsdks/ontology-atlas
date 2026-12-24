//! The code folder a vault's project is connected to, as the vault's own file records it
//! (`.ontology-atlas/project-sources.json`). The page and an agent can write that file, so a binding
//! is refused unless it agrees with itself and its folder is there.

use std::path::{Path, PathBuf};

use ::project_source::source_digest;
use confined_files::sha256_hex;
use serde_json::Value;

use super::granted::{GrantedSource, GrantedVault};
use super::scope::may_look_at;

pub(crate) struct BoundSource {
    pub root: PathBuf,
    pub source_id: String,
    pub kind: String,
    pub binding_digest: String,
}

impl BoundSource {
    /// The grant of the connected folder, asked now, for the reads of its files.
    pub(crate) fn granted(&self) -> Result<GrantedSource, String> {
        GrantedSource::named(&self.root.to_string_lossy())
    }
}

pub(crate) fn resolve_binding(vault: &GrantedVault, project: &str) -> Result<BoundSource, String> {
    let binding = resolve_binding_metadata(vault, project)?;
    binding.granted()?;
    Ok(binding)
}

pub(crate) fn resolve_binding_metadata(
    vault: &GrantedVault,
    project: &str,
) -> Result<BoundSource, String> {
    let text = vault.read_text(Path::new(".ontology-atlas/project-sources.json"))?;
    let data: Value = serde_json::from_str(&text).map_err(|_| "binding_invalid")?;
    binding_from_value(&data, project)
}

fn binding_from_value(data: &Value, project: &str) -> Result<BoundSource, String> {
    if data.get("contractVersion").and_then(Value::as_u64) != Some(1) {
        return Err("binding_invalid".into());
    }
    let matches: Vec<_> = data
        .get("bindings")
        .and_then(Value::as_array)
        .ok_or("binding_invalid")?
        .iter()
        .filter(|b| b.get("projectSlug").and_then(Value::as_str) == Some(project))
        .collect();
    let [binding] = matches.as_slice() else {
        return Err("binding_ambiguous".into());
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
    let root = if may_look_at(Path::new(root)) {
        let real = crate::verbatim::canonicalize(root).map_err(|_| "source_unavailable")?;
        if !real.is_dir() {
            return Err("source_unavailable".into());
        }
        if source_digest(&[kind.as_bytes(), real.to_string_lossy().as_bytes()]) != source_id {
            return Err("binding_identity_changed".into());
        }
        real
    } else {
        // No grant is on that computer, so every ask for the folder is refused before the disk is.
        PathBuf::from(root)
    };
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

    /// It used to be resolved first, which signs the person in to the computer the file names.
    #[cfg(windows)]
    #[test]
    fn a_share_nobody_opened_is_refused_by_its_grant_and_not_looked_for() {
        let _scope = crate::vault::EnforcedScope::granting(&[]);
        let binding = json!({
            "projectSlug": "project", "sourceId": "any", "kind": "folder",
            "rootPath": r"\\localhost\atlas-no-such-share\code", "boundAt": "2026-12-24T00:00:00.000Z",
            "receipt": { "projectSlug": "project", "sourceId": "any", "sourceKind": "folder" },
        });
        let bound = binding_from_value(
            &json!({"contractVersion":1,"bindings":[binding]}),
            "project",
        );
        assert_eq!(
            bound.unwrap().granted().unwrap_err(),
            "source-root-not-granted"
        );
    }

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
