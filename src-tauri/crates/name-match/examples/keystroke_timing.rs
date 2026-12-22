//! Per-keystroke time of the palette search over a script of `{ nodes, keystrokes }`, nodes as
//! the app's search reads them and keystrokes as `scripts/perf/lib/keystroke-script.mjs` types
//! names. The script arrives on standard input, since this crate opens no file itself:
//!   cargo run --release -p name-match --example keystroke_timing < <folder>/keystroke-script.json

use std::error::Error;
use std::io::Read;
use std::time::Instant;

use name_match::{OntologyIndex, SearchFilter, SearchNode};
use serde::Deserialize;

const RESULT_LIMIT: usize = 20;
const ROUNDS: usize = 3;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ScriptNode {
    id: String,
    kind: String,
    title: String,
    display: Option<String>,
    #[serde(default)]
    display_locales: Vec<(String, String)>,
    summary: Option<String>,
    project_ids: Vec<String>,
}

#[derive(Deserialize)]
struct KeystrokeScript {
    nodes: Vec<ScriptNode>,
    keystrokes: Vec<String>,
}

/// The nearest-rank quantile of sorted times.
fn quantile(sorted: &[f64], percent: usize) -> f64 {
    let rank = (percent * sorted.len())
        .div_ceil(100)
        .clamp(1, sorted.len());
    sorted.get(rank - 1).copied().unwrap_or(0.0)
}

fn main() -> Result<(), Box<dyn Error>> {
    let mut text = String::new();
    std::io::stdin().read_to_string(&mut text)?;
    let KeystrokeScript { nodes, keystrokes } = serde_json::from_str(&text)?;
    let nodes: Vec<SearchNode> = nodes
        .into_iter()
        .map(|node| SearchNode {
            id: node.id,
            kind: node.kind,
            title: node.title,
            display: node.display,
            display_locales: node
                .display_locales
                .into_iter()
                .map(|(_, value)| value)
                .collect(),
            summary: node.summary,
            project_ids: node.project_ids.into_iter().map(Into::into).collect(),
        })
        .collect();

    let started = Instant::now();
    let index = OntologyIndex::new(nodes);
    let build_ms = started.elapsed().as_secs_f64() * 1000.0;
    let filter = SearchFilter::default();
    for query in &keystrokes {
        std::hint::black_box(index.search(query, RESULT_LIMIT, &filter));
    }
    let mut timings = Vec::with_capacity(keystrokes.len() * ROUNDS);
    for _ in 0..ROUNDS {
        for query in &keystrokes {
            let started = Instant::now();
            std::hint::black_box(index.search(query, RESULT_LIMIT, &filter));
            timings.push(started.elapsed().as_secs_f64() * 1000.0);
        }
    }
    timings.sort_by(f64::total_cmp);
    println!(
        "Rust, {} nodes, {} keystrokes x {ROUNDS} rounds after a warm pass (index built in {build_ms:.3} ms):",
        index.len(),
        keystrokes.len()
    );
    println!(
        "  p50 {:.3} ms, p95 {:.3} ms, max {:.3} ms",
        quantile(&timings, 50),
        quantile(&timings, 95),
        timings.last().copied().unwrap_or(0.0)
    );
    Ok(())
}
