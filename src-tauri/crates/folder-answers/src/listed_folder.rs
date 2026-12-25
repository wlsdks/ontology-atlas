//! The counts and the map picture of a folder on the first screen's list that nobody has opened:
//! read by the rules an open folder is read by, then let go.

use confined_files::{ConfinedPath, VaultRoot};
use open_folder::{Cancellation, FolderContents, FolderMessage, OpenFolder};
use serde::Serialize;
#[cfg(feature = "typescript")]
use ts_rs::TS;

use crate::FolderRows;
use crate::tree_facts::{VaultMapSummary, map_summary};

/// Past either bound the folder is left for its next open: the first screen reads several folders
/// while a person waits on it.
const MAX_NOTES: usize = 2000;
const MAX_BYTES: u64 = 8 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(
    tag = "outcome",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase"
)]
pub enum ListedFolder {
    Read {
        contents: FolderContents,
        map_summary: VaultMapSummary,
    },
    /// Too many notes or too much text to read before someone opens it.
    OverCap,
}

/// The folder could not be listed.
pub const FOLDER_UNREADABLE: &str = "folder-unreadable";

/// O(files), and the bytes of at most `MAX_BYTES` of notes.
pub fn read_listed_folder(root: VaultRoot) -> Result<ListedFolder, &'static str> {
    let read = of_listed_folder(root, |folder, contents| ListedFolder::Read {
        contents: contents.clone(),
        map_summary: map_summary(&FolderRows::of(folder)),
    })?;
    Ok(read.unwrap_or(ListedFolder::OverCap))
}

/// What `answer` takes from a folder that is read for it and then let go; `None` past the bounds.
/// O(files), and the bytes of at most `MAX_BYTES` of notes.
pub fn of_listed_folder<Answer>(
    root: VaultRoot,
    answer: impl FnOnce(&OpenFolder, &FolderContents) -> Answer,
) -> Result<Option<Answer>, &'static str> {
    if !is_small_enough(&root)? {
        return Ok(None);
    }
    let mut folder = OpenFolder::new(root, 0);
    folder.open(&Cancellation::default(), &mut |_: FolderMessage| {});
    let contents = folder.contents().ok_or(FOLDER_UNREADABLE)?;
    Ok(Some(answer(&folder, contents)))
}

/// Whether no note of the folder is kept in the cloud alone, so that reading it downloads nothing.
/// O(files).
pub fn is_on_this_disk(root: &VaultRoot) -> bool {
    let listed = root.markdown_files_and_others(&mut |_| {});
    listed.is_ok_and(|(notes, _)| !notes.iter().any(ConfinedPath::is_only_in_the_cloud))
}

fn is_small_enough(root: &VaultRoot) -> Result<bool, &'static str> {
    let (notes, outcome) = root
        .markdown_files_and_others(&mut |_| {})
        .map_err(|_| FOLDER_UNREADABLE)?;
    if outcome.partial.is_some() || notes.len() > MAX_NOTES {
        return Ok(false);
    }
    let sizes = notes.iter().filter_map(|note| note.stamp().ok().flatten());
    Ok(sizes.map(confined_files::FileStamp::size).sum::<u64>() <= MAX_BYTES)
}

#[cfg(test)]
mod tests {
    use super::*;
    use open_folder::{FolderKind, SentFile, SentFolder};

    fn folder(files: &[(&str, &str)]) -> SentFolder {
        use base64::Engine;
        let files: Vec<SentFile> = files
            .iter()
            .map(|(path, text)| SentFile {
                relative_path: (*path).to_string(),
                mtime_ms: 1,
                bytes: Some(base64::engine::general_purpose::STANDARD.encode(text)),
            })
            .collect();
        SentFolder::new(&files).expect("files")
    }

    #[test]
    fn a_listed_folder_gives_its_counts_and_its_picture() {
        let shop = folder(&[
            ("shop.md", "---\nkind: project\ntitle: Shop\n---\n"),
            ("domains/pay.md", "---\nkind: domain\ntitle: Pay\n---\n"),
            (
                "capabilities/refund.md",
                "---\nkind: capability\ntitle: Refund\ndomain: pay\n---\n",
            ),
            ("README.md", "# Shop\n"),
        ]);
        let Ok(ListedFolder::Read {
            contents,
            map_summary,
        }) = read_listed_folder(shop.root().clone())
        else {
            panic!("read")
        };
        assert_eq!((contents.doc_count, contents.concept_count), (4, 3));
        assert_eq!(contents.folder_kind, Some(FolderKind::Code));
        assert_eq!(map_summary.labels, [(1, "Pay".to_string())]);
        assert_eq!(map_summary.held, [(1, 1)]);
        assert!(map_summary.localized.is_empty());
    }

    #[test]
    fn a_picture_keeps_the_names_in_the_languages_the_map_has() {
        let shop = folder(&[
            ("shop.md", "---\nkind: project\ntitle: Shop\n---\n"),
            (
                "domains/pay.md",
                "---\nkind: domain\ntitle: Payments\ndisplay_ko: 결제\ndisplay_en: Payments\n---\n",
            ),
            (
                "domains/ship.md",
                "---\nkind: domain\ntitle: Shipping\n---\n",
            ),
        ]);
        let Ok(ListedFolder::Read { map_summary, .. }) = read_listed_folder(shop.root().clone())
        else {
            panic!("read")
        };
        assert_eq!(map_summary.localized.keys().collect::<Vec<_>>(), ["ko"]);
        assert_eq!(map_summary.localized["ko"], [(1, "결제".to_string())]);
    }

    #[test]
    fn names_in_many_languages_keep_the_picture_inside_its_size() {
        let mut files = vec![(
            "shop.md".to_string(),
            "---\nkind: project\n---\n".to_string(),
        )];
        for domain in 0..24 {
            let name = format!("{domain} 아주 길게 적은 도메인 이름 하나 더 길게");
            files.push((
                format!("domains/d{domain}.md"),
                format!(
                    "---\nkind: domain\ntitle: Domain number {domain} with a long name\ndisplay_ko: {name}\ndisplay_ja: {name} ja\ndisplay_zh: {name} zh\n---\n"
                ),
            ));
        }
        let files: Vec<(&str, &str)> = files
            .iter()
            .map(|(path, text)| (&**path, &**text))
            .collect();
        let shop = folder(&files);
        let Ok(ListedFolder::Read { map_summary, .. }) = read_listed_folder(shop.root().clone())
        else {
            panic!("read")
        };
        let stored = answer_format::json::to_string(&map_summary).expect("json");
        assert!(stored.len() <= 4096, "{}", stored.len());
        assert_eq!((map_summary.labels.len(), map_summary.held.len()), (24, 24));
        assert_eq!(map_summary.localized.len(), 3);
    }

    #[test]
    fn a_folder_past_the_cap_is_not_read() {
        let text = "x".repeat(1024 * 1024);
        let files: Vec<(String, &str)> = (0..9).map(|at| (format!("{at}.md"), &*text)).collect();
        let files: Vec<(&str, &str)> = files.iter().map(|(path, text)| (&**path, *text)).collect();
        let large = folder(&files);
        assert_eq!(
            read_listed_folder(large.root().clone()),
            Ok(ListedFolder::OverCap)
        );
    }
}
