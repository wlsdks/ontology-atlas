//! Words that name a password or a key in the languages people file documents in besides English.
//! Each caller keeps its own English list, whose words need rules of their own (`key`, `token`).

use crate::text::nfc;

/// A word, and the characters that make another word of it when one comes next, after at most one
/// space. The short Korean words need them: `bibeon` (password) stands inside "equipment number",
/// and `amho` opens "encryption", "cryptography", "algorithm of a cipher" and "cryptocurrency".
/// Written composed. Must equal TS `SECRET_WORDS_ELSEWHERE`.
const SECRET_WORDS_ELSEWHERE: &[(&str, &str)] = &[
    ("비밀번호", ""),
    ("비밀 번호", ""),
    ("패스워드", ""),
    ("비번", "호"),
    ("암호", "화학알"),
    ("인증키", "트"),
    ("비밀키", "트"),
    ("개인키", "트"),
    ("パスワード", ""),
    ("暗証番号", ""),
    ("秘密鍵", ""),
    ("密码", "学"),
    ("密碼", "學"),
    ("口令", ""),
    ("密钥", ""),
    ("密鑰", ""),
    ("私钥", ""),
    ("私鑰", ""),
];

/// Whether a file or folder name reads like a password or a key in one of them. macOS hands
/// Hangul and kana over decomposed, so the name is composed first.
pub fn names_a_secret_elsewhere(name: &str) -> bool {
    if name.is_ascii() {
        return false;
    }
    let name = nfc(name);
    SECRET_WORDS_ELSEWHERE.iter().any(|(word, unless)| {
        name.match_indices(word).any(|(at, _)| {
            let after = &name[at + word.len()..];
            let next = after.strip_prefix(' ').unwrap_or(after).chars().next();
            next.is_none_or(|next| !unless.contains(next))
        })
    })
}

/// The same words as patterns an agent's matcher reads (`*`, `[!…]`), for a file of `extension`.
/// The matcher compares what the disk holds, so a word macOS stores decomposed is given both ways.
pub fn secret_word_patterns(extension: &str) -> Vec<String> {
    let decompose = icu_normalizer::DecomposingNormalizerBorrowed::new_nfd();
    let mut patterns = Vec::new();
    for (word, unless) in SECRET_WORDS_ELSEWHERE {
        let mut push = |word: &str, unless: &str| {
            if unless.is_empty() {
                patterns.push(format!("*{word}*.{extension}"));
            } else {
                patterns.push(format!("*{word}.{extension}"));
                patterns.push(format!("*{word}[! {unless}]*.{extension}"));
                patterns.push(format!("*{word} [!{unless}]*.{extension}"));
            }
        };
        push(word, unless);
        let decomposed = decompose.normalize(word);
        if decomposed != *word {
            // A decomposed syllable starts with its consonant, which is all a class can test.
            let mut starts: Vec<char> = unless
                .chars()
                .filter_map(|c| {
                    decompose
                        .normalize(c.encode_utf8(&mut [0; 4]))
                        .chars()
                        .next()
                })
                .collect();
            starts.dedup();
            push(&decomposed, &starts.iter().collect::<String>());
        }
    }
    patterns
}

#[cfg(test)]
mod tests {
    use super::{names_a_secret_elsewhere, secret_word_patterns};

    fn decomposed(name: &str) -> String {
        icu_normalizer::DecomposingNormalizerBorrowed::new_nfd()
            .normalize(name)
            .into_owned()
    }

    #[test]
    fn a_password_file_is_known_in_each_language_and_either_spelling() {
        for name in [
            "비밀번호.txt",
            "비밀 번호.txt",
            "서버비번.txt",
            "서버 비번 모음.xlsx",
            "암호.txt",
            "암호모음.txt",
            "암호(서버).txt",
            "암호2.txt",
            "사내 암호 목록.csv",
            "인증키.json",
            "パスワード一覧.xlsx",
            "服务器密码.txt",
        ] {
            assert!(names_a_secret_elsewhere(name), "{name}");
            assert!(
                names_a_secret_elsewhere(&decomposed(name)),
                "{name} decomposed"
            );
        }
    }

    #[test]
    fn an_ordinary_document_is_not_one() {
        for name in [
            "설비번호 목록.xlsx",
            "장비번호.csv",
            "예비번호 명단.pdf",
            "암호화폐 보고서.pdf",
            "암호 화폐 보고서.pdf",
            "암호화 정책.docx",
            "암호 알고리즘 개요.pdf",
            "비밀 유지 계약서.pdf",
            "인증키트 설명서.pdf",
            "密码学讲义.pdf",
            "notes.txt",
        ] {
            assert!(!names_a_secret_elsewhere(name), "{name}");
            assert!(
                !names_a_secret_elsewhere(&decomposed(name)),
                "{name} decomposed"
            );
        }
    }

    #[test]
    fn a_pattern_says_what_may_not_follow_in_both_spellings() {
        let patterns = secret_word_patterns("txt");
        for pattern in [
            "*비밀번호*.txt",
            "*비번.txt",
            "*비번[! 호]*.txt",
            "*비번 [!호]*.txt",
        ] {
            assert!(patterns.iter().any(|held| held == pattern), "{pattern}");
        }
        let short = decomposed("비번");
        assert!(patterns.contains(&format!("*{short}[! \u{1112}]*.txt")));
        assert_eq!(
            patterns.iter().filter(|held| held.contains("口令")).count(),
            1
        );
    }
}
