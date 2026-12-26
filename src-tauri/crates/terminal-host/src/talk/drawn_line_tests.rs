//! Every drawing here is MADE UP, from what the manual of Claude Code says and how it is remembered. None
//! was recorded, so these tests say that the reader is careful and not that it knows the real line.

use proptest::prelude::*;

use super::*;
use crate::history::HELD;

const SIZE: Size = Size { cols: 80, rows: 24 };

fn drawn(bytes: &[u8]) -> Drawn {
    let mut history = History::default();
    history.add(bytes);
    Drawn::of(&history, SIZE)
}

fn look_at(text: &str) -> Look {
    drawn(text.replace('\n', "\r\n").as_bytes()).look()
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
    assert_eq!(look_at(&menu), Look::Menu);
    // An earlier drawing of the line is left above it.
    assert_eq!(look_at(&format!("{}\n{menu}", framed("❯ "))), Look::Menu);
    assert_eq!(look_at(&format!("{}\n ❯ 2. No", framed("❯ "))), Look::Menu);
    for unknown in [
        "",
        "ready> ",
        "❯ ",
        &format!("{rule}\n❯ "),
        &framed("> "),
        &framed("❯x"),
        &framed("❯ a\nb"),
    ] {
        assert_eq!(look_at(unknown), Look::NotFound, "{unknown}");
    }
}

#[test]
fn a_message_is_known_whole_and_alone() {
    let message = "한글 말과 words, twice";
    let Look::Words(line) = look_at(&framed(&format!("❯ {message}\x1b[7m \x1b[27m"))) else {
        panic!("no words");
    };
    assert!(reads_as(&line, message));
    for other in ["한글 말과 words", "x한글 말과 words, twice", "twice", ""] {
        assert!(!reads_as(&line, other), "{other}");
    }
    let mark = "[Pastedtext#12+4lines]";
    assert!(reads_as(mark, "a\nb\nc\nd"));
    assert!(reads_as("[Pastedtext#1]", &"x".repeat(801)));
    for (words, message) in [
        (mark, "short"),
        ("[Pastedtext#12+4lines]x", "a\nb\nc\nd"),
        ("[Pastedtext#1+4lines][Pastedtext#2+4lines]", "a\nb\nc\nd"),
        ("[Pastedtext#+lines]", "a\nb\nc\nd"),
    ] {
        assert!(!reads_as(words, message), "{words}");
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
    let screen = by_the_terminal.parser.screen();
    assert_eq!(screen.cell(1, 0).unwrap().contents(), "가");
    assert!(screen.cell(1, 1).unwrap().is_wide_continuation());
    let over = framed("❯ 가나다") + "\x1b[4;5H라";
    assert_eq!(look_at(&over), words("가라다"));
    let half = framed("❯ 가나다") + "\x1b[4;6Hx";
    assert_eq!(look_at(&half), words("가x다"));
}

#[test]
fn a_look_at_the_most_that_is_held_has_an_end() {
    let line = "\x1b[38;5;42m한글과 letters\x1b[0m \x1b[2K\x1b[1A\x1b[5G\r\n";
    let mut history = History::default();
    history.add(&line.repeat(HELD / line.len()).into_bytes());
    let begun = std::time::Instant::now();
    let drawn = Drawn::of(
        &history,
        Size {
            cols: 300,
            rows: 100,
        },
    );
    assert_eq!(drawn.look(), Look::NotFound);
    // Unoptimized and beside other tests; `cargo test --release` takes a hundredth of a second or two.
    let took = begun.elapsed();
    println!("{took:?}");
    assert!(took < std::time::Duration::from_secs(5), "{took:?}");
}

/// Reads the raw bytes a terminal of Claude Code wrote, from the file `ATLAS_TERMINAL_BYTES` names, as
/// `script -q <file> claude` writes them, at `ATLAS_TERMINAL_SIZE` (`80x24` where none is given). It prints
/// what the reader decides and never a word of what is drawn.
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
    let mut drawn = Drawn::of(&history, Size { cols, rows });
    println!("at byte: input line, what it holds, takes a paste");
    for (nth, piece) in bytes.chunks(256).enumerate() {
        history.add(piece);
        drawn.catch_up(&history, Size { cols, rows });
        let look = match drawn.look() {
            Look::EmptyLine => "found, empty",
            Look::Words(_) => "found, holds words",
            Look::Menu => "not found, a menu stands",
            Look::NotFound => "not found",
        };
        let now = (look, drawn.takes_pastes());
        if decided != Some(now) {
            println!("{}: {}, {}", nth * 256, now.0, now.1);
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
            drawn.catch_up(&history, size);
            let _ = drawn.look();
            from = to;
        }
        prop_assert!(drawn.look() == Drawn::of(&history, size).look() || history.end() == 0);
    }

    #[test]
    fn any_control_sequences_are_looked_at_without_a_fault(
        text in "(\\x1b\\[[0-9;?]{0,6}[A-Za-z`@]|[가-힣a-z ─❯\r\n]|\\x1b[78MDEc]){0,120}",
        cols in 1_u16..30, rows in 1_u16..10,
    ) {
        let mut history = History::default();
        history.add(text.as_bytes());
        let _ = Drawn::of(&history, Size { cols, rows }).look();
    }
}
