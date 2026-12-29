//! The files an instruction file brings in with `@`.

/// One `@path` and the line it stands on, counted from 1.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct BroughtIn {
    pub(crate) line: usize,
    pub(crate) path: String,
}

/// As Claude Code finds them: an `@` that begins a word, outside a block of code and a code span. A `\ ` is a
/// space of the path, and a `#` ends it.
pub(crate) fn brought_in(text: &str) -> Vec<BroughtIn> {
    let mut fence: Option<char> = None;
    let mut found = Vec::new();
    for (at, line) in text.lines().enumerate() {
        let opens = line.trim_start();
        let mark = ['`', '~']
            .into_iter()
            .find(|mark| opens.chars().take_while(|one| one == mark).count() >= 3);
        if let Some(mark) = mark
            && fence.is_none_or(|open| open == mark)
        {
            fence = if fence.is_some() { None } else { Some(mark) };
            continue;
        }
        if fence.is_some() {
            continue;
        }
        let paths = paths_in(&without_code(line));
        found.extend(
            paths
                .into_iter()
                .map(|path| BroughtIn { line: at + 1, path }),
        );
    }
    found
}

/// A span without its end is no code.
fn without_code(line: &str) -> String {
    let mut parts = line.split('`');
    let mut kept = parts.next().unwrap_or_default().to_owned();
    while let Some(code) = parts.next() {
        if let Some(after) = parts.next() {
            kept.push('`');
            kept.push_str(after);
        } else {
            kept.push('`');
            kept.push_str(code);
        }
    }
    kept
}

fn paths_in(line: &str) -> Vec<String> {
    let mut paths = Vec::new();
    let mut letters = line.chars().peekable();
    let mut begins_a_word = true;
    while let Some(letter) = letters.next() {
        if letter != '@' || !begins_a_word {
            begins_a_word = letter.is_whitespace();
            continue;
        }
        let mut path = String::new();
        while let Some(next) = letters.next_if(|next| !next.is_whitespace()) {
            let is_space = next == '\\' && letters.next_if_eq(&' ').is_some();
            path.push(if is_space { ' ' } else { next });
        }
        let path = path.split('#').next().unwrap_or_default();
        if !path.is_empty() {
            paths.push(path.to_owned());
        }
    }
    paths
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_at_begins_a_word_outside_code() {
        let text = "@AGENTS.md\nsee @docs/a\\ b.md#part and me@home.dev\n`@no.md` @yes.md `open @still.md\n```md\n@no.md\n~~~\n```\n~~~\n@no.md\n~~~\n@last.md";
        let found = brought_in(text);
        let told: Vec<_> = found
            .iter()
            .map(|one| (one.line, one.path.as_str()))
            .collect();
        assert_eq!(
            told,
            [
                (1, "AGENTS.md"),
                (2, "docs/a b.md"),
                (3, "yes.md"),
                (3, "still.md"),
                (11, "last.md"),
            ]
        );
    }
}
