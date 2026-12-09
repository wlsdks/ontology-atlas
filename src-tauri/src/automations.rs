//! The automations of the opened folder (`docs/specs/2026-12-05-block-automations.md`): every
//! `automations/<name>.md` at its root, each judged by `automation_flow` for the folder's kind,
//! with its layout order and the parts of its sentence, or with its refusals; the ready-made ones a
//! folder starts from, and adding one of them to the folder by its name.

use automation_flow::{
    read_automations, ready_made, ready_made_text, AutomationListing, FolderKind, ListedAutomation,
    ReadyMadeLanguage, AUTOMATIONS_DIR,
};
use confined_files::VaultRoot;

use crate::coded_error::coded;
use crate::open_vault::pool::{run_on, Pool};
use crate::vault::create::create_vault_text_file;
use crate::vault::scope::canonical_root;
use crate::vault::write::ensure_vault_directory;

/// The name is none of the ready-made automations of an organization folder.
const NOT_READY_MADE: &str = "automation-not-ready-made";
/// The folder already holds a file of that name; it is kept as it is.
const ALREADY_THERE: &str = "automation-already-there";

/// The automation files of the granted folder at `root_path`, judged for a folder of
/// `folder_kind`, in path order, at most `MOST_AUTOMATIONS_LISTED` of them. A file that cannot be read or judged is listed with why; only a
/// folder that is not granted or cannot be opened fails the call.
#[tauri::command]
pub(crate) async fn list_automations(
    root_path: String,
    folder_kind: FolderKind,
) -> Result<AutomationListing, String> {
    let root = canonical_root(&root_path)?;
    let vault = VaultRoot::open(&root).map_err(|error| error.to_string())?;
    Ok(run_on(Pool::Read, move || {
        Ok(read_automations(&vault, folder_kind))
    })
    .await?)
}

/// The ready-made automations of a folder of `folder_kind`, in the language of the app's `locale`,
/// each judged, the one that fits a folder with none yet first. They are built into the app;
/// nothing is read from disk.
#[tauri::command]
pub(crate) async fn ready_made_automations(
    folder_kind: FolderKind,
    locale: String,
) -> Vec<ListedAutomation> {
    ready_made(folder_kind, ReadyMadeLanguage::of_locale(&locale))
}

/// Adds the organization folder's ready-made automation `name` to the granted folder at
/// `root_path` as `automations/<name>.md`, with the text the app holds for it in the language of
/// `locale`. The page names the automation and the locale and nothing else: no text and no path
/// come from it. A file already at that path is kept byte for byte and the call is refused.
#[tauri::command]
pub(crate) async fn add_ready_made_automation(
    root_path: String,
    name: String,
    locale: String,
) -> Result<(), String> {
    let language = ReadyMadeLanguage::of_locale(&locale);
    let text = ready_made_text(FolderKind::Organization, language, &name)
        .ok_or_else(|| coded(NOT_READY_MADE, &name))?;
    let path = format!("{AUTOMATIONS_DIR}/{name}.md");
    ensure_vault_directory(root_path.clone(), AUTOMATIONS_DIR.to_string()).await?;
    let created = create_vault_text_file(root_path, path.clone(), text.to_string()).await?;
    if created {
        Ok(())
    } else {
        Err(coded(ALREADY_THERE, path))
    }
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use automation_flow::Answer;
    use tauri::async_runtime::block_on;

    use super::*;
    use crate::vault::grants::EnforcedScope;

    /// A granted empty folder, removed when dropped.
    struct Folder {
        base: PathBuf,
        vault: PathBuf,
        _scope: EnforcedScope,
    }

    impl Folder {
        fn plant(name: &str) -> Self {
            let base = std::env::temp_dir()
                .join(format!("atlas-automations-{name}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&base);
            let vault = base.join("vault");
            std::fs::create_dir_all(&vault).unwrap();
            let vault = std::fs::canonicalize(vault).unwrap();
            Self {
                _scope: EnforcedScope::granting(std::slice::from_ref(&vault)),
                base,
                vault,
            }
        }

        fn root(&self) -> String {
            self.vault.to_string_lossy().to_string()
        }

        fn text(&self, path: &str) -> Option<String> {
            std::fs::read_to_string(self.vault.join(path)).ok()
        }
    }

    impl Drop for Folder {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.base);
        }
    }

    #[test]
    fn an_added_ready_made_automation_is_the_template_of_its_language_and_lists_judged() {
        for (locale, language) in [
            ("en", ReadyMadeLanguage::English),
            ("ko", ReadyMadeLanguage::Korean),
            ("ja", ReadyMadeLanguage::English),
        ] {
            let folder = Folder::plant(&format!("added-{locale}"));
            block_on(add_ready_made_automation(
                folder.root(),
                "handover".into(),
                locale.into(),
            ))
            .unwrap();
            assert_eq!(
                folder.text("automations/handover.md").as_deref(),
                ready_made_text(FolderKind::Organization, language, "handover"),
                "{locale}"
            );
            let listing =
                block_on(list_automations(folder.root(), FolderKind::Organization)).unwrap();
            assert_eq!(listing.automations.len(), 1, "{locale}");
            assert!(
                matches!(
                    listing.automations.first().map(|listed| &listed.answer),
                    Some(Answer::Judged { .. })
                ),
                "{locale}"
            );
        }
    }

    #[test]
    fn a_file_already_there_is_kept_and_the_add_is_refused() {
        let folder = Folder::plant("already-there");
        std::fs::create_dir_all(folder.vault.join("automations")).unwrap();
        std::fs::write(folder.vault.join("automations/weekly-note.md"), "mine\n").unwrap();
        let refused = block_on(add_ready_made_automation(
            folder.root(),
            "weekly-note".into(),
            "ko".into(),
        ))
        .unwrap_err();
        assert!(refused.starts_with(ALREADY_THERE), "{refused}");
        assert_eq!(
            folder.text("automations/weekly-note.md").as_deref(),
            Some("mine\n")
        );
    }

    #[test]
    fn a_name_outside_the_ready_made_ones_writes_nothing() {
        let folder = Folder::plant("unknown-name");
        for name in ["../escape", "handover.md", "ko/handover", "notes", ""] {
            let refused = block_on(add_ready_made_automation(
                folder.root(),
                name.into(),
                "ko".into(),
            ))
            .unwrap_err();
            assert!(refused.starts_with(NOT_READY_MADE), "{name}: {refused}");
        }
        assert!(std::fs::read_dir(&folder.vault).unwrap().next().is_none());
        assert!(folder.text("escape.md").is_none());
    }
}
