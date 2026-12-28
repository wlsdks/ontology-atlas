//! A person's own answer in a document no agent may write: their words with the dated mark
//! `document_answers` reads, and the question they answer ticked off. Every other byte stays.

use answer_format::whitespace::trim;
use vault_document::{Document, lead_paragraph, question_lines, recorded_titles};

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
    let mut words: Vec<String> = answer
        .lines()
        .map(trim)
        .filter(|line| !line.is_empty())
        .map(as_words)
        .collect();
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
    let start = document.body_range().start;
    let head = raw.get(..start)?.split_inclusive('\n').count();
    let lead = lead_paragraph(&document.body(), &recorded_titles(document.frontmatter()));
    let at = lead
        .map_or(lines.len(), |lead| head + lead.lines.end)
        .min(lines.len());
    let is_blank = |line: Option<&String>| line.is_none_or(|line| trim(line).is_empty());
    let mut added = Vec::new();
    if at > 0 {
        close(lines.get_mut(at - 1)?);
        if !is_blank(lines.get(at - 1)) {
            added.push(line_end.to_string());
        }
    }
    added.extend(words.into_iter().map(|line| format!("{line}{line_end}")));
    if !is_blank(lines.get(at)) {
        added.push(line_end.to_string());
    }
    lines.splice(at..at, added);
    Some(lines.concat())
}

/// A typed line that Markdown would read as a heading, a list, a rule or a fence, kept as words.
fn as_words(line: &str) -> String {
    let is_rule = line
        .chars()
        .all(|character| matches!(character, '-' | '=' | '*' | '_'));
    let opens_a_block = ["#", "```", "~~~", ">", "- ", "* ", "+ ", "|"]
        .iter()
        .any(|mark| line.starts_with(mark));
    if is_rule || opens_a_block {
        format!("\\{line}")
    } else {
        line.to_string()
    }
}

/// The item's opening line with its box ticked, and the indent its own text stands at.
fn ticked(line: &str) -> Option<(String, String)> {
    let text = line.trim_start_matches([' ', '\t']);
    let margin = line.get(..line.len() - text.len())?;
    let mark = text.find([' ', '\t'])?;
    let (bullet, rest) = text.split_at_checked(mark)?;
    let words = rest.trim_start_matches([' ', '\t']);
    let words = words
        .strip_prefix("[ ]")
        .map_or(words, |open| open.trim_start_matches([' ', '\t']));
    let indent = format!("{margin}{}", " ".repeat(bullet.chars().count() + 1));
    Some((format!("{margin}{bullet} [x] {words}"), indent))
}

#[cfg(test)]
mod tests {
    use super::with_person_answer;
    use vault_document::document_answers_in;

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
                "# Refund\n\n## Uncertainty\n\n- [x] Who\n  decides?\n\n  The shop.\n  \\# Always (a person's answer, 2026-12-28)\n- Unread."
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
