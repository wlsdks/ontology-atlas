//! What an operation takes: T6 and I3 of every type under an `operations/` folder that is read from
//! what a caller sent, and of the types of the same crate those are made of.
//!
//! A type is found by its name, so two of one name in one crate are both judged. A type of another
//! crate and a hand-written `impl Deserialize` are not.

use std::collections::{BTreeSet, HashMap};

use quote::ToTokens;
use syn::punctuated::Punctuated;
use syn::visit::{self, Visit};
use syn::{Attribute, Field, Fields, Item, Meta, Token};

use crate::shipped_source::Module;

struct Input<'a> {
    module: &'a str,
    name: String,
    serde: Vec<Meta>,
    shape: Shape<'a>,
}

enum Shape<'a> {
    Struct(&'a Fields),
    Enum(Vec<(String, &'a Fields)>),
}

pub fn offences(modules: &[Module]) -> Vec<String> {
    let inputs: Vec<Input> = modules.iter().flat_map(inputs_of).collect();
    let mut by_name: HashMap<(&str, &str), Vec<usize>> = HashMap::new();
    for (at, input) in inputs.iter().enumerate() {
        let key = (crate_of(input.module), input.name.as_str());
        by_name.entry(key).or_default().push(at);
    }
    let mut waiting: Vec<usize> = (0..inputs.len())
        .filter(|at| {
            inputs[*at]
                .module
                .split("::")
                .any(|part| part == "operations")
        })
        .collect();
    let mut judged = BTreeSet::new();
    let mut offences = Vec::new();
    while let Some(at) = waiting.pop() {
        if !judged.insert(at) {
            continue;
        }
        let input = &inputs[at];
        offences.extend(input.offences());
        let mut named = Named(BTreeSet::new());
        input.fields().for_each(|field| named.visit_type(&field.ty));
        for name in &named.0 {
            let found = by_name.get(&(crate_of(input.module), name.as_str()));
            waiting.extend(found.into_iter().flatten());
        }
    }
    offences.sort();
    offences
}

fn crate_of(module: &str) -> &str {
    module.split("::").next().unwrap_or(module)
}

struct Named(BTreeSet<String>);

impl<'ast> Visit<'ast> for Named {
    fn visit_path_segment(&mut self, part: &'ast syn::PathSegment) {
        self.0.insert(part.ident.to_string());
        visit::visit_path_segment(self, part);
    }
}

fn inputs_of(module: &Module) -> Vec<Input<'_>> {
    module
        .items
        .iter()
        .filter_map(|item| {
            let (name, attributes, shape) = match item {
                Item::Struct(one) => (&one.ident, &one.attrs, Shape::Struct(&one.fields)),
                Item::Enum(one) => {
                    let variants = one.variants.iter();
                    let shape = variants.map(|one| (one.ident.to_string(), &one.fields));
                    (&one.ident, &one.attrs, Shape::Enum(shape.collect()))
                }
                _ => return None,
            };
            let is_read = listed(attributes, "derive").iter().any(|derived| {
                let name = derived.path().segments.last();
                name.is_some_and(|name| name.ident == "Deserialize")
            });
            is_read.then(|| Input {
                module: &module.path,
                name: name.to_string(),
                serde: listed(attributes, "serde"),
                shape,
            })
        })
        .collect()
}

/// What stands in the brackets of each attribute of that name.
fn listed(attributes: &[Attribute], name: &str) -> Vec<Meta> {
    attributes
        .iter()
        .filter(|attribute| attribute.path().is_ident(name))
        .filter_map(|attribute| {
            attribute
                .parse_args_with(Punctuated::<Meta, Token![,]>::parse_terminated)
                .ok()
        })
        .flatten()
        .collect()
}

impl Input<'_> {
    fn says(&self, word: &str) -> bool {
        self.serde.iter().any(|meta| meta.path().is_ident(word))
    }

    fn fields(&self) -> Box<dyn Iterator<Item = &Field> + '_> {
        match &self.shape {
            Shape::Struct(fields) => Box::new(fields.iter()),
            Shape::Enum(variants) => Box::new(variants.iter().flat_map(|(_, fields)| *fields)),
        }
    }

    fn offences(&self) -> Vec<String> {
        let Self { module, name, .. } = self;
        let mut offences = Vec::new();
        let has_named_fields = self.fields().any(|field| field.ident.is_some());
        let is_tagged = self.says("tag");
        if (has_named_fields || is_tagged) && !self.says("deny_unknown_fields") {
            offences.push(format!(
                "[T6] `{name}` of `{module}` takes a field it does not know: add \
                 `deny_unknown_fields` to its `#[serde(…)]`"
            ));
        }
        if let Shape::Enum(variants) = &self.shape
            && is_tagged
            && !self.says("content")
        {
            let bare = variants
                .iter()
                .filter(|(_, fields)| matches!(fields, Fields::Unit));
            offences.extend(bare.map(|(variant, _)| {
                format!(
                    "[T6] `{name}::{variant}` of `{module}` takes any field beside its tag: \
                     write it `{variant} {{}}`"
                )
            }));
        }
        if self.fields().any(is_caller) {
            offences.push(format!(
                "[I3] `{name}` of `{module}` has a field `caller`: the transport says who is \
                 calling"
            ));
        }
        offences
    }
}

fn is_caller(field: &Field) -> bool {
    field.ident.as_ref().is_some_and(|name| name == "caller")
        || listed(&field.attrs, "serde").iter().any(|meta| {
            let said = meta.to_token_stream().to_string();
            (meta.path().is_ident("rename") || meta.path().is_ident("alias"))
                && said.contains("\"caller\"")
        })
}
