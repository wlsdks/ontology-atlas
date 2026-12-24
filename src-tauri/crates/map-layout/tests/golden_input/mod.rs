//! The goldens the TypeScript layout wrote, compiled in and read into the crate's input types;
//! shared by the golden test and the timing example.

#![allow(
    dead_code,
    reason = "the golden test and the timing example each read part of a case"
)]

use std::collections::HashMap;

use map_layout::wire::{FlatRequest, FlatSettings};
use map_layout::{
    AreaPx, Capability, CapabilityDependency, DialModel, Domain, DomainFlow, FittedScales, Frame,
    LayoutTokens, Pins, Point, Title,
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

#[expect(
    clippy::struct_field_names,
    reason = "each name reads clearly where it is used; dropping the shared part makes it vaguer"
)]
#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GoldenFitted {
    pub world_per_px: f64,
    pub member_world_per_px: f64,
    /// Absent when the layout had no area to fit.
    #[serde(default)]
    pub area_width_px: Option<f64>,
    #[serde(default)]
    pub area_height_px: Option<f64>,
}

impl From<GoldenFitted> for FittedScales {
    fn from(f: GoldenFitted) -> Self {
        Self {
            world_per_px: f.world_per_px,
            member_world_per_px: f.member_world_per_px,
            area_width_px: f.area_width_px,
            area_height_px: f.area_height_px,
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GoldenPins {
    positions: Vec<(String, f64, f64)>,
    seeds: Vec<(String, f64, f64)>,
    compact_titles: bool,
    fitted_at: Option<GoldenFitted>,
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
    written_at: String,
    #[serde(flatten)]
    asked: GoldenAsked,
    expected: GoldenExpected,
}

/// Everything one layout is asked with, as the TypeScript writer recorded it.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GoldenAsked {
    project_id: Option<String>,
    domains: Vec<GoldenDomain>,
    capabilities: Vec<GoldenCapability>,
    flows: Vec<GoldenFlow>,
    dependencies: Vec<GoldenDependency>,
    orphan_ids: Vec<String>,
    order: Vec<String>,
    tokens: GoldenTokens,
    frame: Option<GoldenFrame>,
    pins: Option<GoldenPins>,
}

/// [`GoldenAsked`] in the crate's input types.
pub struct Asked {
    pub model: DialModel,
    pub order: Vec<String>,
    pub tokens: LayoutTokens,
    pub frame: Option<Frame>,
    pub pins: Option<Pins>,
}

pub struct Case {
    pub name: &'static str,
    /// The commit whose TypeScript layout wrote the golden.
    pub written_at: String,
    pub model: DialModel,
    pub order: Vec<String>,
    pub tokens: LayoutTokens,
    pub frame: Option<Frame>,
    pub pins: Option<Pins>,
    pub expected: GoldenExpected,
    pub golden: Vec<Point>,
    pub floor: Vec<Point>,
    /// The digests of the Rust layout's positions stored beside the golden: `f64` and `f32` bits.
    pub digest_f64: u64,
    pub digest_f32: u64,
}

struct GoldenFiles {
    input: &'static str,
    golden: &'static [u8],
    floor: &'static [u8],
    digest: &'static str,
}

macro_rules! goldens {
    ($($name:literal),* $(,)?) => {
        /// Every golden, by name.
        pub const CASES: &[&str] = &[$($name),*];

        /// The goldens, compiled in: a family crate reads no file outside `confined-files`.
        fn golden_files(name: &str) -> GoldenFiles {
            match name {
                $($name => GoldenFiles {
                    input: include_str!(concat!("../goldens/", $name, ".json")),
                    golden: include_bytes!(concat!("../goldens/", $name, ".golden.f32")).as_slice(),
                    floor: include_bytes!(concat!("../goldens/", $name, ".floor.f32")).as_slice(),
                    digest: include_str!(concat!("../goldens/", $name, ".digest")),
                },)*
                other => panic!("no golden named {other}"),
            }
        }
    };
}

goldens!(
    "repo-vault",
    "synth-2000",
    "synth-20000",
    "repo-vault-390x492",
    "repo-vault-390x844",
    "repo-vault-2600x700",
    "repo-vault-no-frame",
    "pinned-seeded",
    "pinned-refit",
    "pinned-other-area",
    "one-wide-domain",
    "domains-120",
    "no-project-orphans",
    "non-ascii-ids",
    "zero-domains",
    "one-empty-domain",
);

/// A digest file's line `<label> <16 hex digits>`.
fn digest_line(text: &str, label: &str) -> u64 {
    text.lines()
        .find_map(|line| line.strip_prefix(label)?.strip_prefix(' '))
        .and_then(|hex| u64::from_str_radix(hex.trim(), 16).ok())
        .unwrap_or_else(|| panic!("the digest file names no {label} digest"))
}

fn points_of(rows: Vec<(String, f64, f64)>) -> HashMap<String, Point> {
    rows.into_iter()
        .map(|(id, x, y)| (id, Point { x, y }))
        .collect()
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

pub fn asked_of(input: GoldenAsked) -> Asked {
    let t = input.tokens;
    let model = DialModel {
        grounds: Vec::new(),
        first_leads: false,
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
        // The recorded inputs hold one project, which reads none of these.
        project_channel_px: 96.0,
        project_block_air_px: 56.0,
        project_held_px: 64.0,
    };
    let frame = input.frame.map(|f| Frame {
        area_px: Some(AreaPx {
            width: f.area_px.width,
            height: f.area_px.height,
        }),
        titles: titles(f.titles),
        compact_titles: Some(titles(f.compact_titles)),
        cap_disc_px: f.cap_disc_px,
        hub_px: f.hub_px,
    });
    let pins = input.pins.map(|p| Pins {
        positions: points_of(p.positions),
        seeds: points_of(p.seeds),
        compact_titles: p.compact_titles,
        fitted_at: p.fitted_at.map(FittedScales::from),
        ..Pins::default()
    });
    Asked {
        model,
        order: input.order,
        tokens,
        frame,
        pins,
    }
}

pub fn read_case(name: &'static str) -> Case {
    let files = golden_files(name);
    let input: GoldenInput = serde_json::from_str(files.input).unwrap();
    let asked = asked_of(input.asked);
    Case {
        name,
        written_at: input.written_at,
        model: asked.model,
        order: asked.order,
        tokens: asked.tokens,
        frame: asked.frame,
        pins: asked.pins,
        expected: input.expected,
        golden: read_points(files.golden),
        floor: read_points(files.floor),
        digest_f64: digest_line(files.digest, "f64"),
        digest_f32: digest_line(files.digest, "f32"),
    }
}

/// The case as the crate's caller asks it: its model already made, and every id it names once as
/// the table of its reply.
pub fn flat_request(case: &Case, number: u32) -> FlatRequest {
    let model = &case.model;
    let mut named: Vec<&String> = model.project_id.iter().collect();
    for domain in &model.domains {
        named.push(&domain.id);
        named.extend(&domain.direct_element_ids);
    }
    for capability in &model.capabilities {
        named.push(&capability.id);
        named.extend(&capability.element_ids);
    }
    named.extend(&model.orphan_ids);
    let mut seen = std::collections::HashSet::new();
    named.retain(|id| seen.insert(id.as_str()));
    FlatRequest {
        number,
        model: model.clone(),
        order: case.order.clone(),
        settings: FlatSettings {
            tokens: case.tokens,
            frame: case.frame.clone(),
            pins: case.pins.clone(),
        },
        ids: named.into_iter().cloned().collect(),
    }
}
