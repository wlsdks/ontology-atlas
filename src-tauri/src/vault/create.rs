#[cfg(windows)]
use super::scope::resolve_write_target_inside;
#[cfg(unix)]
use super::scope::{canonical_root, normalize_relative_path, resolve_directory_target_inside};
use crate::blocking::run_blocking;
#[cfg(unix)]
use crate::confined_files;
#[cfg(unix)]
use std::fs;
#[cfg(unix)]
use std::path::Path;

/// Create-only: existing entries are preserved byte for byte.
#[tauri::command]
pub(crate) async fn create_vault_text_file(
    root_path: String,
    relative_path: String,
    content: String,
) -> Result<bool, String> {
    run_blocking(move || {
        let written = crate::vault::undo_store::person_write(&root_path, &relative_path, || {
            match create_vault_text_file_after_validation(
                &root_path,
                &relative_path,
                &content,
                || {},
            ) {
                Ok(true) => Ok(()),
                Ok(false) => Err(NotCreated::NameTaken),
                Err(error) => Err(NotCreated::Failed(error)),
            }
        });
        match written {
            Ok(()) => Ok(true),
            Err(NotCreated::NameTaken) => Ok(false),
            Err(NotCreated::Failed(error)) => Err(error),
        }
    })
    .await
}

enum NotCreated {
    NameTaken,
    Failed(String),
}

fn create_vault_text_file_after_validation(
    root_path: &str,
    relative_path: &str,
    content: &str,
    after_validation: impl FnOnce(),
) -> Result<bool, String> {
    #[cfg(unix)]
    {
        let root = canonical_root(root_path)?;
        let relative = normalize_relative_path(relative_path)?;
        let parent_relative = relative.parent().unwrap_or_else(|| Path::new(""));
        resolve_directory_target_inside(root_path, &parent_relative.to_string_lossy())?;
        let target = root.join(&relative);
        match fs::symlink_metadata(&target) {
            Ok(metadata) if metadata.file_type().is_symlink() => {
                return Err("resolved path must stay inside the selected vault".into());
            }
            Ok(_) => {}
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(error.to_string()),
        }
        let root_handle = confined_files::open_absolute_directory_no_follow(&root)?;
        let (parent, file_name) = confined_files::open_entry_parent(&root_handle, relative_path)?;
        after_validation();
        confined_files::create_entry_atomically(&parent, &file_name, content, 0o666)
    }
    #[cfg(windows)]
    {
        use std::io::Write;
        let path = resolve_write_target_inside(root_path, relative_path)?;
        after_validation();
        let (folder, file_name) = super::scope::held_parent(&path)?;
        folder
            .create_file_with(file_name, |file| file.write_all(content.as_bytes()))
            .map(|created| created == ::confined_files::Created::New)
            .map_err(|error| error.to_string())
    }
}

#[cfg(test)]
mod create_only_tests {
    use super::create_vault_text_file_after_validation;
    use std::fs;

    fn fixture() -> crate::test_folder::TestFolder {
        let root = crate::test_folder::TestFolder::new("create-only");
        fs::create_dir_all(root.join("vault/wiki/answers")).unwrap();
        root
    }

    #[test]
    fn creates_complete_content_and_preserves_existing_bytes_without_temporary_debris() {
        let base = fixture();
        let vault = base.join("vault");
        let target = vault.join("wiki/answers/answer.md");
        let create = |text: &str| {
            create_vault_text_file_after_validation(
                &vault.to_string_lossy(),
                "wiki/answers/answer.md",
                text,
                || {},
            )
        };
        assert!(create("first answer — complete").unwrap());
        assert!(!create("replacement must not land").unwrap());
        assert_eq!(
            fs::read_to_string(&target).unwrap(),
            "first answer — complete"
        );
        assert_eq!(fs::read_dir(target.parent().unwrap()).unwrap().count(), 1);
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn a_destination_created_after_validation_is_not_overwritten() {
        let base = fixture();
        let vault = base.join("vault");
        let target = vault.join("wiki/answers/answer.md");
        let created = create_vault_text_file_after_validation(
            &vault.to_string_lossy(),
            "wiki/answers/answer.md",
            "late writer",
            || fs::write(&target, "racing writer").unwrap(),
        )
        .unwrap();
        assert!(!created);
        assert_eq!(fs::read_to_string(&target).unwrap(), "racing writer");
        assert_eq!(fs::read_dir(target.parent().unwrap()).unwrap().count(), 1);
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn concurrent_creators_publish_exactly_one_complete_winner() {
        let base = fixture();
        let vault = base.join("vault");
        let barrier = std::sync::Arc::new(std::sync::Barrier::new(2));
        let threads: Vec<_> = ["answer A", "answer B"]
            .into_iter()
            .map(|text| {
                let root = vault.to_string_lossy().into_owned();
                let barrier = barrier.clone();
                std::thread::spawn(move || {
                    create_vault_text_file_after_validation(
                        &root,
                        "wiki/answers/answer.md",
                        text,
                        || {
                            barrier.wait();
                        },
                    )
                    .unwrap()
                })
            })
            .collect();
        let winners = threads
            .into_iter()
            .map(|thread| thread.join().unwrap())
            .filter(|created| *created)
            .count();
        assert_eq!(winners, 1);
        let text = fs::read_to_string(vault.join("wiki/answers/answer.md")).unwrap();
        assert!(text == "answer A" || text == "answer B");
        assert_eq!(fs::read_dir(vault.join("wiki/answers")).unwrap().count(), 1);
        fs::remove_dir_all(base).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn rejects_symlinks_and_keeps_the_open_parent_after_a_directory_swap() {
        use std::os::unix::fs::symlink;
        let base = fixture();
        let vault = base.join("vault");
        let outside = base.join("outside");
        fs::create_dir(&outside).unwrap();
        fs::write(outside.join("answer.md"), "outside original").unwrap();
        symlink(outside.join("answer.md"), vault.join("linked.md")).unwrap();
        assert!(
            create_vault_text_file_after_validation(
                &vault.to_string_lossy(),
                "linked.md",
                "must not land",
                || {}
            )
            .is_err()
        );
        assert!(
            create_vault_text_file_after_validation(
                &vault.to_string_lossy(),
                "../outside/answer.md",
                "must not land",
                || {}
            )
            .is_err()
        );
        let parent = vault.join("wiki/answers");
        let parked = vault.join("wiki/parked");
        assert!(
            create_vault_text_file_after_validation(
                &vault.to_string_lossy(),
                "wiki/answers/answer.md",
                "inside complete",
                || {
                    fs::rename(&parent, &parked).unwrap();
                    symlink(&outside, &parent).unwrap();
                }
            )
            .unwrap()
        );
        assert_eq!(
            fs::read_to_string(outside.join("answer.md")).unwrap(),
            "outside original"
        );
        assert_eq!(
            fs::read_to_string(parked.join("answer.md")).unwrap(),
            "inside complete"
        );
        assert_eq!(fs::read_dir(&parked).unwrap().count(), 1);
        fs::remove_dir_all(base).unwrap();
    }

    /// A junction swapped in for the note's folder after the check, as on Unix a symlink is:
    /// the create is refused, and nothing reaches the folder it leads to.
    #[cfg(windows)]
    #[test]
    fn on_windows_a_junction_swapped_in_after_the_check_is_refused_outside() {
        use crate::test_folder::{carried_out, swap_in_junction};
        let base = fixture();
        let vault = base.join("vault");
        let answers = vault.join("wiki/answers");
        let outside = base.join("outside");
        fs::create_dir(&outside).unwrap();

        let created = create_vault_text_file_after_validation(
            &vault.to_string_lossy(),
            "wiki/answers/answer.md",
            "must not land",
            || swap_in_junction(&answers, &vault.join("wiki/parked"), &outside),
        );

        assert_eq!(
            carried_out(&answers, &outside),
            Vec::<std::ffi::OsString>::new()
        );
        assert_eq!(
            created,
            Err("resolved path must stay inside the selected vault".to_string())
        );
    }
}
