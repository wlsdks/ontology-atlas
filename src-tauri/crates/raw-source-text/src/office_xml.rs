//! The XML parts of a DOCX or XLSX read as XML, with quick-xml's namespace-aware reader: an element
//! is known by its namespace and local name, so `<x:row>` from a writer that prefixes every name is
//! the row `<row>` is. A name bound to no namespace (a hand-made part that declares none) is read by
//! the prefix Office writes for it: `w:p`, `r:id`, a bare `row`.
//!
//! Text comes with its references decoded the way `decode_xml_text` decodes them, and CDATA as it
//! is written. No entity a file declares is ever expanded: a `&name;` that is not one of XML's five
//! stays as written, so a billion-laughs part is its own length of text.
//!
//! A hostile part costs its length times the declarations in scope, at most
//! `MAX_DECLARATIONS_IN_SCOPE`: the reader moves forward over a slice and never backs up, and finding
//! an element's namespace walks the declarations in scope. Reading stops at the first place the
//! part stops being XML, past `MAX_DEPTH` open elements or past that many declarations.

use std::ops::ControlFlow;

use quick_xml::NsReader;
use quick_xml::events::{BytesStart, Event};
use quick_xml::name::{NamespaceError, NamespaceResolver, QName, ResolveResult};

use crate::markup_scan::{decode_xml_text, reference_text};

/// The most elements open at once that a part is read through. Office nests a table cell in a
/// table in a paragraph a few dozen deep; quick-xml counts its scopes in a `u16`.
pub(crate) const MAX_DEPTH: usize = 512;

/// The most namespace declarations in scope at once. Word declares about forty on its root; at 128
/// a 60 MiB part of undeclared prefixes reads in about 3 s in a release build.
pub(crate) const MAX_DECLARATIONS_IN_SCOPE: usize = 128;

/// The namespaces this crate reads elements and attributes of, each with every URI that names it.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(crate) enum Vocabulary {
    /// WordprocessingML: `document.xml`.
    Word,
    /// SpreadsheetML: the workbook, its sheets and its shared strings.
    Sheet,
    /// The `r:id` a workbook's `<sheet>` names its part by.
    OfficeRelationships,
    /// A `.rels` part's `<Relationship>`.
    PackageRelationships,
}

const VOCABULARIES: [Vocabulary; 4] = [
    Vocabulary::Word,
    Vocabulary::Sheet,
    Vocabulary::OfficeRelationships,
    Vocabulary::PackageRelationships,
];

impl Vocabulary {
    /// The transitional URI Office writes, then the strict one.
    fn uris(self) -> &'static [&'static [u8]] {
        match self {
            Self::Word => &[
                b"http://schemas.openxmlformats.org/wordprocessingml/2006/main",
                b"http://purl.oclc.org/ooxml/wordprocessingml/main",
            ],
            Self::Sheet => &[
                b"http://schemas.openxmlformats.org/spreadsheetml/2006/main",
                b"http://purl.oclc.org/ooxml/spreadsheetml/main",
            ],
            Self::OfficeRelationships => &[
                b"http://schemas.openxmlformats.org/officeDocument/2006/relationships",
                b"http://purl.oclc.org/ooxml/officeDocument/relationships",
            ],
            Self::PackageRelationships => {
                &[b"http://schemas.openxmlformats.org/package/2006/relationships"]
            }
        }
    }

    /// The prefix a part that declares no namespace spells this one with.
    fn undeclared_prefix(self) -> Option<&'static [u8]> {
        match self {
            Self::Word => Some(b"w"),
            Self::OfficeRelationships => Some(b"r"),
            Self::Sheet | Self::PackageRelationships => None,
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Space {
    In(Vocabulary),
    /// Bound to a namespace this crate does not read.
    Other,
    /// Bound to no namespace: a bare name with no default namespace, or a prefix never declared.
    Undeclared,
}

/// An element's or attribute's name: its namespace, its prefix as written and its local name.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Name<'e> {
    space: Space,
    prefix: Option<&'e [u8]>,
    local: &'e [u8],
}

impl<'e> Name<'e> {
    fn resolved(name: QName<'e>, resolver: &NamespaceResolver, element: bool) -> Self {
        let (result, local) = resolver.resolve(name, element);
        let space = match result {
            ResolveResult::Bound(namespace) => VOCABULARIES
                .into_iter()
                .find(|vocabulary| vocabulary.uris().contains(&namespace.into_inner()))
                .map_or(Space::Other, Space::In),
            ResolveResult::Unbound | ResolveResult::Unknown(_) => Space::Undeclared,
        };
        Self {
            space,
            prefix: name.prefix().map(|prefix| prefix.into_inner()),
            local: local.into_inner(),
        }
    }

    /// Whether this is `local` of `vocabulary`.
    pub(crate) fn is(&self, vocabulary: Vocabulary, local: &str) -> bool {
        self.local == local.as_bytes()
            && match self.space {
                Space::In(found) => found == vocabulary,
                Space::Other => false,
                Space::Undeclared => self.prefix == vocabulary.undeclared_prefix(),
            }
    }
}

/// A start tag, `<name ...>` or `<name .../>`.
pub(crate) struct Tag<'e> {
    pub(crate) name: Name<'e>,
    start: &'e BytesStart<'e>,
    resolver: &'e NamespaceResolver,
}

impl Tag<'_> {
    /// The decoded value of the first attribute named `local`: in `vocabulary`, or with no prefix
    /// when `vocabulary` is `None`, the way an attribute of the element's own vocabulary is written.
    pub(crate) fn attribute(&self, vocabulary: Option<Vocabulary>, local: &str) -> Option<String> {
        self.start
            .attributes()
            .with_checks(false)
            .map_while(Result::ok)
            .find(|attribute| match vocabulary {
                None => {
                    attribute.key.prefix().is_none()
                        && attribute.key.local_name().into_inner() == local.as_bytes()
                }
                Some(vocabulary) => {
                    Name::resolved(attribute.key, self.resolver, false).is(vocabulary, local)
                }
            })
            .map(|attribute| decode_xml_text(std::str::from_utf8(&attribute.value).unwrap_or("")))
    }
}

/// What a part is read as, in document order.
pub(crate) enum Node<'e> {
    Open(Tag<'e>),
    /// `<name/>`: opened and closed at once.
    Empty(Tag<'e>),
    Close(Name<'e>),
    /// Character data, references decoded; one run of text may come as several pieces.
    Text(&'e str),
}

/// The namespace declarations `start` makes.
fn declarations(start: &BytesStart<'_>) -> usize {
    start
        .attributes()
        .with_checks(false)
        .map_while(Result::ok)
        .filter(|attribute| attribute.key.as_namespace_binding().is_some())
        .count()
}

/// Why a part of a DOCX or XLSX was not read to its end.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum StopReason {
    NotXml,
    TooDeep,
    TooManyDeclarations,
}

/// Where and why a part stopped being read.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct ReadStop {
    pub(crate) at_byte: u64,
    pub(crate) reason: StopReason,
}

/// The longest part path a note repeats; a longer one is named by its kind.
const SHOWN_PART_MAX_CHARS: usize = 128;

/// `part` in backticks when it is a plain path (at most [`SHOWN_PART_MAX_CHARS`] of letters,
/// digits, `_`, `.`, `/` and `-`), else `kind`: a path the file's author wrote never reaches the
/// reader of a note.
fn shown_part(part: &str, kind: &str) -> String {
    let plain = part.len() <= SHOWN_PART_MAX_CHARS
        && part
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'.' | b'/' | b'-'));
    if plain {
        format!("`{part}`")
    } else {
        kind.to_string()
    }
}

impl ReadStop {
    /// This stop in `part`, a part of the kind `kind` names.
    pub(crate) fn in_part(self, part: &str, kind: &str) -> PartStop {
        PartStop {
            part: shown_part(part, kind),
            at_byte: self.at_byte,
            reason: self.reason,
        }
    }
}

/// Where reading a part of a DOCX or XLSX stopped: the units hold none of its text past that point.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PartStop {
    /// The part's path in backticks when it is a plain path, else what kind of part it is.
    pub part: String,
    pub at_byte: u64,
    pub reason: StopReason,
}

impl PartStop {
    /// Why reading stopped, as a clause: `it is not well-formed XML there`.
    pub fn why(&self) -> String {
        match self.reason {
            StopReason::NotXml => "it is not well-formed XML there".to_string(),
            StopReason::TooDeep => format!("its elements nest deeper than {MAX_DEPTH}"),
            StopReason::TooManyDeclarations => {
                format!(
                    "it has more than {MAX_DECLARATIONS_IN_SCOPE} namespace declarations in scope"
                )
            }
        }
    }

    /// The note a reader of the units is told.
    pub(crate) fn note(&self) -> String {
        format!(
            "Reading {} stopped at byte {}: {}. Its text after that point is not in these units.",
            self.part,
            self.at_byte,
            self.why()
        )
    }
}

/// Where and why `error` stopped `reader`. A namespace error comes from the start tag just read,
/// after the parser's own error position was last set, so it is placed after that tag.
fn stop_at<R>(reader: &NsReader<R>, error: &quick_xml::Error) -> ReadStop {
    match error {
        quick_xml::Error::Namespace(NamespaceError::TooManyDeclarations(_)) => ReadStop {
            at_byte: reader.buffer_position(),
            reason: StopReason::TooManyDeclarations,
        },
        quick_xml::Error::Namespace(_) => ReadStop {
            at_byte: reader.buffer_position(),
            reason: StopReason::NotXml,
        },
        _ => ReadStop {
            at_byte: reader.error_position(),
            reason: StopReason::NotXml,
        },
    }
}

/// How a walk over a part ended.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Walked<B> {
    Whole,
    Broke(B),
    Stopped(ReadStop),
}

impl<B> Walked<B> {
    /// Where the part stopped being read, when it was not read to its end or to a break.
    pub(crate) fn stop(&self) -> Option<ReadStop> {
        match self {
            Self::Stopped(stop) => Some(*stop),
            Self::Whole | Self::Broke(_) => None,
        }
    }
}

/// Reads `xml` and hands each node to `visit` until `visit` breaks or the part ends. A part that
/// stops being XML, nests past `MAX_DEPTH` or declares past `MAX_DECLARATIONS_IN_SCOPE` is read up
/// to there, and the walk says where.
pub(crate) fn walk<B>(xml: &str, mut visit: impl FnMut(Node<'_>) -> ControlFlow<B>) -> Walked<B> {
    let mut reader = NsReader::from_str(xml);
    let config = reader.config_mut();
    config.check_end_names = false;
    config.allow_unmatched_ends = true;
    config.allow_dangling_amp = true;
    reader
        .resolver_mut()
        .set_max_declarations_per_element(MAX_DECLARATIONS_IN_SCOPE);
    // The declarations each open element made, innermost last.
    let mut open: Vec<usize> = Vec::new();
    let mut in_scope = 0_usize;
    let mut reference = String::new();
    loop {
        let event = match reader.read_event() {
            Ok(event) => event,
            Err(error) => return Walked::Stopped(stop_at(&reader, &error)),
        };
        let at_byte = reader.buffer_position();
        let resolver = reader.resolver();
        let flow = match &event {
            Event::Start(start) => {
                let declared = declarations(start);
                in_scope += declared;
                if open.len() >= MAX_DEPTH {
                    return Walked::Stopped(ReadStop {
                        at_byte,
                        reason: StopReason::TooDeep,
                    });
                }
                if in_scope > MAX_DECLARATIONS_IN_SCOPE {
                    return Walked::Stopped(ReadStop {
                        at_byte,
                        reason: StopReason::TooManyDeclarations,
                    });
                }
                open.push(declared);
                visit(Node::Open(Tag {
                    name: Name::resolved(start.name(), resolver, true),
                    start,
                    resolver,
                }))
            }
            Event::Empty(start) => {
                if in_scope + declarations(start) > MAX_DECLARATIONS_IN_SCOPE {
                    return Walked::Stopped(ReadStop {
                        at_byte,
                        reason: StopReason::TooManyDeclarations,
                    });
                }
                visit(Node::Empty(Tag {
                    name: Name::resolved(start.name(), resolver, true),
                    start,
                    resolver,
                }))
            }
            Event::End(end) => {
                in_scope -= open.pop().unwrap_or(0);
                visit(Node::Close(Name::resolved(end.name(), resolver, true)))
            }
            Event::Text(text) => match text.decode() {
                Ok(text) => visit(Node::Text(&text)),
                Err(_) => ControlFlow::Continue(()),
            },
            Event::CData(data) => match data.decode() {
                Ok(data) => visit(Node::Text(&data)),
                Err(_) => ControlFlow::Continue(()),
            },
            Event::GeneralRef(name) => {
                reference.clear();
                reference_text(std::str::from_utf8(name).unwrap_or(""), &mut reference);
                visit(Node::Text(&reference))
            }
            Event::Eof => return Walked::Whole,
            Event::Comment(_) | Event::Decl(_) | Event::PI(_) | Event::DocType(_) => {
                ControlFlow::Continue(())
            }
        };
        if let ControlFlow::Break(value) = flow {
            return Walked::Broke(value);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use proptest::prelude::*;

    const WORD: &str = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

    /// Every `local` element of `vocabulary` opened or empty, as `local`, and every text piece.
    fn read(xml: &str, vocabulary: Vocabulary, locals: &[&str]) -> Vec<String> {
        let mut seen = Vec::new();
        walk::<()>(xml, |node| {
            match node {
                Node::Open(tag) | Node::Empty(tag) => {
                    if let Some(local) = locals.iter().find(|local| tag.name.is(vocabulary, local))
                    {
                        seen.push(format!("<{local}>"));
                    }
                }
                Node::Text(text) => seen.push(text.to_string()),
                Node::Close(_) => {}
            }
            ControlFlow::Continue(())
        });
        seen
    }

    #[test]
    fn a_name_is_its_namespace_and_local_name_not_its_prefix() {
        let xml = format!(
            "<q:document xmlns:q=\"{WORD}\" xmlns:w=\"urn:other\"><q:p/><w:p/><p/></q:document>"
        );
        assert_eq!(read(&xml, Vocabulary::Word, &["p"]), ["<p>"]);
        let bare = format!("<document xmlns=\"{WORD}\"><p/></document>");
        assert_eq!(read(&bare, Vocabulary::Word, &["p"]), ["<p>"]);
        // A part that declares nothing is read by the prefix Office writes.
        assert_eq!(read("<w:p/><p/>", Vocabulary::Word, &["p"]), ["<p>"]);
        assert_eq!(read("<w:p/><p/>", Vocabulary::Sheet, &["p"]), ["<p>"]);
    }

    #[test]
    fn references_and_cdata_come_through_and_no_declared_entity_is_expanded() {
        let xml = concat!(
            "<!DOCTYPE t [<!ENTITY a \"aaaaaaaaaa\"><!ENTITY b \"&a;&a;&a;&a;\">]>",
            "<t>&amp; &#x41;&#66; &#x110000; &b; &nbsp; & alone<![CDATA[<raw> &amp;]]></t>"
        );
        let text: String = read(xml, Vocabulary::Sheet, &[]).concat();
        assert_eq!(text, "& AB &#x110000; &b; &nbsp; & alone<raw> &amp;");
    }

    #[test]
    fn an_attribute_is_found_by_namespace_and_decoded() {
        let xml =
            format!("<x:s xmlns:x=\"{WORD}\" val=\"bare\" x:val=\"a &amp; b\" other:val=\"no\"/>");
        let mut values = Vec::new();
        walk::<()>(&xml, |node| {
            if let Node::Empty(tag) = node {
                values.push(tag.attribute(Some(Vocabulary::Word), "val"));
                values.push(tag.attribute(None, "val"));
                values.push(tag.attribute(None, "missing"));
            }
            ControlFlow::Continue(())
        });
        assert_eq!(
            values,
            [Some("a & b".to_string()), Some("bare".to_string()), None]
        );
    }

    #[test]
    fn nesting_past_the_depth_bound_stops_the_read_without_failing() {
        let depth = 70_000;
        let xml = format!(
            "{}<w:t>deep</w:t>{}",
            "<a>".repeat(depth),
            "</a>".repeat(depth)
        );
        assert!(read(&xml, Vocabulary::Word, &["t"]).is_empty());
        let shallow = format!(
            "{}<w:t>ok</w:t>{}",
            "<a>".repeat(MAX_DEPTH - 1),
            "</a>".repeat(MAX_DEPTH - 1)
        );
        assert_eq!(read(&shallow, Vocabulary::Word, &["t"]), ["<t>", "ok"]);
    }

    #[test]
    fn declarations_past_the_bound_in_scope_stop_the_read() {
        let one_each = |count: usize| {
            let open: String = (0..count)
                .map(|index| format!("<e xmlns:p{index}=\"urn:{index}\">"))
                .collect();
            format!("{open}<w:t>x</w:t>")
        };
        assert_eq!(
            read(
                &one_each(MAX_DECLARATIONS_IN_SCOPE),
                Vocabulary::Word,
                &["t"]
            ),
            ["<t>", "x"]
        );
        assert!(
            read(
                &one_each(MAX_DECLARATIONS_IN_SCOPE + 1),
                Vocabulary::Word,
                &["t"]
            )
            .is_empty()
        );
        // Declarations go out of scope with their element.
        let siblings: String = (0..MAX_DECLARATIONS_IN_SCOPE * 4)
            .map(|index| format!("<e xmlns:p{index}=\"urn:{index}\"/>"))
            .collect();
        assert_eq!(
            read(&format!("{siblings}<w:t>x</w:t>"), Vocabulary::Word, &["t"]),
            ["<t>", "x"]
        );
    }

    #[test]
    fn a_huge_attribute_is_one_pass() {
        let xml = format!("<w:t v=\"{}\">after</w:t>", "a".repeat(8 * 1024 * 1024));
        assert_eq!(read(&xml, Vocabulary::Word, &["t"]), ["<t>", "after"]);
    }

    /// Text made of the pieces a hostile part is made of: tags opened and never closed, references
    /// cut short, CDATA cut short, declarations, quotes and multi-byte characters.
    fn markup() -> impl Strategy<Value = String> {
        proptest::collection::vec(
            prop_oneof![
                Just("<w:p>"),
                Just("</w:p>"),
                Just("<x:c xmlns:x=\"urn:x\">"),
                Just("<c r=\"A1\""),
                Just("</c>"),
                Just("<![CDATA["),
                Just("]]>"),
                Just("<!--"),
                Just("&amp;"),
                Just("&#x"),
                Just("&#99999999;"),
                Just("&"),
                Just(";"),
                Just("<"),
                Just(">"),
                Just("/"),
                Just("\""),
                Just(" "),
                Just("\u{e9}"),
                Just("\u{1f600}"),
                Just("x"),
            ],
            0..60,
        )
        .prop_map(|pieces| pieces.concat())
    }

    proptest! {
        #[test]
        fn any_markup_is_read_to_an_end_and_its_text_never_grows(xml in markup()) {
            let text: usize = read(&xml, Vocabulary::Word, &[]).iter().map(String::len).sum();
            prop_assert!(text <= xml.len());
        }
    }
}
