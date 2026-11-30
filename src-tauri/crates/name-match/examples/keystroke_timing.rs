//! Per-keystroke time of the palette search over the nodes and keystroke script that
//! `tests/corpus/write-corpus.mjs --keystrokes <folder>` writes, beside the TypeScript time it
//! prints for the same input:
//!   cargo run --release -p name-match --example keystroke_timing -- <folder>

use std::error::Error;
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

fn read_json<T: for<'de> Deserialize<'de>>(path: &std::path::Path) -> Result<T, Box<dyn Error>> {
    let text =
        std::fs::read_to_string(path).map_err(|error| format!("{}: {error}", path.display()))?;
    Ok(serde_json::from_str(&text).map_err(|error| format!("{}: {error}", path.display()))?)
}

/// The nearest-rank quantile of sorted times.
fn quantile(sorted: &[f64], share: f64) -> f64 {
    let rank = ((share * sorted.len() as f64).ceil() as usize).clamp(1, sorted.len());
    sorted.get(rank - 1).copied().unwrap_or(0.0)
}

fn main() -> Result<(), Box<dyn Error>> {
    let folder = std::path::PathBuf::from(
        std::env::args()
            .nth(1)
            .ok_or("usage: keystroke_timing <folder the corpus writer filled>")?,
    );
    let nodes: Vec<ScriptNode> = read_json(&folder.join("nodes.json"))?;
    let keystrokes: Vec<String> = read_json(&folder.join("keystrokes.json"))?;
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
            project_ids: node.project_ids,
        })
        .collect();

    let started = Instant::now();
    let index = OntologyIndex::new(&nodes);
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
        quantile(&timings, 0.5),
        quantile(&timings, 0.95),
        timings.last().copied().unwrap_or(0.0)
    );
    Ok(())
}
