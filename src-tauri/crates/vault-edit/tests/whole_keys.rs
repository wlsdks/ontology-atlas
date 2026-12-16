//! A patch sets or removes a whole key. Comments and the entries that stay keep their lines, a comment
//! that goes is given back with its line, and text no read shows refuses the patch.

use proptest::prelude::*;
use vault_document::Document;
use vault_edit::{
    EditRefusal, KeyChange, Setting, TakenText, edit_frontmatter, patch_frontmatter, unread_text,
};

const TOP: &str = "---\nkind: domain\n";

fn framed(lines: &str) -> String {
    format!("{TOP}{lines}title: T\n---\n\nBody.\n")
}

fn set(
    lines: &str,
    key: &str,
    value: Setting,
) -> Result<(String, Vec<(usize, String)>), EditRefusal> {
    let patched = patch_frontmatter(&framed(lines), &[KeyChange::set(key, value)])?;
    let taken = patched
        .taken
        .into_iter()
        .map(|taken| (taken.line, taken.text))
        .collect();
    Ok((patched.text, taken))
}

fn names(names: &[&str]) -> Setting {
    Setting::texts(names.iter().copied())
}

fn members(members: &[(&str, &str)]) -> Setting {
    Setting::Map(
        members
            .iter()
            .map(|(name, text)| ((*name).to_string(), Setting::text(*text)))
            .collect(),
    )
}

/// The lines after the patch, and what it gives back.
fn assert_set(held: &str, key: &str, value: Setting, after: &str, taken: &[(usize, &str)]) {
    let taken: Vec<(usize, String)> = taken
        .iter()
        .map(|(line, text)| (*line, (*text).to_string()))
        .collect();
    assert_eq!(set(held, key, value), Ok((framed(after), taken)), "{held}");
}

/// The line the refusal names, and what it says.
fn assert_refused(held: &str, key: &str, value: Setting, line: usize, says: &str) {
    let refused = set(held, key, value).expect_err(held).to_string();
    assert!(
        refused.starts_with(&format!("line {line}: ")) && refused.contains(says),
        "{held}: {refused}"
    );
}

const LIST: &str =
    "relates:\n  # first things\n  - b\n  # why d\n  - d # ask ana\n    # deeper\n  - e\n";

#[test]
fn entries_that_stay_keep_their_lines_and_one_that_goes_takes_its_own_alone() {
    assert_set(
        LIST,
        "relates",
        names(&["b", "c", "d # ask ana"]),
        "relates:\n  # first things\n  - b\n  - c\n  # why d\n  - d # ask ana\n    # deeper\n",
        &[],
    );
    assert_set(
        LIST,
        "relates",
        names(&["d", "e"]),
        "relates:\n  - d\n  # first things\n  # why d\n    # deeper\n  - e\n",
        &[(7, "# ask ana")],
    );
    assert_set(
        LIST,
        "relates",
        names(&[]),
        "relates: []\n  # first things\n  # why d\n    # deeper\n",
        &[(7, "# ask ana")],
    );
}

/// The order of a list that is no relation is part of its value, so its lines move.
#[test]
fn a_list_with_an_order_reads_in_the_order_sent_and_comments_go_with_their_entry() {
    let held = "tags:\n  - x\n  # about y\n  - y\n  # about z\n  - z\n  # last\n";
    assert_set(
        held,
        "tags",
        names(&["y", "new", "x"]),
        "tags:\n  # about y\n  - y\n  - new\n  - x\n  # about z\n  # last\n",
        &[],
    );
    assert_set(
        held,
        "tags",
        names(&["y", "y"]),
        "tags:\n  # about y\n  - y\n  - y\n  # about z\n  # last\n",
        &[],
    );
}

#[test]
fn a_map_is_set_member_by_member() {
    let held = "labels:\n  # ask first\n  en: Map # short\n  ko: X\n  # later\n  ja: Y\n";
    assert_set(
        held,
        "labels",
        members(&[("en", "Map # short"), ("ko", "Z"), ("de", "Karte")]),
        "labels:\n  # ask first\n  en: Map # short\n  ko: Z\n  # later\n  de: Karte\n",
        &[],
    );
    assert_set(
        held,
        "labels",
        members(&[("en", "Atlas")]),
        "labels:\n  # ask first\n  en: Atlas\n  # later\n",
        &[(5, "# short")],
    );
    assert_set(
        held,
        "labels",
        members(&[]),
        "labels: {}\n  # ask first\n  # later\n",
        &[(5, "# short")],
    );
}

const NOTES: &str =
    "relation_notes:\n  b: |\n    Reason: a long one\n    # kept too\n    in lines\n  c: short\n";

#[test]
fn a_block_text_stays_as_read_and_is_never_replaced_or_removed() {
    // A read gives `|` for the text, and takes `Reason:` in it for a member.
    assert_set(
        NOTES,
        "relation_notes",
        members(&[
            ("b", "|"),
            ("Reason", "a long one"),
            ("c", "new"),
            ("d", "why"),
        ]),
        &NOTES.replace("c: short\n", "c: new\n  d: why\n"),
        &[],
    );
    assert_set(
        NOTES,
        "relation_notes",
        members(&[("b", "Reason: a long one\n# kept too\nin lines")]),
        &NOTES.replace("  c: short\n", ""),
        &[],
    );
    // The refusal names every member to send for the text to stay.
    let without = members(&[("b", "|"), ("c", "short")]);
    let says = "Send b as \"|\" and Reason as read to keep it";
    assert_refused(NOTES, "relation_notes", without, 4, says);
    for sent in [
        members(&[("b", "one line"), ("c", "short")]),
        members(&[("c", "short")]),
        members(&[]),
        members(&[("b", "|"), ("Reason", "another"), ("c", "short")]),
        names(&["b"]),
        Setting::text("none"),
        Setting::Null,
    ] {
        assert_refused(
            NOTES,
            "relation_notes",
            sent,
            4,
            "b in relation_notes: holds a text of several lines",
        );
    }
}

/// The reader takes a member of a nested map for one beside it, so a name that comes again hides the
/// value above it.
#[test]
fn a_name_that_comes_again_in_a_nested_map_refuses_the_patch_that_drops_the_first() {
    let held = "labels:\n  name: Checkout\n  owner:\n    name: Ana\n";
    for sent in [
        Setting::Null,
        Setting::text("none"),
        members(&[("owner", "")]),
        members(&[]),
    ] {
        assert_refused(held, "labels", sent, 4, "labels: ");
    }
    assert_set(
        held,
        "labels",
        members(&[("name", "Ana"), ("owner", ""), ("sent", "x")]),
        &format!("{held}  sent: x\n"),
        &[],
    );
    // The value that a read shows is the one a patch changes, also under an entry.
    assert_set(
        "labels:\n  owner:\n    name: Ana\n  name: Checkout\n",
        "labels",
        members(&[("owner", ""), ("name", "Cart")]),
        "labels:\n  owner:\n    name: Ana\n  name: Cart\n",
        &[],
    );
}

#[test]
fn a_comment_of_a_removed_member_never_becomes_text_of_the_note_above() {
    assert_set(
        "relation_notes:\n  b: |\n    Long reason\n  c: short\n    # ana: ask\n  d: x\n    # bo: ask\n",
        "relation_notes",
        members(&[("b", "|")]),
        "relation_notes:\n  b: |\n    Long reason\n",
        &[(7, "# ana: ask"), (9, "# bo: ask")],
    );
    // Under a member of one line, or one that is written again, it stays.
    assert_set(
        "relation_notes:\n  b: |\n    Long reason\n  c: short\n    # ana: ask\n  d: x\n    # bo: ask\n",
        "relation_notes",
        members(&[("b", "|"), ("c", "new")]),
        "relation_notes:\n  b: |\n    Long reason\n  c: new\n    # ana: ask\n    # bo: ask\n",
        &[],
    );
}

/// A read shows `|` for a member under another one, and a line of its text that starts with `#` looks
/// like a comment of the file: whichever it is, it is given back.
#[test]
fn a_marked_line_in_the_text_of_a_nested_member_is_given_back() {
    let held = "labels:\n  owner:\n    note: |\n      # heading\n";
    for (sent, after) in [
        (Setting::Null, ""),
        (Setting::text("none"), "labels: none\n"),
    ] {
        assert_set(held, "labels", sent, after, &[(6, "# heading")]);
    }
}

/// With its only member gone the lines that stay read as a list, which is not what was sent.
#[test]
fn a_map_whose_lines_would_read_as_a_list_is_refused() {
    let held = "labels:\n  b: x\n  - \n  __proto__: y\n";
    let refused = set(held, "labels", members(&[])).expect_err(held);
    assert!(
        matches!(refused, EditRefusal::OtherLinesChange { .. }),
        "{refused}"
    );
}

/// A comment under a line that is no member is not the comment of the member above that line.
#[test]
fn a_removed_member_takes_no_line_below_it_that_a_read_does_not_show() {
    assert_set(
        "labels:\n  b: |\n  c: short\n  stray words\n    # ana: ask\n",
        "labels",
        members(&[("b", "|")]),
        "labels:\n  b: |\n  stray words\n    # ana: ask\n",
        &[],
    );
}

#[test]
fn a_member_the_patch_leaves_out_is_gone_or_the_patch_is_refused() {
    // The comment ends the note, so `k` is a member of its own and no text of `b`.
    assert_refused(
        "relation_notes:\n  b: |\n  # ana\n    k: v\n  c: x\n",
        "relation_notes",
        members(&[("b", "|"), ("c", "x")]),
        4,
        "b in relation_notes: ",
    );
}

#[test]
fn an_empty_bullet_is_no_text() {
    for bullet in ["  - \n", "  -\n"] {
        assert_set(
            &format!("relates:\n  - b\n{bullet}"),
            "relates",
            names(&["b", "c"]),
            "relates: [b, c]\n",
            &[],
        );
        assert_set(
            &format!("relates:\n  # first\n  - b\n{bullet}"),
            "relates",
            names(&["b", "c"]),
            &format!("relates:\n  # first\n  - b\n  - c\n{bullet}"),
            &[],
        );
    }
    assert_set("relates:\n  - \n  - b\n", "relates", Setting::Null, "", &[]);
    assert_set(
        "relates:\n  # none yet\n  - \n",
        "relates",
        names(&["b", "c"]),
        "relates:\n  # none yet\n  - b\n  - c\n  - \n",
        &[],
    );
    assert_set(
        "tags:\n  # none yet\n  - \n",
        "tags",
        names(&["b", "c"]),
        "tags:\n  - b\n  - c\n  # none yet\n  - \n",
        &[],
    );
    assert_set(
        "labels:\n  -\n  # c\n",
        "labels",
        members(&[("b", "x")]),
        "labels:\n  -\n  b: x\n  # c\n",
        &[],
    );
    let held = framed("relates:\n  - \n  - b\n  -\n");
    assert_eq!(unread_text(&Document::from_text(&held)), []);
}

/// A member keeps its own column: at the column of the first it would be text of the note above.
#[test]
fn a_member_is_written_at_the_column_of_the_one_it_replaces() {
    assert_set(
        "relation_notes:\n    a: x\n  b: |\n    text\n  c: y\n",
        "relation_notes",
        members(&[("a", "x"), ("b", "|"), ("c", "new"), ("d", "z")]),
        "relation_notes:\n    a: x\n  b: |\n    text\n  c: new\n  d: z\n",
        &[],
    );
}

#[test]
fn text_a_read_does_not_show_refuses_the_patch() {
    for (held, sent, line, says) in [
        (
            "relates:\n  - b\n    why: words\n  - c\n",
            names(&["c"]),
            5,
            "b in relates: has lines under it",
        ),
        (
            "relates:\n  - b\n    why: words\n  - c\n",
            Setting::Null,
            5,
            "b in relates: has lines under it",
        ),
        (
            "relates: [b,\n  c]\n",
            names(&["b", "c"]),
            4,
            "relates: is read as one line and has more",
        ),
        (
            "relates: # in this order\n  - b\n",
            names(&["b", "c"]),
            4,
            "relates: is read as one line and has more",
        ),
        (
            "relates: b\n  more words\n",
            Setting::Null,
            4,
            "relates: is read as one line and has more",
        ),
        (
            "relates: b\n  more words\n",
            Setting::text("a\nb"),
            4,
            "relates: is read as one line and has more",
        ),
        (
            "relates: { b: x, loose words }\n",
            Setting::Null,
            3,
            "relates: holds text",
        ),
        (
            "relates:\n  b: x\n  b: y\n",
            members(&[]),
            4,
            "b in relates: is written twice",
        ),
    ] {
        assert_refused(held, "relates", sent, line, says);
    }
    // Words under an item stay with the item, and loose words with the line they are on.
    assert_set(
        "relates:\n  - b\n    why: words\n",
        "relates",
        names(&["b", "c"]),
        "relates:\n  - b\n    why: words\n  - c\n",
        &[],
    );
    assert_set(
        "labels: { b: x, loose words }\n",
        "labels",
        members(&[("b", "y")]),
        "labels: { b: y, loose words }\n",
        &[],
    );
}

#[test]
fn a_comment_that_cannot_stay_is_given_back() {
    assert_set(
        "status: draft # ana: hold\n",
        "status",
        Setting::text("final"),
        "status: final\n",
        &[(3, "# ana: hold")],
    );
    assert_set(
        "status: draft # ana: hold\n",
        "status",
        Setting::text("new # ana: hold"),
        "status: \"new # ana: hold\"\n",
        &[],
    );
    assert_set(
        "status: draft\n  # under\n",
        "status",
        Setting::text("final"),
        "status: final\n  # under\n",
        &[],
    );
    assert_set(
        "relates:\n  # soon\n",
        "relates",
        names(&["b"]),
        "relates: [b]\n  # soon\n",
        &[],
    );
    assert_set(
        "relates: [b, c] # both\n",
        "relates",
        names(&["b"]),
        "relates: [b]\n",
        &[(3, "# both")],
    );
    for value in [Setting::Null, Setting::text("text")] {
        let after = if value == Setting::Null {
            ""
        } else {
            "relates: text\n"
        };
        assert_set(
            LIST,
            "relates",
            value,
            after,
            &[
                (4, "# first things"),
                (6, "# why d"),
                (7, "# ask ana"),
                (8, "# deeper"),
            ],
        );
    }
    // A read gives the last of two lines of one key, and a removal takes both.
    assert_set(
        "note: old # x\nnote: new\n",
        "note",
        Setting::Null,
        "",
        &[(3, "note: old # x")],
    );
}

/// The lines of a later key are numbered as in the file that was read.
#[test]
fn a_patch_of_several_keys_numbers_the_lines_as_they_were() {
    let raw = framed("tags:\n  - x # one\nstatus: draft # two\nrelates:\n  - b\n    why: w\n");
    let changes = [
        KeyChange::set("tags", Setting::text("none")),
        KeyChange::set("status", Setting::text("final")),
    ];
    let patched = patch_frontmatter(&raw, &changes).expect("edits");
    let lines: Vec<usize> = patched.taken.iter().map(|taken| taken.line).collect();
    assert_eq!(lines, [4, 5]);
    let refused = patch_frontmatter(
        &raw,
        &[KeyChange::remove("tags"), KeyChange::remove("relates")],
    );
    assert!(
        refused
            .expect_err("words go")
            .to_string()
            .starts_with("line 8: "),
    );
}

#[test]
fn a_key_without_comments_or_unread_text_is_written_as_before() {
    for held in [
        "relates:\n  - b\n  - a\n",
        "relates: [b, a]\n",
        "relates: b, c\n",
        "relates: |\n  b\n  # c\n",
        "relates: text\n  more words\n",
        "relates:\n  b: x\n  c: 2\n",
        "relates: { b: x }\n",
        "relates:\n",
        "relates:\n\n  - b\n",
        "",
    ] {
        for value in [
            names(&["a", "b", "c"]),
            members(&[("b", "y"), ("d", "z")]),
            Setting::text("one # line"),
            Setting::Number(2.0),
        ] {
            if held.contains("more words")
                && !matches!(value, Setting::Text(_) | Setting::Number(_))
            {
                continue;
            }
            let change = [KeyChange::set("relates", value)];
            assert_eq!(
                patch_frontmatter(&framed(held), &change).map(|patched| patched.text),
                edit_frontmatter(&framed(held), &change),
                "{held}"
            );
        }
    }
}

const NAMES: [&str; 6] = ["a", "b", "c", "b # why b", "d e", "f: g"];

fn name() -> impl Strategy<Value = &'static str> {
    proptest::sample::select(&NAMES[..])
}

/// A line under a key: an entry, a comment beside or under it, or a blank line.
fn line() -> impl Strategy<Value = String> {
    let mark = 0..4u8;
    prop_oneof![
        4 => (name(), name()).prop_map(|(name, text)| format!("{name}|{text}")),
        2 => (0..3usize, mark).prop_map(|(depth, number)| format!("{}# comment {number}", "  ".repeat(depth))),
        1 => (name(), 0..4u8).prop_map(|(name, number)| format!("{name}|x # trailing {number}")),
        1 => Just(String::new()),
    ]
}

fn written(lines: &[String], is_map: bool) -> String {
    lines
        .iter()
        .map(|line| match line.split_once('|') {
            Some((name, text)) if is_map => {
                format!("  {}: {text}\n", name.replace([':', ' ', '#'], "_"))
            }
            Some((name, text)) => {
                let comment = text
                    .split_once('#')
                    .map_or_else(String::new, |(_, rest)| format!(" #{rest}"));
                format!(
                    "  - {}{comment}\n",
                    if name.contains(':') {
                        format!("\"{name}\"")
                    } else {
                        name.to_string()
                    }
                )
            }
            None => format!("{line}\n"),
        })
        .collect()
}

/// The comments of `text`, the plain way: what follows the first ` #` of a line.
fn comments(text: &str) -> Vec<String> {
    let head = text.split("\n---").next().unwrap_or_default();
    let mut comments: Vec<String> = head
        .lines()
        .filter_map(|line| {
            let at = if line.starts_with('#') {
                0
            } else {
                line.find(" #")? + 1
            };
            line.get(at..)
                .map(|comment| comment.trim_end_matches(['"', ']', ' ']).to_string())
        })
        .collect();
    comments.sort();
    comments
}

proptest! {
    /// Every comment of the old file is in the new one or in the answer, the value reads as sent, and
    /// nothing else of the file changes.
    #[test]
    fn no_comment_is_ever_lost(
        lines in proptest::collection::vec(line(), 0..9),
        sent in proptest::collection::vec((name(), name()), 0..5),
        key in proptest::sample::select(&["relates", "tags", "labels"][..]),
        shape in 0..6u8,
        ending in proptest::sample::select(&["\n", "\r\n"][..]),
    ) {
        let is_map = key == "labels";
        let raw = framed(&format!("{key}:\n{}", written(&lines, is_map))).replace('\n', ending);
        let value = match shape {
            0 => Setting::Null,
            1 => Setting::text(sent.first().map_or("text", |(name, _)| *name)),
            _ if is_map => {
                let mut members: Vec<(String, Setting)> = Vec::new();
                for (name, text) in &sent {
                    let name = name.replace([':', ' ', '#'], "_");
                    if members.iter().all(|(held, _)| *held != name) {
                        members.push((name, Setting::text(*text)));
                    }
                }
                Setting::Map(members)
            }
            _ => vault_edit::stored_setting(key, Setting::texts(sent.iter().map(|(name, _)| *name))),
        };
        let change = [KeyChange::set(key, value.clone())];
        let Ok(patched) = patch_frontmatter(&raw, &change) else {
            // Only a map with one name twice, whose older line no read shows, may refuse here.
            prop_assert!(is_map, "{raw}");
            return Ok(());
        };
        let mut missing = comments(&raw);
        for comment in comments(&patched.text) {
            if let Some(at) = missing.iter().position(|held| *held == comment) {
                missing.remove(at);
            }
        }
        let mut said: Vec<String> = patched.taken.iter().map(|taken| taken.text.trim_end_matches(['"', ' ']).to_string()).collect();
        said.sort();
        prop_assert_eq!(&missing, &said, "{}\n{:?}\n{}", raw, value, patched.text);
        for taken in &patched.taken {
            prop_assert!(raw.lines().nth(taken.line - 1).unwrap_or_default().contains(&taken.text));
        }
        let (before, after) = (Document::from_text(&raw), Document::from_text(&patched.text));
        prop_assert_eq!(before.body(), after.body());
        prop_assert_eq!(before.frontmatter().get("title"), after.frontmatter().get("title"));
        prop_assert_eq!(before.frontmatter().get("kind"), after.frontmatter().get("kind"));
        match (&value, after.frontmatter().get(key).map(Setting::from)) {
            (Setting::Null, read) => prop_assert_eq!(read, None),
            (Setting::List(sent), Some(Setting::List(read))) if key == "relates" => {
                prop_assert!(sent.iter().all(|name| read.contains(name)));
                prop_assert!(read.iter().all(|name| sent.contains(name)));
            }
            (Setting::Map(sent), Some(Setting::Map(read))) => {
                prop_assert_eq!(sent.len(), read.len());
                prop_assert!(sent.iter().all(|member| read.contains(member)));
            }
            (sent, read) => prop_assert_eq!(Some(sent.clone()), read),
        }
    }
}

/// The forms a line under a key can have; `W` is a word no other line holds, and a name without one
/// comes again.
const FORMS: [&str; 23] = [
    "  - W",
    "    - W",
    "- W",
    "  W: W",
    "    W: W",
    "  W: |",
    "  W: >2-",
    "    W words",
    "  # W",
    "    # W",
    "  W",
    "",
    "  m: W",
    "    m: W",
    "  n: W",
    "    n: W",
    "  n: |",
    "  n:",
    "    n: |",
    "      # W",
    "  __proto__: W",
    "  - ",
    "  -",
];

proptest! {
    /// Whatever lines a key holds, a word of them is in the new file, in the answer, or was shown by
    /// the read the patch was made from; otherwise the patch is refused.
    #[test]
    fn no_text_goes_that_was_neither_read_nor_given_back(
        value in proptest::sample::select(&["", "W", "[W, W2]", "{ W: x }", "{ W: x, W2 }", "|", "|-", "# W", "[W,"][..]),
        forms in proptest::collection::vec(proptest::sample::select(&FORMS[..]), 0..6),
        keep in proptest::collection::vec(any::<bool>(), 8),
        key in proptest::sample::select(&["relates", "tags", "labels"][..]),
        shape in 0..6u8,
    ) {
        let mut words = vec!["w0".to_string(), "w02".to_string()];
        let mut under = String::new();
        for (index, form) in forms.iter().enumerate() {
            let word = format!("w{}", index + 1);
            under.push_str(&format!("{}\n", form.replace('W', &word)));
            words.push(word);
        }
        let raw = framed(&format!("{key}: {}\n{under}", value.replace('W', "w0")));
        let read = Document::from_text(&raw).frontmatter().get(key).map(Setting::from);
        let mut kept = keep.iter().copied().cycle();
        let sent = match (shape, &read) {
            (0, _) => Setting::Null,
            (1, _) => Setting::text("sent"),
            (2, _) => Setting::text("sent\nlines"),
            (3, _) => names(&["sent"]),
            (_, Some(Setting::List(items))) => {
                Setting::List(items.iter().filter(|_| kept.next() == Some(true)).cloned().collect())
            }
            (_, Some(Setting::Map(held))) => {
                let mut next: Vec<(String, Setting)> =
                    held.iter().filter(|_| kept.next() == Some(true)).cloned().collect();
                next.push(("sent".to_string(), Setting::text("x")));
                Setting::Map(next)
            }
            _ => members(&[("sent", "x")]),
        };
        let Ok(patched) = patch_frontmatter(&raw, &[KeyChange::set(key, sent.clone())]) else {
            return Ok(());
        };
        // A patch that answers holds what was sent, and with a note sent as its text the members a read
        // takes out of that text.
        let after = Document::from_text(&patched.text).frontmatter().get(key).map(Setting::from);
        match (&sent, &after) {
            (Setting::Null, after) => prop_assert_eq!(after, &None, "{}", raw),
            (Setting::Map(sent), Some(Setting::Map(after))) => {
                prop_assert_eq!(sent.len(), after.len(), "{}\n{}", raw, patched.text);
                prop_assert!(sent.iter().all(|member| after.contains(member)), "{raw}\n{}", patched.text);
            }
            (Setting::List(sent), Some(Setting::List(after))) => {
                prop_assert!(sent.iter().all(|name| after.contains(name)), "{raw}\n{}", patched.text);
                prop_assert!(after.iter().all(|name| sent.contains(name)), "{raw}\n{}", patched.text);
            }
            (sent, after) => prop_assert_eq!(&Some((*sent).clone()), after, "{}", raw),
        }
        let shown = format!("{read:?}");
        for word in words.iter().filter(|word| raw.contains(*word)) {
            let is_said = patched.taken.iter().any(|taken| taken.text.contains(word));
            prop_assert!(
                patched.text.contains(word) || is_said || shown.contains(word),
                "{word} of\n{raw}\nset to {sent:?}:\n{}", patched.text
            );
        }
    }
}

#[test]
fn a_removed_file_gives_back_each_text_no_read_shows_under_its_line() {
    let held = "note: old\n# ask first\nrelates:\n  # why b\n  - b # shown\n    why: words\nnote: new # shown\nrelation_notes:\n  b: |\n    Reason: long\n\n    in lines\n  c: short\ndescription: |\n  # shown\n  text\nstatus: x\n  more\nstray words\n";
    let texts: Vec<(usize, String)> = unread_text(&Document::from_text(&framed(held)))
        .into_iter()
        .map(|TakenText { line, text }| (line, text))
        .collect();
    assert_eq!(
        texts,
        [
            (3, "note: old"),
            (4, "# ask first"),
            (6, "# why b"),
            (8, "    why: words"),
            (11, "  b: |"),
            (12, "    Reason: long"),
            (14, "    in lines"),
            (20, "  more"),
            (21, "stray words"),
        ]
        .map(|(line, text)| (line, text.to_string()))
    );
}

proptest! {
    /// A whole frontmatter, with keys written twice and lines that belong to none: a read or the text
    /// given back holds every word of it, and a file that a read shows whole gives nothing back.
    #[test]
    fn a_removed_file_holds_no_word_that_is_neither_read_nor_given_back(
        keys in proptest::collection::vec(
            (
                proptest::sample::select(&["relates", "tags", "labels", "__proto__", "# W", "W", ": W", "- W"][..]),
                proptest::sample::select(&["", "W", "\"W\" # W2", "[W, W2]", "{ W: x }", "{ W: x, W2 }", "|", "|2-", "> # W", "# W", "[W,"][..]),
                proptest::collection::vec(proptest::sample::select(&FORMS[..]), 0..5),
            ),
            0..5,
        ),
        ending in proptest::sample::select(&["\n", "\r\n"][..]),
    ) {
        let mut words = 0;
        let mut word = |form: &str| {
            words += 1;
            form.replace("W2", &format!("w{words}b")).replace('W', &format!("w{words}a"))
        };
        let mut lines = String::new();
        for (key, value, under) in &keys {
            let is_key = !key.contains('W');
            let line = if is_key { format!("{key}: {value}") } else { (*key).to_string() };
            lines.push_str(&format!("{}\n", word(&line)));
            for form in under {
                lines.push_str(&format!("{}\n", word(form)));
            }
        }
        let raw = framed(&lines).replace('\n', ending);
        let document = Document::from_text(&raw);
        let shown = format!("{:?}", document.frontmatter());
        let texts = unread_text(&document);
        for number in 1..=words {
            for word in [format!("w{number}a"), format!("w{number}b")] {
                prop_assert!(
                    !raw.contains(&word) || shown.contains(&word) || texts.iter().any(|held| held.text.contains(&word)),
                    "{word} of\n{raw}\n{texts:?}"
                );
            }
        }
        for held in &texts {
            prop_assert!(raw.lines().nth(held.line - 1).unwrap_or_default().contains(&held.text));
        }
        // The other way: other words on a line given back change no read. A block text is given back
        // whole, and so is the line of a map that holds more than its members, with what is read of them.
        let is_partly_read = texts.iter().any(|held| held.text.contains(['|', '>', '{']));
        if !is_partly_read {
            let other: String = raw
                .split_inclusive('\n')
                .enumerate()
                .map(|(index, line)| {
                    if texts.iter().any(|held| held.line == index + 1) {
                        line.replace('w', "v")
                    } else {
                        line.to_string()
                    }
                })
                .collect();
            let other = Document::from_text(&other);
            prop_assert_eq!(other.frontmatter(), document.frontmatter(), "{}", raw);
        }
    }

    #[test]
    fn a_file_a_read_shows_whole_gives_nothing_back(
        values in proptest::collection::vec(
            proptest::sample::select(&[
                "a: text # with more\n", "a: [x, \"y # z\"]\n", "a: { x: 1, y: z }\n", "a:\n  - x\n  - y # z\n",
                "a:\n\n  x: 1\n  y: z # w\n", "a: |\n  one\n\n  # two\n", "a: >-\n    one\n    two\n", "a:\n", "a: \n- x\n", "a:\n  x: |\n",
            ][..]),
            0..6,
        ),
    ) {
        let lines: String = values.iter().enumerate().map(|(index, value)| value.replacen('a', &format!("k{index}"), 1)).collect();
        prop_assert_eq!(unread_text(&Document::from_text(&framed(&lines))), [], "{}", lines);
        prop_assert_eq!(unread_text(&Document::from_text("# Plain\n\n# text\n")), []);
    }
}
