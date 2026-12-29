//! What a commit's message tells a reader beside its subject.

/// Fewer than these say no reason, as `Fixes #12` does not.
const FEWEST_WORDS: usize = 8;
/// Letters of a script that puts no space between words that weigh as one word.
const LETTERS_OF_A_WORD: usize = 2;

/// Why a commit was made, by its own type.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Purpose {
    /// Something was wrong.
    Repair,
    Change,
}

/// Letters of the words that stand for the whole text.
const LONGEST_LEAD: usize = 220;
/// A first sentence shorter than this seldom says why, so the next one comes with it.
const SHORT_SENTENCE: usize = 90;

/// A subject without its type and pull request, and the body as paragraphs without its line breaks.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Said {
    pub title: String,
    pub purpose: Purpose,
    /// Empty when the message gives no reason in words.
    pub paragraphs: Vec<String>,
}

impl Said {
    pub fn read(subject: &str, body: &str) -> Self {
        let (kind, title) = parted(subject.trim());
        let paragraphs = paragraphs_of(body);
        let words: usize = paragraphs.iter().map(|text| words_in(text)).sum();
        Self {
            title: with_a_capital(without_request(title)),
            purpose: purpose_of(kind, title),
            paragraphs: if words < FEWEST_WORDS {
                Vec::new()
            } else {
                paragraphs
            },
        }
    }
}

impl Said {
    pub fn gives_a_reason(&self) -> bool {
        !self.paragraphs.is_empty()
    }

    /// Whether the title or a paragraph has `words`, in small or capital letters.
    pub(crate) fn has(&self, words: &str) -> bool {
        let words = words.trim().to_lowercase();
        let mut texts = std::iter::once(&self.title).chain(&self.paragraphs);
        texts.any(|text| text.to_lowercase().contains(&words))
    }

    /// The first sentences of the first paragraph, whole ones only; empty without a reason in words. A first
    /// sentence longer than the limit stands alone.
    pub fn lead(&self) -> &str {
        let Some(text) = self.paragraphs.first() else {
            return "";
        };
        let mut taken = "";
        for end in sentence_ends(text) {
            let longer = text.get(..end).unwrap_or_default();
            let is_wanted = taken.chars().count() < SHORT_SENTENCE;
            if !is_wanted && longer.chars().count() > LONGEST_LEAD {
                break;
            }
            taken = longer;
        }
        taken.trim_end()
    }
}

/// Where each sentence of `text` ends, the last at the end of the text.
fn sentence_ends(text: &str) -> impl Iterator<Item = usize> {
    let letters = text.char_indices();
    let ends = letters.filter_map(|(at, letter)| {
        let end = at + letter.len_utf8();
        let next = text.get(end..)?;
        match letter {
            '\u{3002}' | '\u{ff01}' | '\u{ff1f}' => Some(end),
            '.' | '!' | '?' => next.starts_with(' ').then_some(end),
            _ => None,
        }
    });
    ends.chain(std::iter::once(text.len()))
}

/// `text (#12)` without the pull request a squash merge names.
fn without_request(title: &str) -> &str {
    let Some((text, last)) = title.rsplit_once(" (#") else {
        return title;
    };
    let is_number = last.strip_suffix(')').is_some_and(|number| {
        !number.is_empty() && number.bytes().all(|digit| digit.is_ascii_digit())
    });
    if is_number { text.trim_end() } else { title }
}

fn with_a_capital(title: &str) -> String {
    let mut letters = title.chars();
    let first = letters.next().into_iter().flat_map(char::to_uppercase);
    first.chain(letters).collect()
}

/// `fix(map): text` as its type and its text.
fn parted(subject: &str) -> (Option<&str>, &str) {
    let Some((front, title)) = subject.split_once(':') else {
        return (None, subject);
    };
    let letters = front.bytes().take_while(u8::is_ascii_alphabetic).count();
    let (kind, scope) = front.split_at(letters);
    let scope = scope.trim_end_matches('!');
    let is_scope = scope.is_empty() || (scope.starts_with('(') && scope.ends_with(')'));
    let title = title.trim();
    if kind.is_empty() || !is_scope || title.is_empty() {
        (None, subject)
    } else {
        (Some(kind), title)
    }
}

fn purpose_of(kind: Option<&str>, title: &str) -> Purpose {
    const REPAIRS: [&str; 8] = [
        "fix", "fixes", "fixed", "bugfix", "hotfix", "revert", "reverts", "repair",
    ];
    let first = kind.or_else(|| title.split_whitespace().next());
    let names_one = |word: &str| REPAIRS.iter().any(|one| word.eq_ignore_ascii_case(one));
    if first.is_some_and(names_one) {
        Purpose::Repair
    } else {
        Purpose::Change
    }
}

fn is_list_item(line: &str) -> bool {
    line.starts_with("- ") || line.starts_with("* ")
}

/// A line of its own that a squash merge puts before the text of each commit it joined.
fn is_squashed_subject(line: &str, before: Option<&&str>, after: Option<&&str>) -> bool {
    let is_blank = |line: Option<&&str>| line.is_none_or(|line| line.trim().is_empty());
    line.starts_with("* ") && is_blank(before) && is_blank(after)
}

/// `Still true:` names what a later reader need not check again.
fn is_no_reason(line: &str) -> bool {
    let is_note = line
        .get(..11)
        .is_some_and(|start| start.eq_ignore_ascii_case("still true:"));
    is_note
        || line.starts_with('#')
        || (line.len() > 2 && line.bytes().all(|letter| letter == b'-'))
}

fn paragraphs_of(body: &str) -> Vec<String> {
    let lines: Vec<&str> = body.lines().collect();
    let mut paragraphs: Vec<String> = Vec::new();
    let mut is_open = false;
    for (at, line) in lines.iter().enumerate() {
        let before = at.checked_sub(1).and_then(|before| lines.get(before));
        let text = line.trim();
        if text.is_empty()
            || is_no_reason(text)
            || is_squashed_subject(text, before, lines.get(at + 1))
        {
            is_open = false;
            continue;
        }
        match paragraphs.last_mut() {
            Some(open) if is_open && !is_list_item(text) => {
                open.push(' ');
                open.push_str(text);
            }
            _ => paragraphs.push(text.to_string()),
        }
        is_open = true;
    }
    paragraphs
}

fn words_in(text: &str) -> usize {
    let spaced = text.split_whitespace().count();
    let unspaced = text.chars().filter(|letter| is_unspaced(*letter)).count();
    spaced.max(unspaced / LETTERS_OF_A_WORD)
}

/// Kana and Han, which are written without spaces.
fn is_unspaced(letter: char) -> bool {
    matches!(letter, '\u{3040}'..='\u{30ff}' | '\u{3400}'..='\u{9fff}')
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_subject_loses_its_type_and_tells_a_repair() {
        for (subject, title, purpose) in [
            ("fix(map): keep the pin", "Keep the pin", Purpose::Repair),
            (
                "feat!: open the door (#12)",
                "Open the door",
                Purpose::Change,
            ),
            (
                "Fix the crash on start",
                "Fix the crash on start",
                Purpose::Repair,
            ),
            (
                "prefix the names (#a)",
                "Prefix the names (#a)",
                Purpose::Change,
            ),
            ("Release 2.1: a map", "Release 2.1: a map", Purpose::Change),
            ("fix:", "Fix:", Purpose::Change),
        ] {
            let said = Said::read(subject, "");
            assert_eq!(
                (said.title.as_str(), said.purpose),
                (title, purpose),
                "{subject}"
            );
        }
    }

    #[test]
    fn a_body_is_read_as_paragraphs_and_a_list_item_stands_alone() {
        let body = "Git ran at every click, which froze the\nwindow for a second.\n\n- one is kept\n- the other\n  goes on\n";
        assert_eq!(
            Said::read("perf: ask once", body).paragraphs,
            [
                "Git ran at every click, which froze the window for a second.",
                "- one is kept",
                "- the other goes on",
            ]
        );
    }

    #[test]
    fn a_message_without_a_reason_in_words_says_nothing() {
        for body in [
            "",
            "Fixes #12",
            "* feat: one thing that was done here\n\n* fix: another thing that was done there",
        ] {
            let said = Said::read("feat: a", body);
            assert!(said.paragraphs.is_empty(), "{body}");
        }
        let unspaced = "\u{7a93}\u{304c}\u{56fa}\u{307e}\u{308b}\u{306e}\u{3067}\u{5730}\u{56f3}\u{306f}\u{4e00}\u{5ea6}\u{8aad}\u{3080}\u{3002}\u{7a93}\u{304c}";
        assert!(!Said::read("feat: a", unspaced).paragraphs.is_empty());
    }

    #[test]
    fn the_lead_is_whole_sentences_and_never_a_short_one_alone() {
        let lead = |body: &str| Said::read("feat: a", body).lead().to_string();
        let short = "Git ran at every click.";
        let long = "It froze the window for a second, and a person who pressed twice lost what they had written there before.";
        assert_eq!(
            lead(&format!("{short} {long} {long}")),
            format!("{short} {long}")
        );
        assert_eq!(lead(&format!("{long} {long}")), format!("{long} {long}"));
        assert_eq!(
            lead(&format!("{long} {long} {short}")),
            format!("{long} {long}")
        );
        let endless = "word ".repeat(80);
        assert_eq!(lead(&endless), endless.trim_end());
        assert_eq!(
            lead("The file a.rs moved, v2.1 stays and nothing else has changed.\n\nMore."),
            "The file a.rs moved, v2.1 stays and nothing else has changed."
        );
        assert_eq!(lead("Fixes #1"), "");
    }
}
