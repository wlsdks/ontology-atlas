//! The one rule for matching a node by name on every search surface: "type what you see and it is
//! found". Every display name widens a match on the title and never replaces it.

use std::collections::HashSet;

use crate::hangul::{
    HangulMatchRange, chosung_key, contains_hangul, find_typed_syllables, is_chosung_query,
};
use memchr::memmem::Finder;

use crate::text::{js_trim, nfc, normalize_for_match, utf16};

/// Strongest first; the palette's ladder follows this order.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum NameTier {
    Equals,
    Prefix,
    Includes,
    HangulPrefix,
    HangulIncludes,
}

impl NameTier {
    /// The palette score this tier earns, one ladder for concepts and projects.
    pub fn score(self) -> u8 {
        match self {
            Self::Equals => 7,
            Self::Prefix => 6,
            Self::Includes => 5,
            Self::HangulPrefix => 4,
            Self::HangulIncludes => 3,
        }
    }

    /// The name the app's TypeScript gives this tier.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Equals => "equals",
            Self::Prefix => "prefix",
            Self::Includes => "includes",
            Self::HangulPrefix => "hangul-prefix",
            Self::HangulIncludes => "hangul-includes",
        }
    }
}

/// The names one node answers to, prepared once so a keystroke prepares none of them: the title
/// first, then the display name, then every `display_<locale>`, duplicates after normalisation
/// dropped.
#[derive(Debug, Clone)]
pub struct NodeNames {
    /// Normalised names.
    names: Vec<String>,
    /// As written (trimmed), index for index: a result row shows the name that matched.
    raw: Vec<String>,
    /// The names reduced to syllable initials, spaces dropped.
    chosung: Vec<String>,
    /// The names as UTF-16 code units of their NFC form, what a syllable in progress is matched in;
    /// empty for a name without Hangul, which a Hangul query cannot match: Hangul has no case, so
    /// every Hangul unit of the query must meet a Hangul unit of the name.
    typed: Vec<Vec<u16>>,
    /// Whether the first name is the title: an empty title is dropped like any empty name.
    has_title: bool,
}

impl NodeNames {
    pub fn new<'a>(
        title: &'a str,
        display: Option<&'a str>,
        display_locales: impl IntoIterator<Item = &'a str>,
    ) -> Self {
        let mut names = Vec::new();
        let mut raw = Vec::new();
        let mut seen = HashSet::new();
        let candidates = std::iter::once(title).chain(display).chain(display_locales);
        let mut has_title = false;
        for (position, value) in candidates.enumerate() {
            if value.is_empty() {
                continue;
            }
            let key = normalize_for_match(value);
            if key.is_empty() || !seen.insert(key.clone()) {
                continue;
            }
            names.push(key);
            raw.push(js_trim(value).to_string());
            has_title |= position == 0;
        }
        let chosung = names.iter().map(|name| chosung_key(name)).collect();
        let typed = names
            .iter()
            .map(|name| {
                let name = nfc(name);
                if contains_hangul(&name) {
                    utf16(&name)
                } else {
                    Vec::new()
                }
            })
            .collect();
        Self {
            names,
            raw,
            chosung,
            typed,
            has_title,
        }
    }

    /// The slot whose name is written `raw` exactly.
    pub(crate) fn slot_written(&self, raw: &str) -> Option<usize> {
        self.raw.iter().position(|name| name == raw)
    }

    /// The name as written at `slot`, as `NameMatch::slot` gives it.
    pub fn raw(&self, slot: usize) -> &str {
        self.raw.get(slot).map(String::as_str).unwrap_or("")
    }

    /// The title as written, trimmed, if the node has one.
    pub(crate) fn title(&self) -> Option<&str> {
        self.raw
            .first()
            .filter(|_| self.has_title)
            .map(String::as_str)
    }

    /// Every name as written, the title first.
    pub(crate) fn written(&self) -> impl Iterator<Item = &str> {
        self.raw.iter().map(String::as_str)
    }

    /// The best match across every name, with the slot of the name that matched. O(k * |name| *
    /// |query|) for k names.
    pub fn find(&self, query: &NameQuery) -> Option<NameMatch> {
        if query.normalized.is_empty() {
            return None;
        }
        let mut best: Option<NameMatch> = None;
        let mut consider = |slot: usize, tier: NameTier| {
            if best.is_none_or(|held| tier < held.tier) {
                best = Some(NameMatch { slot, tier });
            }
        };
        for (slot, name) in self.names.iter().enumerate() {
            if *name == query.normalized {
                consider(slot, NameTier::Equals);
                break;
            }
            if name.starts_with(&query.normalized) {
                consider(slot, NameTier::Prefix);
                continue;
            }
            if query.is_in(name) {
                consider(slot, NameTier::Includes);
                continue;
            }
            match &query.hangul {
                HangulQuery::Initials(needle) => {
                    let initials = self.chosung.get(slot).map(String::as_str).unwrap_or("");
                    if initials.as_bytes().starts_with(needle.needle()) {
                        consider(slot, NameTier::HangulPrefix);
                    } else if needle.find(initials.as_bytes()).is_some() {
                        consider(slot, NameTier::HangulIncludes);
                    }
                }
                HangulQuery::Typed(needle) => {
                    let text = self.typed.get(slot).map(Vec::as_slice).unwrap_or(&[]);
                    if let Some(HangulMatchRange { start, .. }) = typed_match(text, needle) {
                        let tier = if start == 0 {
                            NameTier::HangulPrefix
                        } else {
                            NameTier::HangulIncludes
                        };
                        consider(slot, tier);
                    }
                }
                HangulQuery::None => {}
            }
        }
        best
    }
}

/// `findHangulMatch` with both sides already in NFC; its chosung branch cannot run here, since a
/// chosung query takes the initials path.
fn typed_match(text: &[u16], needle: &[u16]) -> Option<HangulMatchRange> {
    if needle.is_empty() || text.is_empty() {
        return None;
    }
    find_typed_syllables(text, needle)
}

/// The best name of a node for a query: which name (`slot`, into the node's names) and how.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct NameMatch {
    pub slot: usize,
    pub tier: NameTier,
}

#[derive(Debug, Clone)]
enum HangulQuery {
    /// Initial consonants, spaces dropped.
    Initials(Box<Finder<'static>>),
    /// Hangul typed syllable by syllable, as NFC code units, trimmed.
    Typed(Vec<u16>),
    None,
}

/// A query prepared once per keystroke, with a substring searcher built for it once.
#[derive(Debug, Clone)]
pub struct NameQuery {
    normalized: String,
    hangul: HangulQuery,
    finder: Finder<'static>,
}

impl NameQuery {
    /// `normalized` is a `normalize_for_match` result.
    pub fn from_normalized(normalized: String) -> Self {
        let hangul = if is_chosung_query(&normalized) {
            HangulQuery::Initials(Box::new(
                Finder::new(normalized.replace(' ', "").as_bytes()).into_owned(),
            ))
        } else if contains_hangul(&normalized) {
            let needle = nfc(&normalized);
            let needle = js_trim(&needle);
            if contains_hangul(needle) {
                HangulQuery::Typed(utf16(needle))
            } else {
                HangulQuery::None
            }
        } else {
            HangulQuery::None
        };
        let finder = Finder::new(normalized.as_bytes()).into_owned();
        Self {
            normalized,
            hangul,
            finder,
        }
    }

    /// Whether `text` contains the normalised query, as `includes` answers for valid strings.
    pub fn is_in(&self, text: &str) -> bool {
        self.finder.find(text.as_bytes()).is_some()
    }

    pub fn new(query: &str) -> Self {
        Self::from_normalized(normalize_for_match(query))
    }

    pub fn normalized(&self) -> &str {
        &self.normalized
    }
}

/// The part of an id a query may match: only the slug, since every element carries the kind
/// prefix. A query with a colon matches the whole id.
pub fn id_search_text<'a>(id: &'a str, normalized_query: &str) -> Option<&'a str> {
    if normalized_query.contains(':') {
        return Some(id);
    }
    match id.split_once(':') {
        None => Some(id),
        Some((_, "")) => None,
        Some((_, slug)) => Some(slug),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tier(names: &NodeNames, query: &str) -> Option<(String, &'static str)> {
        names
            .find(&NameQuery::new(query))
            .map(|found| (names.raw(found.slot).to_string(), found.tier.as_str()))
    }

    #[test]
    fn the_strongest_tier_across_every_name_wins() {
        let names = NodeNames::new(" Order Flow ", Some("Order"), ["Flow of orders"]);
        assert_eq!(tier(&names, "order"), Some(("Order".into(), "equals")));
        assert_eq!(
            tier(&names, "flow"),
            Some(("Flow of orders".into(), "prefix"))
        );
        assert_eq!(
            tier(&names, "der fl"),
            Some(("Order Flow".into(), "includes"))
        );
        assert_eq!(tier(&names, ""), None);
    }

    #[test]
    fn a_duplicate_display_name_is_one_name() {
        let names = NodeNames::new("Order", Some(" order "), ["", "ORDER"]);
        assert_eq!(names.names.len(), 1);
    }

    #[test]
    fn hangul_initials_and_typing_rank_below_literal_matches() {
        // "hanguk eo" (Korean language).
        let names = NodeNames::new("\u{d55c}\u{ad6d} \u{c5b4}", None, []);
        assert_eq!(
            tier(&names, "\u{314e}\u{3131}").map(|(_, tier)| tier),
            Some("hangul-prefix")
        );
        assert_eq!(
            tier(&names, "\u{3131}\u{3147}").map(|(_, tier)| tier),
            Some("hangul-includes")
        );
        assert_eq!(
            tier(&names, "\u{d55c}\u{ad6c}").map(|(_, tier)| tier),
            Some("hangul-prefix")
        );
    }

    #[test]
    fn an_id_matches_by_its_slug_unless_the_query_has_a_colon() {
        assert_eq!(id_search_text("capability:order", "ord"), Some("order"));
        assert_eq!(
            id_search_text("capability:order", "y:o"),
            Some("capability:order")
        );
        assert_eq!(id_search_text("capability:", "x"), None);
        assert_eq!(id_search_text("plain", "x"), Some("plain"));
    }
}
