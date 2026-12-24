//! Saves one text a screen holds, such as an exported report, where the person says.
#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

use confined_files::atomic_temporary_name;
use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

/// Asks where to save `text` and writes it there. Answers the name it was saved under, or nothing
/// when the person cancelled. The page offers a name and gets one back: the folder comes from the
/// panel alone, so no page can write to a place of its own choosing.
///
/// Not `async`: `NSSavePanel` must run on the macOS main thread.
#[tauri::command]
pub(crate) fn save_text_file(
    dialog_title: String,
    file_name: String,
    text: String,
) -> Result<Option<String>, String> {
    let offered = offered_name(&file_name);
    let mut panel = rfd::FileDialog::new()
        .set_title(dialog_title)
        .set_file_name(&offered);
    if let Some(extension) = Path::new(&offered).extension().and_then(|it| it.to_str()) {
        panel = panel.add_filter(extension.to_uppercase(), &[extension]);
    }
    let Some(target) = panel.save_file() else {
        return Ok(None);
    };
    write_text(&target, &text).map_err(|error| format!("save-file-failed: {error}"))?;
    Ok(target
        .file_name()
        .map(|name| name.to_string_lossy().into_owned()))
}

/// The last part alone, so an offered name cannot say a folder. No name at all for one holding a
/// NUL: the Linux panel builds C strings from the name and its extension and panics on that byte.
fn offered_name(file_name: &str) -> String {
    if file_name.contains('\0') {
        return String::new();
    }
    Path::new(file_name)
        .file_name()
        .map_or_else(String::new, |name| name.to_string_lossy().into_owned())
}

/// Written beside the target and moved over it when whole: a full disk leaves the file the person
/// agreed to replace as it was.
fn write_text(target: &Path, text: &str) -> io::Result<()> {
    let beside = beside(target)?;
    let written = fill(&beside, text).and_then(|()| fs::rename(&beside, target));
    if written.is_err() {
        // The first error is the one to tell; a leftover that cannot go is only untidy.
        fs::remove_file(&beside).ok();
    }
    written
}

fn beside(target: &Path) -> io::Result<PathBuf> {
    let name = target
        .file_name()
        .ok_or_else(|| io::Error::from(io::ErrorKind::InvalidInput))?;
    let nonce = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |now| now.as_nanos());
    Ok(target.with_file_name(atomic_temporary_name(
        &name.to_string_lossy(),
        std::process::id(),
        nonce,
        0,
    )))
}

fn fill(path: &Path, text: &str) -> io::Result<()> {
    let mut file = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)?;
    file.write_all(text.as_bytes())?;
    file.sync_all()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn names(folder: &Path) -> Vec<String> {
        fs::read_dir(folder)
            .expect("a test folder")
            .map(|entry| {
                entry
                    .expect("a test entry")
                    .file_name()
                    .to_string_lossy()
                    .into_owned()
            })
            .collect()
    }

    /// The file being replaced has a second name, which shows its bytes after the save: a save that
    /// wrote into it, and so could leave half of it, would change them.
    #[test]
    fn the_text_is_written_whole_over_the_file_the_person_chose() {
        let base = tempfile::tempdir().expect("a test folder");
        let folder = base.path().join("reports");
        fs::create_dir(&folder).expect("a folder to save in");
        let target = folder.join("보고서.md");
        let replaced = base.path().join("replaced");
        fs::write(&target, "an older, longer report").expect("a test file");
        fs::hard_link(&target, &replaced).expect("a second name for it");
        write_text(&target, "새 보고서\n").expect("written");
        assert_eq!(
            fs::read_to_string(&target).expect("read back"),
            "새 보고서\n"
        );
        assert_eq!(
            fs::read_to_string(&replaced).expect("read back"),
            "an older, longer report",
            "the save wrote into the file it replaces"
        );
        assert_eq!(names(&folder), ["보고서.md"]);
    }

    #[test]
    fn a_write_that_fails_leaves_nothing_behind() {
        let folder = tempfile::tempdir().expect("a test folder");
        let target = folder.path().join("report.md");
        fs::create_dir(&target).expect("a folder of that name");
        fs::write(target.join("kept"), "kept").expect("a test file");
        assert!(write_text(&target, "text").is_err());
        assert_eq!(names(folder.path()), ["report.md"]);
        assert_eq!(names(&target), ["kept"]);
    }

    #[test]
    fn an_offered_name_says_no_folder() {
        assert_eq!(offered_name("report.md"), "report.md");
        assert_eq!(offered_name("../../etc/report.md"), "report.md");
        assert_eq!(offered_name("/etc/report.md"), "report.md");
        assert_eq!(offered_name(".."), "");
    }

    #[test]
    fn a_name_holding_a_nul_is_not_offered() {
        assert_eq!(offered_name("report.m\0d"), "");
        assert_eq!(offered_name("re\0port.md"), "");
    }
}
