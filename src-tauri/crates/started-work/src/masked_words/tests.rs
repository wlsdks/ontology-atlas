use crate::branch_name::{folder_name, kept_words, proposed};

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
fn what_follows_a_label_for_a_secret_goes_with_what_may_be_its_end() {
    for (message, kept, branch) in [
        ("password: hunter2x fix it", "password: ••••", "password"),
        (
            "the Password is hunter2x",
            "the Password is ••••",
            "the-Password-is",
        ),
        ("pwd hunter2x and more", "pwd ••••", "pwd"),
        ("api key = hunter2x", "api key = ••••", "api-key"),
        ("pass\u{200b}word=hunter2x fix", "password=••••", "password"),
        (
            "비밀번호: hunter2x 로 로그인 고쳐줘",
            "비밀번호: •••• 로 로그인 고쳐줘",
            "비밀번호-로-로그인-고쳐줘",
        ),
        ("암호는 hunter2x 야", "암호는 •••• 야", "암호는-야"),
        ("토큰은hunter2x", "토큰은••••", "토큰은"),
        (
            "パスワードはhunter2xです",
            "パスワードは••••",
            "パスワードは",
        ),
        (
            "密码：hunter2x 修复登录",
            "密码：•••• 修复登录",
            "密码-修复登录",
        ),
        ("password:\nhunter2x\nfix it", "password:", "password"),
        // The price of it: an ordinary word after the label goes as well.
        (
            "fix the token refresh bug",
            "fix the token ••••",
            "fix-the-token",
        ),
        (
            "비밀번호를 잊은 사람",
            "비밀번호를 잊은 사람",
            "비밀번호를-잊은-사람",
        ),
        (
            "fix the tokenizer",
            "fix the tokenizer",
            "fix-the-tokenizer",
        ),
    ] {
        assert_eq!(
            (kept_words(message), proposed(message)),
            (kept.into(), branch.into()),
            "{message:?}"
        );
        let apart = confined_files::decomposed_name(message).into_owned();
        assert_eq!(kept_words(&apart), kept, "decomposed {message:?}");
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
