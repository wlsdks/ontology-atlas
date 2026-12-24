//! The paths and texts a module spells, macros and attributes included.

use proc_macro2::{Delimiter, TokenStream, TokenTree};
use quote::ToTokens;

use crate::shipped_source::Module;

/// What one module spells. A path is its parts as written, a group of a `use` line spread out.
#[derive(Debug, Default)]
pub struct Words {
    pub paths: Vec<Vec<String>>,
    pub texts: Vec<String>,
    /// What stands in the brackets of each `name!`.
    pub macros: Vec<(String, TokenStream)>,
    /// Each path a `use` takes under another name (`use a::b as c`) or whole (`use a::b::*`).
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
    let mut words = Words::default();
    words.read(item.to_token_stream());
    words.paths
}

/// The paths of a file, its tests included.
pub fn paths_of(file: &syn::File) -> Vec<Vec<String>> {
    spelled_in(file)
}

/// The paths a file takes under another name or whole, a `self` in braces standing for its module.
pub fn renamed_in(file: &syn::File) -> Vec<Vec<String>> {
    let mut words = Words::default();
    words.read(file.to_token_stream());
    words.renamed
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
                    if let Ok(text) = syn::parse_str::<syn::LitStr>(&literal.to_string()) {
                        self.texts.push(text.value());
                    }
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

pub fn is_punct(tree: &TokenTree, wanted: char) -> bool {
    matches!(tree, TokenTree::Punct(mark) if mark.as_char() == wanted)
}
