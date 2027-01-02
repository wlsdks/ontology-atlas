mod measure;

use std::time::{Duration, Instant};

use super::written_secrets::{KEYS, KNOWN, LATER, NAMELESS, NEXT, whole};
use super::{masked, masked_markdown, masked_part, masked_value, taken_out, without_secrets};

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
fn a_pass_phrase_goes_whole_and_what_follows_it_stays() {
    for (text, shown) in [
        ("password: correct horse battery staple", "password: ••••"),
        (
            "password: correct horse battery staple, then restart it",
            "password: ••••, then restart it",
        ),
        ("密码：hunter 修复登录", "密码：•••• 修复登录"),
        (
            "password: hunter2x and then restart it",
            "password: •••• and then restart it",
        ),
        (
            "password: correct horse battery staple\nThen restart it",
            "password: ••••\nThen restart it",
        ),
        (
            "비밀번호: hunter2x 로 바꿨어요",
            "비밀번호: •••• 로 바꿨어요",
        ),
    ] {
        assert_eq!(masked(text), shown);
    }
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

#[test]
fn a_secret_goes_from_a_text_of_markdown_too() {
    for (text, secret) in KNOWN.iter().chain(NEXT).chain(LATER).chain(NAMELESS) {
        let text = whole(text);
        let shown = masked_markdown(&text);
        assert!(
            shown.is_some_and(|shown| !shown.contains(secret)),
            "{text:?}"
        );
    }
    for key in KEYS.iter().map(|key| whole(key)) {
        for text in [key.clone(), format!("```ts\nconst key = `{key}`;\n```\n")] {
            let shown = masked_markdown(&text);
            assert!(
                shown.is_some_and(|shown| !shown.contains("body-of-it")),
                "{text:?}"
            );
        }
    }
}

#[test]
fn a_secret_in_a_block_of_code_goes_and_its_code_stays() {
    for (text, shown) in [
        (
            "Set it:\n```\nTOKEN=abc123\n```\nThen run it.",
            "Set it:\n```\nTOKEN=••••\n```\nThen run it.",
        ),
        (
            "```bash\nexport TOKEN=abc123\npnpm dev\n```",
            "```bash\nexport TOKEN=••••\npnpm dev\n```",
        ),
        (
            "```yaml\npassword: swordfish\n```",
            "```yaml\npassword: ••••\n```",
        ),
        (
            "```ts\nconst apiKey = 'abcd-1234';\nconst key = row.key;\n```\n",
            "```ts\nconst apiKey = '••••';\nconst key = row.key;\n```\n",
        ),
        // It is written still, or stands in a list.
        (
            "```rust\nlet port = 1;\nlet url = \"postgres://shop:hunter2@db/shop\";",
            "```rust\nlet port = 1;\nlet url = \"postgres://shop:••••@db/shop\";",
        ),
        (
            "1. So:\n   ```py\n   token = next(it)\n   ```\n   TOKEN=abc123\n",
            "1. So:\n   ```py\n   token = next(it)\n   ```\n   TOKEN=••••\n",
        ),
        (
            "```ts\nconst key = of(row);\n```\nThe password is hunter2x.",
            "```ts\nconst key = of(row);\n```\nThe password is ••••.",
        ),
    ] {
        assert_eq!(masked_markdown(text).as_deref(), Some(shown));
    }
}

#[test]
fn program_code_that_names_secrets_can_be_read() {
    for text in [
        "The token is read here:\n\n```ts\nconst { key, token } = await readToken(storage, now);\nif (event.key === 'Enter') submit(token);\n```\n",
        "```tsx\n<Row key={row.key} isOpen={row.id === open} tokens={tokens.inkEdge} />\n```",
        "```rust\nfn common_dir(root: &Path, key: &ProcessKey) -> Option<PathBuf> {\n    let key = key_of(root.join(\"a\"));\n```",
        "~~~python\npassword = getpass.getpass()\nuser = login(user, password=password)\n~~~",
        "The family 👨\u{200d}👩\u{200d}👧 stays.",
    ] {
        assert_eq!(masked_markdown(text), None);
    }
}

#[test]
fn a_block_of_code_ends_where_markdown_ends_it() {
    for before in [
        "> ```ts\n> let a = 1;\n> let b = 2;\n\n",
        "- So:\n  ```ts\n  let a = 1;\n  let b = 2;\n\n",
        "    ```ts\n    let a = 1;\n    let b = 2;\n\n",
        "```ts\nlet a = 1;\nlet b = 2;\n```\n",
        // What opens in a block is a line of it.
        "````md\n```ts\nlet a = 1;\nlet b = 2;\n````\n",
    ] {
        let shown = masked_markdown(&format!("{before}The password is hunter2x."));
        assert_eq!(shown, Some(format!("{before}The password is ••••.")));
    }
}

#[test]
fn a_single_line_of_code_is_the_value_its_words_speak_of() {
    for (text, secret) in [
        ("The password is:\n```js\nhunter2x\n```", "hunter2x"),
        ("Your API key:\n```ts\nabcd-1234-efgh\n```", "1234"),
        (
            "Here is the API key for the new\nstaging server:\n```js\nabcd-1234-efgh\n```",
            "1234",
        ),
        (
            "Your password, which you\nshould change, is:\n```js\nhunter2x\n```",
            "hunter2x",
        ),
        (
            "The password is:\n```js\n\"correct horse battery\";\n```",
            "horse",
        ),
        (
            "The password is:\n```js\nhunter2x // change it\n```",
            "hunter2x",
        ),
        (
            "The password is:\n```py\n'hunter2x'  # staging\n```",
            "hunter2x",
        ),
        ("The password is:\n```js\n\"hunter2x\")\n```", "hunter2x"),
        (
            "The password is:\n```js\n\"staging\":\"hunter2x\"\n```",
            "hunter2x",
        ),
        (
            "Password for staging.\n\nUse:\n```js\nhunter2x\n```",
            "hunter2x",
        ),
        (
            "```sql\nCREATE USER shop\n  WITH PASSWORD 'hunter2x';\n```",
            "hunter2x",
        ),
    ] {
        let shown = masked_markdown(text);
        assert!(shown.is_some_and(|shown| !shown.contains(secret)), "{text}");
    }
}

#[test]
fn a_line_of_code_under_words_of_a_secret_stays() {
    for code in [
        "const t = await readToken(storage);",
        "import { readToken } from './token';",
        "if !verify(&token) { return None; }",
    ] {
        let text = format!("Read the token like this:\n```ts\n{code}\n```");
        assert_eq!(masked_markdown(&text), None);
    }
}

#[test]
fn a_heading_behind_words_of_a_secret_stays_one() {
    let shown = masked_markdown("It gets an access token [[capabilities/sign-in]].\n\n### Reset\n");
    assert!(shown.is_none_or(|shown| shown.contains("\n### ")));
    let shown = masked_markdown("The password is:\n### hunter2x\n");
    assert_eq!(shown.as_deref(), Some("The password is:\n### ••••\n"));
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
        std::hint::black_box((masked(&text), masked_markdown(&text)));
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
        "```ts\n",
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

/// An answer on signing names the line a key begins with; what follows it is no key.
#[test]
fn a_sentence_that_names_the_line_of_a_key_hides_nothing() {
    for named in [
        "Files that begin with `-----BEGIN PRIVATE KEY-----` are refused.\n\nThe next one.\n",
        "It looks for -----BEGIN RSA PRIVATE KEY----- in each file.\n\n```ts\nconst a = 1;\n```\n",
        "It looks for \"-----BEGIN PGP PRIVATE KEY BLOCK-----\".\nThen it stops.\n",
        "-----BEGIN PRIVATE KEY-----\u{b85c} \u{c2dc}\u{c791}\u{d558}\u{b294} \u{d30c}\u{c77c}\n\n\u{b2e4}\u{c74c}\n",
        "First this.\n\nEach one goes on to -----END PRIVATE KEY----- and stops.\n",
    ] {
        assert_eq!(masked_markdown(named), None, "{named}");
    }
    // What stands behind the words `private key` can read as its value, and no more than that goes.
    let both = "First.\n\nFrom `-----BEGIN PRIVATE KEY-----` up to `-----END PRIVATE KEY-----`.\n\nLast.\n";
    let shown = masked_markdown(both).unwrap_or_else(|| both.to_string());
    assert!(
        shown.starts_with("First.\n\nFrom `-----BEGIN PRIVATE KEY-----` up to `")
            && shown.ends_with("`.\n\nLast.\n"),
        "{shown}"
    );
    let body = "MIIEvQIBADANBgkqhkiG9w0BAQEFAASC";
    for held in [
        format!("`-----BEGIN PRIVATE KEY-----`\n{body}\nabc="),
        format!("-----BEGIN PRIVATE KEY----- {body} abc="),
        format!("[\"-----BEGIN PRIVATE KEY-----\", \"{body}\", \"abc=\"]"),
        format!("\"-----BEGIN PRIVATE KEY-----\",\n\n  \"{body}\",\n"),
        format!("{body}\nshort\n`-----END PRIVATE KEY-----`\n").replace("short\n", ""),
        format!("{body}\\nshort\\n-----END PRIVATE KEY-----"),
        "-----BEGIN PRIVATE KEY-----\\nshort".to_string(),
        "-----BEGIN PRIVATE KEY-----\nshort".to_string(),
        "-----BEGIN PRIVATE KEY-----".to_string(),
    ] {
        let shown = masked_markdown(&held).expect("a mask");
        assert!(!shown.contains(body) && !shown.contains("short"), "{shown}");
    }
}

#[test]
fn a_selected_part_shows_no_more_than_the_whole_does() {
    let whole = "The **shop**:\n\n- password: swordfish\n- `API_KEY=sk-madeup0123456789abcdef`\n\n\
        ```ts\nconst token = row.token;\n```\n\nDone in 2 steps, see the list.";
    for (part, shown) in [
        ("swordfish", Some("••••")),
        ("swordfi", Some("••••")),
        ("password: swordfish", Some("password: ••••")),
        ("madeup0123456789", Some("••••")),
        (
            "The shop:\npassword: ••••",
            Some("The shop:\npassword: ••••"),
        ),
        (
            "The shop:\n\npassword: swordfish\n",
            Some("The shop:\n\npassword: ••••\n"),
        ),
        ("const token = row.token;", None),
        ("Done in 2 steps, see\nthe list.", None),
        ("teps, see the", None),
    ] {
        assert_eq!(masked_part(part, whole).as_deref(), shown, "{part:?}");
    }
}

/// Each piece of it stands somewhere in the answer, and some the whole of it too.
#[test]
fn a_selected_secret_goes_wherever_its_pieces_show() {
    let around = "The port is 48, 21 files. Steps 1, 2, 3, 4. bug hunter of 2024, priority P1, Ss 9 x7 R 2z \
        L9 q7. id a1b2 and c3d4. He likes sword fish. Log in as admin. db 2024. The Sky module has 42 tests; \
        Blue theme is on, in v12345. Commit a1f3c9d2 fixed it, see PR 4471.";
    for secret in [
        "swordfish",
        "admin",
        "4821",
        "1234",
        "hunter-2024",
        "P@$$!1",
        "!@#$%^",
        "q7!R$2z#L9",
        "a1b2-c3d4",
        "2024",
        "P1",
        "admin2024",
        "sword-fish",
        "sword_fish",
        "x7-R-2z",
        "hunter_2024!",
        "Blue-Sky-42",
        "f3-c9-44",
        "~*~*",
    ] {
        let whole = format!("{around}\n\npassword: {secret}\n\nDone.");
        let masked = masked_markdown(&whole).expect("a mask");
        assert!(!masked.contains(&format!("password: {secret}")), "{masked}");
        for (part, goes) in [
            (secret.to_owned(), "••••".to_owned()),
            (format!("{secret}\n\nDone."), "••••\n\nDone.".to_owned()),
        ] {
            assert_eq!(masked_part(&part, &whole), Some(goes), "{secret}");
        }
    }
}

#[test]
fn a_part_of_an_answer_without_a_secret_goes_as_it_was_selected() {
    let whole = "Do this:\n\n1. Open the file\n2. Run it\n\n```ts\nconst token = await readToken(row);\n```\n";
    let part = "Open the file\nRun it\n\nconst token = await readToken(row);";
    assert_eq!(masked_part(part, whole), None);
}

#[test]
fn a_part_of_a_long_answer_is_soon_read() {
    let mut whole: String = (0..120_000).map(|at| format!("word{at} a ")).collect();
    whole.push_str("\npassword: swordfish");
    let part = format!("swordfish {}", "a word1 b ".repeat(200));
    let began = Instant::now();
    let shown = masked_part(&part, &whole).expect("a mask");
    assert!(!shown.contains("swordfish"));
    assert!(
        began.elapsed() < Duration::from_secs(20),
        "{:?}",
        began.elapsed()
    );
}

#[test]
fn a_colour_of_a_terminal_parts_no_name_from_its_value() {
    let said =
        "\u{1b}[31mtoken\u{1b}[0m=\u{1b}[1;33mabc123\u{1b}[0m in \u{1b}]8;;http://x\u{1b}\\ci.sh";
    assert_eq!(masked(said), "token=•••• in ci.sh");
    assert_eq!(masked("\u{1b}]0;cut off\nnext"), "\nnext");
    // `tput sgr0` ends bold so.
    let ends_bold = "found \u{1b}[1mpassword:\u{1b}(B\u{1b}[m swordfish";
    assert_eq!(masked(ends_bold), "found password: ••••");
    assert_eq!(masked("\u{1b}token=abc123"), "token=••••");
}

#[test]
fn a_value_is_read_with_its_name() {
    for (name, text, shown) in [
        ("New reminder", "Milk at 5", "Milk at 5"),
        ("", "Milk", "Milk"),
        ("Password", "swordfish", "••••"),
        ("비밀번호", "swordfish", "••••"),
        ("Note", "sk-madeup0123456789abcdef", "••••"),
        ("Note", "password: swordfish", "password: ••••"),
        ("Passphrase", "correct horse battery staple", "••••"),
        (
            "Recovery phrase",
            "abandon ability able about above",
            "••••",
        ),
        ("Password (required)", "my pass!word here", "••••"),
        ("비밀번호 확인", "한글 비번이다", "••••"),
        ("Password", "line1\nswordfish", "••••"),
        ("Password", "", ""),
    ] {
        assert_eq!(masked_value(name, text), shown, "{name:?}");
    }
}

#[test]
fn what_a_mask_stands_for_can_be_told() {
    for (text, taken) in [
        ("Milk at 5", &[][..]),
        ("password: swordfish", &["swordfish"]),
        (
            "password: swordfish\ntoken=abc123 and more",
            &["swordfish", "token=abc123", "abc123"],
        ),
    ] {
        assert_eq!(taken_out(text, &masked(text)), taken, "{text:?}");
    }
}
