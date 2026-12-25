//! The filter language of `query_concepts`: which nodes have or lack something, without a graph
//! query language. Paths, counts and aggregates have their own tools.
//!
//! ```text
//! filter    := or
//! or        := and ( 'OR' and )*
//! and       := atom ( 'AND' atom )*
//! atom      := 'NOT'? primary
//! primary   := '(' filter ')' | key '=' value | key '!=' value | 'has' '(' key ')'
//! ```
//!
//! Keywords are case-insensitive and `NOT` binds tighter than `AND`, which binds tighter than `OR`.
//! Equality keys are `kind`, `domain`, `slug`, `title` and `created_by`; `has(key)` takes any
//! relation key. Example: `(kind=domain OR kind=capability) AND has(elements)`.

use std::cell::Cell;
use std::fmt::Write as _;

use answer_format::whitespace::{is_whitespace, trim};

use crate::frontmatter::Value;
use crate::loaded_document::LoadedDocument;
use crate::matched_nodes::is_in_domain;
use crate::reference_index::ReferenceIndex;
use crate::schema::{GRAPH_ARRAY_KEYS, KNOWN_KINDS};

const EQUALITY_KEYS: [&str; 5] = ["kind", "domain", "slug", "title", "created_by"];

/// How deeply `NOT` and brackets may nest, and how many clauses a filter may hold. A filter is read
/// and tried by recursion, so a bound on both keeps a hostile one from using up the stack.
pub const MAX_NESTING: usize = 32;
pub const MAX_CLAUSES: usize = 256;

/// Why a filter was refused. The kinds are told apart so an agent that named a value the filter
/// does not allow is given what is allowed, one that wrote something unreadable is not, and one
/// that wrote more than the filter holds is told the bound.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum FilterError {
    /// A key or kind outside what the filter allows.
    NotAllowed {
        what: &'static str,
        received: String,
        allowed: &'static [&'static str],
    },
    /// A filter nested deeper, or with more clauses, than [`MAX_NESTING`] and [`MAX_CLAUSES`].
    TooLarge(String),
    /// Anything else the reader could not read.
    Unreadable(String),
}

impl FilterError {
    fn unreadable(message: impl Into<String>) -> Self {
        Self::Unreadable(message.into())
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum Token {
    Open,
    Close,
    Comma,
    Equals,
    NotEquals,
    Quoted(String),
    Word(String),
    And,
    Or,
    Not,
    Has,
}

impl Token {
    /// The token's value as the message of an unexpected one names it.
    fn text(&self) -> &str {
        match self {
            Self::Open => "(",
            Self::Close => ")",
            Self::Comma => ",",
            Self::Equals => "=",
            Self::NotEquals => "!=",
            Self::Quoted(text) | Self::Word(text) => text,
            Self::And => "AND",
            Self::Or => "OR",
            Self::Not => "NOT",
            Self::Has => "has",
        }
    }
}

fn is_word_character(character: char) -> bool {
    character.is_ascii_alphanumeric()
        || matches!(character, '_' | '/' | '.' | '-')
        || ('\u{ac00}'..='\u{d7a3}').contains(&character)
}

fn tokenize(input: &str) -> Result<Vec<Token>, FilterError> {
    let characters: Vec<char> = input.chars().collect();
    // Positions are counted in UTF-16 units, as the messages always have.
    let mut units_before: Vec<usize> = Vec::with_capacity(characters.len() + 1);
    let mut total = 0;
    for character in &characters {
        units_before.push(total);
        total += character.len_utf16();
    }
    units_before.push(total);
    let position = |index: usize| units_before.get(index).copied().unwrap_or(total);
    let mut tokens = Vec::new();
    let mut index = 0;
    while let Some(&character) = characters.get(index) {
        match character {
            _ if is_whitespace(character) => index += 1,
            '(' => {
                tokens.push(Token::Open);
                index += 1;
            }
            ')' => {
                tokens.push(Token::Close);
                index += 1;
            }
            ',' => {
                tokens.push(Token::Comma);
                index += 1;
            }
            '=' => {
                tokens.push(Token::Equals);
                index += 1;
            }
            '!' if characters.get(index + 1) == Some(&'=') => {
                tokens.push(Token::NotEquals);
                index += 2;
            }
            '"' | '\'' => {
                let quote = character;
                let mut end = index + 1;
                let mut text = String::new();
                while let Some(&next) = characters.get(end) {
                    if next == quote {
                        break;
                    }
                    if next == '\\'
                        && let Some(&escaped) = characters.get(end + 1)
                    {
                        text.push(escaped);
                        end += 2;
                        continue;
                    }
                    text.push(next);
                    end += 1;
                }
                if end >= characters.len() {
                    return Err(FilterError::unreadable(format!(
                        "unterminated string at position {}",
                        position(index)
                    )));
                }
                tokens.push(Token::Quoted(text));
                index = end + 1;
            }
            _ => {
                let end = characters
                    .iter()
                    .enumerate()
                    .skip(index)
                    .find(|(_, candidate)| !is_word_character(**candidate))
                    .map_or(characters.len(), |(at, _)| at);
                if end == index {
                    return Err(FilterError::unreadable(format!(
                        "unexpected character {} at position {}",
                        answer_format::json::quote(&character.to_string()),
                        position(index)
                    )));
                }
                let word: String = characters
                    .get(index..end)
                    .unwrap_or_default()
                    .iter()
                    .collect();
                tokens.push(match word.to_uppercase().as_str() {
                    "AND" => Token::And,
                    "OR" => Token::Or,
                    "NOT" => Token::Not,
                    "HAS" => Token::Has,
                    _ => Token::Word(word),
                });
                index = end;
            }
        }
    }
    Ok(tokens)
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum Node {
    Or(Box<Self>, Box<Self>),
    And(Box<Self>, Box<Self>),
    Not(Box<Self>),
    Compare {
        key: String,
        equals: bool,
        value: String,
    },
    Has(String),
}

/// A filter read, ready to be tried against documents.
#[derive(Debug, Clone)]
pub struct QueryFilter {
    root: Node,
}

fn is_key(text: &str) -> bool {
    let mut characters = text.chars();
    characters
        .next()
        .is_some_and(|first| first.is_ascii_alphabetic() || first == '_')
        && characters.all(|character| character.is_ascii_alphanumeric() || character == '_')
}

struct Reader {
    tokens: Vec<Token>,
    clauses: Cell<usize>,
}

impl Reader {
    fn at(&self, position: usize) -> Option<&Token> {
        self.tokens.get(position)
    }

    fn or(&self, position: usize, depth: usize) -> Result<(Node, usize), FilterError> {
        let (mut left, mut next) = self.and(position, depth)?;
        while self.at(next) == Some(&Token::Or) {
            let (right, after) = self.and(next + 1, depth)?;
            left = Node::Or(Box::new(left), Box::new(right));
            next = after;
        }
        Ok((left, next))
    }

    fn and(&self, position: usize, depth: usize) -> Result<(Node, usize), FilterError> {
        let (mut left, mut next) = self.atom(position, depth)?;
        while self.at(next) == Some(&Token::And) {
            let (right, after) = self.atom(next + 1, depth)?;
            left = Node::And(Box::new(left), Box::new(right));
            next = after;
        }
        Ok((left, next))
    }

    fn atom(&self, position: usize, depth: usize) -> Result<(Node, usize), FilterError> {
        match self.at(position) {
            None => Err(FilterError::unreadable("unexpected end of filter")),
            Some(Token::Not) => {
                let (node, next) = self.atom(position + 1, Self::deeper(depth)?)?;
                Ok((Node::Not(Box::new(node)), next))
            }
            Some(_) => self.primary(position, depth),
        }
    }

    fn deeper(depth: usize) -> Result<usize, FilterError> {
        if depth >= MAX_NESTING {
            return Err(FilterError::TooLarge(format!(
                "filter nests NOT and brackets more than {MAX_NESTING} levels deep."
            )));
        }
        Ok(depth + 1)
    }

    fn clause(&self) -> Result<(), FilterError> {
        let clauses = self.clauses.get() + 1;
        if clauses > MAX_CLAUSES {
            return Err(FilterError::TooLarge(format!(
                "filter holds more than {MAX_CLAUSES} clauses."
            )));
        }
        self.clauses.set(clauses);
        Ok(())
    }

    fn primary(&self, position: usize, depth: usize) -> Result<(Node, usize), FilterError> {
        let Some(token) = self.at(position) else {
            return Err(FilterError::unreadable("unexpected end of filter"));
        };
        match token {
            Token::Open => {
                let (node, next) = self.or(position + 1, Self::deeper(depth)?)?;
                if self.at(next) != Some(&Token::Close) {
                    return Err(FilterError::unreadable("expected `)` to close group"));
                }
                Ok((node, next + 1))
            }
            Token::Has => {
                self.clause()?;
                self.has(position)
            }
            Token::Word(key) => {
                self.clause()?;
                self.comparison(key, position)
            }
            other => Err(FilterError::unreadable(format!(
                "unexpected token: {}",
                other.text()
            ))),
        }
    }

    fn has(&self, position: usize) -> Result<(Node, usize), FilterError> {
        if self.at(position + 1) != Some(&Token::Open) {
            return Err(FilterError::unreadable("expected `(` after has"));
        }
        let Some(Token::Word(key)) = self.at(position + 2) else {
            return Err(FilterError::unreadable("expected key inside has(...)"));
        };
        if self.at(position + 3) != Some(&Token::Close) {
            return Err(FilterError::unreadable("expected `)` to close has(...)"));
        }
        if !is_key(key) {
            return Err(FilterError::unreadable(format!("invalid key: {key}")));
        }
        let canonical = if key == "depends_on" {
            "dependencies"
        } else {
            key.as_str()
        };
        if !GRAPH_ARRAY_KEYS.contains(&key.as_str()) && !GRAPH_ARRAY_KEYS.contains(&canonical) {
            return Err(FilterError::NotAllowed {
                what: "has key",
                received: key.clone(),
                allowed: &GRAPH_ARRAY_KEYS,
            });
        }
        Ok((Node::Has(canonical.to_string()), position + 4))
    }

    fn comparison(&self, key: &str, position: usize) -> Result<(Node, usize), FilterError> {
        if !is_key(key) {
            return Err(FilterError::unreadable(format!("invalid key: {key}")));
        }
        if !EQUALITY_KEYS.contains(&key) {
            return Err(FilterError::NotAllowed {
                what: "key",
                received: key.to_string(),
                allowed: &EQUALITY_KEYS,
            });
        }
        let equals = match self.at(position + 1) {
            Some(Token::Equals) => true,
            Some(Token::NotEquals) => false,
            _ => {
                return Err(FilterError::unreadable(format!(
                    "expected = or != after key {key}"
                )));
            }
        };
        let operator = if equals { "=" } else { "!=" };
        let Some(Token::Word(value) | Token::Quoted(value)) = self.at(position + 2) else {
            return Err(FilterError::unreadable(format!(
                "expected value after {key} {operator}"
            )));
        };
        if key == "kind" && !KNOWN_KINDS.contains(&value.to_lowercase().as_str()) {
            return Err(FilterError::NotAllowed {
                what: "kind",
                received: value.clone(),
                allowed: &KNOWN_KINDS,
            });
        }
        Ok((
            Node::Compare {
                key: key.to_string(),
                equals,
                value: value.clone(),
            },
            position + 3,
        ))
    }
}

impl QueryFilter {
    pub fn parse(input: &str) -> Result<Self, FilterError> {
        let trimmed = trim(input);
        if trimmed.is_empty() {
            return Err(FilterError::unreadable("filter is empty"));
        }
        let reader = Reader {
            tokens: tokenize(trimmed)?,
            clauses: Cell::new(0),
        };
        let (root, next) = reader.or(0, 0)?;
        if let Some(token) = reader.at(next) {
            return Err(FilterError::unreadable(format!(
                "unexpected token at position {next}: {}",
                token.text()
            )));
        }
        Ok(Self { root })
    }

    /// `index` reads a domain in any form that names it.
    pub fn matches(&self, document: &LoadedDocument, index: &ReferenceIndex<'_>) -> bool {
        evaluate(&self.root, document, index)
    }

    /// The values the filter asks `key` to equal, in the order written. A comparison under a `NOT`
    /// counts as the opposite one, so `NOT kind!=a` asks for `a` and `NOT kind=a` asks for nothing.
    pub fn required_values(&self, key: &str) -> Vec<&str> {
        let mut found = Vec::new();
        collect_required(&self.root, key, true, &mut found);
        found
    }

    /// The filter as it was read, fully bracketed.
    pub fn represented(&self) -> String {
        let mut text = String::new();
        write_node(&self.root, &mut text);
        text
    }
}

fn collect_required<'a>(node: &'a Node, key: &str, positive: bool, found: &mut Vec<&'a str>) {
    match node {
        Node::Or(left, right) | Node::And(left, right) => {
            collect_required(left, key, positive, found);
            collect_required(right, key, positive, found);
        }
        Node::Not(child) => collect_required(child, key, !positive, found),
        Node::Compare {
            key: compared,
            equals,
            value,
        } if compared == key && *equals == positive => found.push(value),
        Node::Compare { .. } | Node::Has(_) => {}
    }
}

fn write_node(node: &Node, text: &mut String) {
    match node {
        Node::Or(left, right) => write_logical(left, "OR", right, text),
        Node::And(left, right) => write_logical(left, "AND", right, text),
        Node::Not(child) => {
            text.push_str("NOT ");
            write_node(child, text);
        }
        Node::Compare { key, equals, value } => {
            let _ = write!(text, "{key} {} {value}", if *equals { "=" } else { "!=" });
        }
        Node::Has(key) => {
            let _ = write!(text, "has({key})");
        }
    }
}

fn write_logical(left: &Node, operator: &str, right: &Node, text: &mut String) {
    text.push('(');
    write_node(left, text);
    let _ = write!(text, " {operator} ");
    write_node(right, text);
    text.push(')');
}

/// The one rule every equality key of a filter compares by, in an agent's filter and in the
/// palette's (`name_match::narrowing`): the written value and the asked one, ignoring case.
pub fn value_equals(written: &str, asked: &str) -> bool {
    written.to_lowercase() == asked.to_lowercase()
}

/// Whether a concept of kind `written` is of kind `asked`.
pub fn kind_is(written: &str, asked: &str) -> bool {
    value_equals(written, asked)
}

/// Who a `created_by` value says wrote a concept, as the palette's Created by filter groups it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum CreatedBy {
    /// `agent:<name>`.
    Agent,
    /// `human`.
    Person,
    /// Absent, empty, or any other value: nothing says who.
    Unknown,
}

impl CreatedBy {
    pub const ALL: [Self; 3] = [Self::Agent, Self::Person, Self::Unknown];

    /// The class of a trimmed `created_by` value; the prefix and `human` compare as an agent's
    /// `created_by=` filter does, ignoring case.
    pub fn of(written: Option<&str>) -> Self {
        let Some(written) = written.map(trim).filter(|written| !written.is_empty()) else {
            return Self::Unknown;
        };
        let prefix = written.get(..AGENT_PREFIX.len());
        if prefix.is_some_and(|prefix| value_equals(prefix, AGENT_PREFIX)) {
            Self::Agent
        } else if value_equals(written, HUMAN) {
            Self::Person
        } else {
            Self::Unknown
        }
    }
}

const AGENT_PREFIX: &str = "agent:";
const HUMAN: &str = "human";

/// Whether a `created_by` value is the one an agent's filter names; [`CreatedBy::of`] groups the
/// same values the same way.
pub fn created_by_is(written: &str, asked: &str) -> bool {
    value_equals(written, asked)
}

fn evaluate(node: &Node, document: &LoadedDocument, index: &ReferenceIndex<'_>) -> bool {
    match node {
        Node::And(left, right) => {
            evaluate(left, document, index) && evaluate(right, document, index)
        }
        Node::Or(left, right) => {
            evaluate(left, document, index) || evaluate(right, document, index)
        }
        Node::Not(child) => !evaluate(child, document, index),
        Node::Compare { key, equals, value } => {
            let actual = match key.as_str() {
                "slug" => document.slug().to_string(),
                _ => document
                    .frontmatter()
                    .get(key)
                    .map_or_default(Value::display_text),
            };
            let same = match key.as_str() {
                "kind" => kind_is(&actual, value),
                "created_by" => created_by_is(&actual, value),
                "domain" => value_equals(&actual, value) || is_in_domain(document, value, index),
                _ => value_equals(&actual, value),
            };
            same == *equals
        }
        Node::Has(key) => {
            let holds = |key: &str| match document.frontmatter().get(key) {
                Some(Value::List(items)) => !items.is_empty(),
                Some(Value::Text(text)) => !trim(text).is_empty(),
                Some(_) => true,
                None => false,
            };
            holds(key) || (key == "dependencies" && holds("depends_on"))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn too_large(input: &str) -> bool {
        matches!(QueryFilter::parse(input), Err(FilterError::TooLarge(_)))
    }

    #[test]
    fn a_hundred_thousand_nots_or_clauses_are_refused_not_recursed_into() {
        assert!(too_large(&format!("{}kind=domain", "NOT ".repeat(100_000))));
        assert!(too_large(&vec!["kind=domain"; 100_000].join(" AND ")));
        assert!(too_large(&vec!["kind=domain"; 100_000].join(" OR ")));
        assert!(too_large(&format!(
            "{}kind=domain{}",
            "(".repeat(100_000),
            ")".repeat(100_000)
        )));
    }

    #[test]
    fn the_bounds_are_exact() {
        let nots = |count: usize| format!("{}kind=domain", "NOT ".repeat(count));
        assert!(QueryFilter::parse(&nots(MAX_NESTING)).is_ok());
        assert!(too_large(&nots(MAX_NESTING + 1)));
        let clauses = |count: usize| vec!["kind=domain"; count].join(" AND ");
        let widest = QueryFilter::parse(&clauses(MAX_CLAUSES)).expect("the widest filter is read");
        assert_eq!(widest.represented().matches("kind").count(), MAX_CLAUSES);
        assert!(too_large(&clauses(MAX_CLAUSES + 1)));
    }

    #[test]
    fn the_values_a_filter_requires_are_read_from_its_parse() {
        let required = |text: &str, key: &str| -> Vec<String> {
            QueryFilter::parse(text)
                .expect("the filter is read")
                .required_values(key)
                .into_iter()
                .map(str::to_string)
                .collect()
        };
        assert_eq!(
            required("domain=domains/\u{ac01}\u{ae30} AND kind=domain", "domain"),
            ["domains/\u{ac01}\u{ae30}"]
        );
        // A name inside a quoted title is a title, not a kind.
        assert_eq!(
            required("title=\"kind=widget\" AND kind=domain", "kind"),
            ["domain"]
        );
        assert!(required("NOT kind=domain", "kind").is_empty());
        assert_eq!(
            required("NOT kind!=domain OR kind=element", "kind"),
            ["domain", "element"]
        );
    }

    #[test]
    fn created_by_groups_an_agent_a_person_and_everything_else() {
        for (written, class) in [
            (Some("agent:claude"), CreatedBy::Agent),
            (Some(" Agent:codex "), CreatedBy::Agent),
            (Some("human"), CreatedBy::Person),
            (Some("HUMAN"), CreatedBy::Person),
            (Some("dana"), CreatedBy::Unknown),
            (Some("agent"), CreatedBy::Unknown),
            (Some("  "), CreatedBy::Unknown),
            (None, CreatedBy::Unknown),
        ] {
            assert_eq!(CreatedBy::of(written), class, "{written:?}");
        }
        // An agent's filter names one value; the class holds every value it would name an agent by.
        assert!(created_by_is("agent:claude", "AGENT:Claude"));
        assert!(kind_is("Capability", "capability"));
    }

    #[test]
    fn an_empty_dependencies_list_hides_no_older_depends_on() {
        let folder = tempfile::tempdir().expect("folder");
        for (name, lists) in [
            ("older", "dependencies: []\ndepends_on: [b]\n"),
            ("neither", "dependencies: []\ndepends_on: []\n"),
        ] {
            let text = format!("---\nkind: element\n{lists}---\n");
            std::fs::write(folder.path().join(format!("{name}.md")), text).expect("a note");
        }
        let root = confined_files::VaultRoot::open(folder.path()).expect("the vault");
        let vault = crate::LoadedVault::load(&root, &crate::DocumentCache::new()).expect("read");
        let index = ReferenceIndex::new(vault.documents());
        for key in ["dependencies", "depends_on"] {
            let filter = QueryFilter::parse(&format!("has({key})")).expect("a filter");
            let kept = vault.documents().iter();
            let kept: Vec<&str> = kept
                .filter(|document| filter.matches(document, &index))
                .map(LoadedDocument::slug)
                .collect();
            assert_eq!(kept, ["older"], "{key}");
        }
    }

    #[test]
    fn a_filter_that_is_merely_wrong_is_still_unreadable_not_too_large() {
        assert!(matches!(
            QueryFilter::parse("NOT NOT"),
            Err(FilterError::Unreadable(_))
        ));
    }
}
