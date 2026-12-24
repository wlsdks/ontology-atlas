//! `#[wire(input)]` and `#[wire(output)]`: the one spelling of a type that crosses between the page
//! and Rust. The author writes fields and doc comments; the attribute writes every serde and
//! TypeScript word, so no spelling rule can be broken, and bounds each field by the trait of
//! `atlas-contract` that says what may cross.
//!
//! It reads names, not types: `type Size = Millis` hides a unit from the name rules, though never
//! from the bound.

use proc_macro::TokenStream;
use proc_macro2::TokenStream as Tokens;
use quote::{quote, quote_spanned};
use syn::punctuated::Punctuated;
use syn::spanned::Spanned;
use syn::{
    Attribute, Error, Expr, ExprLit, Field, Fields, GenericArgument, Generics, Ident, Item,
    ItemImpl, Lit, Meta, PathArguments, Token, Type, TypePath, parse_macro_input,
};

mod failure_codes;
#[cfg(test)]
mod tests;

mod way {
    syn::custom_keyword!(input);
    syn::custom_keyword!(output);
}

/// Who writes the value and who reads it.
enum Way {
    /// The page asks with it.
    Input,
    /// The page is answered with it.
    Output,
}

impl syn::parse::Parse for Way {
    fn parse(input: syn::parse::ParseStream) -> syn::Result<Self> {
        if input.peek(way::input) {
            input.parse::<way::input>().map(|_| Self::Input)
        } else if input.peek(way::output) {
            input.parse::<way::output>().map(|_| Self::Output)
        } else {
            Err(input.error("write `#[wire(input)]` for what a caller sends, `#[wire(output)]` for what it is answered"))
        }
    }
}

#[proc_macro_attribute]
pub fn wire(way: TokenStream, item: TokenStream) -> TokenStream {
    let way = parse_macro_input!(way as Way);
    let item = parse_macro_input!(item as Item);
    spelled(&way, &item)
        .unwrap_or_else(Error::into_compile_error)
        .into()
}

/// On an `impl FailureCode`: writes its `codes` from its `code`.
#[proc_macro_attribute]
pub fn lists_codes(_: TokenStream, item: TokenStream) -> TokenStream {
    failure_codes::listed(parse_macro_input!(item as ItemImpl))
        .unwrap_or_else(Error::into_compile_error)
        .into()
}

/// Stands in for the derive of `ts-rs` in a build that writes no TypeScript.
#[proc_macro_derive(NoPageType, attributes(ts))]
pub fn no_page_type(_: TokenStream) -> TokenStream {
    TokenStream::new()
}

/// What the attribute reads of a struct or an enum.
struct Shape<'a> {
    name: &'a Ident,
    attributes: &'a [Attribute],
    generics: &'a Generics,
    form: Form<'a>,
    /// A variant is a word for nothing, so an `Option` around it would say nothing twice.
    says_nothing: bool,
}

enum Form<'a> {
    Record(Vec<&'a Field>),
    /// A type of its own around one value, such as an id; the wire carries the value.
    Newtype(&'a Field),
    /// An enum without data.
    Word,
    /// An enum of which a variant has data.
    Tagged(Vec<&'a Field>),
}

fn spelled(way: &Way, item: &Item) -> syn::Result<Tokens> {
    let shape = Shape::of(way, item)?;
    let name = shape.name;
    if !shape.generics.params.is_empty() {
        let message = format!(
            "[R-SER-10] `{name}` has a parameter: write one type for each thing the page reads"
        );
        return Err(Error::new(shape.generics.span(), message));
    }
    for attribute in shape.attributes {
        may_stand(attribute, &name.to_string())?;
    }
    let mut bounds = Vec::new();
    for field in shape.fields() {
        let ty = &field.ty;
        let called = field.ident.as_ref().unwrap_or(name).to_string();
        for attribute in &field.attrs {
            may_stand(attribute, &called)?;
        }
        if field.ident.is_some() {
            named_well(way, field, &called)?;
        }
        bounds.push(quote_spanned!(ty.span()=> crosses::<#ty>();));
    }
    if let Form::Newtype(field) = &shape.form {
        let ty = &field.ty;
        bounds.push(quote_spanned!(ty.span()=> is_definite::<#ty>();));
    }

    let (derived, held) = match way {
        Way::Input => (quote!(Deserialize), quote!(WireInput)),
        Way::Output => (quote!(Serialize), quote!(WireOutput)),
    };
    let spelling = shape.form.spelling();
    let closed = matches!(way, Way::Input).then(|| quote!(, deny_unknown_fields));
    let definite =
        (!shape.says_nothing).then(|| quote!(impl ::atlas_contract::Definite for #name {}));
    // What a caller may leave out, it may also send as `null`.
    let left_out = matches!(
        (way, &shape.form),
        (Way::Input, Form::Record(_) | Form::Tagged(_))
    )
    .then(|| quote!(, optional_fields = nullable));
    Ok(quote! {
        #[derive(::atlas_contract::for_the_macro::#derived, ::atlas_contract::PageType)]
        #[serde(crate = "::atlas_contract::for_the_macro::serde" #closed #spelling)]
        #[ts(crate = "::atlas_contract::for_the_macro::ts_rs" #left_out)]
        #item

        impl ::atlas_contract::#held for #name {}
        #definite
        const _: () = {
            const fn crosses<T: ::atlas_contract::#held>() {}
            const fn is_definite<T: ::atlas_contract::Definite>() {}
            #(#bounds)*
        };
    })
}

impl<'a> Shape<'a> {
    fn of(way: &Way, item: &'a Item) -> syn::Result<Self> {
        match item {
            Item::Struct(one) => Ok(Self {
                name: &one.ident,
                attributes: &one.attrs,
                generics: &one.generics,
                form: match (&one.fields, one.fields.iter().next()) {
                    (Fields::Named(fields), _) => Form::Record(fields.named.iter().collect()),
                    (Fields::Unnamed(all), Some(only)) if all.unnamed.len() == 1 => {
                        Form::Newtype(only)
                    }
                    _ => return Err(unnamed(&one.fields, &one.ident)),
                },
                says_nothing: false,
            }),
            Item::Enum(one) => {
                let mut fields = Vec::new();
                let has_data = one
                    .variants
                    .iter()
                    .any(|variant| !matches!(variant.fields, Fields::Unit));
                for variant in &one.variants {
                    let name = format!("{}::{}", one.ident, variant.ident);
                    for attribute in &variant.attrs {
                        may_stand(attribute, &name)?;
                    }
                    match &variant.fields {
                        Fields::Named(named) => fields.extend(&named.named),
                        Fields::Unnamed(_) => return Err(unnamed(&variant.fields, &name)),
                        // serde takes any field beside the tag of a variant that has none.
                        Fields::Unit if has_data && matches!(way, Way::Input) => {
                            let message = format!(
                                "[R-SER-9] `{name}` takes any field beside its tag: write it `{} {{}}`",
                                variant.ident
                            );
                            return Err(Error::new(variant.span(), message));
                        }
                        Fields::Unit => {}
                    }
                }
                Ok(Self {
                    name: &one.ident,
                    attributes: &one.attrs,
                    generics: &one.generics,
                    form: if has_data {
                        Form::Tagged(fields)
                    } else {
                        Form::Word
                    },
                    says_nothing: one
                        .variants
                        .iter()
                        .any(|variant| variant.ident == "Unknown" || variant.ident == "Absent"),
                })
            }
            other => Err(Error::new(
                other.span(),
                "`#[wire(…)]` stands on a struct or an enum",
            )),
        }
    }

    fn fields(&self) -> impl Iterator<Item = &'a Field> {
        let (many, one) = match &self.form {
            Form::Record(fields) | Form::Tagged(fields) => (fields.as_slice(), None),
            Form::Newtype(field) => (&[][..], Some(*field)),
            Form::Word => (&[][..], None),
        };
        many.iter().copied().chain(one)
    }
}

impl Form<'_> {
    fn spelling(&self) -> Tokens {
        match self {
            Self::Record(_) => quote!(, rename_all = "camelCase"),
            Self::Newtype(_) => quote!(),
            Self::Word => quote!(, rename_all = "kebab-case"),
            Self::Tagged(_) => {
                quote!(
                    , tag = "kind",
                    rename_all = "kebab-case",
                    rename_all_fields = "camelCase"
                )
            }
        }
    }
}

fn unnamed(fields: &Fields, name: &impl std::fmt::Display) -> Error {
    let message = if fields.is_empty() {
        format!("[R-SER-3] `{name}` has no fields: write `{name} {{}}`")
    } else {
        format!("[R-SER-3] `{name}` has values without names: write `{name} {{ field: … }}`")
    };
    Error::new(fields.span(), message)
}

/// Whether an attribute the author wrote on `name` leaves the spelling alone.
fn may_stand(attribute: &Attribute, name: &str) -> syn::Result<()> {
    let path = attribute.path();
    if path.is_ident("doc") {
        return closes_no_comment(attribute, name);
    }
    if path.is_ident("expect") || path.is_ident("default") {
        return Ok(());
    }
    let words = attribute
        .parse_args_with(Punctuated::<Meta, Token![,]>::parse_terminated)
        .unwrap_or_default();
    let last = |meta: &Meta| {
        let word = meta.path().segments.last();
        word.map_or_default(|word| word.ident.to_string())
    };
    if path.is_ident("derive") {
        let written = ["Serialize", "Deserialize", "TS"];
        return match words
            .iter()
            .find(|one| written.contains(&last(one).as_str()))
        {
            Some(one) => {
                let message = format!(
                    "[R-SER-1] `{name}` derives `{}`: remove it, `#[wire(…)]` writes what its way needs",
                    last(one)
                );
                Err(Error::new(one.span(), message))
            }
            None => Ok(()),
        };
    }
    let word = words.first().map_or_default(last);
    let message = if path.is_ident("ts") {
        format!(
            "[R-SER-10] `#[ts(…)]` on `{name}`: remove it, the page's type is made from the Rust type"
        )
    } else {
        match word.as_str() {
            "default" | "skip" | "skip_serializing" | "skip_serializing_if" => format!(
                "[R-SER-4] `{word}` on `{name}`: write `Option<…>`, which an answer always holds, as `null` for none, and a caller may leave out"
            ),
            "tag" | "content" | "untagged" => format!(
                "[R-SER-3] `{word}` on `{name}`: remove it, an enum with data is told by its `kind`"
            ),
            "flatten" => format!(
                "[R-SER-9] `flatten` on `{name}`: write the fields out, so an unknown one is refused"
            ),
            _ => format!(
                "[R-SER-1] an attribute on `{name}` that the wire's one spelling does not have: remove it"
            ),
        }
    };
    Err(Error::new(attribute.span(), message))
}

/// The page's type carries the doc comment as it is written.
fn closes_no_comment(attribute: &Attribute, name: &str) -> syn::Result<()> {
    if let Meta::NameValue(doc) = &attribute.meta
        && let Expr::Lit(ExprLit {
            lit: Lit::Str(text),
            ..
        }) = &doc.value
        && text.value().contains("*/")
    {
        let message = format!(
            "[R-SER-10] the doc comment of `{name}` holds `*/`, which ends the comment the page reads: write it otherwise"
        );
        return Err(Error::new(attribute.span(), message));
    }
    Ok(())
}

/// Units a field's name may promise that the wire does not have, with the type that has one.
const OTHER_UNITS: [(&str, &str); 7] = [
    ("seconds", "Millis"),
    ("secs", "Millis"),
    ("minutes", "Millis"),
    ("hours", "Millis"),
    ("kb", "ByteSize"),
    ("mb", "ByteSize"),
    ("gb", "ByteSize"),
];

/// What a field's name promises, its type is: a unit, a moment, an id.
fn named_well(way: &Way, field: &Field, name: &str) -> syn::Result<()> {
    let held = held_type(&field.ty);
    let ends =
        |end: &str| name == end || name.strip_suffix(end).is_some_and(|of| of.ends_with('_'));
    let wrong = |message: String| Err(Error::new(field.span(), message));
    for (kind, unit) in [("Millis", "ms"), ("ByteSize", "bytes")] {
        if held == kind && !ends(unit) {
            return wrong(format!(
                "[R-NAME-12] `{name}: {kind}` does not say its unit: name it `{name}_{unit}`"
            ));
        }
        if held != kind && ends(unit) {
            return wrong(format!(
                "[R-NAME-12] `{name}: {held}` says a unit its type does not hold: use `{kind}`, or name it otherwise"
            ));
        }
    }
    if ["u8", "u16", "u32", "i32", "Count"].contains(&held.as_str())
        && let Some((unit, kind)) = OTHER_UNITS.iter().find(|(unit, _)| ends(unit))
    {
        return wrong(format!(
            "[R-NAME-12] `{name}: {held}` is in {unit}, which the wire does not have: use `{kind}`"
        ));
    }
    if held == "Moment" && !ends("at") {
        return wrong(format!(
            "[R-SER-7] `{name}: Moment` does not say it is a moment: name it `{name}_at`"
        ));
    }
    if held != "Moment" && ends("at") {
        return wrong(format!(
            "[R-SER-7] `{name}: {held}` is named for a moment: use `Moment`, or name it otherwise"
        ));
    }
    if held == "String" && !is_map(&field.ty) && (ends("id") || ends("ids")) {
        let instead = match way {
            Way::Input => "add a type to `atlas-contract` that states its limit",
            Way::Output => "use a type of its own, as `#[wire(output)] struct RoundId(String);`",
        };
        return wrong(format!(
            "[R-NAME-9] `{name}: String` is an id as text: {instead}"
        ));
    }
    Ok(())
}

/// The name of the type a field holds, behind `Option`, a list or a map.
fn held_type(ty: &Type) -> String {
    match ty {
        Type::Path(path) => match inside(path) {
            Some((_, held)) => held_type(held),
            None => last_name(path),
        },
        Type::Reference(to) => held_type(&to.elem),
        _ => String::new(),
    }
}

/// Whether the field holds a map, whose name tells its keys and not its values.
fn is_map(ty: &Type) -> bool {
    let Type::Path(path) = ty else { return false };
    inside(path).is_some_and(|(around, held)| around == "BTreeMap" || is_map(held))
}

/// What an `Option`, a list or a map holds, with the name of what holds it.
fn inside(path: &TypePath) -> Option<(String, &Type)> {
    let around = last_name(path);
    if !["Option", "Vec", "BTreeMap"].contains(&around.as_str()) {
        return None;
    }
    let PathArguments::AngleBracketed(held) = &path.path.segments.last()?.arguments else {
        return None;
    };
    match held.args.last() {
        Some(GenericArgument::Type(held)) => Some((around, held)),
        _ => None,
    }
}

fn last_name(path: &TypePath) -> String {
    let last = path.path.segments.last();
    last.map_or_default(|last| last.ident.to_string())
}
