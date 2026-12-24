//! Times folders of several projects as they are opened and saved, beside how small each draws:
//! `cargo run --release -p map-layout --example projects_timing -- <runs> <threads>`.
//!
//! The figures say as much about the computer as about the layout, so nothing checks them.

#![expect(
    clippy::unwrap_used,
    clippy::indexing_slicing,
    reason = "a measuring tool: a bad argument should stop it"
)]

#[path = "../tests/projects_input/made_folder.rs"]
mod projects_input;

use std::time::Instant;

use map_layout::{
    AreaPx, Capability, DialModel, Domain, DomainFlow, FlatLayout, Frame, Ground, LayoutTokens,
    Pins, Title, layout_flat_graph,
};
use projects_input::{Folder, TOKENS, as_one_ground, folder_of, many_projects};

fn alike(count: usize, domains: usize, capabilities: usize) -> Vec<(String, Vec<usize>)> {
    (0..count)
        .map(|k| (format!("p{k:04}"), vec![capabilities; domains]))
        .collect()
}

fn built(projects: &[(String, Vec<usize>)]) -> Folder {
    let sizes: Vec<(&str, Vec<usize>)> = (projects.iter())
        .map(|(name, sizes)| (name.as_str(), sizes.clone()))
        .collect();
    folder_of(&sizes)
}

fn units_per_px(folder: &Folder, layout: &FlatLayout) -> f64 {
    let area = folder.frame.area_px.unwrap();
    let of = layout.extent;
    ((of.max_x - of.min_x) / area.width).max((of.max_y - of.min_y) / area.height)
}

/// What the page sends with the next save.
fn kept(layout: &FlatLayout) -> Pins {
    let at = layout.positions.iter().chain(&layout.item_at);
    Pins {
        positions: at.cloned().collect(),
        compact_titles: layout.compact_titles,
        ..Pins::default()
    }
}

fn main() {
    let mut args = std::env::args().skip(1).map(|a| a.parse().unwrap());
    let runs: usize = args.next().unwrap_or(5);
    let threads: usize = args.next().unwrap_or(1);
    let drawn = |folder: &Folder, pins: Option<&Pins>| {
        let Folder {
            model,
            order,
            frame,
        } = folder;
        layout_flat_graph(model, order, &TOKENS, pins, Some(frame), threads)
    };
    let best = |folder: &Folder, pins: Option<&Pins>| {
        let times = (0..runs.max(1)).map(|_| {
            let started = Instant::now();
            drawn(folder, pins);
            started.elapsed().as_secs_f64() * 1000.0
        });
        times.fold(f64::INFINITY, f64::min)
    };
    println!("units per px, each project on its own ground and all round one mark");
    for (name, folder, _) in many_projects() {
        let own = units_per_px(&folder, &drawn(&folder, None));
        let one = as_one_ground(&folder);
        let one = units_per_px(&one, &drawn(&one, None));
        println!("{name:>20}: {own:6.1} {one:6.1}");
    }
    println!("ms, the best of {runs}: opened, a capability, a domain and a project added");
    for (count, domains, capabilities) in [
        (5, 5, 3),
        (12, 6, 9),
        (50, 2, 6),
        (50, 3, 4),
        (50, 4, 3),
        (300, 2, 1),
        (1000, 1, 1),
    ] {
        let mut projects = alike(count, domains, capabilities);
        let folder = built(&projects);
        let first = drawn(&folder, None);
        let pins = kept(&first);
        projects[count / 2].1[0] += 1;
        let more = built(&projects);
        projects[count / 2].1[0] -= 1;
        projects[count / 2].1.push(2);
        let grown = built(&projects);
        projects[count / 2].1.pop();
        projects.push(("q".to_string(), vec![2, 2]));
        let another = built(&projects);
        println!(
            "{count:>5} of {domains}x{capabilities}, {:>5} concepts: {:7.1} {:7.1} {:7.1} {:7.1}",
            first.positions.len(),
            best(&folder, None),
            best(&more, Some(&pins)),
            best(&grown, Some(&pins)),
            best(&another, Some(&pins)),
        );
    }
    println!("ms, the best of {runs}: a save that touches many projects");
    for count in [100, 200] {
        let mut projects = alike(count, 3, 3);
        let pins = kept(&drawn(&built(&projects), None));
        for (_, domains) in &mut projects {
            domains.push(2);
        }
        let ms = best(&built(&projects), Some(&pins));
        println!("{count:>5} of 3x3, a domain in each: {ms:7.1}");
    }
    let mut projects = alike(1000, 1, 1);
    let pins = kept(&drawn(&built(&projects), None));
    projects.extend(
        alike(20, 6, 6)
            .into_iter()
            .map(|(id, d)| (format!("q{id}"), d)),
    );
    let ms = best(&built(&projects), Some(&pins));
    println!(" 1000 of 1x1, 20 of 6x6 added: {ms:7.1}");
}
