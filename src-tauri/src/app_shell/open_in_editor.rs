//! A changed file opened as text, in the program this computer opens text with.
//!
//! Never a plain open: that runs a script and starts whatever a file names. Only a file that Git
//! lists as changed is opened, never a link, whose end nobody was shown.

#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

use std::path::Path;

use super::reveal_failure;
use crate::git::repository_changes::listed_file;

/// Opens the changed file `path`, named from the top of the repository, in the text editor of
/// macOS; elsewhere the file manager shows it in its folder.
#[tauri::command(async)]
pub fn git_open_in_editor(vault_path: String, path: String) -> Result<(), String> {
    crate::blocking::in_place(|| {
        let file = listed_file(&vault_path, &path)?
            .ok_or_else(|| reveal_failure("not a changed plain file".into()))?;
        open_as_text(&file).map_err(reveal_failure)
    })
}

#[cfg(target_os = "macos")]
fn open_as_text(file: &Path) -> Result<(), String> {
    let status = text_editor(file).status().map_err(|err| err.to_string())?;
    if status.success() {
        Ok(())
    } else {
        Err(format!("open exited with status {status}"))
    }
}

#[cfg(target_os = "macos")]
fn text_editor(file: &Path) -> std::process::Command {
    let mut command = std::process::Command::new("/usr/bin/open");
    command.arg("-t").arg(file);
    command
}

#[cfg(not(target_os = "macos"))]
fn open_as_text(file: &Path) -> Result<(), String> {
    super::reveal_in_file_manager(file)
}

#[cfg(all(test, target_os = "macos"))]
mod tests {
    use super::*;

    #[test]
    fn a_file_is_opened_as_text_and_never_run() {
        let command = text_editor(Path::new("/folder/-a run.sh"));
        assert_eq!(command.get_program(), "/usr/bin/open");
        let args: Vec<_> = command.get_args().collect();
        assert_eq!(args, ["-t", "/folder/-a run.sh"]);
    }
}
