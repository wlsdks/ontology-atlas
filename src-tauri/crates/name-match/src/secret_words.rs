//! Words that name a password or a key in the languages people file documents in besides English.
//! Each caller keeps its own English list, whose words need rules of their own (`key`, `token`).

use crate::text::nfc;

/// Written composed. The two-syllable Korean word (`amho`) stands only where the word ends: it also
/// opens the words for encryption and cryptocurrency, which name ordinary documents. Must equal TS
/// `SECRET_WORDS_ELSEWHERE`.
const SECRET_WORDS_ELSEWHERE: &[&str] = &[
    "비밀번호",
    "패스워드",
    "비번",
    "암호.",
    "암호 ",
    "암호_",
    "암호-",
    "암호목록",
    "인증키",
    "비밀키",
    "개인키",
    "パスワード",
    "暗証番号",
    "秘密鍵",
    "密码",
    "密碼",
    "口令",
    "密钥",
    "密鑰",
    "私钥",
    "私鑰",
];

/// Whether a file or folder name reads like a password or a key in one of them. macOS hands
/// Hangul and kana over decomposed, so the name is composed first.
pub fn names_a_secret_elsewhere(name: &str) -> bool {
    if name.is_ascii() {
        return false;
    }
    let name = nfc(name);
    SECRET_WORDS_ELSEWHERE
        .iter()
        .any(|word| name.contains(word))
}

/// Every spelling a byte-wise matcher has to be given: composed, and decomposed as macOS keeps it.
pub fn secret_word_spellings() -> impl Iterator<Item = String> {
    let decompose = icu_normalizer::DecomposingNormalizerBorrowed::new_nfd();
    SECRET_WORDS_ELSEWHERE.iter().flat_map(move |word| {
        let decomposed = decompose.normalize(word).into_owned();
        let differs = decomposed != *word;
        std::iter::once((*word).to_owned()).chain(differs.then_some(decomposed))
    })
}

#[cfg(test)]
mod tests {
    use super::{names_a_secret_elsewhere, secret_word_spellings};

    #[test]
    fn a_password_file_is_known_in_each_language_and_either_spelling() {
        for name in [
            "비밀번호.txt",
            "서버 비번 모음.xlsx",
            "암호.txt",
            "사내 암호 목록.csv",
            "パスワード一覧.xlsx",
            "服务器密码.txt",
        ] {
            assert!(names_a_secret_elsewhere(name), "{name}");
            let decomposed = icu_normalizer::DecomposingNormalizerBorrowed::new_nfd()
                .normalize(name)
                .into_owned();
            assert!(names_a_secret_elsewhere(&decomposed), "{name} decomposed");
        }
    }

    #[test]
    fn an_ordinary_document_is_not_one() {
        for name in [
            "암호화폐 보고서.pdf",
            "암호화 정책.docx",
            "비밀 유지 계약서.pdf",
            "notes.txt",
        ] {
            assert!(!names_a_secret_elsewhere(name), "{name}");
        }
    }

    #[test]
    fn a_word_macos_decomposes_has_both_spellings() {
        let spellings: Vec<String> = secret_word_spellings().collect();
        assert!(spellings.iter().any(|word| word == "비밀번호"));
        assert!(spellings.iter().any(|word| word.starts_with('\u{1107}')));
        assert_eq!(spellings.iter().filter(|word| *word == "口令").count(), 1);
    }
}
