#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]
use std::path::Path;

fn grant_selected_source(path: &Path) -> Result<String, String> {
    let root = crate::verbatim::canonicalize(path).map_err(|error| error.to_string())?;
    if !root.is_dir() {
        return Err("source root must be a directory".into());
    }
    if let Some(reason) = crate::vault::vault_root_rejection(&root) {
        return Err(format!("source-root-rejected:{reason}"));
    }
    crate::vault::grant_source_root(&root);
    Ok(root.to_string_lossy().into_owned())
}

#[tauri::command(async)]
pub fn pick_source_directory(dialog_title: Option<String>) -> Result<Option<String>, String> {
    crate::blocking::in_place(|| {
        let title = dialog_title
            .as_deref()
            .unwrap_or("Select connected code folder");
        rfd::FileDialog::new()
            .set_title(title)
            .pick_folder()
            .map(|path| grant_selected_source(&path))
            .transpose()
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_source_selection_grants_reading_without_vault_writes_or_parent_access() {
        let root_temp = tempfile::tempdir().expect("a temporary folder");
        let root = root_temp.path().join("atlas-source-access");
        let source = root.join("source");
        std::fs::create_dir_all(&source).unwrap();
        let _scope = crate::vault::EnforcedScope::granting(&[]);
        let chosen = grant_selected_source(&source).unwrap();
        assert!(crate::vault::GrantedSource::named(&chosen).is_ok());
        assert_eq!(
            crate::vault::GrantedVault::named(&chosen).unwrap_err(),
            "vault-root-not-granted"
        );
        assert_eq!(
            crate::vault::GrantedSource::named(root.to_str().unwrap()).unwrap_err(),
            "source-root-not-granted"
        );
    }
}
