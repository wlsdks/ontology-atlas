use super::{
    FULL_MAX_CHARS, MASK, PushTarget, StepKind, WORDS_MAX_CHARS, home_as_tilde, is_secret_name,
    mask_secrets, read_command, target_line,
};

fn words(command: &str) -> Vec<String> {
    read_command(command, None).line.words
}

fn shown(command: &str) -> String {
    words(command).join(" ")
}

fn kind(command: &str) -> Option<StepKind> {
    read_command(command, None).line.kind
}

/// Acceptance criterion 1: the three planted steps read as the rows must show them.
#[test]
fn the_lead_in_goes_a_heredoc_names_its_file_and_a_script_its_program() {
    assert_eq!(
        words("cd /long && cargo test -p x"),
        ["cargo", "test", "-p", "x"]
    );

    let heredoc = "cat > $S/pr.md <<'E'\n## Summary\nA body line\nE\n";
    assert_eq!(shown(heredoc), "cat > pr.md");
    assert_eq!(read_command(heredoc, None).line.script_lines, None);

    let body: String = (0..42).map(|line| format!("print({line})\n")).collect();
    let script = format!("python3 - <<'PY'\n{body}PY\n");
    let read = read_command(&script, Some("Count session lengths"));
    assert_eq!(read.line.words, ["python3"]);
    assert_eq!(read.line.script_lines, Some(42));
    assert_eq!(
        read.line
            .description
            .as_ref()
            .map(agents_at_work::plain_text::PlainText::text),
        Some("Count session lengths")
    );
    assert_eq!(read_command(&script, None).line.description, None);
    assert_eq!(read_command(&script, None).line.script_lines, Some(42));

    let inline = "python3 -c \"import json\nprint(1)\nprint(2)\"";
    let read = read_command(inline, None);
    assert_eq!(read.line.words, ["python3"]);
    assert_eq!(read.line.script_lines, Some(3));
}

#[test]
fn every_kind_of_lead_in_is_dropped_and_a_leading_sleep_stays() {
    for (command, expected) in [
        ("export A=1; cd x && pnpm test", "pnpm test"),
        (
            "FOO=1 BAR=\"a b\" cargo build --release",
            "cargo build --release",
        ),
        ("env -u X FOO=1 timeout 600 cargo test", "cargo test"),
        ("timeout -s KILL 30s nice -n 10 make", "make"),
        ("# comment\ncd a\nnohup node server.js", "node server.js"),
        ("source ~/.zshrc && caffeinate -i pnpm build", "pnpm build"),
        ("sleep 200 && gh run view", "sleep 200"),
        ("cd /x", "cd /x"),
        ("set -euo pipefail\nuv run pytest -q", "uv run pytest -q"),
        ("{ cargo test; } 2>&1 | tail -20", "cargo test"),
        ("(cd sub && make test)", "make test"),
        ("cargo test 2>&1 >/dev/null | tail", "cargo test"),
        ("bash -lc 'cd x && pnpm lint'", "pnpm lint"),
    ] {
        assert_eq!(shown(command), expected, "{command}");
    }
}

#[test]
fn a_loop_or_block_shows_its_program_and_a_line_count() {
    let read = read_command("for f in a b; do wc -l \"$f\"; done", Some("Count lines"));
    assert_eq!(read.line.words, ["wc"]);
    assert_eq!(read.line.script_lines, Some(1));
    let read = read_command("while true\ndo\n  curl -s x\n  sleep 5\ndone", None);
    assert_eq!(read.line.words, ["curl"]);
    assert_eq!(read.line.script_lines, Some(5));
    assert_eq!(read.line.kind, None);
}

#[test]
fn a_tee_from_a_heredoc_names_its_file_and_an_output_file_its_name() {
    assert_eq!(shown("tee /tmp/a/notes.md <<EOF\nx\nEOF"), "tee notes.md");
    assert_eq!(
        shown("pnpm test > /tmp/x/run.log 2>&1"),
        "pnpm test > run.log"
    );
    assert_eq!(
        shown("git commit -F - <<'MSG'\nfix: x\nMSG"),
        "git commit -F -"
    );
}

#[test]
fn secret_named_values_are_masked_in_the_words_the_full_text_and_the_push() {
    let command = "API_TOKEN=marker1 GH_TOKEN='marker2' DB_PASSWORD=\"marker3 x\" \
                   curl -H 'Authorization: Bearer marker4' -H \"X-Api-Key: marker5\" \
                   --token marker6 --client-secret=marker7 \
                   https://user:marker8@example.com/?access_token=marker9&page=2 \
                   ghp_0123456789abcdefghij0123 && git push https://u:marker10@host/r.git main";
    let read = read_command(command, None);
    let payload = serde_json::to_string(&read).expect("serializes");
    assert!(!payload.contains("marker"), "{payload}");
    assert!(!payload.contains("ghp_0123"));
    assert!(payload.contains(MASK));
    assert!(payload.contains("page=2"), "a plain value stays");

    let full = read.line.full.expect("a command has its whole text");
    assert!(full.contains("API_TOKEN=••••"));
    assert!(full.contains("Authorization: ••••'"));

    let heredoc = "cat > .env <<EOF\nOPENAI_API_KEY=sk-abc\nSTRIPE_SECRET: xyz\nEOF";
    let full = read_command(heredoc, None).line.full.expect("full");
    assert!(!full.contains("sk-abc") && !full.contains("xyz"), "{full}");
}

#[test]
fn a_planted_marker_survives_nowhere_in_a_payload() {
    let read = read_command("API_TOKEN=marker && echo $API_TOKEN", None);
    let payload = serde_json::to_string(&read).expect("serializes");
    assert!(!payload.contains("=marker"), "{payload}");
    assert!(
        !format!("{:?}", read.line).contains("echo"),
        "Debug names no word"
    );
}

#[test]
fn secret_names_follow_the_rule() {
    for name in [
        "API_TOKEN",
        "gh_token",
        "OPENAI_API_KEY",
        "client-secret",
        "DB_PASSWORD",
        "Authorization",
        "x-api-key",
        "AWS_SECRET_ACCESS_KEY",
        "--token",
        "NPM_AUTH",
        "DB_PASS",
        "SMTP_PWD",
        "GPG_PASSPHRASE",
        "cookie",
    ] {
        assert!(is_secret_name(name), "{name}");
    }
    for name in [
        "PATH",
        "HOME",
        "KEYBOARD",
        "monkey",
        "sort",
        "PWD",
        "OLDPWD",
        "bypass",
        "max_tokens",
        "name",
    ] {
        assert!(!is_secret_name(name), "{name}");
    }
    assert_eq!(mask_secrets("feat/token-auth"), "feat/token-auth");
    assert_eq!(
        mask_secrets("gh auth login --with-token < t"),
        "gh auth login --with-token < t"
    );
}

#[test]
fn words_are_cut_only_between_arguments_and_never_inside_a_hangul_syllable() {
    let long_argument = "가".repeat(30);
    let command = format!("echo {}", [long_argument.as_str(); 8].join(" "));
    let kept = words(&command);
    let joined = kept.join(" ");
    assert!(joined.chars().count() <= WORDS_MAX_CHARS);
    assert!(
        kept.iter().skip(1).all(|word| *word == long_argument),
        "whole arguments only"
    );
    assert_eq!(kept.len(), 1 + 5, "4 + 5 × 31 = 159 characters");

    // A first argument longer than the line keeps its first characters, never half a syllable.
    let decomposed = "\u{1100}\u{1161}\u{11A8}".repeat(200);
    let kept = words(&decomposed);
    assert_eq!(kept.len(), 1);
    let first = &kept[0];
    assert!(first.ends_with('…'));
    let body = first.trim_end_matches('…');
    assert_eq!(body.chars().count() % 3, 0, "whole syllables only");

    let full = read_command(&format!("echo {}", "x".repeat(10_000)), None)
        .line
        .full
        .expect("full");
    assert_eq!(full.chars().count(), FULL_MAX_CHARS);
}

#[test]
fn control_and_direction_characters_never_reach_a_word() {
    let kept = words("echo \"a\u{202E}b\u{1b}c\" 'line\nnext'");
    assert_eq!(kept, ["echo", "\"abc\"", "'line next'"]);
}

#[test]
fn a_kind_is_set_only_when_the_words_make_it_certain() {
    for (command, expected) in [
        ("cargo test -p x", Some(StepKind::RustTest)),
        ("cargo +nightly nextest run", Some(StepKind::RustTest)),
        ("cargo clippy --all-targets", Some(StepKind::Lint)),
        ("cargo check", Some(StepKind::Typecheck)),
        ("cargo build --release", Some(StepKind::RustBuild)),
        ("pnpm test", Some(StepKind::Test)),
        ("pnpm test:contracts", Some(StepKind::Test)),
        ("pnpm --filter web build", Some(StepKind::Build)),
        ("npm run lint", Some(StepKind::Lint)),
        ("pnpm exec vitest run x", Some(StepKind::Test)),
        ("pnpm exec tsc --noEmit", Some(StepKind::Typecheck)),
        ("npx playwright test", Some(StepKind::BrowserTest)),
        ("npx playwright install", None),
        ("pnpm exec vite --port 5173", Some(StepKind::Preview)),
        ("vite build", Some(StepKind::Build)),
        ("next dev", Some(StepKind::Preview)),
        ("pnpm dev", None),
        ("pnpm install", Some(StepKind::Install)),
        ("pip install -r r.txt", Some(StepKind::Install)),
        ("python3 -m pytest -q", Some(StepKind::Test)),
        ("./gradlew :app:test", Some(StepKind::Test)),
        ("./gradlew assembleDebug", Some(StepKind::Build)),
        ("xcodebuild test -scheme A", Some(StepKind::Test)),
        ("xcodebuild -list", None),
        ("go test ./...", Some(StepKind::Test)),
        ("make", Some(StepKind::Build)),
        ("pnpm checks:changed -- --run", None),
        ("git status", None),
        ("node scripts/x.mjs", None),
        ("ls -la", None),
    ] {
        assert_eq!(kind(command), expected, "{command}");
    }
}

#[test]
fn an_explicit_git_push_names_its_remote_and_refspecs() {
    let push = |command: &str| read_command(command, None).push;
    assert_eq!(
        push("git push -u origin fix/notes"),
        Some(PushTarget {
            remote: "origin".into(),
            refspecs: vec!["fix/notes".into()]
        })
    );
    assert_eq!(
        push("cd x && git -C . push --force-with-lease origin HEAD:main"),
        Some(PushTarget {
            remote: "origin".into(),
            refspecs: vec!["HEAD:main".into()]
        })
    );
    assert_eq!(
        push("git push origin"),
        Some(PushTarget {
            remote: "origin".into(),
            refspecs: vec![]
        })
    );
    assert_eq!(push("git push"), None, "no explicit remote");
    assert_eq!(push("git push -u"), None);
    assert_eq!(
        push("git status && git push origin x"),
        None,
        "not the shown command"
    );
    assert_eq!(push("gitx push origin"), None);
}

#[test]
fn a_target_is_one_masked_word_and_no_command() {
    let line = target_line("https://h/?api_key=marker", None);
    assert_eq!(line.words, [format!("https://h/?api_key={MASK}")]);
    assert_eq!(line.full, None);
    assert_eq!(line.kind, None);
}

#[test]
fn nothing_odd_makes_the_rule_fail() {
    for command in [
        "",
        " ",
        "\"unclosed",
        "'unclosed",
        "$(unclosed",
        "cat <<EOF",
        "<<",
        ">",
        "2>&1",
        "&&",
        "a | | b",
        "\\",
        "for",
        "echo `x",
        "$'x",
        "#only a comment",
    ] {
        let read = read_command(command, None);
        assert!(read.line.words.join(" ").chars().count() <= WORDS_MAX_CHARS);
    }
}

/// Review: Running may offer a step's command as written only when the line is the whole command.
#[test]
fn whole_is_set_only_for_one_simple_command_shown_in_full() {
    let whole = |command: &str| read_command(command, None).whole;
    assert!(whole("git push -u origin x"));
    assert!(whole("cargo test -p x > out.txt"));
    assert!(whole("echo   'a  b'"), "spacing alone changes nothing");
    assert!(
        !whole("API_TOKEN=secret-value-1234 ls"),
        "a lead-in assignment is dropped"
    );
    for command in [
        "git status && git push --force origin HEAD:main",
        "sleep 200 && gh run view",
        "cat > pr.md <<'EOF'\nbody\nEOF",
        "git log | head",
        "ls; pwd",
        "ls\npwd",
        "pnpm dev &",
        "for f in a b; do echo $f; done",
        "python3 -c 'print(1)'",
        "sh -c 'git push origin main'",
        "env FOO=1 cargo build",
        "cargo test 2>&1",
        "cargo test > /dev/null",
        "cat > /tmp/deep/pr.md",
        "git push origin main # to main",
        "",
    ] {
        assert!(!whole(command), "{command:?}");
    }
    assert!(!whole(&format!("echo {}", "x".repeat(400))), "a cut word");
    let long: Vec<String> = (0..60).map(|n| format!("arg{n}")).collect();
    assert!(
        !whole(&format!("echo {}", long.join(" "))),
        "words beyond 160 characters"
    );
    let sent =
        serde_json::to_value(read_command("git push -u origin x", None)).expect("serializes");
    assert_eq!(sent["whole"], true);
}

/// Review: prose an agent writes beside a command or target is masked like the command.
#[test]
fn a_secret_in_a_description_is_masked() {
    let read = read_command("ls", Some("Check API_TOKEN=marker works"));
    let description = read.line.description.expect("a description");
    assert_eq!(description.text(), "Check API_TOKEN=•••• works");
    let target = target_line("type-a", Some("Use API_TOKEN=marker"));
    let sent = serde_json::to_string(&target).expect("serializes");
    assert!(!sent.contains("marker"), "{sent}");
}

#[test]
fn a_password_given_to_curl_beside_its_user_is_masked() {
    for (command, expected) in [
        (
            "curl -u me:marker https://h/x",
            "curl -u me:•••• https://h/x",
        ),
        ("curl -u 'me:marker x' h", "curl -u 'me:••••' h"),
        ("curl -sSu \"me:marker\" h", "curl -sSu \"me:••••\" h"),
        ("curl -ume@h.io:marker h", "curl -ume@h.io:•••• h"),
        ("curl --user me:marker h", "curl --user me:•••• h"),
        ("curl --user=me:marker h", "curl --user=me:•••• h"),
        (
            "curl -s \\\n  -u \\\n  me:marker h",
            "curl -s \\\n  -u \\\n  me:•••• h",
        ),
        ("curl -x p -U me:marker h", "curl -x p -U me:•••• h"),
        (
            "[\"curl\", \"-u\", \"me:marker\"]",
            "[\"curl\", \"-u\", \"me:••••\"]",
        ),
        ("curl -u me h:80", "curl -u me h:80"),
        ("curl -o out:put h", "curl -o out:put h"),
        ("git push -u origin a:b", "git push -u origin a:b"),
        ("sort -u a:b", "sort -u a:b"),
    ] {
        assert_eq!(mask_secrets(command), expected, "{command}");
    }
}

/// Review: a value goes to the end of its shell word, whatever quotes and marks it holds.
#[test]
fn a_secret_is_masked_to_the_end_of_its_shell_word() {
    for (command, expected) in [
        ("curl -u admin:'S3 cret!' h", "curl -u admin:•••• h"),
        ("curl -u admin:\"S3 cret\" h", "curl -u admin:•••• h"),
        ("curl --user admin:'S3 cret' h", "curl --user admin:•••• h"),
        ("curl -u 'admin':'S3 cret' h", "curl -u 'admin':•••• h"),
        ("curl -u \"$NAME\":S3cret h", "curl -u \"$NAME\":•••• h"),
        ("curl -u \"$NAME:S3\"cr'et x' h", "curl -u \"$NAME:••••\" h"),
        ("curl -u'admin:S3 cret' h", "curl -u'admin:••••' h"),
        ("curl -u admin:ab,S3}cr]et h", "curl -u admin:•••• h"),
        ("curl -u admin:S3\\ cret h", "curl -u admin:•••• h"),
        (
            "curl -u admin:$(op read 'S3 cret') h",
            "curl -u admin:•••• h",
        ),
        (
            "bash -c \"curl -u admin:S3cret\" && ls",
            "bash -c \"curl -u admin:••••\" && ls",
        ),
        (
            "bash -c \"curl -u \\\"admin:S3 cret\\\" h\" && ls",
            "bash -c \"curl -u \\\"admin:••••\\\" h\" && ls",
        ),
        (
            "I don't know: curl -u admin:'S3 cret' h",
            "I don't know: curl -u admin:•••• h",
        ),
        ("run `curl -u me:S3cret` now", "run `curl -u me:••••` now"),
        ("curl -u 'admin:S3 cret\nls", "curl -u 'admin:••••\nls"),
        ("API_TOKEN=ab,S3cret ls", "API_TOKEN=•••• ls"),
        ("DB_PASSWORD='ab'S3cret ls", "DB_PASSWORD='••••' ls"),
        ("x --token ab,'S3 cret' y", "x --token •••• y"),
        (
            "['x', '--token', 'S3 cret', 'y']",
            "['x', '--token', '••••', 'y']",
        ),
        ("{token: ab, page: 2}", "{token: ••••, page: 2}"),
    ] {
        assert_eq!(mask_secrets(command), expected, "{command}");
    }
}

#[test]
fn an_option_known_to_hold_a_secret_is_masked() {
    for (command, expected) in [
        (
            "curl --oauth2-bearer S3cret h",
            "curl --oauth2-bearer •••• h",
        ),
        ("curl -b 'sid=S3; b=cret' h", "curl -b '••••' h"),
        ("curl -sb sid=S3cret h", "curl -sb •••• h"),
        ("curl --cookie 'sid=S3; b=cret' h", "curl --cookie '••••' h"),
        ("curl -b jar.txt h", "curl -b jar.txt h"),
        ("curl h; git checkout -b a", "curl h; git checkout -b a"),
        (
            "curl -x me:S3@cret@proxy:80 h",
            "curl -x me:••••@proxy:80 h",
        ),
        ("pip --proxy=me:S3cret@p:80 i", "pip --proxy=me:••••@p:80 i"),
        (
            "curl -x http://me:S3cret@p:80 h",
            "curl -x http://me:••••@p:80 h",
        ),
        ("curl -x proxy:80 h@x", "curl -x proxy:80 h@x"),
        (
            "git clone https://me:S3,@cr'e t'@h/r",
            "git clone https://me:••••@h/r",
        ),
        (
            "curl 'https://me:S3;cret@h/r' x",
            "curl 'https://me:••••@h/r' x",
        ),
        (
            "open http://h:80/a@b http://h:80 a@b",
            "open http://h:80/a@b http://h:80 a@b",
        ),
        ("sshpass -p S3cret ssh h", "sshpass -p •••• ssh h"),
        ("sshpass -p'S3 cret' ssh h", "sshpass -p'••••' ssh h"),
        ("sshpass -pS3cret ssh h", "sshpass -p•••• ssh h"),
        (
            "[\"sshpass\", \"-p\", \"S3 cret\"]",
            "[\"sshpass\", \"-p\", \"••••\"]",
        ),
        (
            "docker login -u me -p S3cret r.io",
            "docker login -u me -p •••• r.io",
        ),
        (
            "podman login --password S3cret",
            "podman login --password ••••",
        ),
        ("docker run -p 80:80 i", "docker run -p 80:80 i"),
        (
            "docker login -p S3cret; docker run -p 80:80 i",
            "docker login -p ••••; docker run -p 80:80 i",
        ),
        (
            "mkdir -p src/login; mkdir -p x",
            "mkdir -p src/login; mkdir -p x",
        ),
        ("mysql -uroot -pS3'c r'et db", "mysql -uroot -p•••• db"),
        ("mysqldump -p db", "mysqldump -p db"),
        ("cargo test -p x", "cargo test -p x"),
    ] {
        assert_eq!(mask_secrets(command), expected, "{command}");
    }
}

/// A count of tokens stays readable; tokens do not.
#[test]
fn a_name_ending_in_tokens_is_masked_unless_its_value_is_a_number() {
    for command in [
        "x max_tokens=4096",
        "x --max-tokens 200_000 y",
        "{\"max_tokens\": 4096}",
        "x MAX_TOKENS=200,000",
        "x MAX_TOKENS=32k",
    ] {
        assert_eq!(mask_secrets(command), command);
    }
    assert_eq!(mask_secrets("API_TOKENS=abc,def ls"), "API_TOKENS=•••• ls");
    assert_eq!(mask_secrets("API_TOKENS=12ab ls"), "API_TOKENS=•••• ls");
    assert_eq!(mask_secrets("DB_PASS=1234 ls"), "DB_PASS=•••• ls");
}

#[test]
fn no_mix_of_marks_makes_the_masking_fail() {
    let parts = [
        "curl ", "-u ", "-u", "a:b", ":", "@", "'", "\"", "\\", "\\\"", "$(", ")", "`", "://",
        "한", " ", "\n", ",", "=", "TOKEN", "--token", "Cookie: ", "-b ", "-p", "sshpass ",
    ];
    for a in parts {
        for b in parts {
            for c in parts {
                for d in parts {
                    mask_secrets(&format!("curl {a}{b}{c}{d}"));
                }
            }
        }
    }
}

/// Agents write long scripts; no form of one may make the rule read a word again and again.
#[test]
fn masking_a_long_text_of_open_words_ends_soon() {
    let start = std::time::Instant::now();
    for part in [
        "-u \"",
        "-u '\"",
        "-u a$(",
        "://a:",
        "-x a:\"",
        "-b \"",
        "X_TOKENS=1 ",
    ] {
        let text = format!("curl {}", part.repeat(32 * 1024 / part.len()));
        mask_secrets(&text);
    }
    assert!(start.elapsed().as_secs() < 5, "{:?}", start.elapsed());
}

#[test]
fn a_secret_written_as_a_program_or_a_nested_string_writes_it_is_masked() {
    for (command, expected) in [
        (
            r#"curl -d "{\"email\":\"me@x.io\",\"password\":\"marker 1\"}""#,
            r#"curl -d "{\"email\":\"me@x.io\",\"password\":\"••••\"}""#,
        ),
        (
            r#"curl -d "{\"api_key\": \"marker\", \"n\": 1}""#,
            r#"curl -d "{\"api_key\": \"••••\", \"n\": 1}""#,
        ),
        (
            r#"curl -d "{\"password\":\"mar\\\"ker\",\"n\":1}""#,
            r#"curl -d "{\"password\":\"••••\",\"n\":1}""#,
        ),
        (
            r#"sh -c "PASSWORD=\"mar\"ker run""#,
            r#"sh -c "PASSWORD=\"••••\" run""#,
        ),
        (
            r#"ssh h 'sh -c "TOKEN=\"mar ker\" run"'"#,
            r#"ssh h 'sh -c "TOKEN=\"••••\" run"'"#,
        ),
        (
            r#"python3 -c 'password = "marker"; run(1)'"#,
            r#"python3 -c 'password = "••••"; run(1)'"#,
        ),
        (
            "node -e \"const client_secret = 'marker'; run()\"",
            "node -e \"const client_secret = '••••'; run()\"",
        ),
        (
            "cat > a.toml <<E\ndb_password = marker\nport = 1\nE",
            "cat > a.toml <<E\ndb_password = ••••\nport = 1\nE",
        ),
        (
            r#"test "$API_TOKEN" == "marker" && run"#,
            r#"test "$API_TOKEN" == "••••" && run"#,
        ),
        (r"echo password \", r"echo password \"),
        ("sort by token then name", "sort by token then name"),
    ] {
        assert_eq!(mask_secrets(command), expected);
    }
}

#[test]
fn a_bare_json_token_is_masked_whole_wherever_it_stands() {
    let token = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9P";
    for (command, expected) in [
        (format!("decode {token} now"), "decode •••• now"),
        (
            format!("curl 'h/?s={token}&page=2'"),
            "curl 'h/?s=••••&page=2'",
        ),
        (format!("curl h/?s%3D{token}"), "curl h/?s%3D••••"),
        ("echo eyJ and keyJson".into(), "echo eyJ and keyJson"),
    ] {
        assert_eq!(mask_secrets(&command), expected);
    }
    let read = read_command(&format!("decode {token}"), Some(&format!("Decode {token}")));
    let sent = serde_json::to_string(&read).expect("serializes");
    assert!(!sent.contains("eyJ") && !sent.contains("dozjg"), "{sent}");
}

#[test]
fn the_home_folder_shows_as_a_tilde() {
    for (text, expected) in [
        ("cat /Users/me/a.ts", "cat ~/a.ts"),
        ("ls /Users/me", "ls ~"),
        ("ls '/Users/me'", "ls '~'"),
        ("A=/Users/me/x:/Users/me/y", "A=~/x:~/y"),
        ("open file:///Users/me/x", "open file://~/x"),
        (
            "ls /Users/me2 /Users/me-old /Users/me.bak",
            "ls /Users/me2 /Users/me-old /Users/me.bak",
        ),
        ("ls /Users/me가", "ls /Users/me가"),
        ("ls /Volumes/a/Users/me", "ls /Volumes/a/Users/me"),
    ] {
        assert_eq!(home_as_tilde(text, "/Users/me/"), expected);
    }
    assert_eq!(home_as_tilde("ls /x", "/"), "ls /x");

    let home = machine_calls::home::home_folder().expect("a home folder");
    let home = home.to_string_lossy();
    let read = read_command(
        &format!("cat {home}/a.ts"),
        Some(&format!("Read {home}/a.ts")),
    );
    let sent = serde_json::to_string(&(&read, target_line(&format!("{home}/b.ts"), None)))
        .expect("serializes");
    assert!(!sent.contains(&*home), "{sent}");
    assert_eq!(read.line.words, ["cat", "~/a.ts"]);
}
