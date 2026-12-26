use super::*;

/// Ten columns of 7 points; a Hangul letter takes 10.
fn wide(words: &str) -> f64 {
    let letter = |letter: char| if letter.is_ascii() { 7.0 } else { 10.0 };
    words.chars().map(letter).sum()
}

const ROOM: Room<'static> = Room {
    width: 70.0,
    most_rows: 4,
    measure: &wide,
};

/// Each row as `number|indent in columns|words`, with a mark where a word goes on.
fn set(command: &str) -> Option<Vec<String>> {
    let rows = rows_of(command, &ROOM)?;
    let row = |row: &Row| {
        let number = row
            .number
            .map_or(String::new(), |number| number.to_string());
        let mark = if row.is_broken { "↵" } else { "" };
        format!("{number}|{}|{}{mark}", (row.left / 7.0).round(), row.words)
    };
    Some(rows.iter().map(row).collect())
}

/// No letter is lost, whatever was broken where.
fn is_whole(command: &str) {
    let room = Room {
        width: 140.0,
        most_rows: 200,
        ..ROOM
    };
    let rows = rows_of(command, &room).expect("room for it");
    let mut drawn = String::new();
    for (at, row) in rows.iter().enumerate() {
        if row.number.is_some_and(|number| number > 1) {
            drawn.push('\n');
        }
        drawn.push_str(&row.words);
        let hangs = wide(&row.words) - if row.words.ends_with(' ') { 7.0 } else { 0.0 };
        assert!(
            row.left + hangs <= room.width,
            "row {at} of {command:?}: {row:?}"
        );
    }
    assert_eq!(drawn, command);
}

#[test]
fn a_word_goes_to_the_next_row_whole_and_that_stands_further_in() {
    assert_eq!(
        set("git push origin").unwrap(),
        ["|0|git push ", "|2|origin"]
    );
    assert_eq!(set("  ab cdefgh").unwrap(), ["|0|  ab ", "|4|cdefgh"]);
    // Ten letters that would fit by their count do not by their width.
    assert_eq!(
        set("가나다라마 바사").unwrap(),
        ["|0|가나다라마 ", "|2|바사"]
    );
}

#[test]
fn a_word_longer_than_a_row_breaks_after_a_sign_and_says_so() {
    assert_eq!(
        set("ab/cd/efghijk").unwrap(),
        ["|0|ab/cd/↵", "|4|efghij↵", "|4|k"]
    );
    assert_eq!(set("abcdefghijklm").unwrap(), ["|0|abcdefghij↵", "|4|klm"]);
}

#[test]
fn one_broken_path_does_not_read_as_two_paths() {
    assert_eq!(
        set("rm ab/cd/efghij").unwrap(),
        ["|0|rm ", "|2|ab/cd/↵", "|4|efghij"]
    );
    assert_eq!(
        set("rm ab/cd/ efghij").unwrap(),
        ["|0|rm ab/cd/ ", "|2|efghij"]
    );
}

#[test]
fn each_of_several_lines_has_its_number_and_an_empty_one_is_drawn() {
    assert_eq!(set("a\n\nb\n").unwrap(), ["1|2|a", "2|2|", "3|2|b"]);
    assert_eq!(
        set("a\n\n").unwrap(),
        ["1|2|a", "2|2|"],
        "only one is dropped"
    );
    assert_eq!(set("a\tb").unwrap(), ["|0|a   b"]);
}

#[test]
fn what_takes_more_rows_than_there_are_is_not_set_at_all() {
    assert!(set("a\nb\nc\nd").is_some());
    assert_eq!(set("a\nb\nc\nd\ne"), None);
    // Ten letters, and six on each row that begins inside the word.
    assert!(set(&"x".repeat(28)).is_some());
    assert_eq!(set(&"x".repeat(29)), None);
    assert_eq!(set(&"x".repeat(LONGEST + 1)), None);
    // What stands far to the right of many spaces is no less there.
    assert_eq!(set(&format!("ls{}; rm -rf /", " ".repeat(60))), None);
}

#[test]
fn every_letter_and_every_space_is_in_some_row() {
    for command in [
        "ls          -la           x",
        "        deep --indented=/very/long/path",
        "               x",
        "a b  c   d    e     f      g       h",
        "echo 가나다라마바사아자차카 x",
        "one\n  two three four five\n\n    six/seven/eight",
    ] {
        is_whole(command);
    }
}

#[test]
fn a_sentence_is_cut_at_the_end_of_its_last_line() {
    let cut = |words| cut_into_lines(words, 2, &ROOM);
    assert_eq!(cut("one two"), ["one two"]);
    assert_eq!(cut("one two three"), ["one two", "three"]);
    assert_eq!(cut("one two three four five"), ["one two", "three fo…"]);
    assert_eq!(cut(""), [""; 0]);
}
