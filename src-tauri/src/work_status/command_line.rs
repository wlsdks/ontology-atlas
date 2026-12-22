//! One rule for a command an agent runs, whether it was read from a session file or from an Atlas
//! conversation's request, so masking and cutting are the same everywhere: secret-named values
//! become `••••` and the home folder `~` before anything else looks at the text; the lead-in (`cd … &&`, settings,
//! `timeout` and the like) is dropped; the first command left is shown as whole arguments; a file
//! written from a heredoc shows its program and the file's name; an inline script, loop or block
//! shows its program and the agent's description, else its line count. Pure: nothing is run,
//! opened or kept.

#[cfg(any(target_os = "macos", test))]
mod opened_files;
#[cfg(test)]
mod tests;

use serde::Serialize;
use unicode_segmentation::UnicodeSegmentation;

use super::agent_sessions::plain_text::{PlainText, is_line_break, is_removed};
#[cfg(any(target_os = "macos", test))]
pub(crate) use opened_files::{NamedFile, files_opened};

/// The shown words, joined by spaces, hold at most this many characters.
pub(crate) const WORDS_MAX_CHARS: usize = 160;
/// The whole command, as the opened agent shows it.
pub(crate) const FULL_MAX_CHARS: usize = 4096;
/// A Bash or Task `description`.
pub(crate) const DESCRIPTION_MAX_CHARS: usize = 80;
/// What a secret-named value is shown as.
pub(crate) const MASK: &str = "••••";
/// A command longer than this is reduced from its first part only; `full` never shows more.
const INPUT_MAX_BYTES: usize = 256 * 1024;
const ELLIPSIS: char = '…';

/// A step's kind, from its command's words alone and only when certain. The page's `compiling`
/// comes from program names, never from here.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum StepKind {
    Test,
    Build,
    Typecheck,
    Lint,
    Install,
}

/// What a step's line shows: the command or target as whole arguments, and what explains it.
#[derive(Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct StepLine {
    pub(crate) words: Vec<String>,
    /// The whole command, masked; `None` for a step that is not a command.
    pub(crate) full: Option<String>,
    pub(crate) description: Option<PlainText>,
    /// The lines of an inline script, loop or block that says nothing by itself.
    pub(crate) script_lines: Option<u32>,
    pub(crate) kind: Option<StepKind>,
}

/// A line holds what an agent ran: its `Debug` form says how much, never what.
impl std::fmt::Debug for StepLine {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(
            formatter,
            "StepLine({} words, kind {:?})",
            self.words.len(),
            self.kind
        )
    }
}

/// Where an explicit `git push` sends: its remote and refspecs as written, masked.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PushTarget {
    pub(crate) remote: String,
    pub(crate) refspecs: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct CommandLineRead {
    pub(crate) line: StepLine,
    pub(crate) push: Option<PushTarget>,
    /// The line shows the whole command: one simple command on one line, no chain, script,
    /// heredoc or loop, nothing dropped (a lead-in, a wrapper, a duplicate or `/dev/null`
    /// redirection, a comment), no file name shortened and no word cut. Masking keeps it whole.
    pub(crate) whole: bool,
}

/// A command reduced by the rule, with the agent's own `description` when it gave one.
/// O(length of the command).
pub(crate) fn read_command(command: &str, description: Option<&str>) -> CommandLineRead {
    let command = cut_bytes(command, INPUT_MAX_BYTES);
    let masked = shown_text(command);
    let description = description.and_then(|text| masked_line(text, DESCRIPTION_MAX_CHARS));
    let tokens = tokenize(&masked);
    let commands = split_commands(&tokens);
    let shown = reduce(&commands, &masked);
    let push = push_target(&shown.values);
    let words = cut_words(&shown.words);
    let whole = shown.script_lines.is_none()
        && commands.len() == 1
        && !masked.trim().contains('\n')
        && !tokens
            .iter()
            .any(|token| matches!(token, Token::Operator(_) | Token::Newline))
        && !words.is_empty()
        && single_spaced(&words.join(" ")) == single_spaced(&masked);
    CommandLineRead {
        whole,
        line: StepLine {
            words,
            full: Some(full_text(&masked)),
            description,
            script_lines: shown.script_lines,
            kind: if shown.script_lines.is_some() {
                None
            } else {
                kind_of(&shown.values)
            },
        },
        push,
    }
}

/// Prose an agent wrote (a description, a question, a task) as one masked line of at most
/// `max_chars`: a secret it quotes is masked as in a command, before it is cleaned and cut.
pub(crate) fn masked_line(text: &str, max_chars: usize) -> Option<PlainText> {
    PlainText::line(&shown_text(cut_bytes(text, INPUT_MAX_BYTES)), max_chars)
}

/// `text` with each run of white space one space: how the shown words are held against what was
/// written.
fn single_spaced(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// The line of a step that is not a command: its one target (a file, pattern, address or query),
/// masked and cleaned, as one word. Only the session files read it, and they run on macOS alone.
#[cfg(any(target_os = "macos", test))]
pub(crate) fn target_line(target: &str, description: Option<&str>) -> StepLine {
    let word = clean_word(&shown_text(cut_bytes(target, INPUT_MAX_BYTES)));
    StepLine {
        words: cut_words(
            &[word]
                .into_iter()
                .filter(|w| !w.is_empty())
                .collect::<Vec<_>>(),
        ),
        full: None,
        description: description.and_then(|text| masked_line(text, DESCRIPTION_MAX_CHARS)),
        script_lines: None,
        kind: None,
    }
}

/// A line naming nothing: a tool used without a target.
#[cfg(target_os = "macos")]
pub(crate) fn empty_line() -> StepLine {
    StepLine {
        words: vec![],
        full: None,
        description: None,
        script_lines: None,
        kind: None,
    }
}

/// Any text an agent wrote, as a line may show it: secrets masked, the home folder as `~`.
fn shown_text(text: &str) -> String {
    let masked = mask_secrets(text);
    match crate::home::home_folder() {
        Some(home) => home_as_tilde(&masked, &home.to_string_lossy()),
        None => masked,
    }
}

/// `text` with the folder `home` written `~`, never a longer name that begins with it. O(length).
fn home_as_tilde(text: &str, home: &str) -> String {
    let home = home.trim_end_matches(['/', '\\']);
    if home.is_empty() {
        return text.to_string();
    }
    let bytes = text.as_bytes();
    let mut out = String::with_capacity(text.len());
    let mut copied = 0;
    for (at, _) in text.match_indices(home) {
        let end = at + home.len();
        let next = byte_at(bytes, end);
        let goes_on = is_name_byte(next)
            || !next.is_ascii()
            || (next == b'.' && is_name_byte(byte_at(bytes, end + 1)));
        if goes_on || (at > 0 && is_name_byte(byte_at(bytes, at - 1))) {
            continue;
        }
        out.push_str(&text[copied..at]);
        out.push('~');
        copied = end;
    }
    out.push_str(&text[copied..]);
    out
}

fn cut_bytes(text: &str, max: usize) -> &str {
    if text.len() <= max {
        return text;
    }
    let mut end = max;
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    &text[..end]
}

// ---------------------------------------------------------------------------------------------
// Secrets
// ---------------------------------------------------------------------------------------------

/// Whether a variable, flag, header or key of this name holds a secret: `*_TOKEN`, `*_KEY`,
/// `*SECRET*`, `*PASSWORD*`, `Authorization`, a cookie and the like. Case and `-`/`_` do not
/// matter. Masking a value that was no secret costs a word; missing one would show it.
pub(crate) fn is_secret_name(name: &str) -> bool {
    let name: String = name
        .chars()
        .map(|c| {
            if c == '-' {
                '_'
            } else {
                c.to_ascii_uppercase()
            }
        })
        .collect();
    let name = name.trim_matches('_');
    ["SECRET", "PASSWORD", "PASSWD", "CREDENTIAL", "PRIVATE_KEY"]
        .iter()
        .any(|part| name.contains(part))
        || ["TOKEN", "_KEY", "APIKEY", "_PAT", "_AUTH"]
            .iter()
            .any(|end| name.ends_with(end))
        || matches!(
            name,
            "AUTHORIZATION" | "PROXY_AUTHORIZATION" | "COOKIE" | "SET_COOKIE" | "AUTH" | "PASS"
        )
}

/// Names whose value runs to the end of its quote or line, spaces included (`Bearer x`).
fn is_header_name(name: &str) -> bool {
    let upper = name.to_ascii_uppercase().replace('-', "_");
    matches!(
        upper.as_str(),
        "AUTHORIZATION" | "PROXY_AUTHORIZATION" | "COOKIE" | "SET_COOKIE"
    )
}

/// Prefixes of tokens that are secrets by their shape alone, whatever names them.
const TOKEN_PREFIXES: &[&str] = &[
    "github_pat_",
    "ghp_",
    "gho_",
    "ghu_",
    "ghs_",
    "ghr_",
    "glpat-",
    "xoxb-",
    "xoxp-",
    "xoxa-",
    "sk_live_",
    "sk_test_",
    "sk-",
    "npm_",
    "AKIA",
    "AIza",
];
/// How a JSON Web Token begins, and any other JSON object in base64.
const JSON_TOKEN_START: &str = "eyJ";
/// A token shape needs at least this many characters after its prefix.
const TOKEN_MIN_TAIL: usize = 16;

/// The byte at `index`, or NUL past the end: no rule here matches NUL.
fn byte_at(bytes: &[u8], index: usize) -> u8 {
    bytes.get(index).copied().unwrap_or(0)
}

fn is_name_byte(byte: u8) -> bool {
    byte.is_ascii_alphanumeric() || byte == b'_' || byte == b'-'
}

/// Characters that end an unquoted value.
fn ends_value(byte: u8) -> bool {
    byte.is_ascii_whitespace()
        || matches!(
            byte,
            b'"' | b'\'' | b';' | b'&' | b'|' | b')' | b'(' | b',' | b'}' | b']' | b'<' | b'>'
        )
}

/// The text with every secret-named value, URL password and token-shaped word replaced by
/// `MASK`: `NAME=value`, `NAME: value`, `"name": "value"`, `--name value`, `--name=value`,
/// `Authorization: Bearer …` to its quote or line end, `scheme://user:password@`, `eyJ…`, and
/// curl's `-u user:password`. O(length).
pub(crate) fn mask_secrets(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = String::with_capacity(text.len());
    let mut copied = 0;
    let mut index = 0;
    let mut after_curl = false;
    while index < bytes.len() {
        // `scheme://user:password@host`
        if bytes.get(index..).unwrap_or_default().starts_with(b"://")
            && let Some((colon, at)) = url_password(bytes, index + 3)
        {
            out.push_str(&text[copied..=colon]);
            out.push_str(MASK);
            copied = at;
            index = at;
            continue;
        }
        let starts_name = is_name_byte(byte_at(bytes, index))
            && (index == 0 || !is_name_byte(byte_at(bytes, index - 1)));
        if !starts_name {
            index += 1;
            continue;
        }
        let mut end = index;
        while end < bytes.len() && is_name_byte(byte_at(bytes, end)) {
            end += 1;
        }
        let name = &text[index..end];
        if let Some(tail) = TOKEN_PREFIXES
            .iter()
            .find(|prefix| name.starts_with(**prefix))
            .map(|prefix| name.len() - prefix.len())
            && tail >= TOKEN_MIN_TAIL
        {
            out.push_str(&text[copied..index]);
            out.push_str(MASK);
            copied = end;
            index = end;
            continue;
        }
        if let Some(from) = name.find(JSON_TOKEN_START).map(|offset| index + offset) {
            let to = json_token_end(bytes, from);
            if to - from >= JSON_TOKEN_START.len() + TOKEN_MIN_TAIL {
                out.push_str(&text[copied..from]);
                out.push_str(MASK);
                copied = to;
                index = to;
                continue;
            }
        }
        after_curl |= name == "curl";
        if let Some((from, to)) = user_password(bytes, index, name, after_curl) {
            out.push_str(&text[copied..from]);
            out.push_str(MASK);
            copied = to;
            index = to;
            continue;
        }
        if !is_secret_name(name) {
            index = end;
            continue;
        }
        let flag = name.starts_with('-');
        if let Some((value_start, value_end)) = secret_value(bytes, end, flag, name) {
            out.push_str(&text[copied..value_start]);
            out.push_str(MASK);
            copied = value_end;
            index = value_end;
        } else {
            index = end;
        }
    }
    out.push_str(&text[copied..]);
    out
}

/// Where a token starting at `from` ends: its base64 parts and the dots between them.
fn json_token_end(bytes: &[u8], from: usize) -> usize {
    let mut end = from;
    while is_name_byte(byte_at(bytes, end))
        || matches!(byte_at(bytes, end), b'.' | b'+' | b'/' | b'=')
    {
        end += 1;
    }
    end
}

/// curl's options without a value that may stand before `u` in one word, as in `-sSu`.
const CURL_FLAGS: &[u8] = b"0123456#BGIJLNOSZafgijklnpqsv";

/// The span of a password given as `--user name:password` or, after the word `curl`, as `-u`,
/// alone, behind other flags or with its value in the same word (`-uname:password`); `-U` and
/// `--proxy-user` alike. `option` is the word at `at`.
fn user_password(
    bytes: &[u8],
    at: usize,
    option: &str,
    after_curl: bool,
) -> Option<(usize, usize)> {
    let mut value = if matches!(option, "--user" | "--proxy-user") {
        at + option.len()
    } else {
        let short = option.strip_prefix('-').filter(|_| after_curl)?;
        at + 2 + short.bytes().position(|flag| !CURL_FLAGS.contains(&flag))?
    };
    let own_word = value == at + option.len();
    if !own_word && !matches!(byte_at(bytes, value - 1), b'u' | b'U') {
        return None;
    }
    if own_word {
        if !option.starts_with("--") && !option.ends_with(['u', 'U']) {
            return None;
        }
        // Past what separates it from its value, in a shell or in a script's list of arguments.
        loop {
            match byte_at(bytes, value) {
                b' ' | b'\t' | b'=' | b',' | b'"' | b'\'' => value += 1,
                b'\\' if byte_at(bytes, value + 1) == b'\n' => value += 2,
                _ => break,
            }
        }
    }
    let quote = Some(byte_at(bytes, value - 1)).filter(|byte| is_quote(*byte));
    let ends = |byte: u8| match quote {
        Some(quote) => byte == quote || byte == b'\n',
        None => ends_value(byte),
    };
    let mut colon = None;
    let mut end = value;
    while end < bytes.len() && !ends(byte_at(bytes, end)) {
        if byte_at(bytes, end) == b':' && colon.is_none() {
            colon = Some(end);
        }
        end += 1;
    }
    colon
        .map(|colon| (colon + 1, end))
        .filter(|(from, to)| from < to)
}

/// After `://`: the span of a password in `user:password@`, as (the colon, the `@`).
fn url_password(bytes: &[u8], from: usize) -> Option<(usize, usize)> {
    let mut colon = None;
    for (offset, byte) in bytes.get(from..).unwrap_or_default().iter().enumerate() {
        let at = from + offset;
        match byte {
            b'@' => return colon.map(|colon| (colon, at)),
            b':' if colon.is_none() => colon = Some(at),
            b'/' | b'?' | b'#' => return None,
            byte if ends_value(*byte) => return None,
            _ => {}
        }
    }
    None
}

/// The span of the value a secret name at `name_end` holds, or `None` when nothing follows it.
fn secret_value(bytes: &[u8], name_end: usize, flag: bool, name: &str) -> Option<(usize, usize)> {
    let mut at = name_end;
    // `"api_key": "x"`: a quote closing the name.
    if at < bytes.len() && matches!(byte_at(bytes, at), b'"' | b'\'') {
        at += 1;
    }
    let separator = bytes.get(at).copied();
    match separator {
        Some(b'=' | b':') => {
            at += 1;
            while at < bytes.len() && (byte_at(bytes, at) == b' ' || byte_at(bytes, at) == b'\t') {
                at += 1;
            }
        }
        // `--token value`
        Some(b' ' | b'\t') if flag => {
            while at < bytes.len() && (byte_at(bytes, at) == b' ' || byte_at(bytes, at) == b'\t') {
                at += 1;
            }
            if at >= bytes.len()
                || byte_at(bytes, at) == b'-'
                || ends_value(byte_at(bytes, at)) && !is_quote(byte_at(bytes, at))
            {
                return None;
            }
        }
        _ => return None,
    }
    if at >= bytes.len() {
        return None;
    }
    if is_quote(byte_at(bytes, at)) {
        let quote = byte_at(bytes, at);
        let start = at + 1;
        let mut end = start;
        while end < bytes.len() && byte_at(bytes, end) != quote && byte_at(bytes, end) != b'\n' {
            end += if byte_at(bytes, end) == b'\\' { 2 } else { 1 };
        }
        let end = end.min(bytes.len());
        return (end > start).then_some((start, end));
    }
    let start = at;
    let mut end = start;
    if is_header_name(name) {
        while end < bytes.len() && !matches!(byte_at(bytes, end), b'"' | b'\'' | b'\n' | b'\r') {
            end += 1;
        }
    } else {
        while end < bytes.len() && !ends_value(byte_at(bytes, end)) {
            end += 1;
        }
    }
    (end > start).then_some((start, end))
}

fn is_quote(byte: u8) -> bool {
    byte == b'"' || byte == b'\''
}

// ---------------------------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Eq)]
enum Token {
    /// An argument as written, and its value with quotes and escapes taken away.
    Word {
        raw: String,
        value: String,
    },
    Redirect(Redirect),
    Operator(Operator),
    Newline,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Operator {
    /// `&&`.
    And,
    /// `||`.
    Or,
    /// `|`, `|&`.
    Pipe,
    /// `;`, `;;`.
    Next,
    /// `&`.
    Background,
    /// `(`, `)`.
    Paren,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct Redirect {
    kind: RedirectKind,
    op: String,
    /// The file as written and its value; `None` for a duplicate (`2>&1`) or a heredoc.
    target: Option<(String, String)>,
    /// A heredoc's body lines.
    heredoc_lines: Option<u32>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum RedirectKind {
    Output,
    Input,
    Duplicate,
    Heredoc,
    HereString,
}

struct PendingHeredoc {
    token: usize,
    delimiter: String,
    strip_tabs: bool,
}

/// The shell words of `text`: arguments, redirections, operators and line ends; comments and
/// heredoc bodies are taken out, a body counted by its lines. Quotes, `$(…)` and backslashes keep
/// an argument whole. A shell grammar error reads on as far as it can. O(length).
fn tokenize(text: &str) -> Vec<Token> {
    let bytes = text.as_bytes();
    let mut tokens = Vec::new();
    let mut pending: Vec<PendingHeredoc> = Vec::new();
    let mut at = 0;
    while at < bytes.len() {
        let byte = byte_at(bytes, at);
        match byte {
            b' ' | b'\t' | b'\r' => at += 1,
            b'\\' if bytes.get(at + 1) == Some(&b'\n') => at += 2,
            b'\n' => {
                tokens.push(Token::Newline);
                at += 1;
                for heredoc in pending.drain(..) {
                    let (lines, next) = heredoc_body(text, at, &heredoc);
                    if let Some(Token::Redirect(redirect)) = tokens.get_mut(heredoc.token) {
                        redirect.heredoc_lines = Some(lines);
                    }
                    at = next;
                }
            }
            b'#' => {
                while at < bytes.len() && byte_at(bytes, at) != b'\n' {
                    at += 1;
                }
            }
            b'&' | b'|' | b';' | b'(' | b')' => {
                if byte == b'&' && bytes.get(at + 1) == Some(&b'>') {
                    let (redirect, next) = read_redirect(text, at);
                    tokens.push(Token::Redirect(redirect));
                    at = next;
                    continue;
                }
                let doubled = bytes.get(at + 1) == Some(&byte) && byte != b'(' && byte != b')';
                let piped_error = byte == b'|' && bytes.get(at + 1) == Some(&b'&');
                at += if doubled || piped_error { 2 } else { 1 };
                tokens.push(Token::Operator(match (byte, doubled) {
                    (b'&', true) => Operator::And,
                    (b'&', false) => Operator::Background,
                    (b'|', true) => Operator::Or,
                    (b'|', false) => Operator::Pipe,
                    (b';', _) => Operator::Next,
                    _ => Operator::Paren,
                }));
            }
            b'<' | b'>' => {
                let (redirect, next) = read_redirect(text, at);
                push_redirect(&mut tokens, &mut pending, redirect);
                at = next;
            }
            b'0'..=b'9' if starts_numbered_redirect(bytes, at) => {
                let (redirect, next) = read_redirect(text, at);
                push_redirect(&mut tokens, &mut pending, redirect);
                at = next;
            }
            _ => {
                let (raw, value, next) = read_word(text, at);
                tokens.push(Token::Word { raw, value });
                at = next.max(at + 1);
            }
        }
    }
    tokens
}

fn push_redirect(tokens: &mut Vec<Token>, pending: &mut Vec<PendingHeredoc>, redirect: Redirect) {
    if redirect.kind == RedirectKind::Heredoc
        && let Some((_, delimiter)) = &redirect.target
    {
        pending.push(PendingHeredoc {
            token: tokens.len(),
            delimiter: delimiter.clone(),
            strip_tabs: redirect.op.ends_with('-'),
        });
        tokens.push(Token::Redirect(Redirect {
            target: None,
            ..redirect
        }));
        return;
    }
    tokens.push(Token::Redirect(redirect));
}

/// `2>`, `10>>`: digits then `<` or `>`.
fn starts_numbered_redirect(bytes: &[u8], at: usize) -> bool {
    if at > 0
        && !byte_at(bytes, at - 1).is_ascii_whitespace()
        && !matches!(byte_at(bytes, at - 1), b';' | b'&' | b'|' | b'(')
    {
        return false;
    }
    let mut end = at;
    while end < bytes.len() && byte_at(bytes, end).is_ascii_digit() {
        end += 1;
    }
    matches!(bytes.get(end), Some(b'<' | b'>'))
}

/// The lines of a heredoc body starting at `from`, and where the line after its delimiter begins.
fn heredoc_body(text: &str, from: usize, heredoc: &PendingHeredoc) -> (u32, usize) {
    let mut lines = 0u32;
    let mut at = from;
    while at < text.len() {
        let end = text[at..]
            .find('\n')
            .map_or(text.len(), |offset| at + offset);
        let line = &text[at..end];
        let line = if heredoc.strip_tabs {
            line.trim_start_matches('\t')
        } else {
            line
        };
        let next = (end + 1).min(text.len());
        if line.trim_end_matches('\r') == heredoc.delimiter {
            return (lines, next);
        }
        lines = lines.saturating_add(1);
        at = if end == text.len() { end } else { next };
    }
    (lines, text.len())
}

fn read_redirect(text: &str, from: usize) -> (Redirect, usize) {
    let bytes = text.as_bytes();
    let mut at = from;
    while at < bytes.len() && byte_at(bytes, at).is_ascii_digit() {
        at += 1;
    }
    let rest = &text[at..];
    let operators = [
        ("&>>", RedirectKind::Output),
        ("&>", RedirectKind::Output),
        ("<<<", RedirectKind::HereString),
        ("<<-", RedirectKind::Heredoc),
        ("<<", RedirectKind::Heredoc),
        ("<&", RedirectKind::Duplicate),
        (">&", RedirectKind::Duplicate),
        (">>", RedirectKind::Output),
        (">|", RedirectKind::Output),
        ("<>", RedirectKind::Input),
        (">", RedirectKind::Output),
        ("<", RedirectKind::Input),
    ];
    let (op, kind) = operators
        .iter()
        .find(|(op, _)| rest.starts_with(op))
        .copied()
        .unwrap_or((">", RedirectKind::Output));
    let op_text = text[from..at + op.len()].to_string();
    at += op.len();
    while at < bytes.len() && (byte_at(bytes, at) == b' ' || byte_at(bytes, at) == b'\t') {
        at += 1;
    }
    let target = if at < bytes.len()
        && !matches!(
            byte_at(bytes, at),
            b'\n' | b';' | b'&' | b'|' | b'(' | b')' | b'<' | b'>'
        ) {
        let (raw, value, next) = read_word(text, at);
        at = next;
        Some((raw, value))
    } else {
        None
    };
    // `>&2`, `2>&1`, `<&0`, and `>&file` alike: nothing the line needs.
    let target = match kind {
        RedirectKind::Duplicate => None,
        _ => target,
    };
    (
        Redirect {
            kind,
            op: op_text,
            target,
            heredoc_lines: None,
        },
        at,
    )
}

/// One argument from `from`: its text as written, its value, and where it ends.
fn read_word(text: &str, from: usize) -> (String, String, usize) {
    let bytes = text.as_bytes();
    let mut value = String::new();
    let mut at = from;
    while at < bytes.len() {
        let byte = byte_at(bytes, at);
        match byte {
            b' ' | b'\t' | b'\n' | b'\r' | b';' | b'&' | b'|' | b'(' | b')' | b'<' | b'>' => break,
            b'\\' => {
                if let Some(next) = text[at + 1..].chars().next() {
                    if next != '\n' {
                        value.push(next);
                    }
                    at += 1 + next.len_utf8();
                } else {
                    at += 1;
                }
            }
            b'\'' => {
                let end = text[at + 1..]
                    .find('\'')
                    .map_or(text.len(), |offset| at + 1 + offset);
                value.push_str(&text[at + 1..end]);
                at = (end + 1).min(text.len());
            }
            b'"' => {
                at += 1;
                while at < bytes.len() && byte_at(bytes, at) != b'"' {
                    if byte_at(bytes, at) == b'\\' && at + 1 < bytes.len() {
                        at += 1;
                    }
                    if byte_at(bytes, at) == b'$' && bytes.get(at + 1) == Some(&b'(') {
                        let end = substitution_end(bytes, at + 1);
                        value.push_str(&text[at..end]);
                        at = end;
                        continue;
                    }
                    let c = text[at..].chars().next().unwrap_or(' ');
                    value.push(c);
                    at += c.len_utf8();
                }
                at = (at + 1).min(text.len());
            }
            b'`' => {
                let end = text[at + 1..]
                    .find('`')
                    .map_or(text.len(), |offset| at + 1 + offset);
                let end = (end + 1).min(text.len());
                value.push_str(&text[at..end]);
                at = end;
            }
            b'$' if bytes.get(at + 1) == Some(&b'(') => {
                let end = substitution_end(bytes, at + 1);
                value.push_str(&text[at..end]);
                at = end;
            }
            b'$' if bytes.get(at + 1) == Some(&b'\'') => {
                let end = text[at + 2..]
                    .find('\'')
                    .map_or(text.len(), |offset| at + 2 + offset);
                value.push_str(&text[at + 2..end]);
                at = (end + 1).min(text.len());
            }
            _ => {
                let c = text[at..].chars().next().unwrap_or(' ');
                value.push(c);
                at += c.len_utf8();
            }
        }
    }
    (text[from..at].to_string(), value, at)
}

/// Where a `(…)` opened at `open` closes, past nested parentheses and quotes; the text's end if
/// it never does.
fn substitution_end(bytes: &[u8], open: usize) -> usize {
    let mut depth = 0usize;
    let mut at = open;
    while at < bytes.len() {
        match byte_at(bytes, at) {
            b'(' => depth += 1,
            b')' => {
                depth = depth.saturating_sub(1);
                if depth == 0 {
                    return at + 1;
                }
            }
            b'\\' => at += 1,
            quote @ (b'\'' | b'"') => {
                at += 1;
                while at < bytes.len() && byte_at(bytes, at) != quote {
                    if quote == b'"' && byte_at(bytes, at) == b'\\' {
                        at += 1;
                    }
                    at += 1;
                }
            }
            _ => {}
        }
        at += 1;
    }
    bytes.len()
}

/// One simple command: its arguments and redirections, between operators or line ends.
type Command = Vec<Token>;

fn split_commands(tokens: &[Token]) -> Vec<Command> {
    let mut commands = vec![];
    let mut current = vec![];
    for token in tokens {
        match token {
            Token::Operator(_) | Token::Newline => {
                if !current.is_empty() {
                    commands.push(std::mem::take(&mut current));
                }
            }
            _ => current.push(token.clone()),
        }
    }
    if !current.is_empty() {
        commands.push(current);
    }
    commands
}

fn value_of(token: &Token) -> Option<&str> {
    match token {
        Token::Word { value, .. } => Some(value),
        _ => None,
    }
}

/// The last part of a path as written: what a shown file is called.
fn file_name(path: &str) -> &str {
    let trimmed = path.trim_end_matches('/');
    trimmed
        .rsplit('/')
        .next()
        .filter(|name| !name.is_empty())
        .unwrap_or(path)
}

/// Commands that only set the scene: dropped while a later command says something.
const LEAD_IN: &[&str] = &[
    "cd", "pushd", "popd", "export", "set", "unset", "shopt", "setopt", "unsetopt", "ulimit",
    "umask", "source", ".", "alias", "unalias", "trap", "true", ":", "local", "declare", "typeset",
    "readonly", "hash", "rehash", "clear",
];
/// Programs that run the command after them: dropped with their own options.
const WRAPPERS: &[&str] = &[
    "env",
    "nice",
    "timeout",
    "gtimeout",
    "time",
    "nohup",
    "command",
    "builtin",
    "exec",
    "noglob",
    "caffeinate",
    "stdbuf",
];
/// Words that open a loop or a block.
const LOOPS: &[&str] = &["for", "while", "until", "if", "case", "select"];
/// Words a block is made of, which say nothing themselves.
const BLOCK_WORDS: &[&str] = &[
    "{", "}", "!", "do", "done", "then", "else", "elif", "fi", "esac", "function",
];

fn is_assignment(token: &Token) -> bool {
    let Token::Word { raw, .. } = token else {
        return false;
    };
    let Some((name, _)) = raw.split_once('=') else {
        return false;
    };
    !name.is_empty()
        && !name.starts_with(|c: char| c.is_ascii_digit())
        && name
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'_')
}

/// Options of a wrapper that take the next word as their value.
fn wrapper_option_takes_value(wrapper: &str, option: &str) -> bool {
    match wrapper {
        "env" => matches!(option, "-u" | "-C" | "-P" | "-S"),
        "nice" => option == "-n",
        "timeout" | "gtimeout" => matches!(option, "-s" | "-k"),
        "caffeinate" => matches!(option, "-t" | "-w"),
        "stdbuf" => matches!(option, "-o" | "-e" | "-i"),
        "exec" => option == "-a",
        _ => false,
    }
}

/// The command without its assignments and wrapper programs: what it runs.
fn without_wrappers(command: &[Token]) -> &[Token] {
    let mut rest = command;
    loop {
        let Some(first) = rest.first() else {
            return rest;
        };
        if is_assignment(first) {
            rest = rest.get(1..).unwrap_or_default();
            continue;
        }
        let Some(word) = value_of(first) else {
            return rest;
        };
        if word == "{" || word == "!" {
            rest = rest.get(1..).unwrap_or_default();
            continue;
        }
        let program = file_name(word);
        if !WRAPPERS.contains(&program) {
            return rest;
        }
        rest = rest.get(1..).unwrap_or_default();
        while let Some(next) = rest.first() {
            let Some(option) = value_of(next) else {
                break;
            };
            if is_assignment(next) {
                rest = rest.get(1..).unwrap_or_default();
            } else if option.starts_with('-') && option.len() > 1 {
                rest = rest.get(1..).unwrap_or_default();
                if wrapper_option_takes_value(program, option) && !rest.is_empty() {
                    rest = rest.get(1..).unwrap_or_default();
                }
            } else {
                break;
            }
        }
        // `timeout` and `gtimeout` take their duration before the command.
        if matches!(program, "timeout" | "gtimeout")
            && rest
                .first()
                .and_then(value_of)
                .is_some_and(|word| word.chars().next().is_some_and(|c| c.is_ascii_digit()))
        {
            rest = rest.get(1..).unwrap_or_default();
        }
    }
}

/// What the line shows: its words as written, their values, and a script's line count.
struct Shown {
    words: Vec<String>,
    values: Vec<String>,
    script_lines: Option<u32>,
}

fn reduce(commands: &[Command], text: &str) -> Shown {
    let all_lines = u32::try_from(text.lines().count().max(1)).unwrap_or(u32::MAX);
    let mut first_lead_in = None;
    for (index, command) in commands.iter().enumerate() {
        let runs = without_wrappers(command);
        let Some(program) = runs.first().and_then(value_of) else {
            // Only assignments or redirections: a setting.
            first_lead_in.get_or_insert(index);
            continue;
        };
        let name = file_name(program);
        if BLOCK_WORDS.contains(&name) {
            continue;
        }
        if LEAD_IN.contains(&name) {
            first_lead_in.get_or_insert(index);
            continue;
        }
        if LOOPS.contains(&name) {
            let body = body_program(commands.get(index + 1..).unwrap_or_default());
            return Shown {
                words: vec![clean_word(body.unwrap_or(program))],
                values: vec![],
                script_lines: Some(all_lines),
            };
        }
        return shown_command(runs);
    }
    match first_lead_in.and_then(|index| commands.get(index)) {
        Some(command) => plain_words(command),
        None => Shown {
            words: vec![],
            values: vec![],
            script_lines: None,
        },
    }
}

/// The program a loop's body runs: the first command after `do`, `then` or `else`, on that
/// keyword's own command or a later one.
fn body_program(commands: &[Command]) -> Option<&str> {
    let mut opened = false;
    for command in commands {
        let mut rest = without_wrappers(command);
        if let Some(word) = rest.first().and_then(value_of)
            && matches!(word, "do" | "then" | "else")
        {
            opened = true;
            rest = without_wrappers(rest.get(1..).unwrap_or_default());
        }
        let Some(program) = rest.first().and_then(value_of) else {
            continue;
        };
        if opened && !BLOCK_WORDS.contains(&program) && !LEAD_IN.contains(&program) {
            return Some(program);
        }
    }
    None
}

/// Interpreters that run a script given inline, and the option that gives it.
fn inline_option(program: &str) -> Option<&'static [&'static str]> {
    let base = program.trim_end_matches(|c: char| c.is_ascii_digit() || c == '.');
    match base {
        "node" | "nodejs" | "bun" | "tsx" | "ts-node" => Some(&["-e", "--eval", "-p", "--print"]),
        "ruby" | "perl" | "lua" | "Rscript" => Some(&["-e", "-E"]),
        "python" | "pypy" | "bash" | "sh" | "zsh" | "dash" | "fish" | "ksh" => Some(&["-c"]),
        "osascript" => Some(&["-e"]),
        "php" => Some(&["-r"]),
        "deno" => Some(&["eval"]),
        _ => None,
    }
}

fn is_shell(program: &str) -> bool {
    matches!(program, "bash" | "sh" | "zsh" | "dash" | "fish" | "ksh")
}

/// The inline script `command` gives its interpreter, if it gives one.
fn inline_script<'a>(program: &str, args: &'a [Token]) -> Option<&'a str> {
    let options = inline_option(program)?;
    let mut words = args.iter().filter_map(value_of);
    while let Some(word) = words.next() {
        let clustered = word.len() > 2
            && word.starts_with('-')
            && !word.starts_with("--")
            && options
                .iter()
                .any(|option| option.len() == 2 && word.ends_with(&option[1..]));
        if options.contains(&word) || clustered {
            return words.next();
        }
        if !word.starts_with('-') {
            return None;
        }
    }
    None
}

fn shown_command(runs: &[Token]) -> Shown {
    let program = runs.first().and_then(value_of).unwrap_or_default();
    let name = file_name(program);
    if let Some(script) = inline_script(name, runs.get(1..).unwrap_or_default()) {
        if is_shell(name) && script.lines().count() <= 1 {
            let inner = reduce(&split_commands(&tokenize(script)), script);
            if !inner.words.is_empty() {
                return inner;
            }
        }
        return Shown {
            words: vec![clean_word(program)],
            values: vec![program.to_string()],
            script_lines: Some(u32::try_from(script.lines().count().max(1)).unwrap_or(u32::MAX)),
        };
    }
    let heredoc_lines = runs.iter().find_map(|token| match token {
        Token::Redirect(redirect) if redirect.kind == RedirectKind::Heredoc => {
            Some(redirect.heredoc_lines.unwrap_or(0))
        }
        _ => None,
    });
    if let Some(lines) = heredoc_lines
        && inline_option(name).is_some()
    {
        return Shown {
            words: vec![clean_word(program)],
            values: vec![program.to_string()],
            script_lines: Some(lines.max(1)),
        };
    }
    let mut words = vec![];
    let mut values = vec![];
    let names_files = heredoc_lines.is_some() && name == "tee";
    for token in runs {
        match token {
            Token::Word { raw, value } => {
                let as_file = names_files && !value.starts_with('-') && !words.is_empty();
                words.push(clean_word(if as_file { file_name(raw) } else { raw }));
                values.push(value.clone());
            }
            Token::Redirect(redirect) => {
                let Some((raw, value)) = &redirect.target else {
                    continue;
                };
                let shown = matches!(redirect.kind, RedirectKind::Output | RedirectKind::Input)
                    && value != "/dev/null";
                if shown {
                    words.push(clean_word(&redirect.op));
                    words.push(clean_word(file_name(raw)));
                }
            }
            Token::Operator(_) | Token::Newline => {}
        }
    }
    words.retain(|word| !word.is_empty());
    Shown {
        words,
        values,
        script_lines: None,
    }
}

/// A lead-in shown as written, for a command that is nothing else.
fn plain_words(command: &Command) -> Shown {
    let mut words = vec![];
    let mut values = vec![];
    for token in command {
        if let Token::Word { raw, value } = token {
            words.push(clean_word(raw));
            values.push(value.clone());
        }
    }
    words.retain(|word| !word.is_empty());
    Shown {
        words,
        values,
        script_lines: None,
    }
}

/// One argument on one line: line breaks and tabs become spaces, control and direction-override
/// characters go.
fn clean_word(raw: &str) -> String {
    raw.chars()
        .filter_map(|c| {
            if is_line_break(c) || c == '\t' {
                Some(' ')
            } else if is_removed(c) {
                None
            } else {
                Some(c)
            }
        })
        .collect::<String>()
        .trim()
        .to_string()
}

fn grapheme_count(text: &str) -> usize {
    text.graphemes(true).count()
}

/// The words that fit `WORDS_MAX_CHARS` joined by spaces, cut only between them; a first word
/// longer than that alone keeps its first characters and an ellipsis, never half a character.
fn cut_words(words: &[String]) -> Vec<String> {
    let mut kept = vec![];
    let mut length = 0;
    for word in words {
        let size = grapheme_count(word) + usize::from(!kept.is_empty());
        if length + size > WORDS_MAX_CHARS {
            if kept.is_empty() {
                let cut: String = word.graphemes(true).take(WORDS_MAX_CHARS - 1).collect();
                kept.push(format!("{cut}{ELLIPSIS}"));
            }
            break;
        }
        length += size;
        kept.push(word.clone());
    }
    kept
}

/// The masked command for the opened agent: lines kept, other control and direction-override
/// characters gone, at most `FULL_MAX_CHARS`, cut between characters.
fn full_text(masked: &str) -> String {
    let cleaned: String = masked
        .chars()
        .filter(|c| *c == '\n' || *c == '\t' || !is_removed(*c))
        .collect();
    let mut length = 0;
    let mut kept = String::new();
    for grapheme in cleaned.trim_end().graphemes(true) {
        let size = grapheme.chars().count();
        if length + size > FULL_MAX_CHARS {
            break;
        }
        length += size;
        kept.push_str(grapheme);
    }
    kept
}

// ---------------------------------------------------------------------------------------------
// Kind and push
// ---------------------------------------------------------------------------------------------

/// The package managers' own commands for an install.
fn install_word(word: &str) -> bool {
    matches!(word, "install" | "i" | "ci" | "add")
}

fn script_kind(script: &str) -> Option<StepKind> {
    let head = script.split(':').next().unwrap_or(script);
    match head {
        "test" | "tests" | "e2e" => Some(StepKind::Test),
        "build" => Some(StepKind::Build),
        "typecheck" | "type-check" | "check-types" | "tsc" => Some(StepKind::Typecheck),
        "lint" => Some(StepKind::Lint),
        _ => None,
    }
}

/// The first word that is not an option, past options that take a value.
fn subcommand<'a>(args: &'a [String], valued: &[&str]) -> Option<(usize, &'a str)> {
    let mut index = 0;
    while index < args.len() {
        let word = args.get(index).map_or("", String::as_str);
        if word.starts_with('+') || (word.starts_with('-') && word.len() > 1) {
            index += if valued.contains(&word) { 2 } else { 1 };
            continue;
        }
        return Some((index, word));
    }
    None
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
/// The kind a command's values make certain: test, build, typecheck, lint or install.
fn kind_of(values: &[String]) -> Option<StepKind> {
    let program = file_name(values.first()?);
    let args = values.get(1..).unwrap_or_default();
    match program {
        "cargo" => match subcommand(args, &["--manifest-path", "-C", "--config", "-Z"])?.1 {
            "test" | "t" | "nextest" | "bench" => Some(StepKind::Test),
            "build" | "b" | "rustc" => Some(StepKind::Build),
            "check" | "c" => Some(StepKind::Typecheck),
            "clippy" => Some(StepKind::Lint),
            "install" | "fetch" => Some(StepKind::Install),
            _ => None,
        },
        "pnpm" | "npm" | "yarn" | "bun" => {
            let valued = [
                "--filter",
                "-F",
                "-C",
                "--dir",
                "--prefix",
                "-w",
                "--workspace",
                "--cwd",
            ];
            let Some((at, sub)) = subcommand(args, &valued) else {
                return (program == "yarn").then_some(StepKind::Install);
            };
            match sub {
                sub if install_word(sub) => Some(StepKind::Install),
                "run" | "run-script" => {
                    script_kind(subcommand(args.get(at + 1..).unwrap_or_default(), &[])?.1)
                }
                "exec" | "dlx" | "x" => kind_of(args.get(at + 1..).unwrap_or_default()),
                "test" | "t" => Some(StepKind::Test),
                sub => script_kind(sub).or_else(|| kind_of(args.get(at..).unwrap_or_default())),
            }
        }
        "npx" | "pnpx" | "bunx" => {
            let (at, _) = subcommand(args, &["-p", "--package"])?;
            kind_of(args.get(at..).unwrap_or_default())
        }
        "vitest" | "jest" | "pytest" | "py.test" | "rspec" | "mocha" | "ava" | "nextest" => {
            Some(StepKind::Test)
        }
        "playwright" => (subcommand(args, &[])?.1 == "test").then_some(StepKind::Test),
        "tsc" | "vue-tsc" | "mypy" | "pyright" => Some(StepKind::Typecheck),
        "eslint" | "oxlint" | "golangci-lint" | "swiftlint" | "stylelint" | "shellcheck"
        | "clippy-driver" => Some(StepKind::Lint),
        "ruff" => match subcommand(args, &[]).map(|(_, sub)| sub) {
            None | Some("check") => Some(StepKind::Lint),
            _ => None,
        },
        "biome" => {
            matches!(subcommand(args, &[])?.1, "lint" | "check" | "ci").then_some(StepKind::Lint)
        }
        "go" => match subcommand(args, &[])?.1 {
            "test" => Some(StepKind::Test),
            "build" | "install" => Some(StepKind::Build),
            "vet" => Some(StepKind::Lint),
            "get" => Some(StepKind::Install),
            "mod" => (args.iter().any(|arg| arg == "download")).then_some(StepKind::Install),
            _ => None,
        },
        "swift" => match subcommand(args, &[])?.1 {
            "test" => Some(StepKind::Test),
            "build" => Some(StepKind::Build),
            _ => None,
        },
        "make" | "gmake" => match subcommand(args, &["-C", "-f", "-j"]) {
            Some((_, "test" | "tests" | "check")) => Some(StepKind::Test),
            None | Some((_, "build" | "all")) => Some(StepKind::Build),
            Some((_, "lint")) => Some(StepKind::Lint),
            Some((_, "install") | _) => None,
        },
        "xcodebuild" => {
            if args
                .iter()
                .any(|arg| arg == "test" || arg == "test-without-building")
            {
                Some(StepKind::Test)
            } else if args.iter().any(|arg| arg == "build" || arg == "archive") {
                Some(StepKind::Build)
            } else {
                None
            }
        }
        "gradlew" | "gradle" | "mvn" | "mvnw" => {
            let tasks: Vec<&str> = args
                .iter()
                .map(String::as_str)
                .filter(|arg| !arg.starts_with('-'))
                .map(|task| task.rsplit(':').next().unwrap_or(task))
                .collect();
            if tasks
                .iter()
                .any(|task| task.starts_with("test") || *task == "check" || *task == "verify")
            {
                Some(StepKind::Test)
            } else if tasks.iter().any(|task| {
                matches!(*task, "build" | "compile" | "package" | "install")
                    || task.starts_with("assemble")
            }) {
                Some(StepKind::Build)
            } else {
                None
            }
        }
        "pip" | "pip3" | "poetry" | "bundle" | "pod" | "brew" | "gem" => {
            install_word(subcommand(args, &[])?.1).then_some(StepKind::Install)
        }
        "uv" => match subcommand(args, &[])? {
            (_, "sync" | "add") => Some(StepKind::Install),
            (at, "pip") => install_word(subcommand(args.get(at + 1..).unwrap_or_default(), &[])?.1)
                .then_some(StepKind::Install),
            (at, "run") => kind_of(args.get(at + 1..).unwrap_or_default()),
            _ => None,
        },
        "node" => args
            .iter()
            .any(|arg| arg == "--test")
            .then_some(StepKind::Test),
        "deno" => match subcommand(args, &[])?.1 {
            "test" => Some(StepKind::Test),
            "lint" => Some(StepKind::Lint),
            "check" => Some(StepKind::Typecheck),
            "install" => Some(StepKind::Install),
            _ => None,
        },
        program if program.starts_with("python") => {
            let at = args.iter().position(|arg| arg == "-m")?;
            match args.get(at + 1)?.as_str() {
                "pytest" | "unittest" => Some(StepKind::Test),
                "mypy" => Some(StepKind::Typecheck),
                "pip" => install_word(args.get(at + 2)?).then_some(StepKind::Install),
                _ => None,
            }
        }
        _ => None,
    }
}

/// Git's options that come before its subcommand and take the next word.
const GIT_VALUED: &[&str] = &["-C", "-c", "--git-dir", "--work-tree", "--namespace"];
/// `git push` options that take the next word.
const PUSH_VALUED: &[&str] = &["-o", "--push-option", "--receive-pack", "--exec"];

/// The remote and refspecs of `git push <remote> [refspec…]`; `None` for any other command or a
/// push that names no remote.
fn push_target(values: &[String]) -> Option<PushTarget> {
    if file_name(values.first()?) != "git" {
        return None;
    }
    let args = values.get(1..).unwrap_or_default();
    let (at, sub) = subcommand(args, GIT_VALUED)?;
    if sub != "push" {
        return None;
    }
    let mut positional: Vec<String> = vec![];
    let mut remote_option = None;
    let mut index = at + 1;
    let mut options_end = false;
    while index < args.len() {
        let word = args.get(index).map_or("", String::as_str);
        if !options_end && word == "--" {
            options_end = true;
        } else if !options_end && word.starts_with('-') && word.len() > 1 {
            if let Some(remote) = word.strip_prefix("--repo=") {
                remote_option = Some(remote.to_string());
            } else if word == "--repo" {
                remote_option = args.get(index + 1).cloned();
                index += 1;
            } else if PUSH_VALUED.contains(&word) {
                index += 1;
            }
        } else {
            positional.push(clean_word(word));
        }
        index += 1;
    }
    let mut positional = positional.into_iter();
    let remote = remote_option
        .map(|remote| clean_word(&remote))
        .or_else(|| positional.next())?;
    Some(PushTarget {
        remote,
        refspecs: positional.collect(),
    })
}
