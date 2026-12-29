mod measure;

use super::written_secrets::{KEYS, KNOWN, LATER, NAMELESS, NEXT, whole};
use super::{masked, without_secrets};

#[test]
fn what_people_write_about_tokens_and_passwords_comes_through_whole() {
    for message in [
        "fix the token refresh bug",
        "fix the token v2 migration",
        "add the token OAuth flow",
        "password reset v2",
        "the token is expired, log in again",
        "rename accessToken to sessionToken",
        "API_KEY is missing from the README",
        "Move API_KEY out of config.ts",
        "store the secret in the keychain",
        "token + cookie login",
        "the password field's label is cut",
        "rotate the api key once/twice a year",
        "Token Refresh fails on Windows",
        "why is the \"token\" expired?",
        "비밀번호 찾기 화면 고쳐 줘",
        "비밀번호 찾기·재설정 화면 정리",
        "토큰 갱신 오류",
        "토큰 갱신(refresh) 오류",
        "토큰은 언제 만료돼?",
        "암호는 저장하지 마",
        "API 키 이름을 바꿔 줘",
        "글자를 두 배로 키운 1040 창에서 패널이 눌렸다",
        "키보드 K8231 자판으로 확인했다",
        "창을 키우면 1728 폭에서 접힌다",
        "accessToken 만료 처리",
        "トークンの更新エラーを直して",
        "パスワード 再設定の画面",
        "パスワードは保存しない",
        "APIキー の名前を変える",
        "修复令牌刷新错误",
        "密码 重置页面，返回404",
        "密码是否正确",
        "密钥 轮换",
    ] {
        assert_eq!(without_secrets(message), message);
    }
}

#[test]
fn a_secret_goes_however_it_is_written_down() {
    for (text, secret) in KNOWN.iter().chain(NEXT).chain(LATER).chain(NAMELESS) {
        let text = whole(text);
        for shown in [masked(&text), without_secrets(&text)] {
            assert!(!shown.contains(secret), "{text:?} shows {shown:?}");
        }
    }
}

#[test]
fn a_private_key_goes_whole_whatever_wrote_it() {
    for key in KEYS {
        let shown = masked(&format!("Made it.\n\n{}\nThen the rest.", whole(key)));
        assert!(!shown.contains("body-of-it"), "{shown}");
    }
    let key = whole(KEYS[3]);
    let shown = masked(&format!("Made it.\n\n{key}\nThen {key}\nand the rest."));
    assert!(
        shown.starts_with("Made it.") && shown.ends_with("and the rest."),
        "{shown}"
    );
}

/// Sentences of this repository's own commits and documents, drawn by chance, a third of them from those
/// that speak of tokens, keys and passwords.
#[test]
fn what_people_write_can_still_be_read() {
    let sentences: Vec<&str> = include_str!("tests/sentences.txt").lines().collect();
    assert!(sentences.len() >= 200);
    let changed = sentences
        .iter()
        .filter(|sentence| masked(sentence) != confined_files::composed_name(sentence));
    let changed: Vec<_> = changed.collect();
    assert!(changed.len() * 25 <= sentences.len(), "{changed:#?}");
}

#[test]
fn what_names_no_secret_stays_beside_a_name() {
    for message in [
        "Fixed the token check in `src/auth/session.ts:12` at 3f2a91c",
        "The token lasts 30 minutes, the password needs 12 letters",
        "Moved the API key to the keychain in v2.18.0",
        "fix(token): refresh the session before it ends",
        "Set `--with-token` for `gh auth login`",
        "The secret is read from https://docs.example.com/keys/setup",
        "9f8e7d6c5b4a39281706f5e4d3c2b1a09f8e7d6c is the commit",
        "비밀번호 재설정을 2026-12-24에 고쳤습니다",
        "토큰 4096개를 썼습니다",
        "암호화 방식을 AES-256으로 바꿨습니다",
        "密码学的介绍在 README.md",
    ] {
        assert_eq!(masked(message), message);
    }
}

#[test]
fn a_masked_text_is_masked_no_further() {
    for (text, _) in KNOWN.iter().chain(NEXT).chain(LATER).chain(NAMELESS) {
        let once = masked(&whole(text));
        assert_eq!(masked(&once), once, "{text:?}");
    }
}

/// A question to the person waits for it. Four times the text may cost four times as much, and what grows
/// with its square would cost sixteen.
#[test]
fn a_long_text_costs_no_more_a_letter_than_a_short_one() {
    // A busy computer can hold up either length, so the least of each is kept over the rounds.
    const MOST_ROUNDS: usize = 12;
    let cost = |unit: &str, length: usize| {
        let text = unit.repeat(length / unit.len());
        let began = std::time::Instant::now();
        std::hint::black_box(masked(&text));
        began.elapsed()
    };
    for unit in [
        "://",
        "a://b@",
        "token=",
        "token",
        "password ",
        "\"",
        "password:\n```\n",
        "sk-",
        "가",
        "admin/",
        "-----BEGIN PRIVATE KEY",
        "ghp_A0 ",
        "(",
        "비밀번호",
        "••••",
        "a1",
        "\n",
        " ",
    ] {
        let (mut short, mut long) = (cost(unit, 8_000), cost(unit, 32_000));
        for _ in 1..MOST_ROUNDS {
            if long < short * 10 {
                break;
            }
            short = short.min(cost(unit, 8_000));
            long = long.min(cost(unit, 32_000));
        }
        assert!(long < short * 10, "{unit:?}: {short:?}, then {long:?}");
    }
}
