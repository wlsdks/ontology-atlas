//! What was read from each source text, kept for the next scan of the process.
//!
//! A long-lived server scans the same repository after every edit, and parsing is what a scan
//! spends its time on. A reading depends on the text, its language and the file's name alone
//! (`file_reading.rs`), so it is kept under the hash of those: nothing has to notice an edit, a
//! commit or another branch, and two folders with the same file share its reading.

use std::collections::HashMap;
use std::sync::{Mutex, MutexGuard, PoisonError};

use confined_files::sha256_digest;

use crate::file_reading::FileReading;
use crate::source_language::SourceLanguage;

/// Past this many readings, those the scan that just ended did not use are dropped: four scans of
/// the most files one reads ([`crate::import_scan::DEFAULT_MAX_FILES`]).
const MOST_READINGS: usize = 20_000;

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

struct Kept {
    reading: FileReading,
    used_in: u64,
}

#[derive(Default)]
struct Readings {
    kept: HashMap<TextKey, Kept>,
    scan: u64,
}

impl Readings {
    fn get(&mut self, key: &TextKey) -> Option<FileReading> {
        let kept = self.kept.get_mut(key)?;
        kept.used_in = self.scan;
        Some(kept.reading.clone())
    }

    /// A text that gave nothing may have run out of time on a busy computer, so it is read again.
    fn keep(&mut self, key: TextKey, reading: &FileReading) {
        if matches!(reading, FileReading::Unreadable(_)) {
            return;
        }
        let kept = Kept {
            reading: reading.clone(),
            used_in: self.scan,
        };
        self.kept.insert(key, kept);
    }

    fn end_scan(&mut self, most: usize) {
        if self.kept.len() > most {
            let ended = self.scan;
            self.kept.retain(|_, kept| kept.used_in == ended);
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

/// Says that a scan has read its files.
pub fn end_scan() {
    locked().get_or_insert_default().end_scan(MOST_READINGS);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::import_edges::UnresolvedReason;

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
    fn a_text_that_could_not_be_read_is_tried_again() {
        let mut readings = Readings::default();
        let key = TextKey::of(SourceLanguage::Rust, "a.rs", "mod b;");
        let late = FileReading::Unreadable(UnresolvedReason::SourceNotParsed);
        readings.keep(key.clone(), &late);
        assert_eq!(readings.get(&key), None);
    }

    #[test]
    fn past_the_limit_only_what_the_last_scan_used_stays() {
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
        assert_eq!(readings.kept.len(), 1);
        assert!(readings.get(&key(texts[0])).is_some());
    }
}
