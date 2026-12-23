//! Times the layout of a folder of five projects and 200 concepts, and of the same folder saved
//! again: `cargo run --release -p map-layout --example projects_timing -- <runs> <threads>`.

#![allow(
    clippy::unwrap_used,
    reason = "a measuring tool: a bad argument should stop it"
)]

#[path = "../tests/projects_input/mod.rs"]
mod projects_input;

use std::time::Instant;

use map_layout::{
    AreaPx, Capability, DialModel, Domain, DomainFlow, Frame, Ground, LayoutTokens, Title,
    layout_flat_graph,
};
use projects_input::{Folder, TOKENS, folder};

fn main() {
    let mut args = std::env::args().skip(1).map(|a| a.parse().unwrap());
    let runs: usize = args.next().unwrap_or(5);
    let threads: usize = args.next().unwrap_or(1);
    let alike: &[(&str, usize, usize)] = &[
        ("a", 6, 3),
        ("b", 5, 2),
        ("c", 4, 2),
        ("d", 3, 2),
        ("e", 2, 2),
    ];
    let led: &[(&str, usize, usize)] = &[
        ("a", 14, 3),
        ("b", 3, 2),
        ("c", 3, 1),
        ("d", 2, 1),
        ("e", 1, 1),
    ];
    for (name, projects) in [("alike", alike), ("one leads", led)] {
        let Folder {
            model,
            order,
            frame,
        } = folder(projects);
        for _ in 0..runs {
            let started = Instant::now();
            let layout = layout_flat_graph(&model, &order, &TOKENS, None, Some(&frame), threads);
            let ms = started.elapsed().as_secs_f64() * 1000.0;
            println!("{name}: {} concepts in {ms:.1} ms", layout.positions.len());
        }
    }
}
