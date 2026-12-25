//! A request Atlas wrote is one short line on screen. The line opens what is sent too, because the
//! agent keeps the only copy of the conversation: told again, it brings the line back. It may name a
//! file of the folder, so it is quoted, and a file named like an instruction stays a name.

use super::rows::Request;
use super::visible::one_line;

const NAME: &str = "Ontology Atlas: ";

impl Request {
    /// What the agent is sent.
    pub(super) fn as_sent(&self) -> String {
        let line = self.shown.as_deref().map(one_line);
        match line.filter(|line| !line.is_empty()) {
            Some(line) => format!("{NAME}{}\n\n{}", quoted(&line), self.text),
            None => self.text.clone(),
        }
    }

    /// The words of a conversation told again, with the line Atlas put before them.
    pub(super) fn told_again(sent: &str) -> Self {
        let (text, shown) =
            opened_by_a_line(sent).map_or((sent, None), |(line, text)| (text, Some(line)));
        Self {
            text: text.to_string(),
            shown,
            author: None,
        }
    }
}

fn quoted(line: &str) -> String {
    let tick = "`".repeat(longest_run(line) + 1);
    if line.starts_with('`') || line.ends_with('`') {
        format!("{tick} {line} {tick}")
    } else {
        format!("{tick}{line}{tick}")
    }
}

fn longest_run(line: &str) -> usize {
    let runs = line.split(|letter| letter != '`').map(str::len);
    runs.max().unwrap_or(0)
}

fn opened_by_a_line(sent: &str) -> Option<(String, &str)> {
    let rest = sent.strip_prefix(NAME)?;
    let (first, text) = rest.split_once("\n\n")?;
    let quoted = first.trim_start_matches('`');
    let tick = first.get(..first.len() - quoted.len())?;
    let line = quoted.strip_suffix(tick)?;
    let is_line = !tick.is_empty() && !line.is_empty() && !line.contains('\n');
    let line = one_line(line);
    (is_line && !line.is_empty() && !text.is_empty()).then_some((line, text))
}
