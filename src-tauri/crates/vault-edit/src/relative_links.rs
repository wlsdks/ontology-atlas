//! Markdown links written from the folder of the note that holds them, `[Cart](../capabilities/cart.md)`:
//! the note one points at, and how one to another note is written.

use std::borrow::Cow;
use std::sync::LazyLock;

use regex::{Captures, Regex};
use vault_document::{Document, path_from_folder};

static MARKDOWN_LINK_TARGET: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"\]\(([^()<>\s#]+)(#[^()\s]*)?\)").expect("the link pattern is a valid literal")
});

fn folder_of(slug: &str) -> &str {
    slug.rfind('/')
        .map_or("", |at| slug.get(..at).unwrap_or_default())
}

/// The slug a Markdown link `target` in the note `referrer` points at, resolved from its folder.
/// `None` when it leads out of the vault.
pub(crate) fn resolved_link(target: &str, referrer: &str) -> Option<String> {
    let mut path = path_from_folder(folder_of(referrer), target)?;
    if path.ends_with(".md") {
        path.truncate(path.len() - ".md".len());
    }
    Some(path)
}

/// The link from the note `referrer` to the note `to`, relative to the referrer's folder.
pub(crate) fn relative_link(referrer: &str, to: &str) -> String {
    relative_path(referrer, &format!("{to}.md"))
}

/// `raw`, the text of the note that moves from `old_slug` to `new_slug`, with the links its body
/// writes from its own folder leading where they led.
pub fn keep_links_of_moved_note(raw: &str, old_slug: &str, new_slug: &str) -> String {
    let start = Document::from_text(raw).body_range().start;
    let (head, body) = raw.split_at_checked(start).unwrap_or((raw, ""));
    format!("{head}{}", links_from_new_folder(body, old_slug, new_slug))
}

/// A path of folders with no leading dot stays as written: an agent writes a slug that way.
fn links_from_new_folder<'a>(body: &'a str, old_slug: &str, new_slug: &str) -> Cow<'a, str> {
    let changes_folder = folder_of(old_slug) != folder_of(new_slug);
    MARKDOWN_LINK_TARGET.replace_all(body, |captures: &Captures<'_>| {
        let whole = captures.get(0).map_or("", |found| found.as_str());
        let target = captures.get(1).map_or("", |found| found.as_str());
        let anchor = captures.get(2).map_or("", |found| found.as_str());
        let is_from_its_folder =
            target.starts_with("./") || target.starts_with("../") || is_note_file_name(target);
        if !is_from_its_folder {
            return whole.to_string();
        }
        // A link to the code beside the vault leads above its root, so both addresses stand below
        // as many unnamed folders as the link can climb.
        let above = "?/".repeat(target.matches("..").count());
        let (old_address, new_address) =
            (format!("{above}{old_slug}"), format!("{above}{new_slug}"));
        let leads_to = match path_from_folder(folder_of(&old_address), target) {
            Some(path) if path == format!("{old_address}.md") => format!("{new_address}.md"),
            Some(path) if changes_folder && !path.is_empty() => path,
            _ => return whole.to_string(),
        };
        format!("]({}{anchor})", relative_path(&new_address, &leads_to))
    })
}

fn is_note_file_name(target: &str) -> bool {
    !target.contains(['/', ':']) && target.ends_with(".md")
}

/// The file `to` of the vault, written from the folder of the note `referrer`.
fn relative_path(referrer: &str, to: &str) -> String {
    let from: Vec<&str> = folder_of(referrer)
        .split('/')
        .filter(|part| !part.is_empty())
        .collect();
    let parts: Vec<&str> = to.split('/').collect();
    let mut common = 0;
    while common < from.len() && common + 1 < parts.len() && from.get(common) == parts.get(common) {
        common += 1;
    }
    let ups = std::iter::repeat_n("..", from.len() - common);
    let rest = parts.get(common..).unwrap_or_default().iter().copied();
    ups.chain(rest).collect::<Vec<_>>().join("/")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_note_moved_to_another_folder_still_links_where_it_did() {
        let body = "[Cart](../capabilities/cart.md#why) [Peer](peer.md) ![Plan](./plan.png)\n\
                    [Me](old.md) [[elements/peer]] [Slug](capabilities/cart.md) \
                    [Web](https://example.com/a.md) [Here](#top) [Code](../../../src/pay.rs#L3)\n";
        assert_eq!(
            links_from_new_folder(body, "elements/old", "domains/pay/new"),
            "[Cart](../../capabilities/cart.md#why) [Peer](../../elements/peer.md) \
             ![Plan](../../elements/plan.png)\n\
             [Me](new.md) [[elements/peer]] [Slug](capabilities/cart.md) \
             [Web](https://example.com/a.md) [Here](#top) [Code](../../../../src/pay.rs#L3)\n"
        );
    }

    #[test]
    fn a_note_renamed_in_its_folder_changes_only_its_links_to_itself() {
        assert_eq!(
            links_from_new_folder(
                "[Me](./old.md#a) [Peer](./peer.md)",
                "elements/old",
                "elements/new"
            ),
            "[Me](new.md#a) [Peer](./peer.md)"
        );
    }
}
