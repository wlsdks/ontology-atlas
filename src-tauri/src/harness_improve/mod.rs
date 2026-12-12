//! Harness Improve: a quiet background check of a connected repository's Claude Code sessions and
//! memory that keeps numbers only, proposes at most three habit notes, writes one only on Keep,
//! and judges each kept note once against the sessions before it
//! (`docs/specs/2026-11-27-harness-self-improvement.md`, slice 1).
//!
//! `contract` holds every shared type; `analysis` turns session files into ledger rows and
//! findings, `runtime` schedules checks, keeps the store and answers the page, and `memory`
//! finds the memory folder and makes and reverses a Keep. Improve runs on macOS only
//! (`runtime::commands`), so elsewhere the module builds without the writes and its readers sit
//! unused.
#![cfg_attr(not(target_os = "macos"), allow(dead_code))]

pub mod analysis;
pub mod contract;
pub mod memory;
pub mod runtime;
#[cfg(test)]
mod tests;
