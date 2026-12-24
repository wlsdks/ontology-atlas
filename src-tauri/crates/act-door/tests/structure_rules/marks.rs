//! What a file of Rust marks, read from its tokens, so that what stands in a macro counts too.

use proc_macro2::{Delimiter, TokenStream, TokenTree};
use quote::ToTokens;

use crate::words::is_punct;

#[derive(Debug, Default)]
pub struct Marks {
    /// What stands between the brackets of each attribute.
    pub attributes: Vec<TokenStream>,
    pub calls: Vec<Call>,
    /// `const NAME: &str = "text"`.
    pub constants: Vec<(String, String)>,
    /// The keyword and the name of each type and trait.
    pub types: Vec<(String, String)>,
    /// The functions a test attribute stands on.
    pub tests: Vec<String>,
}

/// `path(arguments)`, a method by its bare name and a macro with its `!`.
#[derive(Debug)]
pub struct Call {
    pub path: Vec<String>,
    pub arguments: Vec<TokenStream>,
}

pub fn of(code: &impl ToTokens) -> Marks {
    let mut marks = Marks::default();
    marks.read(code.to_token_stream());
    marks
}

impl Marks {
    fn read(&mut self, tokens: TokenStream) {
        let trees: Vec<TokenTree> = tokens.into_iter().collect();
        let mut path: Vec<String> = Vec::new();
        let mut is_a_test = false;
        for (at, tree) in trees.iter().enumerate() {
            let before = |back: usize| at.checked_sub(back).and_then(|at| trees.get(at));
            let follows = |mark: char| before(1).is_some_and(|tree| is_punct(tree, mark));
            match tree {
                TokenTree::Ident(name) => {
                    if !(follows(':') && before(2).is_some_and(|tree| is_punct(tree, ':'))) {
                        path.clear();
                    }
                    path.push(name.to_string());
                    if let Some(TokenTree::Ident(keyword)) = before(1) {
                        self.declared(&keyword.to_string(), name.to_string(), &mut is_a_test);
                        if keyword == "const" {
                            self.keep_constant(name.to_string(), &trees[at + 1..]);
                        }
                    }
                }
                TokenTree::Group(group) => {
                    let is_attribute = group.delimiter() == Delimiter::Bracket
                        && (follows('#')
                            || follows('!') && before(2).is_some_and(|tree| is_punct(tree, '#')));
                    let is_declared = before(2)
                        .is_some_and(|tree| matches!(tree, TokenTree::Ident(of) if of == "fn"));
                    if is_attribute {
                        is_a_test |= marks_a_test(&group.stream());
                        self.attributes.push(group.stream());
                        continue;
                    }
                    if group.delimiter() == Delimiter::Parenthesis
                        && !path.is_empty()
                        && !is_declared
                        && (follows('!') || matches!(before(1), Some(TokenTree::Ident(_))))
                    {
                        if let Some(name) = path.last_mut().filter(|_| follows('!')) {
                            name.push('!');
                        }
                        self.calls.push(Call {
                            path: std::mem::take(&mut path),
                            arguments: parts(group.stream()),
                        });
                    }
                    path.clear();
                    self.read(group.stream());
                }
                TokenTree::Literal(_) | TokenTree::Punct(_) => {}
            }
        }
    }

    fn declared(&mut self, keyword: &str, name: String, is_a_test: &mut bool) {
        match keyword {
            "struct" | "enum" | "union" | "trait" | "type" => {
                self.types.push((keyword.to_string(), name));
            }
            "fn" if std::mem::take(is_a_test) => self.tests.push(name),
            _ => {}
        }
    }

    fn keep_constant(&mut self, name: String, after: &[TokenTree]) {
        let mut value = after.iter().take_while(|tree| !is_punct(tree, ';'));
        if value.by_ref().any(|tree| is_punct(tree, '='))
            && let Some(TokenTree::Literal(literal)) = value.next()
            && let Some(text) = text_of(literal)
        {
            self.constants.push((name, text));
        }
    }
}

/// `#[test]`, or one of a runtime: `#[tokio::test(…)]`.
fn marks_a_test(attribute: &TokenStream) -> bool {
    let path = attribute
        .clone()
        .into_iter()
        .take_while(|tree| matches!(tree, TokenTree::Ident(_)) || is_punct(tree, ':'));
    path.last().is_some_and(|last| last.to_string() == "test")
}

/// What stands between the commas of `tokens`, no comma of a group inside it among them.
pub fn parts(tokens: TokenStream) -> Vec<TokenStream> {
    let trees: Vec<TokenTree> = tokens.into_iter().collect();
    trees
        .split(|tree| is_punct(tree, ','))
        .filter(|part| !part.is_empty())
        .map(|part| part.iter().cloned().collect())
        .collect()
}

pub fn text_of(literal: &proc_macro2::Literal) -> Option<String> {
    let text = syn::parse_str::<syn::LitStr>(&literal.to_string()).ok()?;
    Some(text.value())
}

/// The texts of `tokens`, at any depth.
pub fn texts_of(tokens: &TokenStream) -> Vec<String> {
    let trees = tokens.clone().into_iter();
    let texts = trees.flat_map(|tree| match tree {
        TokenTree::Group(group) => texts_of(&group.stream()),
        TokenTree::Literal(literal) => text_of(&literal).into_iter().collect(),
        TokenTree::Ident(_) | TokenTree::Punct(_) => Vec::new(),
    });
    texts.collect()
}
