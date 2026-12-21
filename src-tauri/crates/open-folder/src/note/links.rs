//! The notes a body links to, by relative `.md` link and by wikilink.

use std::collections::HashSet;
use std::sync::Arc;

use answer_format::whitespace::trim;

/// Where wiki pages lie; a bare name inside it names a page in it.
const WIKI_PREFIX: &str = "wiki/";
/// A vault nested at `docs/ontology/` inside documentation that holds it.
const ONTOLOGY_PREFIX: &str = "ontology/";

/// The slugs `body` links to, each once in the order it first names them (every Markdown link,
/// then every wikilink), never `from` itself. O(body): one pass per link syntax.
pub(super) fn targets(body: &str, from: &str) -> Vec<Arc<str>> {
    let folder = from.rsplit_once('/').map_or("", |(folder, _)| folder);
    let mut seen: HashSet<Arc<str>> = HashSet::new();
    let mut targets = Vec::new();
    let mut add = |target: &str| {
        if !target.is_empty() && target != from && !seen.contains(target) {
            let target: Arc<str> = target.into();
            seen.insert(target.clone());
            targets.push(target);
        }
    };
    for address in markdown_link_addresses(body) {
        if let Some(slug) = slug_of_address(address, folder) {
            add(&slug);
        }
    }
    for name in wikilink_names(body) {
        let name = trim(name);
        // `[[src:sources/<path>#<anchor>]]` cites a source.
        if name.starts_with("src:") {
            continue;
        }
        let name = name.split('#').next().unwrap_or_default();
        if name.is_empty() {
            continue;
        }
        if from.starts_with(ONTOLOGY_PREFIX) && !name.starts_with(ONTOLOGY_PREFIX) {
            add(&format!("{ONTOLOGY_PREFIX}{name}"));
        } else if from.starts_with(WIKI_PREFIX) && !name.contains('/') {
            add(&format!("{WIKI_PREFIX}{name}"));
        } else {
            add(name);
        }
    }
    targets
}

/// The slug a relative link to a `.md` file names from `folder`; `None` for a web address, an
/// anchor and any other file.
fn slug_of_address(address: &str, folder: &str) -> Option<String> {
    let is_web = ["http://", "https://"].iter().any(|scheme| {
        address
            .get(..scheme.len())
            .is_some_and(|start| start.eq_ignore_ascii_case(scheme))
    });
    if address.starts_with('#') || is_web || !(address.ends_with(".md") || address.contains(".md#"))
    {
        return None;
    }
    let file = address.split('#').next().unwrap_or_default();
    let mut parts: Vec<&str> = Vec::new();
    for part in folder.split('/').chain(file.split('/')) {
        match part {
            "" | "." => {}
            ".." => {
                parts.pop();
            }
            _ => parts.push(part),
        }
    }
    let path = parts.join("/");
    Some(path.strip_suffix(".md").unwrap_or(&path).to_string())
}

/// What stands between the parentheses of each `[text](address)`.
fn markdown_link_addresses(body: &str) -> impl Iterator<Item = &str> {
    let mut rest = body;
    std::iter::from_fn(move || {
        loop {
            let (_, opened) = rest.split_once('[')?;
            let close = opened.find(']')?;
            let after = opened.get(close + 1..)?;
            // A `[` inside the brackets has the same `]`, so it fails with this one.
            let Some(address) = after.strip_prefix('(').filter(|_| close > 0) else {
                rest = opened.get(close..)?;
                continue;
            };
            let end = address.find(')')?;
            if end == 0 {
                rest = opened.get(close..)?;
                continue;
            }
            rest = address.get(end + 1..)?;
            return address.get(..end);
        }
    })
}

/// The name in each `[[name]]` and `[[name|shown]]`.
fn wikilink_names(body: &str) -> impl Iterator<Item = &str> {
    let mut rest = body;
    std::iter::from_fn(move || {
        loop {
            let (_, opened) = rest.split_once("[[")?;
            let close = opened.find(']')?;
            let inside = opened.get(..close)?;
            let (name, shown) = match inside.split_once('|') {
                Some((name, shown)) => (name, Some(shown)),
                None => (inside, None),
            };
            let closes = opened.get(close..)?.starts_with("]]");
            if closes && !name.is_empty() && shown != Some("") {
                rest = opened.get(close + 2..)?;
                return Some(name);
            }
            // A `[[` before the `]` or `|` ends at the same one, so it fails with this one; after
            // a `|` another may open.
            rest = match shown {
                Some(shown) => opened.get(close - shown.len()..)?,
                None => opened.get(close..)?,
            };
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_link_names_its_file_from_the_folder_of_the_note() {
        let body = "[a](b.md) [up](../x/y.md#part) [[name|shown]] [[name]] [[#part]] [[|x]] \
                    [web](HTTPS://a.b/c.md) [self](n.md) [pdf](a.pdf) []() [x]() ![i](b.md)";
        let targets: Vec<String> = targets(body, "notes/n")
            .iter()
            .map(ToString::to_string)
            .collect();
        assert_eq!(targets, ["notes/b", "x/y", "name"]);
    }

    #[test]
    fn a_name_inside_a_nested_vault_or_the_wiki_is_named_from_there() {
        let name = |from: &str, body: &str| targets(body, from).first().map(ToString::to_string);
        assert_eq!(name("ontology/a", "[[b]]").as_deref(), Some("ontology/b"));
        assert_eq!(name("wiki/a", "[[b]]").as_deref(), Some("wiki/b"));
        assert_eq!(name("wiki/a", "[[c/b]]").as_deref(), Some("c/b"));
        assert_eq!(name("a", "[[src:sources/p.pdf#1]]"), None);
    }

    #[test]
    fn an_unclosed_bracket_hides_no_link_after_it() {
        let found = |body: &str| targets(body, "a").join(" + ");
        assert_eq!(found("[[ open [[b]] [[c|d] [[e]]"), "open [[b + e");
        assert_eq!(found("[open [b](b.md) [c] (d.md) [e](e.md)"), "b + e");
        assert_eq!(found(&"[".repeat(200_000)), "");
    }
}
