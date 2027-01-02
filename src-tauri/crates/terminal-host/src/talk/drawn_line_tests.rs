//! The drawings here are MADE UP, from what the manual of Claude Code says and how it is remembered, so these
//! tests say that the reader is careful and not that it knows the real line. The rules that hide rows alone
//! are as Claude Code 2.1.358 was recorded to draw them.

use std::time::Instant;

use agent_programs::{ClaudeCode, Codex};
use proptest::prelude::*;

use super::*;
use crate::Size;
use crate::talk::drawn_screen::{Drawn, READ_WITHIN};
use held_terminals::history::History;

const SIZE: Size = Size { cols: 80, rows: 24 };
/// Beside many other tests nothing may be left unread.
const WHOLE: std::time::Duration = std::time::Duration::from_secs(20);

fn drawn(bytes: &[u8]) -> Drawn {
    let mut history = History::default();
    history.add(bytes);
    let mut drawn = Drawn::of(&history, SIZE);
    drawn.read(WHOLE);
    drawn
}

fn look_at(text: &str) -> Look {
    drawn(text.replace('\n', "\r\n").as_bytes()).look()
}

#[test]
fn the_question_of_trust_is_told_from_any_other_menu() {
    let asks = |text: &str| drawn(text.replace('\n', "\r\n").as_bytes()).first_question();
    let trust = FirstQuestion::TrustsTheFolder;
    for (screen, question) in [
        (
            " ❯ 1. Yes, I trust\n      this folder\n   2. No, exit",
            Some(trust),
        ),
        (
            " Trust this repository?\n   1. Yes, I trust this repository\n ❯ 2. No, exit",
            Some(trust),
        ),
        (
            " Do you trust the files in this folder?\n ❯ 1. Yes, proceed",
            Some(trust),
        ),
        (
            " Choose the text style\n ❯ 1. Dark mode",
            Some(FirstQuestion::Another),
        ),
        ("trust this folder", None),
        (&framed("❯ do I trust this folder"), None),
    ] {
        assert_eq!(asks(screen), question, "{screen}");
    }
}

fn framed(line: &str) -> String {
    let rule = "─".repeat(80);
    format!("● said\n\n{rule}\n{line}\n{rule}\n  ? for shortcuts")
}

fn words(text: &str) -> Look {
    Look::Words(text.into())
}

#[test]
fn an_empty_line_is_known_by_how_its_placeholder_is_drawn_and_not_by_its_words() {
    for placeholder in [
        "",
        "\x1b[7m \x1b[27m",
        "\x1b[2mTry \"fix it\"\x1b[22m",
        "\x1b[7mT\x1b[27m\x1b[2mry it\x1b[22m",
    ] {
        assert_eq!(
            look_at(&framed(&format!("❯\u{a0}{placeholder}"))),
            Look::EmptyLine
        );
    }
    assert_eq!(look_at(&framed("❯ Try \"fix it\"")), words("Try\"fixit\""));
    assert_eq!(look_at(&framed("❯ \x1b[7ma\x1b[27m")), words("a"));
    assert_eq!(look_at(&framed("❯ a\x1b[2mdd it\x1b[22m")), words("addit"));
    assert_eq!(look_at(&framed("❯ \n  words below")), words("wordsbelow"));
}

#[test]
fn what_is_no_line_or_may_be_a_menu_is_never_called_a_line() {
    let rule = "─".repeat(80);
    let menu = format!("{rule}\n Allow it?\n ❯ 1. Yes\n   2. No");
    // An earlier drawing of the line is left above the menu.
    let (above, below) = (framed("❯ "), framed("❯ "));
    for menu in [
        &menu,
        &format!("{rule}\n Allow it?\n ❯ Yes\n   No"),
        &format!("{above}\n{menu}"),
        &format!("{above}\n ❯ 2. No"),
        &format!("{above}\n ❯ No, keep it"),
        &format!("{above}\n❯ No"),
        &format!("{above}\n│ ❯ Yes │"),
        "❯ ",
        &format!("{rule}\n❯ "),
        &framed("❯x"),
        &framed("❯ a\nb"),
    ] {
        assert_eq!(look_at(menu), Look::Menu, "{menu}");
    }
    for unknown in ["", "ready> ", &framed("> ")] {
        assert_eq!(look_at(unknown), Look::NotFound, "{unknown}");
    }
    // What stands above the line was said before, and a status line may have the sign inside.
    for said in [
        "❯ fix it",
        "❯ 1. fix it",
        "  ⎿   ❯ src/a.test.ts (1 failed)",
        "  ❯ npm test",
    ] {
        assert_eq!(
            look_at(&format!("{said}\n{below}")),
            Look::EmptyLine,
            "{said}"
        );
    }
    assert_eq!(look_at(&format!("{above}\n  main ❯ app")), Look::EmptyLine);
}

#[test]
fn a_line_with_more_rows_than_are_drawn_says_how_many_it_lacks_and_never_what_stands_there() {
    let rule = "─".repeat(40);
    let above = "─── ↑ 4 more ───────────────────────────";
    let under = "─── ↓ 3 more ───────────────────────────";
    let footer = "  ⏵⏵ auto mode on (shift+tab to cycle)";
    let part = |hidden: u16| Look::PartOfWords {
        lacks_rows: hidden.saturating_mul(2),
    };
    for (screen, look) in [
        (
            format!("{above}\n  the end\n\n  of it\n{rule}\n{footer}"),
            part(4),
        ),
        (
            format!("{rule}\n❯\u{a0}begins\n  so\n{under}\n{footer}"),
            part(3),
        ),
        (format!("{above}\n  the middle\n{under}\n{footer}"), part(7)),
        // A narrow panel leaves two signs before the number.
        (
            format!("── ↑ 12 more ──\n  end\n{rule}\n{footer}"),
            part(12),
        ),
        // An earlier drawing stands above.
        (
            format!("{rule}\n❯ old\n{rule}\n{above}\n  end\n{rule}"),
            part(4),
        ),
        (
            format!("{above}\nnot indented\n{rule}\n{footer}"),
            Look::NotFound,
        ),
        (format!("{above}\n  end\n{rule}\n ❯ 1. Yes"), Look::Menu),
        (
            format!("─── ↑ some more ───\n  end\n{rule}"),
            Look::NotFound,
        ),
        // Whatever number a program draws can be reckoned with.
        (
            "─── ↑ 65535 more ───\n  middle\n─── ↓ 65535 more ───".into(),
            part(u16::MAX),
        ),
    ] {
        assert_eq!(look_at(&screen), look, "{screen}");
    }
}

#[test]
fn a_letter_with_dim_words_behind_it_is_no_empty_line() {
    for typed in ["a", "a ", "\x1b[1ma\x1b[22m"] {
        let line = framed(&format!("❯ {typed}\x1b[2m and what is offered\x1b[22m"));
        assert!(matches!(look_at(&line), Look::Words(_)), "{typed}");
    }
}

#[test]
fn rows_to_choose_from_below_the_line_are_told_from_its_footer() {
    let rows = |below: &str| {
        let text = framed("❯ see @src").replace("  ? for shortcuts", below);
        drawn(text.replace('\n', "\r\n").as_bytes()).listed()
    };
    assert_eq!(rows("  ? for shortcuts"), Some(0));
    assert_eq!(rows("  main · 40% used\n  accept edits on"), Some(0));
    assert_eq!(rows("  + src/app.js\n  + src/lib.js"), Some(2));
    assert_eq!(rows("  /model   which model"), Some(1));
}

#[test]
fn a_message_is_known_whole_and_alone() {
    let message = "한글 말과 words, twice";
    let Look::Words(line) = look_at(&framed(&format!("❯ {message}\x1b[7m \x1b[27m"))) else {
        panic!("no words");
    };
    assert!(reads_as(&ClaudeCode, &line, message));
    for other in ["한글 말과 words", "x한글 말과 words, twice", "twice", ""] {
        assert!(!reads_as(&ClaudeCode, &line, other), "{other}");
    }
    let mark = "[Pastedtext#12+4lines]";
    assert!(reads_as(&ClaudeCode, mark, "a\nb\nc\nd"));
    assert!(reads_as(&ClaudeCode, "[Pastedtext#1]", &"x".repeat(801)));
    for (words, message) in [
        (mark, "short"),
        ("[Pastedtext#12+4lines]x", "a\nb\nc\nd"),
        ("[Pastedtext#1+4lines][Pastedtext#2+4lines]", "a\nb\nc\nd"),
        ("[Pastedtext#+lines]", "a\nb\nc\nd"),
    ] {
        assert!(!reads_as(&ClaudeCode, words, message), "{words}");
    }
}

/// The terminal and Claude Code have to agree on how wide a letter is, or the line is torn.
#[test]
fn wide_letters_keep_their_place_where_they_wrap_and_where_they_are_drawn_over() {
    // 77 cells are free behind the sign, so a wide letter does not fit into the last one.
    let long = "가".repeat(39);
    let wrapped = format!("❯ {}\n  {}", "가".repeat(39), "나");
    assert_eq!(look_at(&framed(&wrapped)), words(&format!("{long}나")));
    let by_the_terminal = drawn(format!("{}가나", "x".repeat(79)).as_bytes());
    let wraps = by_the_terminal.seen(|screen| {
        let is_wide = screen.cell(1, 1).unwrap().is_wide_continuation();
        (screen.cell(1, 0).unwrap().contents().to_owned(), is_wide)
    });
    assert_eq!(wraps, Some(("가".to_owned(), true)));
    let over = framed("❯ 가나다") + "\x1b[4;5H라";
    assert_eq!(look_at(&over), words("가라다"));
    let half = framed("❯ 가나다") + "\x1b[4;6Hx";
    assert_eq!(look_at(&half), words("가x다"));
}

/// Reads the raw bytes a terminal of Claude Code wrote, from the file `ATLAS_TERMINAL_BYTES` names, as
/// `script -q <file> claude` writes them, at `ATLAS_TERMINAL_SIZE` (`80x24` where none is given). It prints
/// what the reader decides and never a word of what is drawn. `ATLAS_TERMINAL_OF=codex` for one of Codex.
///
/// `cargo test --manifest-path src-tauri/Cargo.toml -p terminal-host --lib recorded -- --ignored --nocapture`
#[test]
#[ignore = "reads a recording that a person made"]
fn what_the_reader_decides_of_a_recorded_terminal() {
    let file = std::env::var_os("ATLAS_TERMINAL_BYTES").expect("ATLAS_TERMINAL_BYTES names a file");
    let size = std::env::var("ATLAS_TERMINAL_SIZE").unwrap_or_else(|_| "80x24".into());
    let (cols, rows) = size.split_once('x').expect("such as 80x24");
    let (cols, rows) = (cols.parse().unwrap(), rows.parse().unwrap());
    let mut history = History::default();
    let bytes = std::fs::read(file).unwrap();
    let mut decided = None;
    let is_codex = std::env::var_os("ATLAS_TERMINAL_OF").is_some_and(|of| of == "codex");
    let program: &'static dyn TalkProgram = if is_codex { &Codex } else { &ClaudeCode };
    let mut drawn = Drawn::by(Instant::now, Some(program), &history, Size { cols, rows });
    println!("at byte: input line, what it holds, takes a paste, rows of a list below");
    for (nth, piece) in bytes.chunks(256).enumerate() {
        history.add(piece);
        drawn.take(&history, Size { cols, rows });
        drawn.read(READ_WITHIN);
        let look = match drawn.look() {
            Look::EmptyLine => "found, empty",
            Look::Words(_) => "found, holds words",
            Look::PartOfWords { .. } => "found, holds more words than are drawn",
            Look::Menu => "not found, a menu stands",
            Look::NotFound => "not found",
        };
        let now = (look, drawn.takes_pastes(), drawn.listed());
        if decided != Some(now) {
            println!("{}: {}, {}, {:?}", nth * 256, now.0, now.1, now.2);
            decided = Some(now);
        }
    }
}

proptest! {
    #[test]
    fn any_bytes_are_looked_at_without_a_fault(
        bytes in proptest::collection::vec(any::<u8>(), 0..600),
        cuts in proptest::collection::vec(0_usize..600, 0..4),
        cols in 0_u16..40, rows in 0_u16..12,
    ) {
        let mut history = History::default();
        let size = Size { cols, rows };
        let mut drawn = Drawn::of(&history, size);
        let mut from = 0;
        let mut cuts = cuts;
        cuts.sort_unstable();
        for cut in cuts.into_iter().chain([bytes.len()]) {
            let to = cut.min(bytes.len());
            history.add(&bytes[from..to]);
            drawn.take(&history, size);
            drawn.read(WHOLE);
            let _ = drawn.look();
            from = to;
        }
        let mut anew = Drawn::of(&history, size);
        anew.read(WHOLE);
        prop_assert!(drawn.look() == anew.look() || history.end() == 0);
    }

    #[test]
    fn any_control_sequences_are_looked_at_without_a_fault(
        text in "(\\x1b\\[[0-9;?]{0,6}[A-Za-z`@]|[가-힣a-z ─❯\r\n]|\\x1b[78MDEc]){0,120}",
        cols in 1_u16..30, rows in 1_u16..10,
    ) {
        let mut history = History::default();
        history.add(text.as_bytes());
        let mut drawn = Drawn::of(&history, Size { cols, rows });
        drawn.read(WHOLE);
        let _ = drawn.look();
    }
}
