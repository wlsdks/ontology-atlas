//! The model's reply; its format is stated in `wire/mod.rs`.

use std::collections::HashMap;
use std::time::Instant;

use map_layout::wire::bytes::Writer;
use map_layout::wire::{NONE, View, begin_reply};

use crate::model::{MapModel, StatedKind};

/// Writes ids as their places.
struct Places<'p> {
    out: Writer,
    places: &'p HashMap<&'p str, u32>,
}

impl Places<'_> {
    fn one(&mut self, id: &str) {
        let place = self.places.get(id).copied().unwrap_or(NONE);
        self.out.u32(place);
    }

    fn list(&mut self, ids: &[&str]) {
        self.out.count(ids.len());
        for id in ids {
            self.one(id);
        }
    }
}

/// O(the model).
pub(super) fn encode(
    number: u32,
    model: &MapModel<'_>,
    places: &HashMap<&str, u32>,
    started: Instant,
) -> Vec<u8> {
    let mut to = Places {
        out: Writer::default(),
        places,
    };
    to.out.flag(model.project.is_some());
    if let Some(project) = model.project {
        to.one(project.id);
    }
    to.out.count(model.domains.len());
    for domain in &model.domains {
        to.one(domain.id);
        to.out.count(domain.capability_count);
        to.out.count(domain.element_count);
        to.out.count(domain.dependents);
        to.out.count(domain.own_links);
        to.list(&domain.capabilities);
        to.list(&domain.elements);
    }
    to.out.count(model.capabilities.len());
    for capability in &model.capabilities {
        to.one(capability.id);
        to.one(capability.domain);
        to.out.u32(capability.needs_across);
        to.out.u32(capability.used_across);
        to.list(&capability.elements);
    }
    to.out.count(model.flows.len());
    for flow in &model.flows {
        to.one(flow.a);
        to.one(flow.b);
        to.out.u32(flow.ab);
        to.out.u32(flow.ba);
    }
    to.out.count(model.dependencies.len());
    for dependency in &model.dependencies {
        to.one(dependency.from);
        to.one(dependency.to);
    }
    to.out.count(model.related.len());
    for pair in &model.related {
        to.one(pair.a);
        to.one(pair.b);
    }
    to.list(&model.loose);
    to.out.count(model.relations.len());
    for relation in &model.relations {
        to.one(relation.from);
        to.one(relation.to);
        to.out.u8(match relation.kind {
            StatedKind::Depends => 0,
            StatedKind::Broader => 1,
            StatedKind::Relates => 2,
        });
    }
    to.list(&model.order);
    to.out.count(model.grounds.len());
    for ground in &model.grounds {
        to.one(ground.project);
        to.list(&ground.domains);
        to.list(&ground.listed);
    }
    to.out.flag(model.first_leads);
    let mut reply = begin_reply(View::Model, number, started);
    reply.bytes.extend_from_slice(&to.out.bytes);
    reply.bytes
}
