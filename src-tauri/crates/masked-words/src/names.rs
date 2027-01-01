//! What people and agents call a secret, and where a text says it.

use super::text::{Letters, NONE, Span, is_far};

/// In lower case; a space may be written as a space, a line's end, `-`, `_` or not at all.
const SURE: [&str; 80] = [
    "password",
    "passwd",
    "pass phrase",
    "pass code",
    "pwd",
    "token",
    "secret",
    "credential",
    "api key",
    "access key",
    "private key",
    "signing key",
    "encryption key",
    "master key",
    "account key",
    "shared key",
    "license key",
    "recovery code",
    "backup code",
    "security code",
    "verification code",
    "auth code",
    "one time code",
    "one time password",
    "otp",
    "pin code",
    "seed phrase",
    "recovery phrase",
    "connection string",
    "secret key",
    "secret access key",
    "secret value",
    "비밀번호",
    "비번",
    "암호",
    "패스워드",
    "패스코드",
    "토큰",
    "시크릿",
    "비밀 키",
    "개인 키",
    "api 키",
    "액세스 키",
    "접근 키",
    "인증 키",
    "서명 키",
    "인증 코드",
    "인증 번호",
    "복구 코드",
    "보안 코드",
    "핀 번호",
    "자격 증명",
    "パスワード",
    "パスコード",
    "パスフレーズ",
    "暗証番号",
    "トークン",
    "シークレット",
    "秘密鍵",
    "秘密キー",
    "apiキー",
    "アクセスキー",
    "認証キー",
    "認証コード",
    "認証情報",
    "資格情報",
    "合言葉",
    "密码",
    "密碼",
    "口令",
    "令牌",
    "密钥",
    "密鑰",
    "秘钥",
    "私钥",
    "私鑰",
    "验证码",
    "驗證碼",
    "凭证",
    "助记词",
];
/// They mean much else besides, so only a word right behind one that no text has by chance goes.
const DOUBTFUL: [&str; 10] = [
    "pass",
    "pin",
    "key",
    "login",
    "cookie",
    "auth",
    "credentials",
    "키",
    "로그인",
    "キー",
];
/// So long a name in Latin letters may begin inside a word, as in `accessToken` and `PGPASSWORD`.
const SHORTEST_INSIDE: usize = 5;
/// Behind the word for a cipher these make "encryption" and "cryptography" of it.
const NOT_BEHIND: [char; 4] = ['화', '학', '化', '学'];
/// The Korean word for a key is one syllable that many words begin with ("raised", "keyboard"): it
/// is the key only alone or with one of these set onto it.
const KEY_IN_KOREAN: &str = "키";
const SET_ONTO_THE_KEY: [&str; 15] = [
    "",
    "가",
    "는",
    "를",
    "로",
    "의",
    "와",
    "도",
    "만",
    "값",
    "값은",
    "값이",
    "값을",
    "값으로",
    "입니다",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Sureness {
    Sure,
    Doubtful,
}

#[derive(Debug, Clone, Copy)]
pub(super) struct Name {
    pub(super) span: Span,
    pub(super) sureness: Sureness,
}

/// In the order of the text; of two that begin at one place the longer.
pub(super) fn names_in(letters: &Letters) -> Vec<Name> {
    let mut names = Vec::new();
    let mut at = 0;
    while at < letters.len() {
        match name_at(letters, at) {
            Some(name) => {
                at = name.span.to;
                names.push(name);
            }
            None => at += 1,
        }
    }
    names
}

/// Whether a field's name has a sure one, and ends with it: no other word stands behind.
pub(super) fn ends_with_a_sure_name(letters: &Letters) -> Option<bool> {
    let mut names = names_in(letters).into_iter();
    let last = names.rfind(|name| name.sureness == Sureness::Sure)?;
    let behind = Span {
        from: last.span.to,
        to: letters.len(),
    };
    Some(!letters.part(behind).iter().any(|it| it.is_alphanumeric()))
}

fn name_at(letters: &Letters, at: usize) -> Option<Name> {
    let first = letters.at(at).to_ascii_lowercase();
    let longest = |names: &[&str], sureness| {
        let ends = names
            .iter()
            .filter(|name| name.starts_with(first))
            .filter_map(|name| Some((end_of(letters, at, name, sureness)?, sureness)));
        ends.max_by_key(|(to, _)| *to)
    };
    let (to, sureness) =
        longest(&SURE, Sureness::Sure).or_else(|| longest(&DOUBTFUL, Sureness::Doubtful))?;
    Some(Name {
        span: Span { from: at, to },
        sureness,
    })
}

fn end_of(letters: &Letters, from: usize, name: &str, sureness: Sureness) -> Option<usize> {
    const WIDEST_GAP: usize = 4;
    let mut at = from;
    for letter in name.chars() {
        if letter == ' ' {
            let is_gap = |next: char| next.is_whitespace() || matches!(next, '-' | '_');
            at = letters.while_of(at, WIDEST_GAP, is_gap);
            continue;
        }
        if at > from {
            // `Pass**word**`.
            at = letters.while_of(at, 2, |mark| mark == '*');
        }
        if letters.at(at).to_ascii_lowercase() != letter {
            return None;
        }
        at += 1;
    }
    let may_be_inside = if is_far(letters.at(from)) {
        sureness == Sureness::Sure
    } else {
        name.len() >= SHORTEST_INSIDE
    };
    if !may_be_inside && !begins_a_word(letters, from) {
        return None;
    }
    if name == KEY_IN_KOREAN {
        const LONGEST: usize = 4;
        let to = letters.while_of(at, LONGEST, is_far);
        let set_on = letters.text(Span { from: at, to });
        return SET_ONTO_THE_KEY.contains(&set_on.as_str()).then_some(at);
    }
    if is_far(letters.before(at)) {
        return (!NOT_BEHIND.contains(&letters.at(at))).then_some(at);
    }
    let is_plural = letters.at(at).eq_ignore_ascii_case(&'s') && ends_a_word(letters, at + 1);
    let at = at + usize::from(is_plural);
    ends_a_word(letters, at).then_some(at)
}

fn begins_a_word(letters: &Letters, at: usize) -> bool {
    let (before, first) = (letters.before(at), letters.at(at));
    if is_far(first) {
        return !is_far(before);
    }
    !before.is_ascii_alphabetic() || (before.is_ascii_lowercase() && first.is_ascii_uppercase())
}

fn ends_a_word(letters: &Letters, at: usize) -> bool {
    let (last, next) = (letters.before(at), letters.at(at));
    next == NONE
        || !next.is_ascii_alphabetic()
        || (last.is_ascii_lowercase() && next.is_ascii_uppercase())
}
