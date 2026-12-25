//! Markdown links written from the folder of the note that holds them, `[Cart](../capabilities/cart.md)`:
//! the note one points at, and how one to another note is written.

use std::borrow::Cow;
use std::path::Path;
use std::sync::LazyLock;

use answer_format::code_fence::{CodeFences, FencedLine, outside_code_spans};
use regex::{Captures, Regex};
use vault_document::{Document, nfc, path_from_folder};

/// What stands before a link's target, then the target up to its anchor: in `[text](target)`, in
/// `[text](<target>)` and in a definition, `[name]: target`. A footnote, `[^1]: text`, is none.
static LINK_TARGET: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"(\]\([ \t]*|^ {0,3}\[[^\]^\r\n][^\]\r\n]*\]:[ \t]*)(?:<([^<>#\r\n]+)|((?:[^()<>\s#]|\([^()<>\s#]*\))+))",
    )
    .expect("the link pattern is a valid literal")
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
    Place::from_folder("", &format!("{to}.md")).written_from(folder_of(referrer))
}

/// `raw`, the text of the note that moves from `old_slug` to `new_slug`, with the links its body
/// writes from its own folder leading where they led. Code stays as it is.
pub fn keep_links_of_moved_note(raw: &str, old_slug: &str, new_slug: &str) -> String {
    let body_start = Document::from_text(raw).body_range().start;
    let (head, body) = raw.split_at_checked(body_start).unwrap_or((raw, ""));
    let note = MovedNote { old_slug, new_slug };
    let mut kept = String::with_capacity(raw.len());
    kept.push_str(head);
    let mut fences = CodeFences::default();
    for line in body.split_inclusive('\n') {
        if fences.read(line) != FencedLine::Outside {
            kept.push_str(line);
            continue;
        }
        let mut copied = 0;
        for text in outside_code_spans(line) {
            kept.push_str(line.get(copied..text.start).unwrap_or_default());
            kept.push_str(&note.keep_links(line.get(text.clone()).unwrap_or_default()));
            copied = text.end;
        }
        kept.push_str(line.get(copied..).unwrap_or_default());
    }
    kept
}

struct MovedNote<'a> {
    old_slug: &'a str,
    new_slug: &'a str,
}

impl MovedNote<'_> {
    fn keep_links<'t>(&self, text: &'t str) -> Cow<'t, str> {
        LINK_TARGET.replace_all(text, |captures: &Captures<'_>| {
            let part = |index| captures.get(index).map(|found| found.as_str());
            let before = part(1).unwrap_or_default();
            let after = captures
                .get(0)
                .and_then(|whole| text.get(whole.end()..))
                .and_then(|rest| rest.chars().next());
            let (bracket, target, is_whole) = match (part(2), part(3)) {
                (Some(target), _) => ("<", target, matches!(after, Some('>' | '#'))),
                (None, target) => (
                    "",
                    target.unwrap_or_default(),
                    after.is_none_or(|next| next == ')' || next == '#' || next.is_whitespace()),
                ),
            };
            let kept = self.kept_target(target).filter(|_| is_whole);
            format!("{before}{bracket}{}", kept.as_deref().unwrap_or(target))
        })
    }

    /// How the moved note writes `target`; `None` when it stays as written.
    fn kept_target(&self, target: &str) -> Option<String> {
        let (old_folder, new_folder) = (folder_of(self.old_slug), folder_of(self.new_slug));
        if !is_written_from(old_folder, target) {
            return None;
        }
        let leads_to = Place::from_folder(old_folder, target);
        if leads_to.is_note(self.old_slug) {
            return Some(relative_link(self.new_slug, self.new_slug));
        }
        if old_folder == new_folder {
            return None;
        }
        let kept = leads_to.written_from(new_folder);
        let names_a_folder = target.ends_with('/');
        Some(if names_a_folder { kept + "/" } else { kept })
    }
}

/// Whether `target` is read from the `folder` of the note that holds it. A path of folders with no
/// leading dot is not, below the vault's root: an agent writes a slug that way.
fn is_written_from(folder: &str, target: &str) -> bool {
    let first = target.split('/').next().unwrap_or_default();
    let is_address = first.is_empty() || first.contains(':');
    let is_file_name = !target.contains('/') && has_extension(target);
    !is_address && (folder.is_empty() || first == "." || first == ".." || is_file_name)
}

fn has_extension(name: &str) -> bool {
    Path::new(name).extension().is_some()
}

/// A file or folder, named from the vault's root. It may stand beside the vault, as the code does.
struct Place<'a> {
    folders_above_root: usize,
    names: Vec<&'a str>,
}

impl<'a> Place<'a> {
    fn from_folder(folder: &'a str, target: &'a str) -> Self {
        let mut place = Self {
            folders_above_root: 0,
            names: Vec::new(),
        };
        for name in folder.split('/').chain(target.split('/')) {
            match name {
                "" | "." => {}
                ".." => {
                    if place.names.pop().is_none() {
                        place.folders_above_root += 1;
                    }
                }
                name => place.names.push(name),
            }
        }
        place
    }

    fn is_note(&self, slug: &str) -> bool {
        self.folders_above_root == 0 && nfc(&self.names.join("/")) == nfc(&format!("{slug}.md"))
    }

    /// The path to it from `folder` of the vault. One that goes down starts with `./`, except in the
    /// root, so that no later reader takes it for a slug.
    fn written_from(&self, folder: &str) -> String {
        let from: Vec<&str> = folder.split('/').filter(|name| !name.is_empty()).collect();
        let shared = if self.folders_above_root > 0 {
            0
        } else {
            let pairs = from.iter().zip(&self.names);
            pairs.take_while(|(here, there)| here == there).count()
        };
        let ups = from.len() - shared + self.folders_above_root;
        let below = self.names.get(shared..).unwrap_or_default();
        let is_file_beside = matches!(below, [name] if has_extension(name));
        let start = if ups == 0 && !from.is_empty() && !is_file_beside {
            Some(".")
        } else {
            None
        };
        let steps = std::iter::repeat_n("..", ups).chain(below.iter().copied());
        let written: Vec<&str> = start.into_iter().chain(steps).collect();
        if written.is_empty() {
            ".".to_string()
        } else {
            written.join("/")
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn moved(body: &str, old_slug: &str, new_slug: &str) -> String {
        keep_links_of_moved_note(body, old_slug, new_slug)
    }

    #[test]
    fn a_note_moved_to_another_folder_still_links_where_it_did() {
        let body = "[Cart](../capabilities/cart.md#why) [Peer](peer.md) ![Plan](./plan.png)\n\
                    [Me](old.md) [[elements/peer]] [Slug](capabilities/cart.md) \
                    [Web](https://example.com/a.md) [Here](#top) [Code](../../../src/pay.rs#L3)\n";
        assert_eq!(
            moved(body, "elements/old", "domains/pay/new"),
            "[Cart](../../capabilities/cart.md#why) [Peer](../../elements/peer.md) \
             ![Plan](../../elements/plan.png)\n\
             [Me](new.md) [[elements/peer]] [Slug](capabilities/cart.md) \
             [Web](https://example.com/a.md) [Here](#top) [Code](../../../../src/pay.rs#L3)\n"
        );
    }

    #[test]
    fn a_link_to_a_folder_still_leads_to_that_folder() {
        assert_eq!(
            moved(
                "[Out](../../../) [Root](../) [Here](./) [Sub](./parts/)",
                "elements/a",
                "domains/pay/a"
            ),
            "[Out](../../../../) [Root](../../) [Here](../../elements/) \
             [Sub](../../elements/parts/)"
        );
        assert_eq!(moved("[Root](..)", "elements/a", "a"), "[Root](.)");
    }

    #[test]
    fn a_note_moved_there_and_back_links_as_before() {
        for (old, new, body) in [
            (
                "capabilities/cart",
                "cart",
                "[Pay](pay.md) [Shop](../shop.md)",
            ),
            (
                "shop",
                "projects/shop",
                "[Pay](domains/pay.md) ![Plan](plan.png)",
            ),
            ("a/x", "a/b/x", "[Deep](./b/c/deep.md) [Peer](peer.md)"),
        ] {
            let there = moved(body, old, new);
            assert_ne!(there, body);
            assert_eq!(moved(&there, new, old), body);
        }
    }

    #[test]
    fn a_link_with_a_title_brackets_or_a_definition_is_kept_too() {
        assert_eq!(
            moved(
                "[P](pay.md \"Pay\") [P](<my pay.md#a>) ![P](plan(1).png)\r\n[ref]: ../x.md 'X'\r\n\
                 [^1]: ../x.md stays\r\n",
                "elements/a",
                "a"
            ),
            "[P](elements/pay.md \"Pay\") [P](<elements/my pay.md#a>) ![P](elements/plan(1).png)\r\n\
             [ref]: x.md 'X'\r\n[^1]: ../x.md stays\r\n"
        );
    }

    #[test]
    fn code_shows_a_link_as_the_person_wrote_it() {
        assert_eq!(
            moved(
                "`[P](pay.md)` [`pay`](pay.md)\n```md\n[P](pay.md)\n```\n[P](pay.md)\n",
                "elements/a",
                "a"
            ),
            "`[P](pay.md)` [`pay`](elements/pay.md)\n```md\n[P](pay.md)\n```\n[P](elements/pay.md)\n"
        );
    }

    #[test]
    fn a_note_renamed_in_its_folder_changes_only_its_links_to_itself() {
        assert_eq!(
            moved(
                "[Me](./old.md#a) [Peer](./peer.md)",
                "elements/old",
                "elements/new"
            ),
            "[Me](new.md#a) [Peer](./peer.md)"
        );
    }
}
