//! Which types cross without `#[wire(…)]`: those that crossed before it, on a list that only
//! shrinks, and the few that say by hand what they are.

use std::collections::BTreeSet;

use syn::parse::{Parse, ParseStream};
use syn::punctuated::Punctuated;
use syn::visit::{self, Visit};
use syn::{Ident, ItemImpl, Token, TypePath};

use crate::names_in_use::last_part;
use crate::shipped_source::Module;
use crate::words;

const LIST: &str = "spelled_before_the_rules";
const TRAITS: [&str; 3] = ["WireInput", "WireOutput", "Definite"];
/// What the wire's own values and the folder a caller names are, no attribute can say.
const BY_HAND: [&str; 2] = [
    "atlas_contract",
    "ontology_atlas::work_status::asked_repository",
];

/// The names in each `spelled_before_the_rules!` of `modules`, and an offence for one this cannot
/// read.
pub fn before_the_rules(modules: &[Module]) -> (BTreeSet<String>, Vec<String>) {
    let mut names = BTreeSet::new();
    let mut offences = Vec::new();
    for module in modules.iter().filter(|module| !is_by_hand(module)) {
        for (_, list) in words::of(module).macros.iter().filter(|(of, _)| of == LIST) {
            match syn::parse2::<Listed>(list.clone()) {
                Ok(Listed(listed)) => names.extend(listed),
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
                "[R-SER-1] {offence} by hand in `{}`: write `#[wire(input)]` or `#[wire(output)]` \
                 on the type, so its spelling is held",
                module.path
            );
        }
    }
    found.0
}

fn is_by_hand(module: &Module) -> bool {
    BY_HAND.iter().any(|place| {
        let below = module.path.strip_prefix(place);
        below.is_some_and(|rest| rest.is_empty() || rest.starts_with("::"))
    })
}

/// `input: a::A, b::B; output: c::C`, as the last name of each.
struct Listed(Vec<String>);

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
            names.extend(types.iter().filter_map(|one| {
                let last = one.path.segments.last()?;
                Some(last.ident.to_string())
            }));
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
                "`{}` implements `{name}`",
                last_part(&ty.replace(' ', ""))
            ));
        }
        visit::visit_item_impl(self, block);
    }
}
