//! Which types cross without `#[wire(…)]`: those that crossed before it, on a list that only
//! shrinks, and the few that say by hand what they are.

use std::collections::BTreeSet;

use proc_macro2::{TokenStream, TokenTree};
use syn::parse::{Parse, ParseStream};
use syn::punctuated::Punctuated;
use syn::visit::{self, Visit};
use syn::{Ident, ItemImpl, Macro, Token, TypePath, UseRename};

use crate::names_in_use::last_part;
use crate::shipped_source::Module;
use crate::words;

const LIST: &str = "spelled_before_the_rules";
const TRAITS: [&str; 3] = ["WireInput", "WireOutput", "Definite"];
/// The attribute itself, and what no attribute can say: the wire's own values, the folders a caller
/// names, and the words of an agent, which the page gets as the agent sent them.
const BY_HAND: [&str; 8] = [
    "agent_protocol::ids",
    "agent_protocol::json",
    "agent_protocol::kinds",
    "agent_protocol::rpc_error",
    "wire_shape",
    "atlas_contract",
    "ontology_atlas::vault::asked_vault",
    "ontology_atlas::work_status::asked_repository",
];

/// The types in each `spelled_before_the_rules!` of `modules`, each with the module it stands in, and an offence for one this cannot
/// read.
pub fn before_the_rules(modules: &[Module]) -> (BTreeSet<String>, Vec<String>) {
    let mut names = BTreeSet::new();
    let mut offences = Vec::new();
    for module in modules.iter().filter(|module| !is_by_hand(module)) {
        for (_, list) in words::of(module).macros.iter().filter(|(of, _)| of == LIST) {
            match syn::parse2::<Listed>(list.clone()) {
                Ok(Listed(listed)) => {
                    names.extend(listed.iter().map(|path| full_name(&module.path, path)));
                }
                Err(error) => offences.push(format!(
                    "[R-SER-1] `{LIST}!` of `{}` cannot be read: {error}",
                    module.path
                )),
            }
        }
    }
    (names, offences)
}

/// The types that implement a trait of the wire by hand where no one may.
pub fn offences(modules: &[Module]) -> Vec<String> {
    let mut found = ByHand(Vec::new());
    for module in modules.iter().filter(|module| !is_by_hand(module)) {
        let before = found.0.len();
        module.items.iter().for_each(|item| found.visit_item(item));
        for offence in found.0.iter_mut().skip(before) {
            *offence = format!(
                "[R-SER-1] {offence} in `{}`: write `#[wire(input)]` or `#[wire(output)]` \
                 on the type, so its spelling is held",
                module.path
            );
        }
    }
    found.0
}

/// The trait of the wire that `tokens` implement, at any depth.
fn implemented_in(tokens: TokenStream) -> Option<&'static str> {
    let trees: Vec<TokenTree> = tokens.into_iter().collect();
    let is = |tree: &TokenTree, name: &str| matches!(tree, TokenTree::Ident(word) if word == name);
    trees
        .windows(2)
        .find_map(|pair| {
            let [of, then] = pair else { return None };
            TRAITS
                .into_iter()
                .find(|name| is(of, name) && is(then, "for"))
        })
        .or_else(|| {
            trees.into_iter().find_map(|tree| match tree {
                TokenTree::Group(group) => implemented_in(group.stream()),
                _ => None,
            })
        })
}

fn is_by_hand(module: &Module) -> bool {
    BY_HAND.iter().any(|place| {
        let below = module.path.strip_prefix(place);
        below.is_some_and(|rest| rest.is_empty() || rest.starts_with("::"))
    })
}

/// `path` as `module` writes it, from the root of the app.
fn full_name(module: &str, path: &TypePath) -> String {
    let mut place: Vec<String> = module.split("::").map(String::from).collect();
    for segment in &path.path.segments {
        let name = segment.ident.to_string();
        match name.as_str() {
            "crate" => place.truncate(1),
            "super" => {
                place.pop();
            }
            "self" => {}
            _ => place.push(name),
        }
    }
    let name = place.join("::");
    match name.strip_prefix("ontology_atlas::") {
        Some(below_the_app) => below_the_app.to_string(),
        None => name,
    }
}

/// `input: a::A, b::B; output: c::C`.
struct Listed(Vec<TypePath>);

impl Parse for Listed {
    fn parse(input: ParseStream) -> syn::Result<Self> {
        let mut names = Vec::new();
        while !input.is_empty() {
            input.parse::<Ident>()?;
            input.parse::<Token![:]>()?;
            let mut types = Punctuated::<TypePath, Token![,]>::new();
            while !input.is_empty() && !input.peek(Token![;]) {
                types.push_value(input.parse()?);
                if input.peek(Token![,]) {
                    types.push_punct(input.parse()?);
                }
            }
            input.parse::<Option<Token![;]>>()?;
            names.extend(types);
        }
        Ok(Self(names))
    }
}

struct ByHand(Vec<String>);

impl<'ast> Visit<'ast> for ByHand {
    fn visit_item_impl(&mut self, block: &'ast ItemImpl) {
        if let Some((_, of, _)) = &block.trait_
            && let Some(name) = of.segments.last()
            && let Some(name) = TRAITS.iter().find(|known| name.ident == **known)
        {
            let ty = quote::ToTokens::to_token_stream(&block.self_ty).to_string();
            self.0.push(format!(
                "`{}` implements `{name}` by hand",
                last_part(&ty.replace(' ', ""))
            ));
        }
        visit::visit_item_impl(self, block);
    }

    fn visit_macro(&mut self, called: &'ast Macro) {
        if let Some(name) = implemented_in(called.tokens.clone()) {
            self.0.push(format!("a macro implements `{name}`"));
        }
    }

    fn visit_use_rename(&mut self, renamed: &'ast UseRename) {
        if let Some(name) = TRAITS.iter().find(|known| renamed.ident == **known) {
            self.0
                .push(format!("`{name}` goes by the name `{}`", renamed.rename));
        }
    }
}
