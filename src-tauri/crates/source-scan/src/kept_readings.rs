//! What was read from each source text, kept for the next scan of the process.
//!
//! A long-lived server scans the same repository after every edit, and parsing is what a scan
//! spends its time on. A reading depends on the text, its language and the file's name alone
//! (`file_reading.rs`), so it is kept under the hash of those: nothing has to notice an edit, a
//! commit or another branch, and two folders with the same file share its reading. A file whose
//! stamp is the one its text was read under is not even opened.

use std::collections::{BTreeMap, HashMap};
use std::hash::Hash;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};

use confined_files::{FileStamp, sha256_digest};

use crate::file_reading::FileReading;
use crate::import_scan::DEFAULT_MAX_FILES;
use crate::source_language::SourceLanguage;

/// Past this many readings, those used longest ago are dropped until as many are left; what the
/// scan that just ended used always stays. One scan at its most, so a smaller one after it leaves
/// it nearly whole. A reading of nine imports holds 0.8 KiB with its key, so this many hold 41 MiB.
const MOST_READINGS: usize = DEFAULT_MAX_FILES;

/// One text in one language, under one file name.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct TextKey {
    language: SourceLanguage,
    /// Only a JVM file's reading names the file.
    file_name: Option<Box<str>>,
    digest: [u8; 32],
}

impl TextKey {
    pub fn of(language: SourceLanguage, file_name: &str, text: &str) -> Self {
        let is_jvm = matches!(language, SourceLanguage::Java | SourceLanguage::Kotlin);
        Self {
            language,
            file_name: is_jvm.then(|| file_name.into()),
            digest: sha256_digest(text.as_bytes()),
        }
    }
}

/// Something kept, and the last scan that used it.
struct Kept<T> {
    what: T,
    used_in: u64,
}

/// Drops what was used longest ago until `most` are left, and nothing `ended` used. O(kept).
fn drop_the_oldest<K: Eq + Hash, T>(held: &mut HashMap<K, Kept<T>>, most: usize, ended: u64) {
    let mut left = most;
    let mut by_scan: BTreeMap<u64, usize> = BTreeMap::new();
    for kept in held.values() {
        *by_scan.entry(kept.used_in).or_default() += 1;
    }
    // How many of each scan's stay, the newest scan first.
    for (scan, count) in by_scan.iter_mut().rev() {
        if *scan != ended {
            *count = (*count).min(left);
        }
        left = left.saturating_sub(*count);
    }
    held.retain(|_, kept| match by_scan.get_mut(&kept.used_in) {
        Some(stays) if *stays > 0 => {
            *stays -= 1;
            true
        }
        _ => false,
    });
}

#[derive(Default)]
struct Readings {
    kept: HashMap<TextKey, Kept<FileReading>>,
    /// The text each file held under the stamp it had.
    files: HashMap<PathBuf, Kept<(FileStamp, TextKey)>>,
    scan: u64,
}

impl Readings {
    fn get(&mut self, key: &TextKey) -> Option<FileReading> {
        let kept = self.kept.get_mut(key)?;
        kept.used_in = self.scan;
        Some(kept.what.clone())
    }

    fn of_file(&mut self, path: &Path, stamp: FileStamp) -> Option<FileReading> {
        let file = self.files.get_mut(path)?;
        let (kept, key) = &file.what;
        if *kept != stamp {
            return None;
        }
        let key = key.clone();
        file.used_in = self.scan;
        self.get(&key)
    }

    fn keep_file(&mut self, path: &Path, stamp: FileStamp, key: TextKey) {
        let kept = Kept {
            what: (stamp, key),
            used_in: self.scan,
        };
        self.files.insert(path.to_path_buf(), kept);
    }

    /// A text that gave nothing may have run out of time on a busy computer, so it is read again.
    fn keep(&mut self, key: TextKey, reading: &FileReading) {
        if matches!(reading, FileReading::Unreadable(_)) {
            return;
        }
        let kept = Kept {
            what: reading.clone(),
            used_in: self.scan,
        };
        self.kept.insert(key, kept);
    }

    fn end_scan(&mut self, most: usize) {
        if self.kept.len() > most {
            drop_the_oldest(&mut self.kept, most, self.scan);
        }
        if self.files.len() > most {
            drop_the_oldest(&mut self.files, most, self.scan);
        }
        self.scan += 1;
    }
}

static READINGS: Mutex<Option<Readings>> = Mutex::new(None);

fn locked() -> MutexGuard<'static, Option<Readings>> {
    READINGS.lock().unwrap_or_else(PoisonError::into_inner)
}

/// The reading kept under `key`, or the one `read` gives, which runs with nothing locked.
pub fn reading(key: TextKey, read: impl FnOnce() -> FileReading) -> FileReading {
    if let Some(kept) = locked().get_or_insert_default().get(&key) {
        return kept;
    }
    let fresh = read();
    locked().get_or_insert_default().keep(key, &fresh);
    fresh
}

/// The reading of the file at `path`, when it had `stamp` as its text was read.
pub fn of_file(path: &Path, stamp: FileStamp) -> Option<FileReading> {
    locked().as_mut()?.of_file(path, stamp)
}

/// Remembers that the file at `path` held the text of `key` under `stamp`, a settled one.
pub fn keep_file(path: &Path, stamp: FileStamp, key: TextKey) {
    locked().get_or_insert_default().keep_file(path, stamp, key);
}

/// Says that a scan has read its files.
pub fn end_scan() {
    locked().get_or_insert_default().end_scan(MOST_READINGS);
}

#[cfg(test)]
mod tests {
    use confined_files::SourceFiles;

    use super::*;
    use crate::import_edges::UnresolvedReason;
    use crate::planted_tree::PlantedTree;

    fn read(name: &str, text: &str) -> FileReading {
        crate::file_reading::read_file(SourceLanguage::Java, name, text, 1 << 20)
    }

    #[test]
    fn a_text_read_once_is_not_read_again_and_an_edited_one_is() {
        let mut readings = Readings::default();
        let key = |text| TextKey::of(SourceLanguage::Java, "A.java", text);
        let before = "import b.C; class A {}";
        readings.keep(key(before), &read("A.java", before));
        assert_eq!(readings.get(&key(before)), Some(read("A.java", before)));
        assert_eq!(readings.get(&key("import b.D; class A {}")), None);
    }

    #[test]
    fn the_same_text_in_another_language_or_a_jvm_file_of_another_name_is_another_reading() {
        let of = TextKey::of;
        assert_ne!(
            of(SourceLanguage::TypeScript, "a.ts", ""),
            of(SourceLanguage::Tsx, "a.ts", "")
        );
        assert_ne!(
            of(SourceLanguage::Java, "A.java", ""),
            of(SourceLanguage::Java, "B.java", "")
        );
        assert_eq!(
            of(SourceLanguage::Rust, "a.rs", ""),
            of(SourceLanguage::Rust, "b.rs", "")
        );
    }

    #[test]
    #[cfg_attr(
        windows,
        ignore = "no stamp proves the bytes there, so each file is read"
    )]
    fn a_file_is_known_by_its_stamp_until_it_is_written_again() {
        let text = "import b.C; class A {}";
        let tree = PlantedTree::new(&[("A.java", text), ("B.java", "class B {}")]);
        let file = tree.root().join("A.java");
        let stamp = |name: &str| tree.source().stamp(&tree.root().join(name)).expect("stamp");
        let first = stamp("A.java");
        let mut readings = Readings::default();
        let key = TextKey::of(SourceLanguage::Java, "A.java", text);
        readings.keep(key.clone(), &read("A.java", text));
        readings.keep_file(&file, first, key);
        assert_eq!(readings.of_file(&file, first), Some(read("A.java", text)));
        assert_eq!(readings.of_file(&file, stamp("B.java")), None);
    }

    #[test]
    fn a_text_that_could_not_be_read_is_tried_again() {
        let mut readings = Readings::default();
        let key = TextKey::of(SourceLanguage::Rust, "a.rs", "mod b;");
        let late = FileReading::Unreadable(UnresolvedReason::SourceNotParsed);
        readings.keep(key.clone(), &late);
        assert_eq!(readings.get(&key), None);
    }

    #[test]
    fn past_the_limit_what_was_used_longest_ago_goes_and_what_the_last_scan_used_stays() {
        let mut readings = Readings::default();
        let texts = ["class A {}", "class B {}", "class C {}"];
        let key = |text| TextKey::of(SourceLanguage::Java, "A.java", text);
        for text in texts {
            readings.keep(key(text), &read("A.java", text));
        }
        readings.end_scan(3);
        assert_eq!(readings.kept.len(), 3, "at the limit all stay");
        readings.get(&key(texts[0]));
        readings.end_scan(2);
        assert_eq!(readings.kept.len(), 2);
        assert!(readings.get(&key(texts[0])).is_some());
        readings.end_scan(0);
        assert_eq!(readings.kept.len(), 1, "what the ended scan used stays");
    }

    #[test]
    fn a_small_scan_leaves_the_readings_of_the_largest_one_before_it() {
        let mut readings = Readings::default();
        let scan = |readings: &mut Readings, texts: std::ops::Range<usize>| {
            for text in texts {
                let text = format!("class A{text} {{}}");
                let key = TextKey::of(SourceLanguage::Java, "A.java", &text);
                if readings.get(&key).is_none() {
                    readings.keep(key, &FileReading::Script(Vec::new()));
                }
            }
            readings.end_scan(MOST_READINGS);
        };
        let largest = DEFAULT_MAX_FILES;
        scan(&mut readings, 0..largest);
        scan(&mut readings, largest..largest + 100);
        let stays = (0..largest)
            .filter(|text| {
                let text = format!("class A{text} {{}}");
                let key = TextKey::of(SourceLanguage::Java, "A.java", &text);
                readings.kept.contains_key(&key)
            })
            .count();
        assert_eq!(stays, largest - 100);
    }
}
