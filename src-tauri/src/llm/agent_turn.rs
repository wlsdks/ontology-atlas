//! The API-key agent's turn: compose each provider body, read each answer, run the tool calls
//! through the gate, judge citations and count the audit scope. The rounds are pure: the send,
//! the tool server, the gate and the event sink are traits `rounds.rs` defines, proven against
//! the TypeScript loop's recorded goldens (`goldens/typescript/`) with fakes. The app's side of
//! each is `command.rs` (the commands, the event channel), `write_gate.rs` (the gate), `outbound.rs` (its
//! logged sends) and `server_tools.rs` (the bundled tool server).
// No send, socket or program (`clippy.toml`): its sends are `logged::send_logged`'s, with a line.
#![deny(clippy::disallowed_methods, clippy::disallowed_types)]

pub(crate) mod citation;
pub(crate) mod command;
pub(crate) mod compile;
pub(crate) mod next_step;
pub(crate) mod notice;
pub(crate) mod ordered_json;
mod outbound;
pub(crate) mod protocol;
pub(crate) mod provider;
pub(crate) mod rounds;
pub(crate) mod scope;
mod server_tools;
pub(crate) mod tool_branches;
mod write_gate;

#[cfg(test)]
mod bindings_tests;
#[cfg(test)]
mod citation_tests;
#[cfg(test)]
mod endings_tests;
#[cfg(test)]
mod golden_tests;
#[cfg(test)]
mod next_step_tests;
#[cfg(test)]
mod ordered_json_tests;
#[cfg(test)]
mod provider_tests;
#[cfg(test)]
mod rounds_tests;
#[cfg(test)]
mod scope_tests;
#[cfg(test)]
mod tests;

/// Text as the panel's JavaScript read it: its whitespace class (`\s`, `trim`) is Unicode's
/// space separators, line terminators and U+FEFF, not Rust's `char::is_whitespace`.
pub(crate) mod js_text {
    pub(crate) fn is_space(character: char) -> bool {
        matches!(
            character,
            '\t' | '\n' | '\u{b}' | '\u{c}' | '\r' | ' ' | '\u{a0}' | '\u{1680}' | '\u{2000}'
                ..='\u{200a}'
                    | '\u{2028}'
                    | '\u{2029}'
                    | '\u{202f}'
                    | '\u{205f}'
                    | '\u{3000}'
                    | '\u{feff}'
        )
    }

    /// A line terminator, which a regular expression's `.` does not match.
    pub(crate) fn is_line_break(unit: u16) -> bool {
        matches!(unit, 0x0a | 0x0d | 0x2028 | 0x2029)
    }

    pub(crate) fn trim(text: &str) -> &str {
        text.trim_matches(is_space)
    }

    pub(crate) fn trim_start(text: &str) -> &str {
        text.trim_start_matches(is_space)
    }

    /// `text.replace(/\s+/g, ' ')`.
    pub(crate) fn collapse_space(text: &str) -> String {
        let mut out = String::with_capacity(text.len());
        let mut in_space = false;
        for character in text.chars() {
            if is_space(character) {
                if !in_space {
                    out.push(' ');
                }
                in_space = true;
            } else {
                out.push(character);
                in_space = false;
            }
        }
        out
    }

    /// `text.split(/\n{2,}/)`.
    pub(crate) fn split_blank_line_runs(text: &str) -> Vec<&str> {
        let mut parts = Vec::new();
        let mut start = 0;
        let bytes = text.as_bytes();
        let mut at = 0;
        while at < bytes.len() {
            if bytes.get(at) == Some(&b'\n') && bytes.get(at + 1) == Some(&b'\n') {
                parts.push(text.get(start..at).unwrap_or_default());
                while bytes.get(at) == Some(&b'\n') {
                    at += 1;
                }
                start = at;
            } else {
                at += 1;
            }
        }
        parts.push(text.get(start..).unwrap_or_default());
        parts
    }
}
