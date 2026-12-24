//! `#[lists_codes]`: the closed set of codes a failure can say, read from its own `fn code`, so a
//! code can neither be said without being listed nor listed without being said.

use proc_macro2::TokenStream as Tokens;
use quote::{quote, quote_spanned};
use syn::spanned::Spanned;
use syn::{Block, Error, Expr, ExprLit, ImplItem, ItemImpl, Lit, Pat, Path, Stmt};

pub fn listed(mut item: ItemImpl) -> syn::Result<Tokens> {
    let code = item.items.iter().find_map(|one| match one {
        ImplItem::Fn(function) if function.sig.ident == "code" => Some(&function.block),
        _ => None,
    });
    let Some(code) = code else {
        let message = "`#[lists_codes]` stands on an `impl FailureCode` and reads its `fn code`";
        return Err(Error::new(item.self_ty.span(), message));
    };
    let lists = match only_expression(code)? {
        Expr::Match(cases) => cases
            .arms
            .iter()
            .map(|arm| list_of(&arm.body, Some(&arm.pat)))
            .collect::<syn::Result<Vec<_>>>()?,
        word => vec![list_of(word, None)?],
    };
    item.items.push(syn::parse_quote! {
        fn codes() -> ::std::collections::BTreeSet<&'static str> {
            ::std::iter::empty()#(.chain(#lists))*.collect()
        }
    });
    Ok(quote!(#item))
}

fn only_expression(block: &Block) -> syn::Result<&Expr> {
    match block.stmts.as_slice() {
        [Stmt::Expr(only, None)] => Ok(only),
        _ => Err(not_known_beforehand(block)),
    }
}

/// The codes one arm can say: the word it holds, or all those of what its variant holds.
fn list_of(said: &Expr, case: Option<&Pat>) -> syn::Result<Tokens> {
    match said {
        Expr::Lit(ExprLit {
            lit: Lit::Str(word),
            ..
        }) => Ok(quote!([#word])),
        Expr::MethodCall(call) if call.method == "code" && call.args.is_empty() => case
            .and_then(|case| variant_of(&call.receiver, case))
            .map(|variant| {
                quote_spanned!(said.span()=> ::atlas_contract::for_the_macro::codes_of_the_held(#variant))
            })
            .ok_or_else(|| not_known_beforehand(said)),
        _ => Err(not_known_beforehand(said)),
    }
}

/// The variant that holds `held` and nothing else, by the pattern that named it.
fn variant_of<'a>(held: &Expr, case: &'a Pat) -> Option<&'a Path> {
    let (Expr::Path(held), Pat::TupleStruct(case)) = (held, case) else {
        return None;
    };
    match case.elems.iter().collect::<Vec<_>>().as_slice() {
        [Pat::Ident(named)] if held.path.is_ident(&named.ident) => Some(&case.path),
        _ => None,
    }
}

fn not_known_beforehand(said: &impl Spanned) -> Error {
    let message = "[R-ERR-2] every code of an operation is known before it fails: write the word, as `Self::Changed => \"log-changed\"`, or hand on what the variant holds, as `Self::Vault(refused) => refused.code()`";
    Error::new(said.span(), message)
}
