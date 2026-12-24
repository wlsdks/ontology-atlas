//! A changed file opened as text, in the program this computer opens text with.
//!
//! Never a plain open: that runs a script and starts whatever a file names.

use std::path::Path;

use super::reveal_failure;

/// Opens `file` in the text editor of macOS; elsewhere the file manager shows it in its folder.
pub(crate) fn open_as_text(file: &Path) -> Result<(), String> {
    hand_over(file).map_err(reveal_failure)
}

#[cfg(target_os = "macos")]
fn hand_over(file: &Path) -> Result<(), String> {
    super::finished_opening(text_editor(file), super::OPEN_DEADLINE)
}

#[cfg(target_os = "macos")]
fn text_editor(file: &Path) -> std::process::Command {
    let mut command = super::open_command();
    command.arg("-t").arg(file);
    command
}

#[cfg(not(target_os = "macos"))]
fn hand_over(file: &Path) -> Result<(), String> {
    super::reveal_in_file_manager(file)
}

#[cfg(all(test, target_os = "macos"))]
mod tests {
    use super::*;

    #[test]
    fn a_file_is_opened_as_text_and_never_run() {
        let command = text_editor(Path::new("/folder/-a run.sh"));
        assert_eq!(command.get_program(), "open");
        let args: Vec<_> = command.get_args().collect();
        assert_eq!(args, ["-t", "/folder/-a run.sh"]);
    }
}
