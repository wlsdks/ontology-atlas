//! A person's own answer in a document no agent may write: their words with the dated mark
//! `document_answers` reads, and the question they answer ticked off. Every other byte stays.

use answer_format::whitespace::trim;
use vault_document::{
    Document, bare_address_end, false_address_mark, lead_paragraph, question_lines, recorded_titles,
};

/// `raw` with `answer`, given on `date` (`YYYY-MM-DD`), beneath `question`, which becomes a done
/// item and is asked no more; without one, as a paragraph under the document's first. `None` when
/// the document does not ask `question`, or the answer says nothing.
pub fn with_person_answer(
    raw: &str,
    question: Option<&str>,
    answer: &str,
    date: &str,
) -> Option<String> {
    let document = Document::from_text(raw);
    let mut words = as_typed(answer);
    let last = words.last_mut()?;
    last.push_str(&format!(" (a person's answer, {date})"));
    let line_end = document.line_ending();
    let mut lines: Vec<String> = raw.split_inclusive('\n').map(str::to_string).collect();
    let close = |line: &mut String| {
        if !line.ends_with('\n') {
            line.push_str(line_end);
        }
    };
    if let Some(question) = question {
        let (first, end) = question_lines(&document, question)?;
        let asked = lines.get_mut(first.checked_sub(1)?)?;
        let (done, indent) = ticked(asked)?;
        *asked = done;
        close(lines.get_mut(end.checked_sub(1)?)?);
        // A paragraph of its own, so that no reader runs the answer into the question.
        let beneath = std::iter::once(line_end.to_string()).chain(
            words
                .into_iter()
                .map(|line| format!("{indent}{line}{line_end}")),
        );
        lines.splice(end..end, beneath);
        return Some(lines.concat());
    }
    Some(with_block_under_lead(raw, words))
}

/// `raw` with `block` as a block of its own under the document's first paragraph, or last where
/// something that is no paragraph stands first.
pub(crate) fn with_block_under_lead(raw: &str, block: Vec<String>) -> String {
    let document = Document::from_text(raw);
    let line_end = document.line_ending();
    let mut lines: Vec<String> = raw.split_inclusive('\n').map(str::to_string).collect();
    let start = document.body_range().start;
    let head = raw
        .get(..start)
        .unwrap_or_default()
        .split_inclusive('\n')
        .count();
    let lead = lead_paragraph(&document.body(), &recorded_titles(document.frontmatter()));
    let at = lead
        .map_or(lines.len(), |lead| head + lead.lines.end)
        .min(lines.len());
    let is_blank = |line: Option<&String>| line.is_none_or(|line| trim(line).is_empty());
    let mut added = Vec::new();
    if let Some(before) = at.checked_sub(1).and_then(|before| lines.get_mut(before)) {
        if !before.ends_with('\n') {
            before.push_str(line_end);
        }
        if !trim(before).is_empty() {
            added.push(line_end.to_string());
        }
    }
    added.extend(block.into_iter().map(|line| format!("{line}{line_end}")));
    if !is_blank(lines.get(at)) {
        added.push(line_end.to_string());
    }
    lines.splice(at..at, added);
    lines.concat()
}

/// What a person typed, as Markdown lines that read exactly so: each line stands on its own, an empty
/// one stays empty, and no mark in it opens a block, a tag, a link or a second dated answer. It is one
/// paragraph, whose line breaks are written (`\`), so that every reader finds the answer whole at its
/// dated mark. Empty for an answer that says nothing. O(its bytes).
fn as_typed(answer: &str) -> Vec<String> {
    let answer = answer.replace("\r\n", "\n").replace('\r', "\n");
    let typed: Vec<&str> = trim(&answer).split('\n').map(trim).collect();
    if typed.iter().all(|line| line.is_empty()) {
        return Vec::new();
    }
    let last = typed.len() - 1;
    typed
        .into_iter()
        .enumerate()
        .map(|(at, line)| {
            let mut words = as_words(line);
            if at < last {
                // Against an address the backslash would be a letter of it.
                if ends_in_address(line) {
                    words.push(' ');
                }
                words.push('\\');
            }
            words
        })
        .collect()
}

fn ends_in_address(line: &str) -> bool {
    let mut from = line.rfind(char::is_whitespace).unwrap_or(0);
    // Past each address found, so that a run of them is read once.
    while let Some((at, end)) = line.get(from..).and_then(|rest| {
        rest.char_indices()
            .find_map(|(at, _)| Some((from + at, bare_address_end(line, from + at)?)))
    }) {
        if end == line.len() {
            return true;
        }
        from = end.max(at + 1);
    }
    false
}

/// One typed line with a backslash before each character Markdown would read as a mark. A bare web
/// address stays as typed: Markdown takes it whole, and a backslash with it.
fn as_words(line: &str) -> String {
    let mut words = String::with_capacity(line.len() + 8);
    let opening = opening_mark(line);
    let mut address_to = 0;
    let mut false_address = None;
    let mut has_bare_bracket = false;
    for (at, character) in line.char_indices() {
        if at >= address_to && matches!(character, 'h' | 'H' | 'w' | 'W') {
            address_to = bare_address_end(line, at).unwrap_or(at);
            false_address = false_address_mark(line, at).or(false_address);
            // `[address](` behind a bare `[` is a link that no mark behind the address could break.
            if has_bare_bracket
                && line
                    .get(address_to..)
                    .is_some_and(|rest| rest.starts_with("]("))
            {
                false_address = line
                    .get(at..address_to)
                    .and_then(|address| address.find([':', '.']))
                    .map(|mark| at + mark);
                address_to = at;
            }
        }
        // A tag or `][` typed right behind an address cannot be told from it by a backslash either.
        let ends_address = address_to > 0
            && ((at == address_to && character == '<')
                || (at == address_to + 1 && line.get(address_to..=at) == Some("][")));
        if at < address_to || ends_address {
            has_bare_bracket |= ends_address && character == '[';
            words.push(character);
            continue;
        }
        let closes_bare_bracket = has_bare_bracket && character == ']';
        has_bare_bracket &= !closes_bare_bracket;
        // Right behind an address a backslash would be a letter of it, and `][` makes no link by itself.
        let closes_bare_bracket = closes_bare_bracket && (address_to == 0 || at != address_to);
        let before = line.get(..at).and_then(|text| text.chars().next_back());
        let after = line
            .get(at + character.len_utf8()..)
            .and_then(|text| text.chars().next());
        let is_mark = closes_bare_bracket
            || Some(at) == opening
            || Some(at) == false_address
            || match character {
                '*' | '`' | '[' | '~' => true,
                '\\' => after.is_none_or(|next| next.is_ascii_punctuation()),
                // Inside a word (`due_date`) it is a letter.
                '_' => {
                    !(before.is_some_and(char::is_alphanumeric)
                        && after.is_some_and(char::is_alphanumeric))
                }
                '&' => after.is_some_and(|next| next == '#' || next.is_ascii_alphabetic()),
                '<' => after.is_some_and(|next| next.is_ascii_alphabetic()),
                // `<!--` and `</div>` are broken after the bracket, so a reader that only looks for
                // the bytes of a comment finds none either.
                '!' | '/' | '?' => before == Some('<'),
                // A dated mark typed inside the answer is not the one that ends it.
                ')' => words
                    .len()
                    .checked_sub("0000-00-00".len())
                    .is_some_and(|date| {
                        words
                            .get(..date)
                            .is_some_and(|text| text.ends_with("s answer, "))
                    }),
                _ => false,
            };
        if is_mark {
            words.push('\\');
        }
        words.push(character);
    }
    words
}

/// The character of `line` that alone would make a heading, a quote, a list, a rule or a table of it.
fn opening_mark(line: &str) -> Option<usize> {
    let ends_mark = |rest: &str| rest.is_empty() || rest.starts_with([' ', '\t']);
    let digits = line.bytes().take_while(u8::is_ascii_digit).count();
    let after_digits = line.get(digits..).unwrap_or_default();
    if digits > 0 {
        return after_digits
            .strip_prefix(['.', ')'])
            .filter(|rest| ends_mark(rest))
            .map(|_| digits);
    }
    let after_first = line.get(1..).unwrap_or_default();
    let opens = match line.chars().next()? {
        '#' | '>' | '|' | '=' => true,
        '+' => ends_mark(after_first),
        '-' | ':' => {
            ends_mark(after_first)
                || line
                    .chars()
                    .all(|character| matches!(character, '-' | ':' | '|' | ' ' | '\t'))
        }
        _ => false,
    };
    opens.then_some(0)
}

/// The item's opening line with its box ticked, and the indent its own text stands at.
fn ticked(line: &str) -> Option<(String, String)> {
    let text = line.trim_start_matches([' ', '\t']);
    let margin = line.get(..line.len() - text.len())?;
    // A mark may stand alone on its line, its words on the next.
    let mark = text.find([' ', '\t', '\r', '\n'])?;
    let (bullet, rest) = text.split_at_checked(mark)?;
    let words = rest.trim_start_matches([' ', '\t']);
    let words = words
        .strip_prefix("[ ]")
        .map_or(words, |open| open.trim_start_matches([' ', '\t']));
    let indent = format!("{margin}{}", " ".repeat(bullet.chars().count() + 1));
    let gap = if words.starts_with(['\r', '\n']) {
        ""
    } else {
        " "
    };
    Some((format!("{margin}{bullet} [x]{gap}{words}"), indent))
}

#[cfg(test)]
mod tests {
    use super::{as_typed, with_person_answer};
    use proptest::prelude::*;
    use vault_document::{AnswerPassage, document_answers_in};

    const HEAD: &str = "---\nkind: capability\ntitle: Refund\nreview_state: human_decides\n---\n";

    fn answered(body: &str, question: Option<&str>, answer: &str) -> Option<String> {
        let after = with_person_answer(&format!("{HEAD}{body}"), question, answer, "2026-12-28")?;
        after.strip_prefix(HEAD).map(str::to_string)
    }

    #[test]
    fn a_question_is_ticked_with_the_answer_beneath_and_asked_no_more() {
        for bullet in ["- ", "- [ ] "] {
            let body = format!("# Refund\n\n## Uncertainty\n\n{bullet}Who\n  decides?\n- Unread.");
            let after =
                answered(&body, Some("Who decides?"), "The shop.\n\n# Always").expect("asked");
            assert_eq!(
                after,
                "# Refund\n\n## Uncertainty\n\n- [x] Who\n  decides?\n\n  The shop.\\\n  \\\n  \\# Always (a person's answer, 2026-12-28)\n- Unread."
            );
            let read = document_answers_in(&format!("{HEAD}{after}")).expect("a concept");
            assert_eq!(read.questions, vec![]);
            assert_eq!(read.passages.len(), 1);
            assert!(read.passages[0].text.starts_with("The shop."));
        }
        assert_eq!(
            answered("# Refund\n", Some("Who decides?"), "The shop."),
            None
        );
        assert_eq!(answered("# Refund\n", None, " \n "), None);
    }

    #[test]
    fn a_question_under_a_mark_alone_on_its_line_is_answered_too() {
        for line_end in ["\n", "\r\n"] {
            let body = "## Uncertainty\n\n-\n  Who?\n".replace('\n', line_end);
            let after = answered(&body, Some("Who?"), "The shop.").expect("asked");
            assert_eq!(
                after.replace("\r\n", "\n"),
                "## Uncertainty\n\n- [x]\n  Who?\n\n  The shop. (a person's answer, 2026-12-28)\n"
            );
            let read = document_answers_in(&format!("{HEAD}{after}")).expect("a concept");
            assert_eq!(read.questions, vec![]);
            assert_eq!(read.passages.len(), 1);
        }
    }

    #[test]
    fn a_long_run_of_failed_or_cut_addresses_is_read_in_a_time_that_grows_with_its_length() {
        for typed in ["_www.".repeat(80_000), "http://a.b/<".repeat(33_000)] {
            let started = std::time::Instant::now();
            let after = answered("# Refund\n", None, &typed).expect("words");
            assert!(document_answers_in(&format!("{HEAD}{after}")).is_some());
            // About 40 s before the host was bounded, in a build without optimisation.
            assert!(started.elapsed().as_secs() < 10, "{:?}", started.elapsed());
        }
    }

    #[test]
    fn an_answer_to_the_whole_document_stands_under_its_first_paragraph() {
        for (body, after) in [
            (
                "\n# Refund\n\nReturns money.\n\n## Includes\n",
                "\n# Refund\n\nReturns money.\n\nFive years. (a person's answer, 2026-12-28)\n\n## Includes\n",
            ),
            (
                "# Refund\n\nReturns money.",
                "# Refund\n\nReturns money.\n\nFive years. (a person's answer, 2026-12-28)\n",
            ),
            (
                "# Refund\n\n| a |\n|---|\n",
                "# Refund\n\n| a |\n|---|\n\nFive years. (a person's answer, 2026-12-28)\n",
            ),
        ] {
            assert_eq!(answered(body, None, "Five years.").as_deref(), Some(after));
            let read = document_answers_in(&format!("{HEAD}{after}")).expect("a concept");
            assert_eq!(read.passages.len(), 1, "{after}");
        }
    }

    #[test]
    fn a_mark_typed_in_an_answer_is_a_word_of_it() {
        for (typed, written) in [
            ("<!-- x", "<\\!-- x"),
            ("yes <!-- x -->", "yes <\\!-- x -->"),
            ("<div>", "\\<div>"),
            ("</div>", "<\\/div>"),
            ("<script>alert(1)</script>", "\\<script>alert(1)<\\/script>"),
            ("_ _ _", "\\_ \\_ \\_"),
            ("***", "\\*\\*\\*"),
            ("---", "\\---"),
            ("===", "\\==="),
            ("-\tx", "\\-\tx"),
            ("-", "\\-"),
            ("1. one", "1\\. one"),
            ("12) one", "12\\) one"),
            ("# x", "\\# x"),
            ("> x", "\\> x"),
            ("```", "\\`\\`\\`"),
            ("~~~", "\\~\\~\\~"),
            ("3~5일, 4~6일", "3\\~5일, 4\\~6일"),
            ("| a |", "\\| a |"),
            ("--- | ---", "\\--- | ---"),
            ("[a]: b", "\\[a]: b"),
            ("a\\", "a\\\\"),
            ("&lt;", "\\&lt;"),
            (
                "x (a person's answer, 2026-01-01) y",
                "x (a person's answer, 2026-01-01\\) y",
            ),
            // What reads as typed already is left alone.
            ("1.5 to 2, a-b, due_date", "1.5 to 2, a-b, due_date"),
            ("3 < 5 & 6 > 2", "3 < 5 & 6 > 2"),
            ("-5 or +5 (max)", "-5 or +5 (max)"),
            ("C:\\new", "C:\\new"),
            ("다섯 해. 100%!", "다섯 해. 100%!"),
            ("a_b.c@x-y.com", "a_b.c@x-y.com"),
            ("https://a.com/s?q=1&b=2", "https://a.com/s?q=1&b=2"),
            (
                "*a* https://a.com/_next/*~x* www.a.com/_b_ *c*",
                "\\*a\\* https://a.com/_next/*~x* www.a.com/_b_ \\*c\\*",
            ),
            ("https://a.com<b> _c", "https://a.com<b> \\_c"),
            ("https://a.com/_x][b", "https://a.com/_x][b"),
            (
                "https://a.com][b](https://b.com)",
                r"https://a.com][b\](https://b.com)",
            ),
            ("][b](https://b.com)", r"]\[b](https://b.com)"),
            (
                "https://a.com/_x][https://b.com/_y][c",
                "https://a.com/_x][https://b.com/_y][c",
            ),
            (
                "https://a.com][https://b.com](https://c.com)",
                r"https://a.com][https\://b.com\](https://c.com)",
            ),
            // No address as typed, and none once its underscore is marked.
            ("x*www.b.com_ x", "x\\*www\\.b.com\\_ x"),
            ("http://b_/c", "http\\://b\\_/c"),
            ("https://a_b.com/c", "https://a_b.com/c"),
        ] {
            assert_eq!(as_typed(typed), vec![written.to_string()], "{typed}");
        }
    }

    #[test]
    fn an_answer_of_many_lines_is_read_back_whole() {
        for (typed, read) in [
            ("1. one\n2. two\n3. three", "1. one 2. two 3. three"),
            ("- a\r\n- b", "- a - b"),
            (
                "see https://a.com/_x\nhttps://b.com/y\\\nz",
                "see https://a.com/_x https://b.com/y\\ z",
            ),
            (
                "First para.\n\nSecond\\\npara.",
                "First para. Second\\ para.",
            ),
            (
                "<!-- a\n(a person's answer, 2026-01-01)\nb",
                "<!-- a (a person's answer, 2026-01-01) b",
            ),
        ] {
            for question in [None, Some("Who?")] {
                let body = "# R\n\nLead.\n\n## Uncertainty\n\n- Who?\n- Why?\n";
                let after = answered(body, question, typed).expect("asked");
                let answers = document_answers_in(&format!("{HEAD}{after}")).expect("a concept");
                let texts: Vec<String> =
                    answers.passages.iter().map(AnswerPassage::words).collect();
                assert_eq!(texts, vec![read], "{after}");
                assert_eq!(
                    answers.questions.len(),
                    if question.is_some() { 1 } else { 2 },
                    "{after}"
                );
            }
        }
    }

    proptest! {
        /// Whatever is typed is read back as the words typed, each space or line break as one space.
        #[test]
        fn any_answer_reads_back_as_typed(
            pieces in proptest::collection::vec(
                prop::sample::select(vec![
                    "a", "가", " ", "\n", "\\", "`", "``", "*", "_", "~", "&", "&lt;", "<", "<!--", ">", "[", "]",
                    "(", ")", "#", "-", "1.", "|", ".", "https://a.com/_x", "www.b.com", "C:\\.git", "me@x.com",
                ]),
                1..24,
            ),
        ) {
            let typed = format!("x{}x", pieces.concat());
            let words = typed.split_whitespace().collect::<Vec<_>>().join(" ");
            let after = answered("# R\n\nLead.\n", None, &typed).expect("written");
            let answers = document_answers_in(&format!("{HEAD}{after}")).expect("a concept");
            prop_assert_eq!(answers.passages.len(), 1);
            let read = answers.passages[0].words();
            prop_assert_eq!(read.split_whitespace().collect::<Vec<_>>().join(" "), words, "{}", after);
        }
    }

    #[test]
    fn the_files_own_line_ends_stay() {
        let raw = "---\r\nkind: capability\r\n---\r\nFirst.\r\n\r\n## Uncertainty\r\n- Who?\r\n";
        assert_eq!(
            with_person_answer(raw, Some("Who?"), "Me.", "2026-12-28").as_deref(),
            Some(
                "---\r\nkind: capability\r\n---\r\nFirst.\r\n\r\n## Uncertainty\r\n- [x] Who?\r\n\r\n  Me. (a person's answer, 2026-12-28)\r\n"
            )
        );
    }
}
