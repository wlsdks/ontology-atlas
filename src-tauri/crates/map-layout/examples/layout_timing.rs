//! Times the layout on each golden in this process: `cargo run --release -p map-layout --example
//! layout_timing -- <case> <runs> <threads>`. Run it under `/usr/bin/time -l` for the process's CPU;
//! the digest of the positions' bits shows whether a change kept the output's bytes. A fourth
//! argument, `positions`, prints each concept's id and position; `repin` times each run again
//! with the positions it just gave pinned, which is what a save of an unchanged structure asks.

#![allow(
    clippy::unwrap_used,
    clippy::indexing_slicing,
    clippy::panic,
    reason = "a measuring tool: a bad argument should stop it"
)]

#[path = "../tests/golden_input/mod.rs"]
mod golden_input;

use std::time::Instant;

use map_layout::{FlatLayout, Pins};

fn timed_layout(
    case: &golden_input::Case,
    pins: Option<&Pins>,
    threads: usize,
) -> (FlatLayout, f64) {
    let started = Instant::now();
    let layout = map_layout::layout_flat_graph(
        &case.model,
        &case.order,
        &case.tokens,
        pins,
        case.frame.as_ref(),
        threads,
    );
    (layout, started.elapsed().as_secs_f64() * 1000.0)
}

/// What the page remembers of a drawn layout and sends with its next request: every domain and
/// every item (`flatGraphPins` in `flat-graph/scene.ts`), not the elements, which follow their item.
fn pins_of(case: &golden_input::Case, layout: &FlatLayout) -> Pins {
    let domains: std::collections::HashSet<&str> =
        case.model.domains.iter().map(|d| d.id.as_str()).collect();
    let drawn_domains = layout
        .positions
        .iter()
        .filter(|(id, _)| domains.contains(id.as_str()));
    Pins {
        positions: drawn_domains.chain(&layout.item_at).cloned().collect(),
        seeds: std::collections::HashMap::new(),
        compact_titles: layout.compact_titles,
        fitted_at: layout.fitted_at,
    }
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let name: &'static str = args
        .get(1)
        .and_then(|wanted| golden_input::CASES.iter().find(|name| *name == wanted))
        .copied()
        .unwrap_or("synth-20000");
    let runs: usize = args.get(2).and_then(|r| r.parse().ok()).unwrap_or(1);
    let threads: usize = args.get(3).and_then(|r| r.parse().ok()).unwrap_or(1);
    let print_positions = args.get(4).is_some_and(|a| a == "positions");
    let repin = args.get(4).is_some_and(|a| a == "repin");
    let case = golden_input::read_case(name);
    for _ in 0..runs {
        let (layout, wall_ms) = timed_layout(&case, case.pins.as_ref(), threads);
        let digest = layout
            .positions
            .iter()
            .fold(0xcbf2_9ce4_8422_2325_u64, |h, (_, p)| {
                [p.x.to_bits(), p.y.to_bits()]
                    .iter()
                    .fold(h, |h, &bits| (h ^ bits).wrapping_mul(0x100_0000_01b3))
            });
        println!(
            "{name}: {} positions in {wall_ms:.1} ms wall on {threads} threads, digest {digest:016x}",
            layout.positions.len()
        );
        if repin {
            let (pinned, pinned_ms) = timed_layout(&case, Some(&pins_of(&case, &layout)), threads);
            let farthest = layout
                .positions
                .iter()
                .zip(&pinned.positions)
                .map(|((_, a), (_, b))| (a.x - b.x).hypot(a.y - b.y))
                .fold(0.0, f64::max);
            println!("{name}: pinned again in {pinned_ms:.1} ms wall, farthest move {farthest:.2}");
        }
        if print_positions {
            for (id, p) in &layout.positions {
                println!("{id}\t{}\t{}", p.x, p.y);
            }
        }
    }
}
