mod forms;
mod measure;

use super::{masked, without_secrets};
use crate::branch_name::{folder_name, kept_words, proposed};
use crate::report::KeptWords;
use forms::{KEYS, KNOWN, LATER, NAMELESS, NEXT};

const TOKEN: &str = "ghp_0123456789abcdefghijABCDEFGHIJ012345";

/// No `length` characters of the token in a row are in what is kept, or in the names on the disk.
#[track_caller]
fn assert_hidden(message: &str, secret: &str, length: usize) {
    let branch = proposed(message);
    for shown in [kept_words(message), folder_name(&branch), branch] {
        let mut parts = (0..=secret.len() - length).map(|at| &secret[at..at + length]);
        let leaked = parts.find(|part| shown.contains(part));
        assert_eq!(leaked, None, "{message:?} shows {shown:?}");
    }
}

#[test]
fn a_token_broken_anywhere_leaves_no_end_behind() {
    let breaks = [
        "",
        " ",
        "\n",
        "\r\n",
        "\u{2028}",
        "\u{200b}",
        "\u{ad}",
        "\u{202e}",
        "\u{7}",
        "\u{fe0f}",
        "[Image #1]",
        "\\\n",
        " \u{200b}\n",
    ];
    let contexts = [
        ("", ""),
        ("use ", " to log in"),
        ("\"", "\" 를 써서"),
        ("my-", ". Go"),
        ("토큰은", "로 고쳐"),
    ];
    for part in breaks {
        for at in 1..TOKEN.len() {
            let (one, other) = TOKEN.split_at(at);
            for (before, after) in contexts {
                assert_hidden(&format!("{before}{one}{part}{other}{after}"), TOKEN, 6);
            }
        }
    }
}

#[test]
fn what_looks_like_a_secret_after_its_label_goes_with_what_may_be_its_end() {
    for (message, kept, branch) in [
        ("password: hunter2x fix it", "password: ••••", "password"),
        ("password: hunter", "password: ••••", "password"),
        (
            "the Password is hunter2x",
            "the Password is ••••",
            "the-Password-is",
        ),
        (
            "the password is: hunter",
            "the password is: ••••",
            "the-password-is",
        ),
        ("pwd hunter2x and more", "pwd ••••", "pwd"),
        ("password - hunter2x", "password - ••••", "password"),
        ("the secret $ecret", "the secret ••••", "the-secret"),
        ("passwd hunt!er", "passwd ••••", "passwd"),
        ("token hunterX", "token ••••", "token"),
        ("api key = hunter", "api key = ••••", "api-key"),
        ("pass\u{200b}word=hunter2x fix", "password=••••", "password"),
        (
            "비밀번호: hunter2x 로 로그인 고쳐줘",
            "비밀번호: •••• 로 로그인 고쳐줘",
            "비밀번호-로-로그인-고쳐줘",
        ),
        (
            "비밀번호：가나다 로 로그인",
            "비밀번호：•••• 로 로그인",
            "비밀번호-로-로그인",
        ),
        (
            "비밀번호 hunter2x로 고쳐줘",
            "비밀번호 •••• 고쳐줘",
            "비밀번호-고쳐줘",
        ),
        ("암호는 hunter2x 야", "암호는 •••• 야", "암호는-야"),
        ("토큰은hunter2x", "토큰은••••", "토큰은"),
        (
            "パスワードはhunter2xです",
            "パスワードは••••",
            "パスワードは",
        ),
        (
            "密码是hunter2x，然后修复",
            "密码是••••，然后修复",
            "密码是-然后修复",
        ),
        (
            "密码：hunter 修复登录",
            "密码：•••• 修复登录",
            "密码-修复登录",
        ),
        ("password:\nhunter2x\nfix it", "password:", "password"),
        // Not to be told apart from a secret.
        (
            "토큰 'refresh'를 고쳐 줘",
            "토큰 '••••'를 고쳐 줘",
            "토큰-를-고쳐-줘",
        ),
    ] {
        let found = (kept_words(message), proposed(message));
        assert_eq!(found, (kept.into(), branch.into()), "{message:?}");
        let apart = confined_files::decomposed_name(message);
        assert_eq!(kept_words(&apart), kept, "decomposed {message:?}");
    }
}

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
    for (message, branch) in [
        ("fix the token refresh bug", "fix-the-token-refresh"),
        ("비밀번호 찾기 화면 고쳐 줘", "비밀번호-찾기-화면-고쳐-줘"),
    ] {
        assert_eq!(proposed(message), branch);
    }
}

#[test]
fn a_login_in_an_address_goes_and_a_plain_address_stays() {
    for address in [
        "https://me:s3cretpass@git.example.com/x",
        "https://me:s3cr/etpass@git.example.com/x",
        "https://me:s3cr\netpass@git.example.com/x",
        "https://s3cretpass@git.example.com/x",
    ] {
        assert_hidden(&format!("clone {address} now"), "s3cretpass", 4);
    }
    let plain = "open http://localhost:3000/x now";
    assert_eq!(kept_words(plain), plain);
}

#[test]
fn a_message_that_begins_with_a_secret_names_nothing_by_a_later_line() {
    for message in [
        format!("hi {TOKEN}\nfix the bank login"),
        format!("{TOKEN}\n은행 로그인을 고쳐 줘"),
        format!("{TOKEN}. Then the bank"),
    ] {
        assert_eq!(
            (kept_words(&message).as_str(), proposed(&message).as_str()),
            ("", "work-1")
        );
    }
}

fn kept_of_a_message(message: &str) -> String {
    KeptWords::of(message).map_or_else(String::new, |kept| kept.text)
}

/// `~` parts what would read as a real token in this file.
fn whole(text: &str) -> String {
    text.replace('~', "")
}

#[test]
fn a_secret_goes_however_it_is_written_down() {
    let named = KNOWN.iter().chain(NEXT).chain(LATER).chain(NAMELESS);
    for (text, secret) in named {
        let text = whole(text);
        let in_a_report = format!("Did:\n- {text}\nLeft out:\n- The footer");
        for shown in [
            kept_of_a_message(&text),
            kept_of_a_message(&in_a_report),
            without_secrets(&text),
            kept_words(&text),
            proposed(&text),
        ] {
            assert!(!shown.contains(secret), "{text:?} shows {shown:?}");
        }
        let told = kept_of_a_message(&in_a_report);
        assert!(told.contains("Left out:\n- The footer"), "{told}");
    }
}

#[test]
fn a_private_key_goes_whole_whatever_wrote_it() {
    for key in KEYS {
        let shown = kept_of_a_message(&format!("Made it.\n\n{}\nThen the rest.", whole(key)));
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
    let cost = |unit: &str, length: usize| {
        let text = unit.repeat(length / unit.len());
        let times = (0..3).map(|_| {
            let began = std::time::Instant::now();
            std::hint::black_box(masked(&text));
            began.elapsed()
        });
        times.min().unwrap()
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
        let (short, long) = (cost(unit, 8_000), cost(unit, 32_000));
        assert!(long < short * 10, "{unit:?}: {short:?}, then {long:?}");
    }
}
