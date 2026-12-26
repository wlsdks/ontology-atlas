//! The paths and texts a module spells, macros and attributes included.

use proc_macro2::{Delimiter, TokenStream, TokenTree};
use quote::ToTokens;

use crate::marks::text_of;
use crate::shipped_source::Module;

/// What one module spells. A path is its parts as written, a group of a `use` line spread out.
#[derive(Debug, Default)]
pub struct Words {
    pub paths: Vec<Vec<String>>,
    pub texts: Vec<String>,
    /// What stands in the brackets of each `name!`.
    pub macros: Vec<(String, TokenStream)>,
    /// Each path a `use` takes under another name (`use a::b as c`) or whole (`use a::b::*`), a
    /// `self` in braces standing for its module.
    pub renamed: Vec<Vec<String>>,
}

pub fn of(module: &Module) -> Words {
    let mut words = Words::default();
    for item in &module.items {
        words.read(item.to_token_stream());
    }
    words
}

/// The paths one item or one function spells.
pub fn spelled_in(item: &impl ToTokens) -> Vec<Vec<String>> {
    of_file(item.to_token_stream()).paths
}

/// What a file spells, its tests included.
pub fn of_file(file: TokenStream) -> Words {
    let mut words = Words::default();
    words.read(file);
    words
}

/// Each part of `tokens` between commas, as the path it starts with.
pub fn listed_paths(tokens: TokenStream) -> Vec<Vec<String>> {
    let trees: Vec<TokenTree> = tokens.into_iter().collect();
    trees
        .split(|tree| is_punct(tree, ','))
        .filter_map(|part| {
            let mut words = Words::default();
            let start = part
                .iter()
                .position(|tree| matches!(tree, TokenTree::Ident(_)))?;
            words.path_from(part, start, &[]);
            words.paths.into_iter().next()
        })
        .collect()
}

/// The names of `path`, in order.
pub fn parts_of(path: &syn::Path) -> Vec<String> {
    let parts = path.segments.iter();
    parts.map(|part| part.ident.to_string()).collect()
}

impl Words {
    fn read(&mut self, tokens: TokenStream) {
        let trees: Vec<TokenTree> = tokens.into_iter().collect();
        let mut at = 0;
        while let Some(tree) = trees.get(at) {
            at = match tree {
                // `use ::lamp::Lamp` is the path `lamp::Lamp`, which no word before it belongs to.
                TokenTree::Ident(word)
                    if is_keyword(word)
                        && trees.get(at + 1).is_some_and(|next| is_punct(next, ':')) =>
                {
                    at + 1
                }
                TokenTree::Ident(_) => {
                    let after = self.path_from(&trees, at, &[]);
                    if let [TokenTree::Ident(name), mark, TokenTree::Group(group), ..] =
                        trees.get(after - 1..).unwrap_or_default()
                        && is_punct(mark, '!')
                    {
                        self.macros.push((name.to_string(), group.stream()));
                    }
                    after
                }
                TokenTree::Group(group) => {
                    self.read(group.stream());
                    at + 1
                }
                TokenTree::Literal(literal) => {
                    self.texts.extend(text_of(literal));
                    at + 1
                }
                TokenTree::Punct(_) => at + 1,
            };
        }
    }

    /// Keeps the path that starts at `at`, after `before`, and says where the reading goes on.
    fn path_from(&mut self, trees: &[TokenTree], mut at: usize, before: &[String]) -> usize {
        let mut parts = before.to_vec();
        while let Some(TokenTree::Ident(name)) = trees.get(at) {
            parts.push(name.to_string());
            at += 1;
            let [colon, second, next, ..] = trees.get(at..).unwrap_or_default() else {
                break;
            };
            if !is_punct(colon, ':') || !is_punct(second, ':') {
                break;
            }
            if let TokenTree::Group(group) = next
                && group.delimiter() == Delimiter::Brace
            {
                let inner: Vec<TokenTree> = group.stream().into_iter().collect();
                for part in inner.split(|tree| is_punct(tree, ',')) {
                    self.path_from(part, 0, &parts);
                }
                return at + 3;
            }
            if !matches!(next, TokenTree::Ident(_)) {
                if is_punct(next, '*') {
                    self.renamed.push(parts.clone());
                }
                break;
            }
            at += 2;
        }
        if matches!(trees.get(at), Some(TokenTree::Ident(word)) if word == "as") {
            let named = parts.iter().filter(|part| *part != "self").cloned();
            self.renamed.push(named.collect());
        }
        if parts.len() > before.len() {
            self.paths.push(parts);
        }
        at
    }
}

/// A word that starts no path.
fn is_keyword(word: &proc_macro2::Ident) -> bool {
    let word = word.to_string();
    !matches!(word.as_str(), "crate" | "self" | "super" | "Self")
        && syn::parse_str::<syn::Ident>(&word).is_err()
}

pub fn is_punct(tree: &TokenTree, wanted: char) -> bool {
    matches!(tree, TokenTree::Punct(mark) if mark.as_char() == wanted)
}
