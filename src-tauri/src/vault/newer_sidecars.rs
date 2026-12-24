//! The files beside the notes that the page writes whole, and a newer Atlas may have written: every
//! write of the open folder passes here, so none of this build's replaces what it cannot read.

use super::save_over::Over;
use super::scope::normalize_relative_path;
use crate::coded_error::coded;
use ::confined_files::{json_tag_is_newer, written_by_newer_atlas};

/// The format the page writes (`src/entities/library-collection/model/library-collection.ts`).
const COLLECTIONS_SCHEMA: &str = "ontology-atlas/library-collections/v1";
/// The `v` of a line the page writes (`src/shared/lib/meaning-transition/acp-work-receipt.ts`).
const WORK_LINE_FORMAT: u32 = 1;

/// Refuses `content` in the place of a newer Atlas's collections, or of an agent work log of which
/// it does not keep every newer line. What is replaced is what `over` states: the writer checks it
/// against the file right before the rename.
pub(super) fn refuse_loss(
    relative_path: &str,
    over: Over<'_>,
    content: &[u8],
) -> Result<(), String> {
    let normalized = normalize_relative_path(relative_path)?;
    let mut names = normalized
        .components()
        .map(|name| name.as_os_str().to_string_lossy().to_lowercase());
    if names.next().as_deref() != Some(super::save_over::SIDECAR_FOLDER) {
        return Ok(());
    }
    let is_kept: fn(&str, &str) -> bool = match (names.next().as_deref(), names.next()) {
        (Some("library-collections.json"), None) => |held, _| !is_newer_collections(held),
        (Some("acp-work.jsonl"), None) => |held, content| {
            let mut kept = newer_work_lines(content);
            newer_work_lines(held).all(|line| kept.any(|other| other == line))
        },
        _ => return Ok(()),
    };
    let held = match over {
        Over::NewFile => return Ok(()),
        Over::Bytes(held) => std::str::from_utf8(held).ok(),
        Over::ReadAt(_) | Over::Unchecked(_) => None,
    };
    let Some(held) = held else {
        return Err(coded("not-utf8", relative_path));
    };
    if is_kept(held, &String::from_utf8_lossy(content)) {
        return Ok(());
    }
    Err(coded("written-by-newer-atlas", relative_path))
}

fn is_newer_collections(text: &str) -> bool {
    json_tag_is_newer(text, "schema", COLLECTIONS_SCHEMA)
}

fn newer_work_lines(text: &str) -> impl Iterator<Item = &str> {
    text.lines()
        .map(str::trim)
        .filter(|line| written_by_newer_atlas(line, "v", WORK_LINE_FORMAT))
}

#[cfg(test)]
mod tests {
    use crate::test_folder::TestFolder;
    use crate::vault::library_collections::write_library_collections_blocking;
    use crate::vault::save_over::Over;
    use crate::vault::write::write_vault_text_file_blocking;
    use std::fs;

    const COLLECTIONS: &str =
        include_str!("../../tests/fixtures/format-plus-one/library-collections.json");
    const WORK: &str = include_str!("../../tests/fixtures/format-plus-one/acp-work.jsonl");

    fn vault_with(name: &str, text: &str) -> TestFolder {
        let root = TestFolder::canonical("newer-sidecars");
        fs::create_dir(root.join(".ontology-atlas")).unwrap();
        fs::write(root.join(".ontology-atlas").join(name), text).unwrap();
        root
    }

    /// The page's save over the text it read.
    fn save(root: &TestFolder, path: &str, read: &str, text: &str) -> Result<(), String> {
        write_vault_text_file_blocking(
            root.to_string_lossy().into_owned(),
            path.into(),
            text,
            Over::Bytes(read.as_bytes()),
        )
    }

    fn code_of(refused: Result<(), String>) -> String {
        let words = refused.expect_err("the newer file was written over");
        words.split(':').next().unwrap_or_default().to_string()
    }

    #[test]
    fn a_newer_library_collections_file_is_kept_as_it_is() {
        let root = vault_with("library-collections.json", COLLECTIONS);
        let own = r#"{"schema":"ontology-atlas/library-collections/v1","folders":[],"items":[]}"#;
        let asked = write_library_collections_blocking(
            root.to_string_lossy().into_owned(),
            Some(&COLLECTIONS.to_string()),
            own.into(),
        );
        assert_eq!(code_of(asked.map(|_| ())), "written-by-newer-atlas");
        for path in [
            ".ontology-atlas/library-collections.json",
            "./.ontology-atlas/library-collections.json",
        ] {
            assert!(save(&root, path, COLLECTIONS, own).is_err(), "{path}");
        }
        let kept = fs::read_to_string(root.join(".ontology-atlas/library-collections.json"));
        assert_eq!(kept.unwrap(), COLLECTIONS);
    }

    #[test]
    fn a_newer_acp_work_line_is_kept_as_it_is() {
        const PATH: &str = ".ontology-atlas/acp-work.jsonl";
        let own = "{\"v\":1,\"id\":\"r1\"}\n";
        let held = format!("{own}{WORK}");
        let root = vault_with("acp-work.jsonl", &held);
        let dropped = save(&root, PATH, &held, own);
        assert_eq!(code_of(dropped), "written-by-newer-atlas");
        assert_eq!(fs::read_to_string(root.join(PATH)).unwrap(), held);

        let shorter = format!("{WORK}{own}");
        save(&root, PATH, &held, &shorter).unwrap();
        assert_eq!(fs::read_to_string(root.join(PATH)).unwrap(), shorter);
    }
}
