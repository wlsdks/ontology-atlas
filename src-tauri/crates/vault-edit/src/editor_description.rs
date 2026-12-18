//! The description a person edits in a concept's panel: the `description:` key when one is written,
//! else the body's first paragraph. Every other byte stays.

use answer_format::whitespace::trim;
use vault_document::{Document, lead_paragraph, recorded_titles};

use crate::document_edit::KeyChange;
use crate::editor::editor_edit_frontmatter;
use crate::setting::Setting;

/// `raw` with `description` in the place the panel shows it from; an empty one takes it away.
/// `raw` unchanged when the opening of the body is no sentence: the panel did not show those words.
pub fn editor_describe(raw: &str, description: &str) -> String {
    let document = Document::from_text(raw);
    let frontmatter = document.frontmatter();
    let description = trim(description);
    if frontmatter
        .text("description")
        .is_some_and(|written| !trim(written).is_empty())
    {
        let change = if description.is_empty() {
            KeyChange::remove("description")
        } else {
            KeyChange::set("description", Setting::text(description))
        };
        return editor_edit_frontmatter(raw, &[change]);
    }
    with_lead_paragraph(&document, description, &recorded_titles(frontmatter))
        .unwrap_or_else(|| raw.to_string())
}

/// `None` when the paragraph there cannot be read safely.
fn with_lead_paragraph(document: &Document, next: &str, titles: &[&str]) -> Option<String> {
    let found = lead_paragraph(&document.body(), titles)?;
    let (head, body) = document
        .raw()
        .split_at_checked(document.body_range().start)?;
    // Every line but the last ends in `\n`, after the `\r` it keeps here.
    let carriage_return = document.line_ending().trim_end_matches('\n');
    let next = format!("{}{carriage_return}", on_one_line(next));
    let next = next.as_str();
    let is_blank = |line: &&str| trim(line).is_empty();

    let mut lines: Vec<&str> = body.split('\n').collect();
    let (start, end) = (found.lines.start, found.lines.end);
    if trim(next).is_empty() {
        if end > start {
            let blanks = lines
                .iter()
                .skip(end)
                .take_while(|line| is_blank(line))
                .count();
            lines.drain(start..end + blanks);
        }
    } else if end > start {
        // The file's last line has no line end to keep the `\r` of.
        let is_last_line = end == lines.len();
        let line = if is_last_line {
            next.trim_end_matches('\r')
        } else {
            next
        };
        lines.splice(start..end, [line]);
    } else {
        let mut added = vec![next];
        if start
            .checked_sub(1)
            .is_some_and(|above| lines.get(above).is_some_and(|line| !is_blank(line)))
        {
            added.insert(0, carriage_return);
        }
        if lines.get(start).is_some_and(|line| !is_blank(line)) {
            added.push(carriage_return);
        }
        let after = start + added.len();
        lines.splice(start..start, added);
        if after >= lines.len() {
            lines.push("");
        }
    }
    Some(format!("{head}{}", lines.join("\n")))
}

fn on_one_line(text: &str) -> String {
    text.split('\n').map(trim).collect::<Vec<_>>().join(" ")
}

#[cfg(test)]
mod tests {
    use super::editor_describe;

    const HEAD: &str = "---\nkind: capability\ntitle: Refunds\n---\n";

    fn described(body: &str, description: &str) -> String {
        let after = editor_describe(&format!("{HEAD}{body}"), description);
        let body = after.strip_prefix(HEAD).expect("the frontmatter stays");
        body.to_string()
    }

    #[test]
    fn the_first_paragraph_is_replaced_added_or_taken_away() {
        let replaced = described(
            "\n# Refunds\n\nOld words\nover two lines.\n\n## Includes\n\n- Partial\n",
            "Returns money\n  for an order.",
        );
        assert_eq!(
            replaced,
            "\n# Refunds\n\nReturns money for an order.\n\n## Includes\n\n- Partial\n"
        );
        assert_eq!(
            described("\n# Refunds\n", "Returns money."),
            "\n# Refunds\n\nReturns money.\n"
        );
        assert_eq!(
            described("\n# Refunds\n\n## Includes\n\n- All\n", "Returns money."),
            "\n# Refunds\n\nReturns money.\n\n## Includes\n\n- All\n"
        );
        assert_eq!(
            described("\n# Refunds\n\nOld.\n\n## Includes\n", "  "),
            "\n# Refunds\n\n## Includes\n"
        );
    }

    #[test]
    fn words_the_panel_did_not_show_stay() {
        for lead in [
            "Returns money\n| only with approval |",
            "![Refund flow](flow.png)",
            "Refund policy\n=============\n\nReturns money.",
        ] {
            let body = format!("\n# Refunds\n\n{lead}\n\n## Includes\n");
            assert_eq!(described(&body, "New words."), body, "{lead}");
        }
        assert_eq!(
            described("\nReturns money.\n***\nKept.\n", "New words."),
            "\nNew words.\n***\nKept.\n"
        );
    }

    #[test]
    fn a_written_description_key_is_the_one_that_changes() {
        let raw = "---\ndescription: \"One. Two.\"\nkind: capability\n---\n\nBody.\n";
        assert_eq!(editor_describe(raw, "One. Two."), raw);
        assert_eq!(
            editor_describe(raw, "One! Two."),
            "---\ndescription: \"One! Two.\"\nkind: capability\n---\n\nBody.\n"
        );
        assert_eq!(
            editor_describe(raw, ""),
            "---\nkind: capability\n---\n\nBody.\n"
        );
    }

    #[test]
    fn a_windows_note_keeps_its_line_ends() {
        assert_eq!(
            editor_describe(
                "---\r\ntitle: A\r\n---\r\n# A\r\n\r\n## Includes\r\n",
                "New."
            ),
            "---\r\ntitle: A\r\n---\r\n# A\r\n\r\nNew.\r\n\r\n## Includes\r\n"
        );
    }

    #[test]
    fn a_windows_note_that_ends_without_a_line_end_gains_no_carriage_return() {
        let head = "---\r\ntitle: A\r\n---\r\n# A\r\n\r\n";
        assert_eq!(
            editor_describe(&format!("{head}Old."), "New."),
            format!("{head}New.")
        );
    }
}
