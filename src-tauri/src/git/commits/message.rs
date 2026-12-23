//! What a commit's message says beside its subject: the reason, and who else wrote the change.

/// The longest of this repository's last 6,000 bodies is 6 KB.
const MAX_BODY_BYTES: usize = 16 * 1024;

#[derive(Debug, Default, PartialEq, Eq)]
pub(in crate::git) struct MessageBody {
    /// The body without its trailers, of at most [`MAX_BODY_BYTES`].
    pub(in crate::git) text: String,
    pub(in crate::git) cut: bool,
    /// Names alone, each once, without the author's own.
    pub(in crate::git) co_authors: Vec<String>,
}

impl MessageBody {
    /// A `Co-authored-by` line counts wherever it stands: a squash merge leaves them between
    /// paragraphs, where Git reads no trailer.
    pub(in crate::git) fn read(raw: &str, author: &str) -> Self {
        let mut co_authors: Vec<String> = Vec::new();
        let mut kept: Vec<&str> = Vec::new();
        for line in raw.lines() {
            let Some(value) = co_author_value(line) else {
                kept.push(line.trim_end());
                continue;
            };
            let name = name_without_address(value);
            if !name.is_empty()
                && name != author
                && !co_authors.iter().any(|known| known.as_str() == name)
            {
                co_authors.push(name.to_string());
            }
        }
        while kept
            .last()
            .is_some_and(|line| line.is_empty() || is_machine_trailer(line))
        {
            kept.pop();
        }
        let whole = kept.join("\n");
        let whole = whole.trim_start_matches('\n');
        let text = whole
            .get(..whole.floor_char_boundary(MAX_BODY_BYTES))
            .unwrap_or_default();
        Self {
            cut: text.len() < whole.len(),
            text: text.to_string(),
            co_authors,
        }
    }
}

fn co_author_value(line: &str) -> Option<&str> {
    let (key, value) = line.split_once(':')?;
    key.eq_ignore_ascii_case("co-authored-by").then_some(value)
}

/// `Name <address>` without its address; nothing when the line holds an address alone.
fn name_without_address(value: &str) -> &str {
    let name = value.split('<').next().unwrap_or_default().trim();
    if name.contains('@') { "" } else { name }
}

/// `Signed-off-by: …`, or a hyphenated key whose value is one address or id
/// (`Change-Id: I1f…`). `Fixes: …` and `Not-tested: the Windows path` are the person's reason.
fn is_machine_trailer(line: &str) -> bool {
    let Some((key, value)) = line.split_once(": ") else {
        return false;
    };
    let is_key = key.contains('-')
        && !key.starts_with('-')
        && key
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-');
    let is_signature = key
        .rsplit('-')
        .next()
        .is_some_and(|last| last.eq_ignore_ascii_case("by"));
    is_key && (is_signature || !value.trim().contains(' '))
}
