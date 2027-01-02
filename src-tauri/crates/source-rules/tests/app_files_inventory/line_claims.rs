//! What one line of `app-files.toml` says against another line, or against a list only a review
//! lengthens: the files that hold what the person allowed, and the programs whose formats the app
//! writes.

use std::collections::{BTreeMap, BTreeSet};

use crate::file_list::{Kind, Line, Place};
use crate::shown;

/// The files that hold what the person allowed, all in the app data folder itself: anywhere else a
/// sync, a cache sweep or an agent could widen or drop it.
const CONSENT: [&str; 12] = [
    "build-output-rule.json",
    "git-accepted-keys.json",
    "git-auto-pull.json",
    "github-follow.json",
    "granted-source-roots.json",
    "granted-vault-roots.json",
    "hand/turned-off",
    "harness-improve/settings.json",
    "load-read.json",
    "project-settings.json",
    "rule-versions/versions.json",
    "session-list.json",
];

/// The programs `format_of` may name. A line that names one needs no newer case, so a format of
/// Atlas's own never goes in here.
const OTHER_FORMATS: [&str; 9] = [
    "Git",
    "Hugging Face",
    "Hugging Face tokenizers",
    "Node.js",
    "PNG, JPEG, GIF or WebP",
    "Rust, whose panic message each line is",
    "safetensors",
    "tauri-plugin-log",
    "tauri-plugin-window-state",
];

/// The logs that grow with no cap: the two of what left the computer, of which nothing is dropped, the
/// line of each map analysis and the report of each panic. A new log says its cap.
const NO_CAP: [&str; 4] = [
    "source-briefing/.ontology-atlas/llm-audit.jsonl",
    ".ontology-atlas/llm-audit.jsonl",
    ".ontology-atlas/map-analysis.jsonl",
    "panic.log",
];

pub fn offences(lines: &[Line], modules: &BTreeSet<&str>) -> Vec<String> {
    let mut offences = unclear(lines);
    offences.extend(shared_cases(lines, modules));
    offences.extend(consent(lines));
    offences.extend(idle_formats(lines));
    offences.extend(uncapped(lines, &NO_CAP));
    offences
}

/// Lines that contradict each other or themselves.
pub fn unclear(lines: &[Line]) -> Vec<String> {
    let mut seen = BTreeSet::new();
    let mut offences = Vec::new();
    for line in lines {
        let path = shown(line);
        if line.format_field.is_some() && line.format.is_none() {
            offences.push(format!(
                "[R-PERS-1] `{path}` spells a format it does not give"
            ));
        }
        if let Some(program) = &line.format_of {
            if line.format.is_some() || line.newer_case.is_some() {
                offences.push(format!(
                    "[R-PERS-1] `{path}` has a format of Atlas's own or of `{program}`, not both"
                ));
            }
            if !OTHER_FORMATS.contains(&program.as_str()) {
                offences.push(format!(
                    "[R-PERS-1] `{path}` names `{program}`, which is no program of OTHER_FORMATS in \
                     `line_claims.rs`: leave `format_of` out of a file Atlas shapes itself and give \
                     it a `newer_case`; add the program only where its own code reads the file"
                ));
            }
        }
        if !seen.insert(path.clone()) {
            offences.push(format!(
                "[R-PERS-1] `{path}` has two lines: a file has one owner, and its other writers go \
                 in `also_written_by`"
            ));
        }
    }
    offences
}

/// R-PERS-10: a log without its cap, and an exception nothing needs.
pub fn uncapped(lines: &[Line], excepted: &[&str]) -> Vec<String> {
    let mut idle: BTreeSet<&str> = excepted.iter().copied().collect();
    let mut offences = Vec::new();
    for line in lines
        .iter()
        .filter(|line| line.kind == Kind::Log && line.cap.is_none())
    {
        let path = shown(line);
        if !idle.remove(path.as_str()) {
            offences.push(format!(
                "[R-PERS-10] `{path}` grows with no cap: bound it where it is written, and say the \
                 bound in its `cap`"
            ));
        }
    }
    offences.extend(idle.iter().map(|path| {
        format!("[R-PERS-10] `{path}` is no log without a cap: remove it from NO_CAP")
    }));
    offences
}

/// A case proves one file, or several that one module of the app tells apart from a newer build's.
pub fn shared_cases(lines: &[Line], modules: &BTreeSet<&str>) -> Vec<String> {
    let mut by_case: BTreeMap<&str, Vec<&Line>> = BTreeMap::new();
    for line in lines {
        if let Some(case) = &line.newer_case {
            by_case.entry(case).or_default().push(line);
        }
    }
    let mut offences = Vec::new();
    for (case, sharing) in by_case {
        let paths: Vec<String> = sharing.iter().map(|line| shown(line)).collect();
        let readers: BTreeSet<Option<&str>> = sharing
            .iter()
            .map(|line| line.told_apart_by.as_deref())
            .collect();
        let one_reader = match readers.first() {
            Some(Some(reader)) if readers.len() == 1 => modules.contains(reader),
            _ => false,
        };
        if sharing.len() > 1 && !one_reader {
            offences.push(format!(
                "[T22] {paths:?} share the case `{case}`: a newer file is kept as it is; see \
                 persistence.md 2.1. Give each its own case, or, where one shipped module tells a \
                 newer build's file apart for all of them, name it in `told_apart_by` of each"
            ));
        } else if sharing.len() == 1 && readers != BTreeSet::from([None]) {
            offences.push(format!(
                "[T22] {paths:?} has its case to itself: remove its `told_apart_by`"
            ));
        }
    }
    offences
}

pub fn consent(lines: &[Line]) -> Vec<String> {
    let kept = |line: &Line| line.place == Place::AppData && line.base.is_none();
    let mut offences: Vec<String> = CONSENT
        .iter()
        .filter(|path| {
            !lines
                .iter()
                .any(|line| line.path == **path && line.consent && kept(line))
        })
        .map(|path| {
            format!(
                "[R-PERS-1] `{path}` holds what the person allowed: its line says `consent = true` \
                 and `place = \"app-data\"`, with no other `base`"
            )
        })
        .collect();
    offences.extend(
        lines
            .iter()
            .filter(|line| line.consent && !CONSENT.contains(&line.path.as_str()))
            .map(|line| {
                format!(
                    "[R-PERS-1] `{}` says it holds what the person allowed: add it to CONSENT in \
                     `line_claims.rs`, which keeps its place",
                    shown(line)
                )
            }),
    );
    offences
}

fn idle_formats(lines: &[Line]) -> Vec<String> {
    OTHER_FORMATS
        .iter()
        .filter(|program| {
            !lines
                .iter()
                .any(|line| line.format_of.as_deref() == Some(**program))
        })
        .map(|program| {
            format!("[R-PERS-1] no line has a format of `{program}`: remove it from OTHER_FORMATS")
        })
        .collect()
}
