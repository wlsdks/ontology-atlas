//! The goldens the TypeScript layout wrote (`tools/write-goldens.golden.ts`), compiled in and
//! read into the crate's input types; shared by the golden test and the timing example.

#![allow(
    dead_code,
    reason = "the golden test and the timing example each read part of a case"
)]

use std::collections::HashMap;

use map_layout::{
    AreaPx, Capability, CapabilityDependency, DialModel, Domain, DomainFlow, Frame, LayoutTokens,
    Point, Title,
};
use serde::Deserialize;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GoldenDomain {
    id: String,
    capability_ids: Vec<String>,
    direct_element_ids: Vec<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GoldenCapability {
    id: String,
    element_ids: Vec<String>,
}

#[derive(Deserialize)]
struct GoldenFlow {
    a: String,
    b: String,
    total: f64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GoldenDependency {
    from: String,
    to: String,
    from_domain: String,
    to_domain: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GoldenTokens {
    cap_spacing: f64,
    domain_clearance: f64,
    cluster_gap: f64,
    hub_clearance: f64,
    aspect: f64,
    element_pitch: f64,
    element_hole: f64,
    orphan_pitch: f64,
    flow_weight: f64,
    anchor_weight: f64,
    anchor_reach: f64,
    domain_iterations: u32,
    capability_iterations: u32,
    relax_rounds: u32,
    title_drop_px: f64,
    title_half_px: f64,
}

#[derive(Deserialize)]
struct GoldenArea {
    width: f64,
    height: f64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GoldenFrame {
    area_px: GoldenArea,
    titles: Vec<(String, f64, f64, f64)>,
    compact_titles: Vec<(String, f64, f64, f64)>,
    cap_disc_px: f64,
    hub_px: f64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GoldenFitted {
    pub world_per_px: f64,
    pub member_world_per_px: f64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GoldenExpected {
    pub ids: Vec<String>,
    pub compact_titles: bool,
    pub fitted_at: GoldenFitted,
    pub domain_disc_px: f64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GoldenInput {
    project_id: Option<String>,
    domains: Vec<GoldenDomain>,
    capabilities: Vec<GoldenCapability>,
    flows: Vec<GoldenFlow>,
    dependencies: Vec<GoldenDependency>,
    orphan_ids: Vec<String>,
    order: Vec<String>,
    tokens: GoldenTokens,
    frame: GoldenFrame,
    expected: GoldenExpected,
}

pub struct Case {
    pub name: &'static str,
    pub model: DialModel,
    pub order: Vec<String>,
    pub tokens: LayoutTokens,
    pub frame: Frame,
    pub expected: GoldenExpected,
    pub golden: Vec<Point>,
    pub floor: Vec<Point>,
}

/// The goldens, compiled in: a family crate reads no file outside `confined-files`.
fn golden_files(name: &str) -> (&'static str, &'static [u8], &'static [u8]) {
    macro_rules! case {
        ($name:literal) => {
            (
                include_str!(concat!("../goldens/", $name, ".json")),
                include_bytes!(concat!("../goldens/", $name, ".golden.f32")).as_slice(),
                include_bytes!(concat!("../goldens/", $name, ".floor.f32")).as_slice(),
            )
        };
    }
    match name {
        "repo-vault" => case!("repo-vault"),
        "synth-2000" => case!("synth-2000"),
        "synth-20000" => case!("synth-20000"),
        other => panic!("no golden named {other}"),
    }
}

fn read_points(bytes: &[u8]) -> Vec<Point> {
    let (rows, _) = bytes.as_chunks::<8>();
    rows.iter()
        .map(|&[a, b, c, d, e, f, g, h]| Point {
            x: f64::from(f32::from_le_bytes([a, b, c, d])),
            y: f64::from(f32::from_le_bytes([e, f, g, h])),
        })
        .collect()
}

fn titles(rows: Vec<(String, f64, f64, f64)>) -> HashMap<String, Title> {
    rows.into_iter()
        .map(|(id, half_width_px, top_px, bottom_px)| {
            (
                id,
                Title {
                    half_width_px,
                    top_px,
                    bottom_px,
                },
            )
        })
        .collect()
}

pub fn read_case(name: &'static str) -> Case {
    let (text, golden, floor) = golden_files(name);
    let input: GoldenInput = serde_json::from_str(text).unwrap();
    let t = input.tokens;
    let model = DialModel {
        project_id: input.project_id,
        domains: input
            .domains
            .into_iter()
            .map(|d| Domain {
                id: d.id,
                capability_ids: d.capability_ids,
                direct_element_ids: d.direct_element_ids,
            })
            .collect(),
        capabilities: input
            .capabilities
            .into_iter()
            .map(|c| Capability {
                id: c.id,
                element_ids: c.element_ids,
            })
            .collect(),
        flows: input
            .flows
            .into_iter()
            .map(|f| DomainFlow {
                a: f.a,
                b: f.b,
                total: f.total,
            })
            .collect(),
        capability_dependencies: input
            .dependencies
            .into_iter()
            .map(|d| CapabilityDependency {
                from: d.from,
                to: d.to,
                from_domain: d.from_domain,
                to_domain: d.to_domain,
            })
            .collect(),
        orphan_ids: input.orphan_ids,
    };
    let tokens = LayoutTokens {
        cap_spacing: t.cap_spacing,
        domain_clearance: t.domain_clearance,
        cluster_gap: t.cluster_gap,
        hub_clearance: t.hub_clearance,
        aspect: t.aspect,
        element_pitch: t.element_pitch,
        element_hole: t.element_hole,
        orphan_pitch: t.orphan_pitch,
        flow_weight: t.flow_weight,
        anchor_weight: t.anchor_weight,
        anchor_reach: t.anchor_reach,
        domain_iterations: t.domain_iterations,
        capability_iterations: t.capability_iterations,
        relax_rounds: t.relax_rounds,
        title_drop_px: t.title_drop_px,
        title_half_px: t.title_half_px,
    };
    let f = input.frame;
    let frame = Frame {
        area_px: Some(AreaPx {
            width: f.area_px.width,
            height: f.area_px.height,
        }),
        titles: titles(f.titles),
        compact_titles: Some(titles(f.compact_titles)),
        cap_disc_px: f.cap_disc_px,
        hub_px: f.hub_px,
    };
    Case {
        name,
        model,
        order: input.order,
        tokens,
        frame,
        expected: input.expected,
        golden: read_points(golden),
        floor: read_points(floor),
    }
}
