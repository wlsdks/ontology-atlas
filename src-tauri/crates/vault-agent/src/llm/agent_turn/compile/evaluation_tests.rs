//! One Compile turn for `pnpm evaluate:wiki` (`scripts/benchmark/evaluate-wiki-accumulation.mjs`):
//! the script names a folder of fictional pages and a loopback runner, and reads back what the
//! app's own turn sent, heard and proposed. Ignored in an ordinary run, since it needs both files.

use std::sync::{Arc, Mutex};
use std::time::Instant;

use serde_json::{Value, json};

use super::turn_tests::{audit_lines, start_with};
use crate::llm::http::{Answer, Call, Failure, Stop};
use crate::llm::logged::{Network, Transport};
use model_calls::llm_audit::AuditReservation;

/// The network, with each request and answer kept for the report.
#[derive(Default)]
struct Recorded(Mutex<Vec<Value>>);

impl Transport for Recorded {
    fn post(
        &self,
        line: &AuditReservation,
        call: &Call<'_>,
        stop: Stop<'_>,
    ) -> Result<Answer, Failure> {
        let started = Instant::now();
        let answer = Network.post(line, call, stop);
        if !call.place.as_str().ends_with("/api/show") {
            let body = call.body.unwrap_or_default();
            self.0.lock().unwrap().push(json!({
                "request": serde_json::from_slice::<Value>(body).unwrap_or_default(),
                "response": answer.as_ref().map_or_default(Answer::text),
                "seconds": started.elapsed().as_secs_f64(),
            }));
        }
        answer
    }
}

#[test]
#[ignore = "run by `pnpm evaluate:wiki`, which writes its request"]
fn one_turn_for_the_wiki_evaluation() {
    let path = |name: &str| std::env::var(name).unwrap_or_else(|_| panic!("{name} is not set"));
    let request = std::fs::read(path("ATLAS_COMPILE_TURN_REQUEST")).unwrap();
    let turn: super::protocol::CompileTurnRequest = serde_json::from_slice(&request).unwrap();
    let folder = std::path::PathBuf::from(&turn.vault_path);
    let transport = Arc::new(Recorded::default());
    let run = start_with(
        "wiki-evaluation",
        turn,
        Arc::clone(&transport) as Arc<dyn Transport>,
    );
    let end = run.slow_end();
    let report = json!({
        "end": end.as_ref().ok(),
        "error": end.as_ref().err(),
        "events": *run.events.lock().unwrap(),
        "sends": *transport.0.lock().unwrap(),
        "audit": audit_lines(&folder),
    });
    std::fs::write(path("ATLAS_COMPILE_TURN_REPORT"), report.to_string()).unwrap();
}
