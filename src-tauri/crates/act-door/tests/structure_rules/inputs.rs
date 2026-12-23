//! What an operation takes: T6 and I3 of the type it declares as `type Input`, wherever that is
//! written, and of the types that one is made of.
//!
//! An input this test cannot read is refused. A type further down is passed over when it reads itself
//! (`impl Deserialize`), is behind an alias or belongs to a crate that is not ours.
//!
//! `#[wire(input)]` is read and closed: the compiler refuses an open one, so here only its fields
//! are judged.

use std::collections::{BTreeMap, BTreeSet};

use quote::ToTokens;
use syn::punctuated::Punctuated;
use syn::visit::{self, Visit};
use syn::{Attribute, Field, Fields, Ident, ImplItem, Item, Meta, Token, Type};

use crate::names_in_use::{Names, last_part};
use crate::shipped_source::Module;

struct Input<'a> {
    module: &'a str,
    name: String,
    /// `#[wire(input)]` stands on it.
    is_of_the_wire: bool,
    serde: Vec<Meta>,
    shape: Shape<'a>,
}

enum Shape<'a> {
    Struct(&'a Fields),
    Enum(Vec<(String, &'a Fields)>),
}

pub fn offences(modules: &[Module]) -> Vec<String> {
    let source = Source::of(modules);
    let mut offences = Vec::new();
    let mut waiting = Vec::new();
    for module in modules {
        for (operation, asked) in asked_in(module) {
            match source.type_named(&module.path, &asked) {
                Some(input) => waiting.push(input),
                None => offences.push(format!(
                    "[T6] the input of `{operation}` is `{}`, which this test cannot read: write \
                     `#[wire(input)]` on a type of ours",
                    asked.join("::")
                )),
            }
        }
    }
    let mut judged = BTreeSet::new();
    while let Some(input) = waiting.pop() {
        if !judged.insert((input.module, &input.name)) {
            continue;
        }
        offences.extend(input.offences());
        let mut paths = Paths(Vec::new());
        input.fields().for_each(|field| paths.visit_type(&field.ty));
        let parts = paths.0.iter();
        waiting.extend(parts.filter_map(|path| source.type_named(input.module, path)));
    }
    offences.sort();
    offences
}

/// The types that are read, by their whole path, and what each module's names lead to.
struct Source<'a> {
    inputs: BTreeMap<String, Input<'a>>,
    names: BTreeMap<&'a str, Names>,
}

impl<'a> Source<'a> {
    fn of(modules: &'a [Module]) -> Self {
        let known = modules.iter().map(|module| module.path.as_str()).collect();
        let inputs = modules.iter().flat_map(inputs_of);
        Self {
            inputs: inputs
                .map(|input| (format!("{}::{}", input.module, input.name), input))
                .collect(),
            names: modules
                .iter()
                .map(|module| (module.path.as_str(), Names::of(module, &known)))
                .collect(),
        }
    }

    /// The type `path` leads to from `module`, through the modules that pass it on.
    fn type_named(&self, module: &str, path: &[String]) -> Option<&Input<'a>> {
        let mut waiting = self.names.get(module)?.meanings(path);
        waiting.reverse(); // the last is taken first, and a module's own type hides one a * brings
        let mut seen = BTreeSet::new();
        while let Some(full) = waiting.pop() {
            if let Some(input) = self.inputs.get(&full) {
                return Some(input);
            }
            if let Some((above, _)) = full.rsplit_once("::")
                && let Some(names) = self.names.get(above)
            {
                let passed_on = names.meanings(&[last_part(&full).to_string()]);
                if seen.insert(full) {
                    waiting.extend(passed_on);
                }
            }
        }
        None
    }
}

/// Each operation of `module`, with the path of what it declares as its `Input`.
fn asked_in(module: &Module) -> Vec<(String, Vec<String>)> {
    let mut asked = Vec::new();
    for item in &module.items {
        let Item::Impl(block) = item else { continue };
        let of_a_read = block
            .trait_
            .as_ref()
            .and_then(|(_, of, _)| of.segments.last());
        if !of_a_read.is_some_and(|name| name.ident == "Query" || name.ident == "Fetch") {
            continue;
        }
        let operation = block.self_ty.to_token_stream().to_string();
        asked.extend(block.items.iter().filter_map(|part| match part {
            ImplItem::Type(one) if one.ident == "Input" => {
                let input = match &one.ty {
                    Type::Path(of) => parts_of(&of.path),
                    other => vec![other.to_token_stream().to_string()],
                };
                Some((operation.clone(), input))
            }
            _ => None,
        }));
    }
    asked
}

fn parts_of(path: &syn::Path) -> Vec<String> {
    let parts = path.segments.iter();
    parts.map(|part| part.ident.to_string()).collect()
}

struct Paths(Vec<Vec<String>>);

impl<'ast> Visit<'ast> for Paths {
    fn visit_path(&mut self, path: &'ast syn::Path) {
        self.0.push(parts_of(path));
        visit::visit_path(self, path);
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
            let is_of_the_wire = attributes.iter().any(is_wire_input);
            (is_read || is_of_the_wire).then(|| Input {
                module: &module.path,
                name: name.to_string(),
                is_of_the_wire,
                serde: listed(attributes, "serde"),
                shape,
            })
        })
        .collect()
}

fn is_wire_input(attribute: &Attribute) -> bool {
    let name = attribute.path().segments.last();
    name.is_some_and(|name| name.ident == "wire")
        && attribute
            .parse_args::<Ident>()
            .is_ok_and(|way| way == "input")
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
        let has_named_fields = match &self.shape {
            Shape::Struct(fields) => matches!(fields, Fields::Named(_)),
            Shape::Enum(variants) => variants
                .iter()
                .any(|(_, fields)| matches!(fields, Fields::Named(_))),
        };
        let is_tagged = self.says("tag");
        if !self.is_of_the_wire
            && (has_named_fields || is_tagged)
            && !self.says("deny_unknown_fields")
        {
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
