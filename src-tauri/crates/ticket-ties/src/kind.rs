use task_changes::{Kind, kind_of};

const FOLDERS_OF_TRANSLATIONS: [&str; 3] = ["messages", "locales", "i18n"];
const ENDS_OF_TRANSLATIONS: [&str; 2] = [".po", ".strings"];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FileKind {
    Code,
    Tests,
    Documents,
    Translations,
}

/// Tests, documents and translations go along with nearly every change, so they tell nothing of where the
/// work went.
pub fn file_kind(path: &str) -> FileKind {
    match kind_of(path) {
        Kind::Tests => FileKind::Tests,
        Kind::Docs => FileKind::Documents,
        Kind::Code if is_translation(path) => FileKind::Translations,
        Kind::Code => FileKind::Code,
    }
}

fn is_translation(path: &str) -> bool {
    let (folders, name) = path.rsplit_once('/').unwrap_or(("", path));
    let is_in_their_folder = folders
        .split('/')
        .any(|folder| FOLDERS_OF_TRANSLATIONS.contains(&folder));
    is_in_their_folder || ENDS_OF_TRANSLATIONS.iter().any(|end| name.ends_with(end))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_goes_along_with_every_change_is_told_from_code() {
        for (path, kind) in [
            ("src/pay.ts", FileKind::Code),
            ("src/messages.ts", FileKind::Code),
            ("src/pay.test.ts", FileKind::Tests),
            ("messages/tests/ko.json", FileKind::Tests),
            ("docs/pay.md", FileKind::Documents),
            ("messages/ko/pay.json", FileKind::Translations),
            ("app/i18n/ko.json", FileKind::Translations),
            ("po/ko.po", FileKind::Translations),
            ("App/ko.lproj/Main.strings", FileKind::Translations),
        ] {
            assert_eq!(file_kind(path), kind, "{path}");
        }
    }
}
