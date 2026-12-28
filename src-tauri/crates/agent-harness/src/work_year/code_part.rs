use repository_survey::names_written_code;

/// Folders whose own folders are the parts, so a part lies one folder deeper in them.
const HOLD_PARTS: [&str; 2] = ["src", "src-tauri"];

/// The part of the code that `path` lies in: its first two folders, or three below [`HOLD_PARTS`].
/// `None` for a file at the top, one below a hidden folder, and what the survey does not take for
/// code written here: a test, a document, a generated file or a copy of another project.
pub(super) fn code_part(path: &str) -> Option<&str> {
    let (folders, _) = path.rsplit_once('/')?;
    if folders.split('/').any(|folder| folder.starts_with('.')) || !names_written_code(path) {
        return None;
    }
    let first = folders.split('/').next()?;
    let depth = if HOLD_PARTS.contains(&first) { 3 } else { 2 };
    let end = folders.match_indices('/').nth(depth - 1);
    Some(end.map_or(folders, |(at, _)| folders.split_at(at).0))
}

#[cfg(test)]
mod tests {
    use super::code_part;

    #[test]
    fn a_part_is_three_folders_below_src_and_two_elsewhere() {
        for (path, part) in [
            ("src/views/map/ui/Page.tsx", Some("src/views/map")),
            ("src/main.ts", Some("src")),
            (
                "src-tauri/crates/git/src/lib.rs",
                Some("src-tauri/crates/git"),
            ),
            ("scripts/desktop/build/run.mjs", Some("scripts/desktop")),
            ("main.rs", None),
            ("docs/guide/first.md", None),
            (".claude/hooks/look.mjs", None),
            ("src/views/map/Page.test.tsx", None),
            ("vendor/lib/a.go", None),
        ] {
            assert_eq!(code_part(path), part, "{path}");
        }
    }
}
