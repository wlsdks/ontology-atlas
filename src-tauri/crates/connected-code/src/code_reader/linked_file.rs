//! Which file of a code folder a concept may be linked to by hand. No file is opened.

use std::path::Path;

use super::refusal::path_refusal;
use super::{OUTSIDE, SECRET};
use crate::harness_source::relative_text;
use confined_files::verbatim::canonicalize;

const NOT_A_FILE: &str = "concept-code-file-not-a-file";

/// Where `file` really lies under `root`, spelled as the disk spells it, by the code reader's rule:
/// a link cannot name what the file it points at could not.
pub fn path_in(root: &Path, file: &Path) -> Result<String, String> {
    let real = |path: &Path| canonicalize(path).map_err(|_| OUTSIDE.to_string());
    let file = real(file)?;
    let relative = file.strip_prefix(real(root)?).map_err(|_| OUTSIDE)?;
    let path = relative_text(relative).ok_or(OUTSIDE)?;
    if !file.is_file() {
        return Err(NOT_A_FILE.into());
    }
    match path_refusal(&path) {
        // A hidden file is refused for the same reason as one named for its keys.
        Some(refusal) if refusal != OUTSIDE => Err(SECRET.into()),
        Some(refusal) => Err(refusal.into()),
        None => Ok(path),
    }
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;

    fn repository() -> tempfile::TempDir {
        let base = tempfile::tempdir().expect("a test folder");
        fs::create_dir_all(base.path().join("store/src")).expect("a code folder");
        fs::write(base.path().join("store/src/stock.ts"), "").expect("a code file");
        base
    }

    #[test]
    fn a_picked_file_is_named_from_the_code_folder() {
        let base = repository();
        let root = base.path().join("store");
        assert_eq!(
            path_in(&root, &root.join("src/stock.ts")).as_deref(),
            Ok("src/stock.ts")
        );
    }

    #[test]
    fn a_file_outside_the_code_folder_is_refused() {
        let base = repository();
        let root = base.path().join("store");
        let beside = base.path().join("store-old.ts");
        fs::write(&beside, "").expect("a file beside the code folder");
        assert_eq!(path_in(&root, &beside), Err(OUTSIDE.into()));
        assert_eq!(path_in(&root, &root.join("gone.ts")), Err(OUTSIDE.into()));
    }

    #[test]
    fn a_file_that_can_hold_keys_is_refused_by_its_name() {
        let base = repository();
        let root = base.path().join("store");
        for name in [".env", "credentials.json", ".npmrc"] {
            let file = root.join(name);
            fs::write(&file, "").expect("a file named for its keys");
            assert_eq!(path_in(&root, &file), Err(SECRET.into()), "{name}");
        }
    }

    /// The macOS chooser offers a folder such as `App.xcodeproj` as one file.
    #[test]
    fn a_folder_offered_as_a_file_is_refused() {
        let base = repository();
        let root = base.path().join("store");
        assert_eq!(path_in(&root, &root.join("src")), Err(NOT_A_FILE.into()));
    }

    #[cfg(unix)]
    #[test]
    fn a_link_is_judged_by_the_file_it_points_at() {
        use std::os::unix::fs::symlink;
        let base = repository();
        let root = base.path().join("store");
        let outside = base.path().join("outside.ts");
        fs::write(&outside, "").expect("a file outside");
        fs::write(root.join(".env"), "").expect("a file named for its keys");
        for (link, target, answer) in [
            ("out.ts", outside, Err(OUTSIDE.to_string())),
            ("keys.ts", root.join(".env"), Err(SECRET.to_string())),
            (
                "stock.ts",
                root.join("src/stock.ts"),
                Ok("src/stock.ts".to_string()),
            ),
        ] {
            symlink(target, root.join(link)).expect("a link");
            assert_eq!(path_in(&root, &root.join(link)), answer, "{link}");
        }
    }

    /// A file panel may spell a Korean name in parts; Git knows it as the disk has it.
    #[cfg(target_os = "macos")]
    #[test]
    fn a_name_is_spelled_as_the_disk_spells_it() {
        let base = repository();
        let root = base.path().join("store");
        fs::write(root.join("\u{ac00}.ts"), "").expect("a composed name");
        assert_eq!(
            path_in(&root, &root.join("\u{1100}\u{1161}.ts")).as_deref(),
            Ok("\u{ac00}.ts")
        );
    }
}
